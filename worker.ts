import { AiInterpretationResult, interpretDocumentsWithGemini } from './server/geminiInterpreter.ts';
import { evaluateCounterfactual } from './src/engine/counterfactual.ts';
import { evaluateContextWar, runContextWarDecisionOnly } from './src/engine/decisionEngine.ts';
import { InvestigationDetails } from './src/engine/types.ts';
import { validateContextWarRequest, validateDecisionOutput } from './src/engine/validation.ts';
import { runAdversarialSuite } from './src/tests/adversarialSuite.ts';
import { runReliabilityArenaSuite } from './src/tests/reliabilitySuite.ts';
import { BENCHMARK_TEST_CASES, runFullTestSuite } from './src/tests/testSuite.ts';

export interface Env {
  GEMINI_API_KEY?: string;
  ENGINE_MODE?: string;
}

interface WorkerInvestigationEntry {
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
  request: NonNullable<ReturnType<typeof validateContextWarRequest>['sanitized']>;
  details: InvestigationDetails;
  aiInterpretation?: AiInterpretationResult;
}

const MAX_BODY_BYTES = 1_048_576; // 1MB limit matching Express server

// Ephemeral per-isolate history for dashboard usability in stateless Workers
const isolateHistory: WorkerInvestigationEntry[] = [];
let lastTestRunSummary: ReturnType<typeof runFullTestSuite> | null = null;

function recordIsolateInvestigation(entry: WorkerInvestigationEntry) {
  isolateHistory.unshift(entry);
  if (isolateHistory.length > 50) {
    isolateHistory.pop();
  }
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Access-Control-Max-Age': '86400',
};

function jsonResponse(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...CORS_HEADERS,
    },
  });
}

async function parseJsonWithLimit(
  request: Request
): Promise<{ ok: true; body: unknown } | { ok: false; response: Response }> {
  const clHeader = request.headers.get('content-length');
  if (clHeader && Number(clHeader) > MAX_BODY_BYTES) {
    return { ok: false, response: jsonResponse({ error: 'Request payload exceeds 1MB limit.' }, 413) };
  }

  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
    return { ok: false, response: jsonResponse({ error: 'Request payload exceeds 1MB limit.' }, 413) };
  }

  if (!rawText.trim()) {
    return { ok: false, response: jsonResponse({ error: 'Malformed JSON payload.' }, 400) };
  }

  try {
    return { ok: true, body: JSON.parse(rawText) };
  } catch {
    return { ok: false, response: jsonResponse({ error: 'Malformed JSON payload.' }, 400) };
  }
}

async function parseOptionalJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const raw = await request.text();
    if (!raw.trim()) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname.replace(/\/+$/, '') || '/';

    if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/') {
      const hasGeminiKey = Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
      const statusPayload = {
        service: 'CONTEXT IQ',
        status: 'ok',
        runtime: 'cloudflare-workers',
        engine: env.ENGINE_MODE || 'deterministic-exact-optimizer',
        geminiConfigured: hasGeminiKey,
        maxDocuments: 30,
        maxEvidenceIds: 5,
        recordedInvestigations: isolateHistory.length,
        endpoints: [
          'GET /',
          'GET /api/health',
          'POST /api/context-war',
          'POST /api/investigate',
          'GET /api/investigations',
          'DELETE /api/investigations',
          'GET /api/tests/cases',
          'POST /api/tests/run',
          'POST /api/tests/custom',
          'POST /api/counterfactual',
          'POST /api/tests/adversarial/run',
          'POST /api/tests/reliability/run',
        ],
      };
      return request.method === 'HEAD'
        ? new Response(null, { status: 200, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS } })
        : jsonResponse(statusPayload, 200);
    }

    if ((request.method === 'GET' || request.method === 'HEAD') && pathname === '/api/health') {
      const healthPayload = {
        status: 'ok',
        service: 'CONTEXT IQ',
      };
      return request.method === 'HEAD'
        ? new Response(null, { status: 200, headers: { 'Content-Type': 'application/json', ...CORS_HEADERS } })
        : jsonResponse(healthPayload, 200);
    }

    if (request.method === 'POST' && pathname === '/api/context-war') {
      const parsed = await parseJsonWithLimit(request);
      if (!parsed.ok) return parsed.response;

      const validation = validateContextWarRequest(parsed.body);
      if (!validation.valid || !validation.sanitized) {
        return jsonResponse({ error: validation.error ?? 'Invalid request payload.' }, 400);
      }

      const sanitized = validation.sanitized;
      const details = evaluateContextWar(sanitized);
      const result = {
        decision: details.decision,
        evidence: details.evidence,
      };

      const validIds = new Set(sanitized.documents.map((d) => d.id));
      const outCheck = validateDecisionOutput(result, validIds);
      if (!outCheck.valid) {
        return jsonResponse({ error: `Engine proof validation failed: ${outCheck.errors.join('; ')}` }, 500);
      }

      recordIsolateInvestigation({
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

      return jsonResponse(result, 200);
    }

    if (request.method === 'POST' && pathname === '/api/investigate') {
      const parsed = await parseJsonWithLimit(request);
      if (!parsed.ok) return parsed.response;

      const validation = validateContextWarRequest(parsed.body);
      if (!validation.valid || !validation.sanitized) {
        return jsonResponse({ error: validation.error ?? 'Invalid request payload.' }, 400);
      }

      const sanitized = validation.sanitized;
      const useAi = Boolean((parsed.body as Record<string, unknown>)?.useAi);
      const details = evaluateContextWar(sanitized);

      const validIds = new Set(sanitized.documents.map((d) => d.id));
      const outCheck = validateDecisionOutput(
        { decision: details.decision, evidence: details.evidence },
        validIds
      );
      if (!outCheck.valid) {
        return jsonResponse({ error: `Engine proof validation failed: ${outCheck.errors.join('; ')}` }, 500);
      }

      let aiInterpretation: AiInterpretationResult | undefined;
      if (useAi) {
        aiInterpretation = await interpretDocumentsWithGemini(
          sanitized.question,
          sanitized.documents,
          env.GEMINI_API_KEY
        );
      }

      const record: WorkerInvestigationEntry = {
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

      recordIsolateInvestigation(record);

      return jsonResponse(
        {
          record,
          details,
          aiInterpretation: aiInterpretation ?? null,
        },
        200
      );
    }

    if (request.method === 'GET' && pathname === '/api/investigations') {
      const total = isolateHistory.length;
      const eligibleCount = isolateHistory.filter((i) => i.decision === 'eligible').length;
      const ineligibleCount = isolateHistory.filter((i) => i.decision === 'ineligible').length;
      const insufficientCount = isolateHistory.filter((i) => i.decision === 'insufficient_info').length;
      const avgProcessingTimeMs =
        total > 0
          ? Number((isolateHistory.reduce((acc, i) => acc + i.processingTimeMs, 0) / total).toFixed(2))
          : 0;
      const avgEvidenceSize =
        total > 0
          ? Number((isolateHistory.reduce((acc, i) => acc + i.evidence.length, 0) / total).toFixed(2))
          : 0;

      const hasGeminiKey = Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');
      return jsonResponse({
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
          engine: env.ENGINE_MODE || 'deterministic-exact-optimizer',
          geminiConfigured: hasGeminiKey,
          maxDocuments: 30,
          maxEvidenceIds: 5,
        },
        investigations: isolateHistory.map((item) => ({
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
    }

    if (request.method === 'DELETE' && pathname === '/api/investigations') {
      isolateHistory.length = 0;
      return jsonResponse({ cleared: true });
    }

    if (request.method === 'GET' && pathname === '/api/tests/cases') {
      return jsonResponse({
        cases: BENCHMARK_TEST_CASES,
        lastRun: lastTestRunSummary,
      });
    }

    if (request.method === 'POST' && pathname === '/api/tests/run') {
      const body = await parseOptionalJson(request);
      const targetCaseId = typeof body?.caseId === 'string' ? body.caseId.trim() : null;
      const fullRun = runFullTestSuite();
      lastTestRunSummary = fullRun;

      if (targetCaseId) {
        const single = fullRun.results.find((r) => r.id === targetCaseId);
        if (!single) {
          return jsonResponse({ error: `Test case "${targetCaseId}" not found.` }, 404);
        }
        return jsonResponse({ result: single, summary: fullRun.summary });
      }

      return jsonResponse(fullRun, 200);
    }

    if (request.method === 'POST' && pathname === '/api/tests/custom') {
      const parsed = await parseJsonWithLimit(request);
      if (!parsed.ok) return parsed.response;

      const body = parsed.body as Record<string, unknown>;
      const validation = validateContextWarRequest(body?.request);
      if (!validation.valid || !validation.sanitized) {
        return jsonResponse({ error: validation.error ?? 'Invalid custom test payload.' }, 400);
      }

      const actual = runContextWarDecisionOnly(validation.sanitized);
      const details = evaluateContextWar(validation.sanitized);
      return jsonResponse({ actual, details }, 200);
    }

    if (request.method === 'POST' && pathname === '/api/counterfactual') {
      const parsed = await parseJsonWithLimit(request);
      if (!parsed.ok) return parsed.response;

      const body = parsed.body as Record<string, unknown>;
      const validation = validateContextWarRequest(body?.request);
      if (!validation.valid || !validation.sanitized) {
        return jsonResponse({ error: validation.error ?? 'Invalid counterfactual base request.' }, 400);
      }

      const modifiedDocId = typeof body?.modifiedDocId === 'string' ? body.modifiedDocId.trim() : '';
      const modifiedContent = typeof body?.modifiedContent === 'string' ? body.modifiedContent.trim() : '';
      if (!modifiedDocId || !modifiedContent) {
        return jsonResponse(
          { error: 'Both "modifiedDocId" and non-empty "modifiedContent" are required.' },
          400
        );
      }

      const cf = evaluateCounterfactual(validation.sanitized, modifiedDocId, modifiedContent);
      if (cf.error) {
        return jsonResponse({ error: cf.error }, 400);
      }
      return jsonResponse(cf.result, 200);
    }

    if (request.method === 'POST' && pathname === '/api/tests/adversarial/run') {
      return jsonResponse(runAdversarialSuite(), 200);
    }

    if (request.method === 'POST' && pathname === '/api/tests/reliability/run') {
      const body = await parseOptionalJson(request);
      const seed = typeof body?.seed === 'number' ? body.seed : 20260901;
      return jsonResponse(runReliabilityArenaSuite(seed), 200);
    }

    return jsonResponse({ error: 'Route not found.' }, 404);
  },
};
