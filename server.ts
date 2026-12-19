import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { verifyFirebaseIdToken } from './server/authVerify.ts';
import { interpretDocumentsWithGemini } from './server/geminiInterpreter.ts';
import type { AiInterpretationResult } from './server/geminiInterpreter.ts';
import { extractTextWithGeminiOcr } from './server/geminiOcr.ts';
import { evaluateCounterfactual } from './src/engine/counterfactual.ts';
import { evaluateContextWar, runContextWarDecisionOnly } from './src/engine/decisionEngine.ts';
import type { InvestigationDetails } from './src/engine/types.ts';
import { validateContextWarRequest, validateDecisionOutput } from './src/engine/validation.ts';
import { runAdversarialSuite } from './src/tests/adversarialSuite.ts';
import { runIndependentEvaluationSuite } from './src/tests/independentEvalSuite.ts';
import { runIntegrityAuditSuite } from './src/tests/integritySuite.ts';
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

interface ServerAuditEvent {
  timestamp: string;
  method: string;
  path: string;
  statusCode: number;
  actorUid: string;
  outcome: 'success' | 'denied' | 'error';
  summary: string;
}

const investigationHistory: RecordedInvestigation[] = [];
const serverAuditEvents: ServerAuditEvent[] = [];
let lastTestRunSummary: ReturnType<typeof runFullTestSuite> | null = null;

function recordInvestigation(entry: RecordedInvestigation) {
  investigationHistory.unshift(entry);
  if (investigationHistory.length > 100) {
    investigationHistory.pop();
  }
}

function recordServerAudit(event: Omit<ServerAuditEvent, 'timestamp'>) {
  serverAuditEvents.unshift({
    timestamp: new Date().toISOString(),
    ...event,
  });
  if (serverAuditEvents.length > 200) {
    serverAuditEvents.pop();
  }
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Safe HTTP security headers (intentionally omits X-Frame-Options so AI Studio preview iframe works)
  app.use((req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

    // Allowlist-based CORS (never emits wildcard * on authenticated routes)
    const origin = req.headers.origin;
    if (origin) {
      const configured = (process.env.ALLOWED_ORIGINS || '')
        .split(',')
        .map((o) => o.trim())
        .filter(Boolean);
      const isAllowed = configured.includes(origin);
      if (isAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      }
      if (req.method === 'OPTIONS') {
        res.status(isAllowed ? 204 : 403).end();
        return;
      }
    }
    next();
  });

  // Lightweight structured request logging for /api/* (never logs request bodies or secrets)
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    const start = performance.now();
    res.on('finish', () => {
      if (process.env.NODE_ENV !== 'test') {
        const ms = Number((performance.now() - start).toFixed(1));
        if (req.path !== '/health') {
          console.info(`[API] ${req.method} ${req.baseUrl}${req.path} ${res.statusCode} ${ms}ms`);
        }
      }
    });
    next();
  });

  // In-memory sliding-window rate limit for API mutation endpoints (no external dependency)
  const rateBuckets = new Map<string, number[]>();
  const RATE_WINDOW_MS = 60_000;
  const RATE_MAX_REQUESTS = 180;
  app.use('/api', (req: Request, res: Response, next: NextFunction) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const recent = (rateBuckets.get(clientIp) ?? []).filter((ts) => now - ts < RATE_WINDOW_MS);
    if (recent.length >= RATE_MAX_REQUESTS) {
      res.setHeader('Retry-After', String(Math.ceil(RATE_WINDOW_MS / 1000)));
      res.status(429).json({ error: 'Rate limit exceeded. Please retry shortly.' });
      return;
    }
    recent.push(now);
    rateBuckets.set(clientIp, recent);
    if (rateBuckets.size > 1000) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
    next();
  });

  // Dedicated larger body limit strictly for multimodal OCR uploads
  app.use('/api/ocr/extract', express.json({ limit: '6mb' }));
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
    res.json({
      status: 'ok',
      service: 'CONTEXT IQ',
    });
  });

  // Required Hackathon API Endpoint: POST /api/context-war
  // Returns ONLY { decision, evidence } on 200 OK
  app.post('/api/context-war', async (req: Request, res: Response) => {
    if (process.env.REQUIRE_AUTH_FOR_EVALUATE === 'true') {
      const verified = await verifyFirebaseIdToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        recordServerAudit({
          method: 'POST',
          path: '/api/context-war',
          statusCode: 401,
          actorUid: 'anonymous',
          outcome: 'denied',
          summary: 'Rejected unauthenticated evaluation while REQUIRE_AUTH_FOR_EVALUATE is enabled.',
        });
        res.status(401).json({ error: 'Verified Firebase Bearer token required.' });
        return;
      }
    }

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
    if (process.env.REQUIRE_AUTH_FOR_EVALUATE === 'true') {
      const verified = await verifyFirebaseIdToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        recordServerAudit({
          method: 'POST',
          path: '/api/investigate',
          statusCode: 401,
          actorUid: 'anonymous',
          outcome: 'denied',
          summary: 'Rejected unauthenticated investigation while REQUIRE_AUTH_FOR_EVALUATE is enabled.',
        });
        res.status(401).json({ error: 'Verified Firebase Bearer token required.' });
        return;
      }
    }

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

    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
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
        engine: 'deterministic-exact-optimizer',
        geminiConfigured: hasGeminiKey,
        maxDocuments: 30,
        maxEvidenceIds: 5,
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

  // Protected Admin Endpoint: Clear server-side volatile history buffer
  app.delete('/api/investigations', async (req: Request, res: Response) => {
    const verified = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verified) {
      recordServerAudit({
        method: 'DELETE',
        path: '/api/investigations',
        statusCode: 401,
        actorUid: 'anonymous',
        outcome: 'denied',
        summary: 'Blocked unauthenticated attempt to clear server investigation buffer.',
      });
      res.status(401).json({ error: 'Authentication required for administrative history reset.' });
      return;
    }
    if (!verified.isAdmin) {
      recordServerAudit({
        method: 'DELETE',
        path: '/api/investigations',
        statusCode: 403,
        actorUid: verified.uid,
        outcome: 'denied',
        summary: 'Blocked non-admin attempt to clear server investigation buffer.',
      });
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    const clearedCount = investigationHistory.length;
    investigationHistory.length = 0;
    recordServerAudit({
      method: 'DELETE',
      path: '/api/investigations',
      statusCode: 200,
      actorUid: verified.uid,
      outcome: 'success',
      summary: `Cleared ${clearedCount} volatile server buffer entries.`,
    });
    res.json({ cleared: true, clearedCount });
  });

  // Multimodal OCR Extraction Endpoint for Scanned PDFs & Document Images
  app.post('/api/ocr/extract', async (req: Request, res: Response) => {
    if (process.env.REQUIRE_AUTH_FOR_EVALUATE === 'true') {
      const verified = await verifyFirebaseIdToken(req.headers.authorization);
      if (!verified || !verified.emailVerified) {
        res.status(401).json({ error: 'Verified Firebase Bearer token required for OCR.' });
        return;
      }
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const base64Data = typeof body.base64Data === 'string' ? body.base64Data : '';
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
    const filename = typeof body.filename === 'string' ? body.filename.slice(0, 120) : undefined;

    if (!base64Data || !mimeType) {
      res.status(400).json({ error: 'Both "base64Data" and "mimeType" are required.' });
      return;
    }

    const result = await extractTextWithGeminiOcr({ base64Data, mimeType, filename });
    recordServerAudit({
      method: 'POST',
      path: '/api/ocr/extract',
      statusCode: result.ok ? 200 : result.statusCode ?? 502,
      actorUid: 'workspace',
      outcome: result.ok ? 'success' : 'error',
      summary: result.ok
        ? `OCR extracted ${result.text.length} chars (${mimeType}) in ${result.processingTimeMs}ms.`
        : `OCR rejected/failed (${mimeType}): ${(result.error ?? 'error').slice(0, 120)}`,
    });

    if (!result.ok) {
      res.status(result.statusCode ?? 502).json({ error: result.error ?? 'OCR extraction failed.' });
      return;
    }

    res.status(200).json({
      text: result.text,
      model: result.model,
      confidenceNote: result.confidenceNote,
      processingTimeMs: result.processingTimeMs,
    });
  });

  // Protected Administrative Status & Operational Audit Endpoints
  app.get('/api/admin/status', async (req: Request, res: Response) => {
    const verified = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verified) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    res.json({
      status: 'ok',
      adminUid: verified.uid,
      requireAuthForEvaluate: process.env.REQUIRE_AUTH_FOR_EVALUATE === 'true',
      corsAllowlistConfigured: Boolean(process.env.ALLOWED_ORIGINS?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      volatileBufferCount: investigationHistory.length,
      serverAuditEventCount: serverAuditEvents.length,
      schemaVersion: 2,
    });
  });

  app.get('/api/admin/audit-logs', async (req: Request, res: Response) => {
    const verified = await verifyFirebaseIdToken(req.headers.authorization);
    if (!verified) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!verified.isAdmin) {
      res.status(403).json({ error: 'Administrator privileges required.' });
      return;
    }
    res.json({ events: serverAuditEvents.slice(0, 100) });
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
    const seed = typeof req.body?.seed === 'number' && Number.isFinite(req.body.seed) ? req.body.seed : 20260901;
    res.json(runReliabilityArenaSuite(seed));
  });

  // Integrity & Traceability Audit Suite (boundary dates, verbatim citations, consistency, AI guardrails)
  app.post('/api/tests/integrity/run', (_req: Request, res: Response) => {
    res.json(runIntegrityAuditSuite());
  });

  // Independent Adversarial Evaluation Suite (220 unseen cases across 22 categories, separate from dev benchmarks)
  app.post('/api/tests/independent/run', (req: Request, res: Response) => {
    const seed = typeof req.body?.seed === 'number' && Number.isFinite(req.body.seed) ? req.body.seed : 20261218;
    res.json(runIndependentEvaluationSuite(Math.floor(seed)));
  });

  // Explicit JSON 404 for unknown /api/* paths so SPA fallback never masks missing API routes
  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  // Global safe error handler (prevents leaking stack traces to clients)
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[SERVER_ERROR]', err.message);
    if (res.headersSent) return;
    res.status(500).json({ error: 'Internal server error.' });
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
