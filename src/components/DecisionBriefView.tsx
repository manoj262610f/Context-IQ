import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileText,
  HelpCircle,
  Printer,
  XCircle,
} from 'lucide-react';
import type { InvestigationDetails } from '../engine/types.ts';
import {
  buildDecisionBriefMarkdown,
  exportDecisionBriefMarkdown,
  exportDecisionReportJson,
  type ExportResult,
} from '../lib/reportExport.ts';
import {
  documentTypeLabel,
  excludedCategoryLabel,
  requirementStatusLabel,
  verdictLabel,
  verdictToneClass,
} from '../lib/terminology.ts';
import type { PageId } from './Sidebar.tsx';

interface DecisionBriefViewProps {
  details: InvestigationDetails | null;
  onNavigate?: (page: PageId) => void;
  embedded?: boolean;
}

export function DecisionBriefView({
  details,
  onNavigate,
  embedded = false,
}: DecisionBriefViewProps) {
  const [expandedEvidenceIds, setExpandedEvidenceIds] = useState<Set<string>>(() => new Set());
  const [exportStatus, setExportStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [previewMode, setPreviewMode] = useState<'none' | 'json' | 'markdown'>('none');

  const handleExport = (result: ExportResult, label: string) => {
    if (result.ok) {
      setExportStatus({
        tone: 'ok',
        text: `${label} downloaded${result.filename ? ` (${result.filename})` : ''}.`,
      });
    } else {
      setExportStatus({
        tone: 'error',
        text: result.error || `Could not export ${label}.`,
      });
    }
  };

  const toggleEvidence = (docId: string) => {
    setExpandedEvidenceIds((prev) => {
      const next = new Set(prev);
      if (next.has(docId)) {
        next.delete(docId);
      } else {
        next.add(docId);
      }
      return next;
    });
  };

  const derived = useMemo(() => {
    if (!details) return null;

    const docById = new Map(details.documentAnalyses.map((d) => [d.id, d]));
    const registryById = new Map((details.documentRegistry ?? []).map((r) => [r.id, r]));
    const passagesByDoc = new Map<string, typeof details.citedPassages>();
    for (const p of details.citedPassages ?? []) {
      const list = passagesByDoc.get(p.docId) ?? [];
      list.push(p);
      passagesByDoc.set(p.docId, list);
    }

    const governingIds =
      details.controllingPolicyIds && details.controllingPolicyIds.length > 0
        ? details.controllingPolicyIds
        : details.documentAnalyses
            .filter((d) => d.isControllingPolicy)
            .map((d) => d.id);

    const governingDocs = governingIds
      .map((id) => docById.get(id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));

    const supersededRecords =
      details.supersededRecords ??
      details.excludedDocuments
        .filter((e) => {
          const analysis = docById.get(e.docId);
          return (
            e.category === 'superseded' ||
            e.isSuperseded === true ||
            (e.supersededBy?.length ?? 0) > 0 ||
            analysis?.effectiveStatus === 'superseded' ||
            (analysis?.supersededBy.length ?? 0) > 0
          );
        })
        .map((e) => {
          const analysis = docById.get(e.docId);
          return {
            docId: e.docId,
            status: (analysis?.effectiveStatus === 'draft' || e.category === 'draft'
              ? 'draft'
              : 'superseded') as 'draft' | 'superseded',
            supersededBy: e.supersededBy ?? analysis?.supersededBy ?? [],
            reason: e.reason,
          };
        });

    const supersededSet = new Set(supersededRecords.map((s) => s.docId));
    const otherExcluded = details.excludedDocuments.filter((e) => !supersededSet.has(e.docId));

    const effectiveDateRows = details.documentAnalyses
      .filter(
        (d) =>
          (d.date || d.effectiveFrom || d.validUntil) &&
          (details.evidence.includes(d.id) ||
            governingIds.includes(d.id) ||
            supersededSet.has(d.id) ||
            d.roleInDecision === 'conflict_participant')
      )
      .sort((a, b) => {
        const da = Date.parse(a.date ?? a.effectiveFrom ?? '');
        const db = Date.parse(b.date ?? b.effectiveFrom ?? '');
        if (!Number.isNaN(da) && !Number.isNaN(db)) return da - db;
        if (!Number.isNaN(da)) return -1;
        if (!Number.isNaN(db)) return 1;
        return a.id.localeCompare(b.id);
      });

    const assumptions: string[] = [
      `This review evaluates the submitted records as of ${details.asOfDate}.`,
      'Official final policies, official corrections, and approved exceptions take priority over drafts, replaced records, and informal messages.',
      'Only facts directly stated in the submitted records are used. Unrelated documents are excluded from the verdict.',
    ];
    if (details.targetDrive) {
      assumptions.push(`Scope is limited to the ${details.targetDrive} placement drive.`);
    }
    if (details.targetStudent) {
      assumptions.push(`Eligibility is evaluated specifically for ${details.targetStudent}.`);
    }

    const unresolvedItems: string[] = [
      ...details.missingInformation,
      ...details.unresolvedConflicts.map(
        (c) => `${c.subject}: ${c.description} (${c.docIds.join(', ')})`
      ),
      ...(details.decisionReport?.uncertaintyNotes ?? []).filter(
        (note) =>
          !details.missingInformation.includes(note) &&
          !details.unresolvedConflicts.some((c) => note.includes(c.subject))
      ),
    ];

    const isolatedInjections = details.documentAnalyses
      .filter((d) => d.injectionDetected)
      .map((d) => d.id);
    if (isolatedInjections.length > 0) {
      unresolvedItems.push(
        `Suspicious instruction text inside ${isolatedInjections.join(', ')} was ignored so it could not influence this decision.`
      );
    }

    return {
      docById,
      registryById,
      passagesByDoc,
      governingDocs,
      supersededRecords,
      otherExcluded,
      effectiveDateRows,
      assumptions,
      unresolvedItems: Array.from(new Set(unresolvedItems)),
    };
  }, [details]);

  if (!details || !derived) {
    return (
      <div className="max-w-xl py-16 space-y-4">
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
          Decision report
        </p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
          No Decision Brief loaded
        </h1>
        <p className="text-sm text-ink-muted leading-relaxed">
          Run an investigation or open a saved case from History to review its structured Decision Brief and downloadable exports.
        </p>
        {onNavigate && (
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('investigate')}
              className="btn-primary"
            >
              Start new investigation
            </button>
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="btn-secondary"
            >
              Browse history
            </button>
          </div>
        )}
      </div>
    );
  }

  const VerdictIcon =
    details.decision === 'eligible'
      ? CheckCircle2
      : details.decision === 'ineligible'
      ? XCircle
      : HelpCircle;

  const plainExplanation =
    details.decisionReport?.executiveSummary ||
    `Based on the submitted records evaluated as of ${details.asOfDate}, the outcome is ${verdictLabel(details.decision)}.`;

  return (
    <article className={embedded ? 'space-y-8' : 'space-y-10 max-w-4xl'}>
      {/* Brief Masthead */}
      <header className="border-b border-line pb-8 space-y-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-medium text-accent">{details.caseId}</span>
              <span aria-hidden="true">·</span>
              <span>Decision Brief</span>
              <span aria-hidden="true">·</span>
              <span>As of {details.asOfDate}</span>
            </div>
            <h1 className="font-display text-3xl font-semibold tracking-tight text-ink leading-tight">
              {details.question}
            </h1>
          </div>

          <div className="shrink-0 space-y-1 lg:text-right">
            <div className="text-[11px] font-medium uppercase tracking-[0.1em] text-ink-muted">
              Final verdict
            </div>
            <div className={`flex items-center lg:justify-end gap-2 font-display text-2xl font-semibold ${verdictToneClass(details.decision)}`}>
              <VerdictIcon className="h-5 w-5 shrink-0" />
              <span>{verdictLabel(details.decision)}</span>
            </div>
          </div>
        </div>

        <div className="space-y-1.5 max-w-3xl">
          <h2 className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
            Plain-language explanation
          </h2>
          <p className="text-sm text-ink leading-relaxed editorial-prose">
            {plainExplanation}
          </p>
        </div>

        <div className="no-print space-y-3 pt-4 border-t border-line">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-ink-muted">
              Inspect or export this brief for review and recordkeeping.
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {!embedded && onNavigate && (
                <>
                  <button
                    type="button"
                    onClick={() => onNavigate('investigate')}
                    className="btn-secondary whitespace-nowrap"
                  >
                    Return to Investigation
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('evidence')}
                    className="btn-secondary whitespace-nowrap"
                  >
                    Open Evidence Analysis
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => setPreviewMode((m) => (m === 'json' ? 'none' : 'json'))}
                className="btn-secondary whitespace-nowrap"
              >
                {previewMode === 'json' ? 'Hide JSON' : 'Open JSON'}
              </button>
              <button
                type="button"
                onClick={() => handleExport(exportDecisionReportJson(details), 'JSON report')}
                className="btn-secondary whitespace-nowrap"
                title="Download JSON file"
              >
                <Download className="h-3.5 w-3.5" />
                JSON
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode((m) => (m === 'markdown' ? 'none' : 'markdown'))}
                className="btn-secondary whitespace-nowrap"
              >
                {previewMode === 'markdown' ? 'Hide Markdown' : 'Open Markdown'}
              </button>
              <button
                type="button"
                onClick={() => handleExport(exportDecisionBriefMarkdown(details), 'Markdown brief')}
                className="btn-secondary whitespace-nowrap"
                title="Download Markdown file"
              >
                <FileText className="h-3.5 w-3.5" />
                Markdown
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportStatus(null);
                  window.print();
                }}
                className="btn-primary whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                Print / Save PDF
              </button>
            </div>
          </div>

          {exportStatus && (
            <p
              role={exportStatus.tone === 'error' ? 'alert' : 'status'}
              className={`text-xs ${
                exportStatus.tone === 'ok'
                  ? 'text-[#1b4332] dark:text-[#6ab592]'
                  : 'text-[#8c2323] dark:text-[#e07a7a]'
              }`}
            >
              {exportStatus.text}
            </p>
          )}

          {previewMode !== 'none' && (
            <div className="rounded-md border border-line bg-surface-subtle p-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-ink">
                  {previewMode === 'json'
                    ? 'Structured JSON report preview'
                    : 'Decision Brief Markdown preview'}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewMode('none')}
                  className="text-ink-muted hover:text-ink underline"
                >
                  Close
                </button>
              </div>
              <pre className="max-h-80 overflow-auto font-mono text-[11px] leading-relaxed text-ink whitespace-pre-wrap">
                {previewMode === 'json'
                  ? JSON.stringify(
                      {
                        schemaVersion: '1.0',
                        caseId: details.caseId,
                        question: details.question,
                        asOfDate: details.asOfDate,
                        decision: details.decision,
                        verdictLabel: details.verdictLabel,
                        evidence: details.evidence,
                        apiResponse: {
                          case_id: details.caseId,
                          decision: details.decision,
                          evidence: details.evidence,
                        },
                        controllingPolicyIds: details.controllingPolicyIds,
                        supersededRecords: details.supersededRecords,
                        requirementEvaluations: details.requirementEvaluations,
                        unresolvedConflicts: details.unresolvedConflicts,
                        missingInformation: details.missingInformation,
                      },
                      null,
                      2
                    )
                  : buildDecisionBriefMarkdown(details)}
              </pre>
            </div>
          )}
        </div>
      </header>

      {/* Proof Budget Summary */}
      <dl
        aria-label="Proof budget summary"
        className="grid grid-cols-2 gap-6 border-b border-line pb-6 sm:grid-cols-4"
      >
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Analyzed</dt>
          <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
            {details.documentAnalyses.length} docs
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Proof budget</dt>
          <dd className="mt-1 font-mono text-lg font-medium text-accent tabular-nums">
            {details.evidence.length} / 5 cited
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Remaining slots</dt>
          <dd className="mt-1 font-mono text-lg font-medium text-[#1b4332] dark:text-[#6ab592] tabular-nums">
            {Math.max(0, 5 - details.evidence.length)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Excluded</dt>
          <dd className="mt-1 font-mono text-lg font-medium text-ink tabular-nums">
            {details.excludedDocuments.length} docs
          </dd>
        </div>
      </dl>

      {/* Governing Policy */}
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-medium text-ink">
          Governing policy and authority
        </h2>
        {derived.governingDocs.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No single governing policy applied to this case based on the submitted documents.
          </p>
        ) : (
          <div className="divide-y divide-line border-t border-b border-line">
            {derived.governingDocs.map((doc) => (
              <div key={doc.id} className="py-4 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono font-medium text-accent">{doc.id}</span>
                  <span className="text-ink-muted" aria-hidden="true">·</span>
                  <span className="font-medium text-ink">{documentTypeLabel(doc.type)}</span>
                  <span className="text-ink-muted" aria-hidden="true">·</span>
                  <span className="text-[#1b4332] dark:text-[#6ab592] font-medium">Governing policy</span>
                  {doc.date && (
                    <>
                      <span className="text-ink-muted" aria-hidden="true">·</span>
                      <span className="font-mono text-ink-muted">{doc.date}</span>
                    </>
                  )}
                </div>
                <p className="text-ink leading-relaxed editorial-prose">{doc.originalContent}</p>
                <p className="text-ink-muted">{doc.reason}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Essential Supporting Evidence */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-display text-2xl font-medium text-ink">
            Essential supporting evidence <span className="font-mono text-sm text-ink-muted font-normal tabular-nums">({details.evidence.length})</span>
          </h2>
          <span className="text-xs text-ink-muted">
            Select any record to inspect its original text and cited passage.
          </span>
        </div>

        {details.evidence.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No complete set of verified records was available to prove eligibility or ineligibility.
          </p>
        ) : (
          <div className="divide-y divide-line border-t border-b border-line">
            {details.evidence.map((docId) => {
              const doc = derived.docById.get(docId);
              const justification = details.evidenceJustifications.find((j) => j.docId === docId);
              const passages = derived.passagesByDoc.get(docId) ?? [];
              const isExpanded = expandedEvidenceIds.has(docId);

              return (
                <div key={docId}>
                  <button
                    type="button"
                    onClick={() => toggleEvidence(docId)}
                    aria-expanded={isExpanded}
                    className="w-full py-4 text-left flex items-center justify-between gap-4 hover:bg-surface-subtle/60 transition-colors px-2 -mx-2 rounded-md"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-medium text-accent">{docId}</span>
                        {doc && (
                          <>
                            <span className="text-ink-muted" aria-hidden="true">·</span>
                            <span className="text-ink font-medium">{documentTypeLabel(doc.type)}</span>
                          </>
                        )}
                        {justification && (
                          <>
                            <span className="text-ink-muted" aria-hidden="true">·</span>
                            <span className="text-ink-muted">{justification.role}</span>
                          </>
                        )}
                      </div>
                      {justification && (
                        <p className="text-xs text-ink-muted">{justification.necessity}</p>
                      )}
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 text-xs font-medium text-accent">
                      <span>{isExpanded ? 'Hide source' : 'View source'}</span>
                      {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </span>
                  </button>

                  {isExpanded && doc && (
                    <div className="pb-5 pt-2 space-y-4 text-xs bg-surface-subtle/50 rounded-md px-4 mb-3">
                      {passages.length > 0 && (
                        <div className="space-y-2">
                          <div className="font-medium text-ink">
                            Exact supporting passage{passages.length > 1 ? 's' : ''}
                          </div>
                          {passages.map((p, idx) => (
                            <blockquote key={idx} className="space-y-1">
                              <p className="font-display text-sm italic text-ink">&ldquo;{p.quote}&rdquo;</p>
                              <footer className="font-mono text-[11px] text-ink-muted">
                                {p.claim} · Line {p.lineNumber}
                              </footer>
                            </blockquote>
                          ))}
                        </div>
                      )}
                      <div className="space-y-1 pt-2 border-t border-line">
                        <div className="font-medium text-ink">Full submitted document text</div>
                        <p className="text-ink-muted whitespace-pre-wrap leading-relaxed">
                          {doc.originalContent}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Requirement Evaluations */}
      {details.requirementEvaluations.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-medium text-ink">Criteria checked</h2>
          <div className="overflow-x-auto border-t border-b border-line">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-3 pr-4 font-medium">Criterion</th>
                  <th className="py-3 pr-4 font-medium">Required</th>
                  <th className="py-3 pr-4 font-medium">Verified record</th>
                  <th className="py-3 pr-4 font-medium">Result</th>
                  <th className="py-3 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {details.requirementEvaluations.map((ev) => (
                  <tr key={ev.key}>
                    <td className="py-3.5 pr-4 font-medium text-ink">{ev.label}</td>
                    <td className="py-3.5 pr-4 text-ink-muted tabular-nums">{ev.requiredDisplay}</td>
                    <td className="py-3.5 pr-4 text-ink tabular-nums">{ev.observedDisplay}</td>
                    <td
                      className={`py-3.5 pr-4 font-medium whitespace-nowrap ${
                        ev.status === 'satisfied'
                          ? 'text-[#1b4332] dark:text-[#6ab592]'
                          : ev.status === 'violated'
                          ? 'text-[#8c2323] dark:text-[#e07a7a]'
                          : 'text-[#8a5a12] dark:text-[#e0ae5e]'
                      }`}
                    >
                      {requirementStatusLabel(ev.status)}
                    </td>
                    <td className="py-3.5 text-ink-muted">{ev.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Replaced & Excluded Records */}
      <div className="grid grid-cols-1 gap-8 border-t border-line pt-8 lg:grid-cols-2">
        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">
            Replaced documents <span className="font-mono text-xs text-ink-muted font-normal tabular-nums">({derived.supersededRecords.length})</span>
          </h2>
          {derived.supersededRecords.length === 0 ? (
            <p className="text-xs text-ink-muted">
              No documents were replaced by a newer authoritative document in this case.
            </p>
          ) : (
            <ul className="divide-y divide-line border-t border-b border-line text-xs">
              {derived.supersededRecords.map((rec) => (
                <li key={rec.docId} className="py-2.5 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-[#8a5a12] dark:text-[#e0ae5e]">{rec.docId}</span>
                    {rec.supersededBy.length > 0 && (
                      <>
                        <span className="text-ink-muted" aria-hidden="true">·</span>
                        <span className="text-ink">Replaced by {rec.supersededBy.join(', ')}</span>
                      </>
                    )}
                  </div>
                  <p className="text-ink-muted">{rec.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">
            Excluded documents <span className="font-mono text-xs text-ink-muted font-normal tabular-nums">({derived.otherExcluded.length})</span>
          </h2>
          {derived.otherExcluded.length === 0 ? (
            <p className="text-xs text-ink-muted">No additional documents were excluded.</p>
          ) : (
            <ul className="divide-y divide-line border-t border-b border-line text-xs max-h-72 overflow-y-auto print:max-h-none print:overflow-visible pr-1">
              {derived.otherExcluded.map((rec) => (
                <li key={rec.docId} className="py-2.5 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-ink">{rec.docId}</span>
                    <span className="text-ink-muted" aria-hidden="true">·</span>
                    <span className="text-ink-muted">{excludedCategoryLabel(rec.category)}</span>
                  </div>
                  <p className="text-ink-muted">{rec.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Effective Dates, Assumptions, Unresolved Issues */}
      <div className="grid grid-cols-1 gap-8 border-t border-line pt-8 lg:grid-cols-3">
        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">Relevant effective dates</h2>
          {derived.effectiveDateRows.length === 0 ? (
            <p className="text-xs text-ink-muted leading-relaxed">
              Evaluated as of {details.asOfDate}. Individual records did not specify separate effective dates.
            </p>
          ) : (
            <ul className="divide-y divide-line border-t border-b border-line text-xs">
              {derived.effectiveDateRows.map((d) => (
                <li key={d.id} className="py-2 flex items-start justify-between gap-3">
                  <span className="font-mono font-medium text-accent shrink-0">{d.id}</span>
                  <span className="text-right font-mono text-ink-muted tabular-nums">
                    {[
                      d.date,
                      d.effectiveFrom && `from ${d.effectiveFrom}`,
                      d.validUntil && `until ${d.validUntil}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">Important assumptions</h2>
          <ul className="space-y-2 text-xs text-ink-muted leading-relaxed">
            {derived.assumptions.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink flex items-center gap-1.5">
            {derived.unresolvedItems.length > 0 && (
              <AlertCircle className="h-4 w-4 text-[#8a5a12] dark:text-[#e0ae5e] shrink-0" />
            )}
            <span>Unresolved issues &amp; limitations</span>
          </h2>
          {derived.unresolvedItems.length === 0 ? (
            <p className="text-xs text-ink-muted leading-relaxed">
              No unresolved conflicts or missing details remain among the controlling records.
            </p>
          ) : (
            <ul className="divide-y divide-line border-t border-b border-line text-xs text-ink leading-relaxed">
              {derived.unresolvedItems.map((item, i) => (
                <li key={i} className="py-2">{item}</li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </article>
  );
}
