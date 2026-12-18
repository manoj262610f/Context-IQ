import 'dotenv/config';
import express, { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { interpretDocumentsWithGemini, AiInterpretationResult } from './server/geminiInterpreter.ts';
import { evaluateCounterfactual } from './src/engine/counterfactual.ts';
import { evaluateContextWar, runContextWarDecisionOnly } from './src/engine/decisionEngine.ts';
import { InvestigationDetails } from './src/engine/types.ts';
import { validateContextWarRequest, validateDecisionOutput } from './src/engine/validation.ts';
import { runAdversarialSuite } from './src/tests/adversarialSuite.ts';
import { runReliabilityArenaSuite } from './src/tests/reliabilitySuite.ts';
import { BENCHMARK_TEST_CASES, runFullTestSuite } from './src/tests/testSuite.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface RecordedInvestigation {
  id: string;
  caseId: string;
  question: string;
  decision: InvestigationDetails['decision'];
  evidence: string[];
  documentCount: number;
  processingTimeMs: number;
  timestamp: string;
  source: 'api' | 'ui';
  usedAi: boolean;
  request: ReturnType<typeof validateContextWarRequest>['sanitized'];
  details: InvestigationDetails;
  aiInterpretation?: AiInterpretationResult;
}

const investigationHistory: RecordedInvestigation[] = [];
let lastTestRunSummary: ReturnType<typeof runFullTestSuite> | null = null;

function recordInvestigation(entry: RecordedInvestigation) {
  investigationHistory.unshift(entry);
  if (investigationHistory.length > 100) {
    investigationHistory.pop();
  }
}

export function createApp() {
  const app = express();

  app.use(express.json({ limit: '1mb' }));

  // Handle malformed JSON safely with HTTP 400
  app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON payload.' });
      return;
    }
    if (err.type === 'entity.too.large') {
      res.status(413).json({ error: 'Request payload exceeds 1MB limit.' });
      return;
    }
    next(err);
  });

  // Health endpoint
  app.get('/api/health', (_req: Request, res: Response) => {
    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
    res.json({
      status: 'operational',
      engine: 'deterministic-exact-optimizer',
      geminiConfigured: hasGeminiKey,
      maxDocuments: 30,
      maxEvidenceIds: 5,
      recordedInvestigations: investigationHistory.length,
    });
  });

  // Required Hackathon API Endpoint: POST /api/context-war
  // Returns ONLY { decision, evidence } on 200 OK
  app.post('/api/context-war', (req: Request, res: Response) => {
    const validation = validateContextWarRequest(req.body);
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({ error: validation.error ?? 'Invalid request payload.' });
      return;
    }

    const sanitized = validation.sanitized;
    const details = evaluateContextWar(sanitized);
    const response = {
      decision: details.decision,
      evidence: details.evidence,
    };

    const validIds = new Set(sanitized.documents.map((d) => d.id));
    const outputValidation = validateDecisionOutput(response, validIds);
    if (!outputValidation.valid) {
      res.status(500).json({ error: `Engine proof validation failed: ${outputValidation.errors.join('; ')}` });
      return;
    }

    recordInvestigation({
      id: `${sanitized.case_id}-${Date.now()}`,
      caseId: sanitized.case_id,
      question: sanitized.question,
      decision: details.decision,
      evidence: details.evidence,
      documentCount: sanitized.documents.length,
      processingTimeMs: details.processingTimeMs,
      timestamp: new Date().toISOString(),
      source: 'api',
      usedAi: false,
      request: sanitized,
      details,
    });

    res.status(200).json(response);
  });

  // Full Investigation Endpoint for Context IQ UI (deterministic engine + optional Gemini interpretation)
  app.post('/api/investigate', async (req: Request, res: Response) => {
    const validation = validateContextWarRequest(req.body);
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({ error: validation.error ?? 'Invalid request payload.' });
      return;
    }

    const sanitized = validation.sanitized;
    const useAi = Boolean((req.body as Record<string, unknown>)?.useAi);
    const details = evaluateContextWar(sanitized);

    const validIds = new Set(sanitized.documents.map((d) => d.id));
    const outputValidation = validateDecisionOutput(
      { decision: details.decision, evidence: details.evidence },
      validIds
    );
    if (!outputValidation.valid) {
      res.status(500).json({ error: `Engine proof validation failed: ${outputValidation.errors.join('; ')}` });
      return;
    }

    let aiInterpretation: AiInterpretationResult | undefined;
    if (useAi) {
      aiInterpretation = await interpretDocumentsWithGemini(sanitized.question, sanitized.documents);
    }

    const record: RecordedInvestigation = {
      id: `${sanitized.case_id}-${Date.now()}`,
      caseId: sanitized.case_id,
      question: sanitized.question,
      decision: details.decision,
      evidence: details.evidence,
      documentCount: sanitized.documents.length,
      processingTimeMs: details.processingTimeMs,
      timestamp: new Date().toISOString(),
      source: 'ui',
      usedAi: useAi,
      request: sanitized,
      details,
      aiInterpretation,
    };

    recordInvestigation(record);

    res.status(200).json({
      record,
      details,
      aiInterpretation: aiInterpretation ?? null,
    });
  });

  // Retrieve real recorded investigations and dashboard metrics
  app.get('/api/investigations', (_req: Request, res: Response) => {
    const total = investigationHistory.length;
    const eligibleCount = investigationHistory.filter((i) => i.decision === 'eligible').length;
    const ineligibleCount = investigationHistory.filter((i) => i.decision === 'ineligible').length;
    const insufficientCount = investigationHistory.filter((i) => i.decision === 'insufficient_info').length;
    const avgProcessingTimeMs =
      total > 0
        ? Number((investigationHistory.reduce((acc, i) => acc + i.processingTimeMs, 0) / total).toFixed(2))
        : 0;
    const avgEvidenceSize =
      total > 0
        ? Number((investigationHistory.reduce((acc, i) => acc + i.evidence.length, 0) / total).toFixed(2))
        : 0;

    res.json({
      metrics: {
        totalInvestigations: total,
        eligibleCount,
        ineligibleCount,
        insufficientCount,
        avgProcessingTimeMs,
        avgEvidenceSize,
        testAccuracy: lastTestRunSummary ? lastTestRunSummary.summary.decisionAccuracy : null,
        evidencePrecision: lastTestRunSummary ? lastTestRunSummary.summary.averagePrecision : null,
        lastTestScore: lastTestRunSummary ? lastTestRunSummary.summary.averageScore : null,
      },
      investigations: investigationHistory.map((item) => ({
        id: item.id,
        caseId: item.caseId,
        question: item.question,
        decision: item.decision,
        evidence: item.evidence,
        documentCount: item.documentCount,
        processingTimeMs: item.processingTimeMs,
        timestamp: item.timestamp,
        source: item.source,
        usedAi: item.usedAi,
        request: item.request,
        details: item.details,
        aiInterpretation: item.aiInterpretation ?? null,
      })),
    });
  });

  // Clear history if requested by user
  app.delete('/api/investigations', (_req: Request, res: Response) => {
    investigationHistory.length = 0;
    res.json({ cleared: true });
  });

  // Test Laboratory endpoints (executes real test suite against the engine)
  app.get('/api/tests/cases', (_req: Request, res: Response) => {
    res.json({
      cases: BENCHMARK_TEST_CASES,
      lastRun: lastTestRunSummary,
    });
  });

  app.post('/api/tests/run', (req: Request, res: Response) => {
    const targetCaseId = typeof req.body?.caseId === 'string' ? req.body.caseId.trim() : null;
    const fullRun = runFullTestSuite();
    lastTestRunSummary = fullRun;

    if (targetCaseId) {
      const single = fullRun.results.find((r) => r.id === targetCaseId);
      if (!single) {
        res.status(404).json({ error: `Test case "${targetCaseId}" not found.` });
        return;
      }
      res.json({ result: single, summary: fullRun.summary });
      return;
    }

    res.json(fullRun);
  });

  // Custom test execution endpoint
  app.post('/api/tests/custom', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const validation = validateContextWarRequest(body?.request);
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({ error: validation.error ?? 'Invalid custom test payload.' });
      return;
    }

    const actual = runContextWarDecisionOnly(validation.sanitized);
    const details = evaluateContextWar(validation.sanitized);
    res.json({
      actual,
      details,
    });
  });

  // Counterfactual comparison endpoint (never mutates original request)
  app.post('/api/counterfactual', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const validation = validateContextWarRequest(body?.request);
    if (!validation.valid || !validation.sanitized) {
      res.status(400).json({ error: validation.error ?? 'Invalid counterfactual base request.' });
      return;
    }

    const modifiedDocId = typeof body?.modifiedDocId === 'string' ? body.modifiedDocId.trim() : '';
    const modifiedContent = typeof body?.modifiedContent === 'string' ? body.modifiedContent.trim() : '';

    if (!modifiedDocId || !modifiedContent) {
      res.status(400).json({ error: 'Both "modifiedDocId" and non-empty "modifiedContent" are required.' });
      return;
    }

    const cf = evaluateCounterfactual(validation.sanitized, modifiedDocId, modifiedContent);
    if (cf.error) {
      res.status(400).json({ error: cf.error });
      return;
    }

    res.json(cf.result);
  });

  // Adversarial Intelligence Lab endpoint
  app.post('/api/tests/adversarial/run', (_req: Request, res: Response) => {
    res.json(runAdversarialSuite());
  });

  // Reliability Arena endpoint (135 deterministic tests)
  app.post('/api/tests/reliability/run', (req: Request, res: Response) => {
    const seed = typeof req.body?.seed === 'number' ? req.body.seed : 20260901;
    res.json(runReliabilityArenaSuite(seed));
  });

  return app;
}

async function startServer() {
  const app = createApp();
  const httpServer = http.createServer(app);
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    // Attach Vite WebSocket server directly to the Express HTTP server on PORT
    // so ws:// / wss:// upgrades share the preview proxy port instead of binding :24678.
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Context IQ server listening on http://0.0.0.0:${PORT}`);
  });
}

// Start HTTP server when executed directly
const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(__filename);
if (isDirectRun) {
  startServer().catch((err) => {
    console.error('Failed to start Context IQ server:', err);
    process.exit(1);
  });
}
