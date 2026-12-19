import { useState } from 'react';
import { ArrowRight, GitCompare } from 'lucide-react';
import { ContextWarRequest } from '../engine/types.ts';
import { apiUrl } from '../lib/api.ts';

interface CounterfactualResult {
  original: {
    decision: string;
    evidence: string[];
    processingTimeMs: number;
  };
  modified: {
    decision: string;
    evidence: string[];
    processingTimeMs: number;
  };
  changedDocId: string;
  originalContent: string;
  modifiedContent: string;
  reversed: boolean;
  changedRequirements: Array<{
    key: string;
    label: string;
    originalStatus: string;
    modifiedStatus: string;
    originalObserved: string;
    modifiedObserved: string;
    required: string;
  }>;
  evidenceDiff: {
    added: string[];
    removed: string[];
  };
  explanation: string;
}

interface CounterfactualPanelProps {
  baseRequest: ContextWarRequest;
  targetStudent?: string;
}

export function CounterfactualPanel({ baseRequest, targetStudent }: CounterfactualPanelProps) {
  const studentDocs = baseRequest.documents.filter(
    (d) => d.type !== 'policy' && d.authority === 'official'
  );
  const initialDoc = studentDocs[0] ?? baseRequest.documents[0];

  const [selectedDocId, setSelectedDocId] = useState(initialDoc?.id ?? '');
  const currentDoc = baseRequest.documents.find((d) => d.id === selectedDocId) ?? initialDoc;
  const [modifiedContent, setModifiedContent] = useState(currentDoc?.content ?? '');
  const [result, setResult] = useState<CounterfactualResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const studentLabel = targetStudent
    ? targetStudent.replace(/\b\w/g, (ch) => ch.toUpperCase())
    : 'Student';

  const handleSelectDoc = (id: string) => {
    setSelectedDocId(id);
    const found = baseRequest.documents.find((d) => d.id === id);
    if (found) setModifiedContent(found.content);
    setResult(null);
  };

  const applyQuickTweak = (nextContent: string) => {
    setModifiedContent(nextContent);
  };

  const runCounterfactual = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/counterfactual'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          request: baseRequest,
          modifiedDocId: selectedDocId,
          modifiedContent,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || `HTTP ${res.status}`);
      } else {
        setResult(data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Counterfactual request failed');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
            <GitCompare className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            Counterfactual Engine
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Clone this investigation and modify a single verified record to test decision sensitivity without mutating the original case.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runCounterfactual()}
          disabled={running || !selectedDocId}
          className="inline-flex items-center gap-2 rounded-lg bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {running ? 'Simulating...' : 'Simulate Counterfactual'}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 space-y-2">
          <label className="block text-xs text-slate-600 dark:text-slate-400">Select Record to Perturb</label>
          <select
            value={selectedDocId}
            onChange={(e) => handleSelectDoc(e.target.value)}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] px-3 py-2 font-mono text-xs text-slate-900 dark:text-white focus:border-cyan-500 focus:outline-none"
          >
            {baseRequest.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id} ({d.type} · {d.authority})
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={() => applyQuickTweak(`${studentLabel} CGPA is 6.9.`)}
              className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Set CGPA 6.9
            </button>
            <button
              type="button"
              onClick={() => applyQuickTweak(`${studentLabel} has 1 active backlog.`)}
              className="rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-[11px] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Set 1 Backlog
            </button>
          </div>
        </div>

        <div className="lg:col-span-8 space-y-2">
          <label className="block text-xs text-slate-600 dark:text-slate-400">
            Counterfactual Content for <span className="font-mono text-cyan-700 dark:text-cyan-300">{selectedDocId}</span> (Original: &ldquo;{currentDoc?.content}&rdquo;)
          </label>
          <textarea
            value={modifiedContent}
            onChange={(e) => setModifiedContent(e.target.value)}
            rows={3}
            className="w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3 text-xs text-slate-900 dark:text-slate-200 focus:border-cyan-500 focus:outline-none"
          />
        </div>
      </div>

      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

      {result && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-4 space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div>
              <div className="text-slate-500 dark:text-slate-400">Original Verdict</div>
              <div className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white uppercase">
                {result.original.decision}
              </div>
              <div className="mt-0.5 font-mono text-slate-500 dark:text-slate-400">[{result.original.evidence.join(', ')}]</div>
            </div>

            <div>
              <div className="text-slate-500 dark:text-slate-400">Counterfactual Verdict</div>
              <div
                className={`mt-1 font-mono text-base font-semibold uppercase ${
                  result.reversed ? 'text-amber-700 dark:text-amber-300' : 'text-slate-800 dark:text-slate-200'
                }`}
              >
                {result.modified.decision} {result.reversed ? '· REVERSED' : '· UNCHANGED'}
              </div>
              <div className="mt-0.5 font-mono text-cyan-700 dark:text-cyan-300">[{result.modified.evidence.join(', ')}]</div>
            </div>

            <div>
              <div className="text-slate-500 dark:text-slate-400">Evidence Delta</div>
              <div className="mt-1 font-mono text-emerald-700 dark:text-emerald-400">
                Added: {result.evidenceDiff.added.length ? result.evidenceDiff.added.join(', ') : 'None'}
              </div>
              <div className="mt-0.5 font-mono text-rose-700 dark:text-rose-400">
                Removed: {result.evidenceDiff.removed.length ? result.evidenceDiff.removed.join(', ') : 'None'}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
            <strong className="text-slate-900 dark:text-white">Explanation: </strong>
            {result.explanation}
          </div>
        </div>
      )}
    </section>
  );
}
