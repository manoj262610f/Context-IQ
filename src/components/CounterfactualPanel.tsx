import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import type { ContextWarRequest } from '../engine/types.ts';
import { apiUrl } from '../lib/api.ts';
import { verdictLabel, verdictToneClass } from '../lib/terminology.ts';

interface CounterfactualResult {
  original: {
    decision: 'eligible' | 'ineligible' | 'insufficient_info';
    evidence: string[];
    processingTimeMs: number;
  };
  modified: {
    decision: 'eligible' | 'ineligible' | 'insufficient_info';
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

  useEffect(() => {
    const nextStudentDocs = baseRequest.documents.filter(
      (d) => d.type !== 'policy' && d.authority === 'official'
    );
    const nextInitial = nextStudentDocs[0] ?? baseRequest.documents[0];
    setSelectedDocId(nextInitial?.id ?? '');
    setModifiedContent(nextInitial?.content ?? '');
    setResult(null);
    setError(null);
  }, [baseRequest.case_id, baseRequest.documents]);

  const studentLabel = targetStudent
    ? targetStudent.replace(/\b\w/g, (ch) => ch.toUpperCase())
    : 'Student';

  const handleSelectDoc = (id: string) => {
    setSelectedDocId(id);
    const found = baseRequest.documents.find((d) => d.id === id);
    if (found) setModifiedContent(found.content);
    setResult(null);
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
        setError(data.error || 'We could not run this what-if comparison right now. Please try again.');
      } else {
        setResult(data);
      }
    } catch {
      setError('We could not run this what-if comparison right now. Please check your connection and try again.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-line pb-4">
        <div className="space-y-1">
          <h2 className="font-display text-xl font-medium text-ink">
            What-if analysis
          </h2>
          <p className="text-sm text-ink-muted max-w-2xl">
            Test how changing a single document would affect the verdict. Your original investigation record remains completely unchanged.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void runCounterfactual()}
          disabled={running || !selectedDocId}
          className="btn-primary inline-flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
        >
          {running ? 'Checking…' : 'Run what-if check'}
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-4 space-y-2.5">
          <label htmlFor="cf-doc-select" className="block text-xs font-medium text-ink-muted">
            Document to adjust
          </label>
          <select
            id="cf-doc-select"
            value={selectedDocId}
            onChange={(e) => handleSelectDoc(e.target.value)}
            className="w-full rounded-md border border-line bg-surface px-3 py-2 font-mono text-xs text-ink"
          >
            {baseRequest.documents.map((d) => (
              <option key={d.id} value={d.id}>
                {d.id} ({d.type.replace(/_/g, ' ')} · {d.authority})
              </option>
            ))}
          </select>
          <div className="flex flex-wrap gap-3 pt-1 text-xs">
            <button
              type="button"
              onClick={() => setModifiedContent(`${studentLabel} CGPA is 6.9.`)}
              className="text-ink-muted hover:text-accent border-b border-line hover:border-accent pb-0.5 transition-colors"
            >
              Try CGPA 6.9
            </button>
            <button
              type="button"
              onClick={() => setModifiedContent(`${studentLabel} has 1 active backlog.`)}
              className="text-ink-muted hover:text-accent border-b border-line hover:border-accent pb-0.5 transition-colors"
            >
              Try 1 backlog
            </button>
          </div>
        </div>

        <div className="lg:col-span-8 space-y-2">
          <label htmlFor="cf-content" className="block text-xs font-medium text-ink-muted">
            Hypothetical text for <span className="font-mono text-ink">{selectedDocId}</span>
          </label>
          <textarea
            id="cf-content"
            value={modifiedContent}
            onChange={(e) => setModifiedContent(e.target.value)}
            rows={3}
            className="w-full rounded-md border border-line bg-surface p-3 text-sm text-ink leading-relaxed"
          />
          {currentDoc && (
            <p className="text-xs text-ink-muted">
              Original text: “{currentDoc.content}”
            </p>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-[#8c2323] dark:text-[#e07a7a]">
          {error}
        </p>
      )}

      {result && (
        <div className="border-t border-b border-line py-6 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
            <div className="space-y-1">
              <div className="text-xs text-ink-muted">Original verdict</div>
              <div className={`font-display text-xl font-medium ${verdictToneClass(result.original.decision)}`}>
                {verdictLabel(result.original.decision)}
              </div>
              <div className="font-mono text-xs text-ink-muted">
                {result.original.evidence.join(', ')}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs text-ink-muted">Hypothetical verdict</div>
              <div className={`font-display text-xl font-medium ${verdictToneClass(result.modified.decision)}`}>
                {verdictLabel(result.modified.decision)}
                <span className="ml-2 font-sans text-xs font-normal text-ink-muted">
                  · {result.reversed ? 'Outcome changed' : 'Unchanged'}
                </span>
              </div>
              <div className="font-mono text-xs text-accent">
                {result.modified.evidence.join(', ')}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-xs text-ink-muted">Evidence changes</div>
              <div className="font-mono text-xs text-[#1b4332] dark:text-[#6ab592]">
                Added: {result.evidenceDiff.added.length ? result.evidenceDiff.added.join(', ') : 'None'}
              </div>
              <div className="font-mono text-xs text-[#8c2323] dark:text-[#e07a7a]">
                Removed: {result.evidenceDiff.removed.length ? result.evidenceDiff.removed.join(', ') : 'None'}
              </div>
            </div>
          </div>

          <p className="text-sm text-ink leading-relaxed editorial-prose">
            {result.explanation}
          </p>
        </div>
      )}
    </section>
  );
}
