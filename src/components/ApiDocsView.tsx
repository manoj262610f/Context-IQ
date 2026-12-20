import { useState } from 'react';
import { Send } from 'lucide-react';
import { apiUrl } from '../lib/api.ts';

const SAMPLE_REQUEST = JSON.stringify(
  {
    case_id: 'CW-001',
    question: 'Does Asha qualify for the Nexa drive?',
    documents: [
      {
        id: 'D1',
        text: 'Nexa drive policy (final): CGPA of at least 7.0 and zero active backlogs.',
      },
      {
        id: 'D2',
        text: 'Nexa drive policy (draft): CGPA of at least 7.5.',
      },
      {
        id: 'D3',
        text: 'Official transcript, Asha: CGPA 7.2.',
      },
      {
        id: 'D4',
        text: 'Message from a senior: Nexa now needs a CGPA of 8.0.',
      },
      {
        id: 'D5',
        text: 'Exam cell record, Asha: no active backlogs.',
      },
    ],
  },
  null,
  2
);

const SAMPLE_RESPONSE = JSON.stringify(
  {
    case_id: 'CW-001',
    decision: 'eligible',
    evidence: ['D1', 'D3', 'D5'],
  },
  null,
  2
);

export function ApiDocsView() {
  const [payloadText, setPayloadText] = useState(SAMPLE_REQUEST);
  const [liveResponse, setLiveResponse] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<number | null>(null);
  const [sending, setSending] = useState(false);

  const sendLiveRequest = async () => {
    setSending(true);
    setLiveResponse(null);
    setLiveStatus(null);
    try {
      const res = await fetch(apiUrl('/api/context-war'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: payloadText,
      });
      setLiveStatus(res.status);
      const rawText = await res.text();
      if (!rawText) {
        setLiveResponse(`(empty response body · HTTP ${res.status})`);
      } else {
        try {
          const data = JSON.parse(rawText);
          setLiveResponse(JSON.stringify(data, null, 2));
        } catch {
          setLiveResponse(rawText.slice(0, 2000));
        }
      }
    } catch (err) {
      setLiveResponse(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-10 max-w-5xl">
      <header className="border-b border-line pb-6 space-y-1.5">
        <p className="font-mono text-xs text-accent">REST API Specification</p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
          POST /api/context-war
        </h1>
        <p className="text-sm text-ink-muted max-w-2xl leading-relaxed">
          Deterministic placement eligibility endpoint returning strictly the verdict and minimal sufficient evidence set (at most 5 distinct document IDs). Runs independently of external model availability.
        </p>
      </header>

      {/* Request & Response Examples */}
      <section className="grid grid-cols-1 gap-8 border-b border-line pb-10 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="font-display text-xl font-medium text-ink">Sample request (JSON)</h2>
          <pre className="rounded-md border border-line bg-surface-subtle p-4 font-mono text-xs text-ink overflow-x-auto leading-relaxed">
            {SAMPLE_REQUEST}
          </pre>
        </div>

        <div className="space-y-3">
          <h2 className="font-display text-xl font-medium text-ink">Required response (HTTP 200)</h2>
          <pre className="rounded-md border border-line bg-surface-subtle p-4 font-mono text-xs text-[#1b4332] dark:text-[#6ab592] overflow-x-auto leading-relaxed">
            {SAMPLE_RESPONSE}
          </pre>
          <div className="text-xs text-ink-muted space-y-1.5 pt-2 leading-relaxed">
            <div>
              Allowed <code className="font-mono text-accent">decision</code> values:{' '}
              <code className="font-mono text-ink">eligible</code> ·{' '}
              <code className="font-mono text-ink">ineligible</code> ·{' '}
              <code className="font-mono text-ink">insufficient_info</code>
            </div>
            <div>
              Successful responses contain exclusively <code className="font-mono text-accent">case_id</code>, <code className="font-mono text-accent">decision</code>, and <code className="font-mono text-accent">evidence</code>.
            </div>
            <div>
              Optional request field: <code className="font-mono text-accent">as_of_date</code> (strict ISO <code className="font-mono text-ink">YYYY-MM-DD</code>) for boundary-date evaluation.
            </div>
          </div>
        </div>
      </section>

      {/* Validation Rules & Errors */}
      <section className="grid grid-cols-1 gap-8 border-b border-line pb-10 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="font-display text-xl font-medium text-ink">Validation rules &amp; endpoints</h2>
          <ul className="space-y-2 text-xs text-ink leading-relaxed list-disc pl-4">
            <li>Requires valid non-empty string <code className="font-mono text-accent">case_id</code> (max 100 chars).</li>
            <li>Requires non-empty string <code className="font-mono text-accent">question</code> (max 2,000 chars).</li>
            <li>Accepts between 1 and 30 documents in <code className="font-mono text-accent">documents</code>.</li>
            <li>Every document must have a unique non-empty <code className="font-mono text-accent">id</code> and non-empty <code className="font-mono text-accent">content</code> (or <code className="font-mono text-accent">text</code> alias; <code className="font-mono text-accent">type</code> and <code className="font-mono text-accent">authority</code> are inferred if omitted).</li>
            <li>Duplicate document IDs, impossible ISO dates, and unknown evidence IDs are rejected.</li>
            <li>OCR ingestion: <code className="font-mono text-accent">POST /api/ocr/extract</code> (scanned PDFs &amp; PNG/JPEG/WEBP, max 4 MB, magic-byte checked).</li>
            <li>Evaluation routes: <code className="font-mono text-accent">POST /api/tests/integrity/run</code> &amp; <code className="font-mono text-accent">POST /api/tests/independent/run</code> (220 unseen cases / 22 categories).</li>
            <li>Protected admin routes (verified Bearer token + admin role): <code className="font-mono text-accent">DELETE /api/investigations</code>, <code className="font-mono text-accent">GET /api/admin/status</code>, <code className="font-mono text-accent">GET /api/admin/audit-logs</code>.</li>
            <li>Access gate env flag: <code className="font-mono text-accent">REQUIRE_AUTH_FOR_EVALUATE</code> (defaults to <code className="font-mono text-ink">false</code>).</li>
          </ul>
        </div>

        <div className="space-y-3">
          <h2 className="font-display text-xl font-medium text-ink">Error responses (400 / 401 / 403 / 413 / 429)</h2>
          <pre className="rounded-md border border-line bg-surface-subtle p-4 font-mono text-xs text-[#8c2323] dark:text-[#e07a7a] overflow-x-auto leading-relaxed">
{`// 400 Bad Request — Duplicate ID
{ "error": "Duplicate document ID detected: \\"D1\\". All document IDs must be unique." }

// 400 Bad Request — Invalid Calendar Date
{ "error": "Invalid calendar date for \\"as_of_date\\": \\"2026-02-30\\"." }

// 401 Unauthorized — Protected Admin Route
{ "error": "Authentication required for administrative history reset." }

// 403 Forbidden — Non-Admin Token
{ "error": "Administrator privileges required." }

// 429 Too Many Requests — Sliding-window rate limit
{ "error": "Rate limit exceeded. Please retry shortly." }`}
          </pre>
        </div>
      </section>

      {/* Live API Console */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-2xl font-medium text-ink">Live API explorer</h2>
            <p className="text-xs text-ink-muted">
              Send a live HTTP POST request to <span className="font-mono">/api/context-war</span>.
            </p>
          </div>
          <button
            type="button"
            onClick={sendLiveRequest}
            disabled={sending}
            className="btn-primary whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? 'Sending…' : 'Send POST /api/context-war'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <textarea
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            rows={12}
            className="w-full rounded-md border border-line bg-surface p-3.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
          <div className="rounded-md border border-line bg-surface-subtle p-4 font-mono text-xs">
            <div className="flex items-center justify-between text-ink-muted mb-2">
              <span>Response body</span>
              {liveStatus !== null && (
                <span className={liveStatus === 200 ? 'text-[#1b4332] dark:text-[#6ab592]' : 'text-[#8c2323] dark:text-[#e07a7a]'}>
                  HTTP {liveStatus}
                </span>
              )}
            </div>
            <pre className="text-ink whitespace-pre-wrap leading-relaxed">
              {liveResponse ?? 'Click "Send POST /api/context-war" to test the live backend endpoint.'}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
