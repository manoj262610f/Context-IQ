import { useState } from 'react';
import { Send } from 'lucide-react';
import { apiUrl } from '../lib/api.ts';

const SAMPLE_REQUEST = JSON.stringify(
  {
    case_id: 'CW-001',
    question: 'Does the student qualify for the Nexa placement drive?',
    documents: [
      {
        id: 'D1',
        type: 'policy',
        authority: 'official',
        status: 'final',
        content: 'Minimum CGPA 7.0 and zero active backlogs.',
      },
      {
        id: 'D2',
        type: 'policy',
        authority: 'official',
        status: 'draft',
        content: 'Minimum CGPA 7.5.',
      },
      {
        id: 'D3',
        type: 'student_record',
        authority: 'official',
        content: 'Asha CGPA is 7.2.',
      },
      {
        id: 'D5',
        type: 'student_record',
        authority: 'official',
        content: 'Asha has zero active backlogs.',
      },
    ],
  },
  null,
  2
);

const SAMPLE_RESPONSE = JSON.stringify(
  {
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
      const data = await res.json();
      setLiveResponse(JSON.stringify(data, null, 2));
    } catch (err) {
      setLiveResponse(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-6">
        <div className="font-mono text-xs text-cyan-400">REST API Specification</div>
        <h1 className="font-display text-lg font-semibold text-white mt-1">POST /api/context-war</h1>
        <p className="text-xs text-slate-400 mt-1 max-w-2xl">
          Deterministic placement eligibility endpoint returning strictly the verdict and minimal sufficient evidence set (at most 5 distinct document IDs). Runs independently of Gemini availability.
        </p>
      </section>

      {/* Request & Response Examples */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">Sample Request (JSON)</h2>
          <pre className="rounded-lg border border-slate-800 bg-[#060B16] p-4 font-mono text-xs text-slate-200 overflow-x-auto">
            {SAMPLE_REQUEST}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">Required Response (HTTP 200)</h2>
          <pre className="rounded-lg border border-slate-800 bg-[#060B16] p-4 font-mono text-xs text-emerald-300 overflow-x-auto">
            {SAMPLE_RESPONSE}
          </pre>
          <div className="text-xs text-slate-400 space-y-1 pt-2">
            <div>
              Allowed <code className="text-cyan-300">decision</code> values:{' '}
              <code className="text-slate-200">eligible</code> ·{' '}
              <code className="text-slate-200">ineligible</code> ·{' '}
              <code className="text-slate-200">insufficient_info</code>
            </div>
            <div>Successful responses contain exclusively the <code className="text-cyan-300">decision</code> and <code className="text-cyan-300">evidence</code> fields.</div>
          </div>
        </div>
      </section>

      {/* Validation Rules & Error Responses */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">Strict Validation Rules</h2>
          <ul className="space-y-2 text-xs text-slate-300">
            <li>Requires valid non-empty string <code className="text-cyan-300">case_id</code> (max 100 chars).</li>
            <li>Requires non-empty string <code className="text-cyan-300">question</code> (max 2,000 chars).</li>
            <li>Accepts between 1 and 30 documents in <code className="text-cyan-300">documents</code>.</li>
            <li>Every document must have a unique non-empty <code className="text-cyan-300">id</code> and non-empty <code className="text-cyan-300">content</code>.</li>
            <li>Duplicate document IDs and unknown evidence IDs are strictly rejected.</li>
            <li>Output evidence array is strictly bounded between 1 and 5 unique document IDs.</li>
          </ul>
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">Error Responses (HTTP 400 / 413)</h2>
          <pre className="rounded-lg border border-slate-800 bg-[#060B16] p-4 font-mono text-xs text-rose-300 overflow-x-auto">
{`// 400 Bad Request — Duplicate ID
{ "error": "Duplicate document ID detected: \\"D1\\". All document IDs must be unique." }

// 400 Bad Request — Empty Documents
{ "error": "Document collection cannot be empty; at least 1 document is required." }

// 400 Bad Request — Exceeds 30 Documents
{ "error": "Document collection exceeds maximum limit of 30 documents." }

// 400 Bad Request — Malformed JSON
{ "error": "Malformed JSON payload." }`}
          </pre>
        </div>
      </section>

      {/* Live API Console */}
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Live API Explorer</h2>
            <p className="text-xs text-slate-400 mt-0.5">Send a real HTTP POST request to /api/context-war.</p>
          </div>
          <button
            type="button"
            onClick={sendLiveRequest}
            disabled={sending}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50"
          >
            <Send className="h-3.5 w-3.5" />
            {sending ? 'Sending...' : 'Send POST /api/context-war'}
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <textarea
            value={payloadText}
            onChange={(e) => setPayloadText(e.target.value)}
            rows={12}
            className="w-full rounded-lg border border-slate-800 bg-[#060B16] p-3 font-mono text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          />
          <div className="rounded-lg border border-slate-800 bg-[#060B16] p-4 font-mono text-xs">
            <div className="flex items-center justify-between text-slate-400 mb-2">
              <span>Response Body</span>
              {liveStatus !== null && (
                <span className={liveStatus === 200 ? 'text-emerald-400' : 'text-rose-400'}>
                  HTTP {liveStatus}
                </span>
              )}
            </div>
            <pre className="text-slate-200 whitespace-pre-wrap">
              {liveResponse ?? 'Click "Send POST /api/context-war" to test the live backend endpoint.'}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
