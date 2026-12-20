import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  FileText,
  GitBranch,
  Info,
  Scale,
  ShieldAlert,
} from 'lucide-react';
import type { DemoCaseDetailResponse } from '../data/demoLibrary/types.ts';
import {
  documentTypeLabel,
  excludedCategoryLabel,
  verdictLabel,
  verdictToneClass,
} from '../lib/terminology.ts';
import { CounterfactualPanel } from './CounterfactualPanel.tsx';
import { DecisionBriefView } from './DecisionBriefView.tsx';
import { EvidenceDnaGraph } from './EvidenceDnaGraph.tsx';
import { PolicyTimeline } from './PolicyTimeline.tsx';

type ExplorerTab =
  | 'brief'
  | 'documents'
  | 'timeline'
  | 'graph'
  | 'evidence'
  | 'whatif'
  | 'reliability'
  | 'report'
  | 'api';

const TABS: Array<{ id: ExplorerTab; label: string }> = [
  { id: 'brief', label: 'Problem Brief' },
  { id: 'documents', label: 'Documents' },
  { id: 'timeline', label: 'Authority Timeline' },
  { id: 'graph', label: 'Evidence DNA' },
  { id: 'evidence', label: 'Essential Evidence' },
  { id: 'whatif', label: 'What-if Analysis' },
  { id: 'reliability', label: 'Conflict & Reliability' },
  { id: 'report', label: 'Decision Brief' },
  { id: 'api', label: 'API Output' },
];

interface DemoCaseExplorerProps {
  data: DemoCaseDetailResponse;
  onBack: () => void;
}

export function DemoCaseExplorer({ data, onBack }: DemoCaseExplorerProps) {
  const { caseRecord, details, apiOutput } = data;
  const [tab, setTab] = useState<ExplorerTab>('brief');
  const [copiedJson, setCopiedJson] = useState(false);

  const selectedIdSet = useMemo(() => new Set(details.evidence), [details.evidence]);
  const analysisById = useMemo(
    () => new Map(details.documentAnalyses.map((d) => [d.id, d])),
    [details.documentAnalyses]
  );

  const injectionDocs = useMemo(
    () => details.documentAnalyses.filter((d) => d.injectionDetected),
    [details.documentAnalyses]
  );
  const draftDocs = useMemo(
    () => details.documentAnalyses.filter((d) => d.effectiveStatus === 'draft'),
    [details.documentAnalyses]
  );
  const unofficialDocs = useMemo(
    () => details.documentAnalyses.filter((d) => d.authorityTier === 'unofficial'),
    [details.documentAnalyses]
  );
  const supersededDocs = useMemo(
    () => details.documentAnalyses.filter((d) => d.effectiveStatus === 'superseded'),
    [details.documentAnalyses]
  );

  const verdictMatch = details.decision === caseRecord.expectedDecision;
  const apiJsonString = useMemo(() => JSON.stringify(apiOutput, null, 2), [apiOutput]);

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(apiJsonString);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  };

  return (
    <div className="space-y-8">
      {/* Masthead */}
      <header className="space-y-5 border-b border-line pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted hover:text-ink transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Demo Library
          </button>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
            <span className="font-medium text-[#8a5a12] dark:text-[#e0ae5e]">
              Simulated Demonstration Case
            </span>
            <span className="tabular-nums font-mono">v{caseRecord.datasetVersion}</span>
            <span className="tabular-nums">As of {caseRecord.asOfDate}</span>
            <span>Read-only · Isolated from History</span>
          </div>
        </div>

        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-medium text-accent">{caseRecord.caseId}</span>
              <span aria-hidden="true">·</span>
              <span>{caseRecord.category}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{caseRecord.complexity} complexity</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{caseRecord.documentCount} documents</span>
            </div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
              {caseRecord.title}
            </h1>
            <p className="text-sm text-ink-muted editorial-prose">{caseRecord.question}</p>
          </div>

          <div className="shrink-0 space-y-1 lg:text-right">
            <div className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">
              Verified verdict
            </div>
            <div className={`font-display text-2xl font-semibold ${verdictToneClass(details.decision)}`}>
              {verdictLabel(details.decision)}
            </div>
            <div className="text-[11px] text-ink-muted tabular-nums">
              {details.evidence.length} minimal cited doc{details.evidence.length === 1 ? '' : 's'}
              {verdictMatch ? ' · Matches expected' : ' · Differs from expected'}
            </div>
          </div>
        </div>
      </header>

      {/* Underline Tab Bar */}
      <div
        role="tablist"
        aria-label="Investigation sections"
        className="flex items-center gap-1 overflow-x-auto border-b border-line"
      >
        {TABS.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 text-xs whitespace-nowrap transition-colors border-b-2 -mb-px ${
                active
                  ? 'border-accent font-medium text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === 'brief' && (
        <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
          <div className="lg:col-span-8 space-y-8">
            <section className="space-y-2.5 border-b border-line pb-6">
              <h2 className="font-display text-xl font-medium text-ink">
                Case summary &amp; context
              </h2>
              <p className="text-sm text-ink leading-relaxed editorial-prose">
                {caseRecord.summary}
              </p>
              <p className="text-xs text-ink-muted leading-relaxed editorial-prose">
                {caseRecord.context}
              </p>
            </section>

            <section className="space-y-4">
              <h2 className="font-display text-xl font-medium text-ink">
                Expected verdict &amp; rationale
              </h2>
              <p className="text-sm text-ink leading-relaxed editorial-prose">
                {caseRecord.expectedExplanation}
              </p>
              <div className="grid grid-cols-1 gap-4 border-t border-line pt-4 sm:grid-cols-3 text-xs">
                <div>
                  <div className="text-ink-muted">Expected outcome</div>
                  <div className={`font-medium mt-0.5 ${verdictToneClass(caseRecord.expectedDecision)}`}>
                    {verdictLabel(caseRecord.expectedDecision)}
                  </div>
                </div>
                <div>
                  <div className="text-ink-muted">Verified outcome</div>
                  <div className={`font-medium mt-0.5 ${verdictToneClass(details.decision)}`}>
                    {verdictLabel(details.decision)}
                  </div>
                </div>
                <div>
                  <div className="text-ink-muted">Scenario group</div>
                  <div className="font-medium text-ink mt-0.5 capitalize">
                    {caseRecord.outcomeGroup.replace(/_/g, ' ')}
                  </div>
                </div>
              </div>
            </section>

            {caseRecord.modelingNote && (
              <section className="rounded-md bg-surface-subtle px-4 py-3.5 flex gap-3 text-xs">
                <Info className="h-4 w-4 text-accent shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-medium text-ink">Structured criteria mapping note</div>
                  <p className="text-ink-muted leading-relaxed">{caseRecord.modelingNote}</p>
                </div>
              </section>
            )}
          </div>

          <aside className="lg:col-span-4 space-y-8 text-xs">
            <section className="space-y-3 border-b border-line pb-6">
              <h2 className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
                Case scope
              </h2>
              <dl className="space-y-2.5">
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Subject</dt>
                  <dd className="font-medium text-ink text-right">{caseRecord.subjectName}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Program / Scope</dt>
                  <dd className="font-mono text-accent text-right">{caseRecord.targetScope}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Review date</dt>
                  <dd className="font-mono tabular-nums text-ink">{caseRecord.asOfDate}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Governing policy</dt>
                  <dd className="font-mono text-ink text-right">
                    {details.controllingPolicyIds.length > 0
                      ? details.controllingPolicyIds.join(', ')
                      : 'None active'}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Cited evidence</dt>
                  <dd className="font-mono text-ink text-right">{details.evidence.join(', ')}</dd>
                </div>
              </dl>
            </section>

            <section className="space-y-2.5">
              <h2 className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
                Assumptions
              </h2>
              <ul className="space-y-1.5 text-ink-muted list-disc pl-4 leading-relaxed">
                {caseRecord.assumptions.map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            </section>
          </aside>
        </div>
      )}

      {tab === 'documents' && (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
            <span>
              Showing all <strong className="text-ink tabular-nums">{caseRecord.documents.length}</strong> simulated source documents in {caseRecord.caseId}.
            </span>
            <span className="tabular-nums">
              {details.evidence.length} selected as essential supporting evidence
            </span>
          </div>

          <div className="divide-y divide-line border-t border-b border-line">
            {caseRecord.documents.map((doc) => {
              const analysis = analysisById.get(doc.id);
              const isSelected = selectedIdSet.has(doc.id);
              const supList = Array.isArray(doc.supersedes) ? doc.supersedes : doc.supersedes ? [doc.supersedes] : [];
              const corList = Array.isArray(doc.corrects) ? doc.corrects : doc.corrects ? [doc.corrects] : [];
              return (
                <article key={doc.id} className="py-5 space-y-2.5">
                  <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-medium text-accent">{doc.id}</span>
                        <span className="font-medium text-ink">{doc.title}</span>
                        {isSelected && (
                          <span className="text-[11px] font-medium text-[#1b4332] dark:text-[#6ab592]">
                            · Cited evidence
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-ink-muted">
                        <span>{documentTypeLabel(doc.type)}</span>
                        <span>Authority: {doc.authority}</span>
                        <span>Status: {doc.status ?? 'unknown'}</span>
                        <span>Issuer: {doc.issuingAuthority}</span>
                        <span className="font-mono tabular-nums">Issued: {doc.issueDate}</span>
                        {doc.effectiveDate && (
                          <span className="font-mono tabular-nums">Effective: {doc.effectiveDate}</span>
                        )}
                        {doc.validUntil && (
                          <span className="font-mono tabular-nums">Valid until: {doc.validUntil}</span>
                        )}
                        <span>Scope: {doc.applicableScope}</span>
                      </div>
                    </div>
                    {analysis && (
                      <span className="text-[11px] font-medium text-ink-muted shrink-0 capitalize">
                        {analysis.effectiveStatus.replace(/_/g, ' ')}
                      </span>
                    )}
                  </div>

                  <p className="text-xs text-ink bg-surface-subtle rounded-md px-3.5 py-2.5 leading-relaxed">
                    {doc.content}
                  </p>

                  {(supList.length > 0 || corList.length > 0 || (analysis && analysis.supersededBy.length > 0)) && (
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-muted">
                      {supList.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="h-3 w-3" />
                          Supersedes: <strong className="font-mono text-ink">{supList.join(', ')}</strong>
                        </span>
                      )}
                      {corList.length > 0 && (
                        <span className="inline-flex items-center gap-1">
                          <FileText className="h-3 w-3" />
                          Corrects: <strong className="font-mono text-ink">{corList.join(', ')}</strong>
                        </span>
                      )}
                      {analysis && analysis.supersededBy.length > 0 && (
                        <span>
                          Superseded by: <strong className="font-mono text-ink">{analysis.supersededBy.join(', ')}</strong>
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {tab === 'timeline' && <PolicyTimeline details={details} />}

      {tab === 'graph' && <EvidenceDnaGraph details={details} />}

      {tab === 'evidence' && (
        <div className="space-y-8">
          <section className="space-y-4">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-accent" />
              <h2 className="font-display text-2xl font-medium text-ink">
                Minimal supporting evidence{' '}
                <span className="font-mono text-sm text-ink-muted font-normal tabular-nums">
                  ({details.evidence.length})
                </span>
              </h2>
            </div>

            <div className="divide-y divide-line border-t border-b border-line">
              {details.evidenceJustifications.map((j) => {
                const passages = details.citedPassages.filter((p) => p.docId === j.docId);
                return (
                  <div key={j.docId} className="py-4 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-medium text-accent">{j.docId}</span>
                      <span className="text-ink-muted">{j.role}</span>
                    </div>
                    <p className="text-xs text-ink">{j.necessity}</p>
                    {passages.length > 0 && (
                      <div className="space-y-2 pt-1 pl-3">
                        {passages.map((p, idx) => (
                          <div key={`${p.docId}-${idx}`} className="text-xs space-y-0.5">
                            <blockquote className="font-display text-sm italic text-ink">
                              &ldquo;{p.quote}&rdquo;
                            </blockquote>
                            <div className="text-[11px] text-ink-muted tabular-nums font-mono">
                              chars {p.charStart}–{p.charEnd} · line {p.lineNumber}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>

          <section className="space-y-2.5">
            <h2 className="font-display text-lg font-medium text-ink">Verification checks</h2>
            <ul className="space-y-1.5 text-xs text-ink-muted list-disc pl-4 leading-relaxed">
              {details.proofValidation.checks.map((chk) => (
                <li key={chk}>{chk}</li>
              ))}
            </ul>
          </section>
        </div>
      )}

      {tab === 'whatif' && (
        <CounterfactualPanel
          baseRequest={caseRecord.request}
          targetStudent={details.targetStudent}
        />
      )}

      {tab === 'reliability' && (
        <div className="space-y-8">
          <dl className="grid grid-cols-2 gap-6 border-b border-line pb-6 lg:grid-cols-4">
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Superseded</dt>
              <dd className="mt-1 font-display text-3xl font-semibold tabular-nums text-ink">
                {supersededDocs.length}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Drafts excluded</dt>
              <dd className="mt-1 font-display text-3xl font-semibold tabular-nums text-ink">
                {draftDocs.length}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Unofficial ignored</dt>
              <dd className="mt-1 font-display text-3xl font-semibold tabular-nums text-ink">
                {unofficialDocs.length}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Injections isolated</dt>
              <dd className="mt-1 font-display text-3xl font-semibold tabular-nums text-ink">
                {injectionDocs.length}
              </dd>
            </div>
          </dl>

          {details.unresolvedConflicts.length > 0 && (
            <section className="rounded-md bg-surface-subtle px-5 py-4 space-y-3">
              <div className="flex items-center gap-2 text-[#8a5a12] dark:text-[#e0ae5e]">
                <ShieldAlert className="h-4 w-4" />
                <h2 className="font-display text-lg font-medium">
                  Unresolved conflicts ({details.unresolvedConflicts.length})
                </h2>
              </div>
              <div className="space-y-2 text-xs text-ink">
                {details.unresolvedConflicts.map((c, idx) => (
                  <div key={`${c.subject}-${idx}`} className="space-y-0.5">
                    <div className="font-medium">
                      {c.subject} (<span className="font-mono text-accent">{c.docIds.join(' vs ')}</span>)
                    </div>
                    <p className="text-ink-muted">{c.description}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="font-display text-xl font-medium text-ink">
              Excluded records &amp; reasons{' '}
              <span className="font-mono text-xs text-ink-muted font-normal tabular-nums">
                ({details.excludedDocuments.length})
              </span>
            </h2>
            <div className="divide-y divide-line border-t border-b border-line text-xs">
              {details.excludedDocuments.map((ex) => (
                <div key={ex.docId} className="py-3 flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <span className="font-mono font-medium text-accent mr-2">{ex.docId}</span>
                    <span className="text-ink">{ex.reason}</span>
                  </div>
                  <span className="text-[11px] text-ink-muted shrink-0">
                    {excludedCategoryLabel(ex.category)}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {tab === 'report' && <DecisionBriefView details={details} embedded />}

      {tab === 'api' && (
        <section className="space-y-4 max-w-3xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-2xl font-medium text-ink">Evaluation API Output</h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Exact deterministic JSON contract produced for <span className="font-mono">{caseRecord.caseId}</span>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyJson()}
              className="btn-secondary"
            >
              {copiedJson ? (
                <Check className="h-3.5 w-3.5 text-[#1b4332] dark:text-[#6ab592]" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
              {copiedJson ? 'Copied' : 'Copy JSON'}
            </button>
          </div>
          <pre className="overflow-x-auto rounded-md border border-line bg-surface-subtle text-ink text-xs p-5 font-mono leading-relaxed">
            {apiJsonString}
          </pre>
        </section>
      )}
    </div>
  );
}
