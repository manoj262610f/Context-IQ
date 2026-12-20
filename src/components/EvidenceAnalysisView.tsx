import { useState } from 'react';
import { AlertCircle, CheckCircle2, Download, FileText, HelpCircle, Printer, ShieldCheck, XCircle } from 'lucide-react';
import type { AiInterpretationResult } from '../../server/geminiInterpreter.ts';
import type { ContextWarRequest, InvestigationDetails } from '../engine/types.ts';
import { exportDecisionReportJson, exportDecisionReportMarkdown, type ExportResult } from '../lib/reportExport.ts';
import {
  excludedCategoryLabel,
  requirementStatusLabel,
  verdictLabel,
  verdictToneClass,
} from '../lib/terminology.ts';
import { CounterfactualPanel } from './CounterfactualPanel.tsx';
import { EvidenceDnaGraph } from './EvidenceDnaGraph.tsx';
import type { PageId } from './Sidebar.tsx';

interface EvidenceAnalysisViewProps {
  details: InvestigationDetails | null;
  baseRequest: ContextWarRequest | null;
  aiInterpretation?: AiInterpretationResult | null;
  onNavigate: (page: PageId) => void;
}

export function EvidenceAnalysisView({
  details,
  baseRequest,
  aiInterpretation,
  onNavigate,
}: EvidenceAnalysisViewProps) {
  const [exportStatus, setExportStatus] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const handleExport = (result: ExportResult, label: string) => {
    setExportStatus(
      result.ok
        ? { tone: 'ok', text: `${label} downloaded${result.filename ? ` (${result.filename})` : ''}.` }
        : { tone: 'error', text: result.error || `Could not export ${label}.` }
    );
  };
  if (!details) {
    return (
      <div className="max-w-xl py-16 space-y-4">
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
          Evidence analysis
        </p>
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
          No active investigation yet
        </h1>
        <p className="text-sm text-ink-muted leading-relaxed">
          Run an investigation to inspect the minimal supporting evidence, exact cited passages, authority graph, and counterfactual sensitivity.
        </p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => onNavigate('investigate')}
            className="btn-primary"
          >
            Start new investigation
          </button>
        </div>
      </div>
    );
  }

  const DecisionIcon =
    details.decision === 'eligible'
      ? CheckCircle2
      : details.decision === 'ineligible'
      ? XCircle
      : HelpCircle;

  const decisionColor = verdictToneClass(details.decision);

  const analysisById = new Map(details.documentAnalyses.map((a) => [a.id, a]));
  const supersededRecords = details.supersededRecords
    ? details.supersededRecords
    : details.excludedDocuments
        .filter((e) => {
          const analysis = analysisById.get(e.docId);
          return (
            e.category === 'superseded' ||
            e.isSuperseded === true ||
            (e.supersededBy?.length ?? 0) > 0 ||
            analysis?.effectiveStatus === 'superseded' ||
            (analysis?.supersededBy.length ?? 0) > 0
          );
        })
        .map((e) => {
          const analysis = analysisById.get(e.docId);
          return {
            docId: e.docId,
            status: (analysis?.effectiveStatus === 'draft' || e.category === 'draft'
              ? 'draft'
              : 'superseded') as 'draft' | 'superseded',
            supersededBy: e.supersededBy ?? analysis?.supersededBy ?? [],
            reason: e.reason,
          };
        });
  const supersededIdSet = new Set(supersededRecords.map((s) => s.docId));
  const otherExcludedDocs = details.excludedDocuments.filter((e) => !supersededIdSet.has(e.docId));
  const citedPassages = details.citedPassages ?? [];
  const report = details.decisionReport;

  return (
    <div className="space-y-10">
      {/* Verdict Masthead */}
      <header className="border-b border-line pb-8 space-y-6">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2.5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-medium text-accent">{details.caseId}</span>
              <span aria-hidden="true">·</span>
              <span>As of {details.asOfDate}</span>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <DecisionIcon className={`h-7 w-7 ${decisionColor}`} />
              <h1 className={`font-display text-3xl sm:text-4xl font-semibold tracking-tight ${decisionColor}`}>
                {verdictLabel(details.decision)}
              </h1>
            </div>
            <p className="text-base text-ink editorial-prose">{details.question}</p>
          </div>

          <div className="shrink-0 space-y-1 lg:text-right">
            <div className="text-xs text-ink-muted">
              Minimal supporting set ({details.evidence.length} of 5 max)
            </div>
            <div className="font-mono text-2xl font-medium text-ink tracking-tight">
              {details.evidence.length > 0 ? details.evidence.join(', ') : 'None'}
            </div>
            <div className={`text-xs ${details.proofValidation.passed ? 'text-[#1b4332] dark:text-[#6ab592]' : 'text-[#8a5a12] dark:text-[#e0ae5e]'}`}>
              {details.proofValidation.passed
                ? 'Citations matched to original documents'
                : 'Review citation details below'}
            </div>
          </div>
        </div>

        <div className="no-print space-y-2.5 pt-4 border-t border-line">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => onNavigate('report')}
              className="btn-secondary whitespace-nowrap"
            >
              Open Decision Brief
            </button>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleExport(exportDecisionReportJson(details), 'JSON report')}
                className="btn-secondary whitespace-nowrap shrink-0"
              >
                <Download className="h-3.5 w-3.5" />
                Export JSON
              </button>
              <button
                type="button"
                onClick={() => handleExport(exportDecisionReportMarkdown(details), 'Markdown report')}
                className="btn-secondary whitespace-nowrap shrink-0"
              >
                <FileText className="h-3.5 w-3.5" />
                Export Markdown
              </button>
              <button
                type="button"
                onClick={() => {
                  setExportStatus(null);
                  window.print();
                }}
                className="btn-primary whitespace-nowrap shrink-0"
              >
                <Printer className="h-3.5 w-3.5" />
                Print report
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
        </div>
      </header>

      {/* Proof Budget */}
      <dl
        aria-label="Proof budget"
        className="grid grid-cols-2 gap-6 border-b border-line pb-6 sm:grid-cols-3 lg:grid-cols-5"
      >
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Documents analyzed</dt>
          <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
            {details.documentAnalyses.length} <span className="font-mono text-xs font-normal text-ink-muted">/ 30</span>
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Citations used</dt>
          <dd className="mt-1 font-display text-2xl font-semibold text-accent tabular-nums">
            {details.evidence.length} <span className="font-mono text-xs font-normal text-ink-muted">/ 5</span>
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Remaining capacity</dt>
          <dd className="mt-1 font-display text-2xl font-semibold text-[#1b4332] dark:text-[#6ab592] tabular-nums">
            {Math.max(0, 5 - details.evidence.length)}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Excluded / replaced</dt>
          <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
            {details.excludedDocuments.length}
          </dd>
        </div>
        <div>
          <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Missing proof items</dt>
          <dd className={`mt-1 font-display text-2xl font-semibold tabular-nums ${details.missingInformation.length > 0 ? 'text-[#8a5a12] dark:text-[#e0ae5e]' : 'text-ink'}`}>
            {details.missingInformation.length}
          </dd>
        </div>
      </dl>

      {/* Explanation Summary */}
      {report && (
        <section className="space-y-6 border-b border-line pb-10">
          <div className="max-w-3xl space-y-2">
            <h2 className="font-display text-2xl font-medium text-ink">Explanation summary</h2>
            <p className="text-sm text-ink leading-relaxed editorial-prose">
              {report.executiveSummary}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 pt-2">
            <div className="lg:col-span-7 space-y-3">
              <h3 className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
                Controlling documents &amp; quotes
              </h3>
              <div className="divide-y divide-line border-t border-b border-line">
                {report.controllingDocuments.map((ctrl) => (
                  <div key={ctrl.docId} className="py-4 space-y-1.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-medium text-accent">
                        {ctrl.docId} <span className="font-sans text-ink-muted font-normal">· {ctrl.role}</span>
                      </span>
                      <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                        Line {ctrl.lineNumber}
                      </span>
                    </div>
                    <p className="text-ink-muted">{ctrl.authorityRationale}</p>
                    <blockquote className="pt-1 font-display text-sm italic text-ink">
                      &ldquo;{ctrl.quote}&rdquo;
                    </blockquote>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 space-y-3">
              <h3 className="text-xs font-medium uppercase tracking-[0.1em] text-ink-muted">
                Verification &amp; notes
              </h3>
              <div className="rounded-md bg-accent-soft px-4 py-3.5 flex items-start gap-2.5 text-xs">
                <ShieldCheck className="h-4 w-4 text-accent shrink-0 mt-0.5" />
                <p className="text-ink leading-relaxed">{report.deterministicGuarantee}</p>
              </div>
              {report.uncertaintyNotes.length === 0 ? (
                <p className="text-xs text-ink-muted pt-1 leading-relaxed">
                  No unresolved conflicts or missing details remain among the controlling records.
                </p>
              ) : (
                <ul className="divide-y divide-line border-t border-b border-line text-xs text-ink">
                  {report.uncertaintyNotes.map((note, idx) => (
                    <li key={idx} className="py-2.5 leading-relaxed">
                      {note}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {/* Optional assisted reading notice */}
      {aiInterpretation && (
        <p className="text-xs text-ink-muted border-b border-line pb-5">
          Optional reading notes were included alongside this review ({aiInterpretation.items.length} highlighted note{aiInterpretation.items.length === 1 ? '' : 's'}). They did not affect the deterministic verdict or cited evidence.
        </p>
      )}

      {/* Authority Relationship Graph */}
      <EvidenceDnaGraph key={details.caseId} details={details} />

      {/* Counterfactual Sensitivity */}
      {baseRequest && (
        <div className="no-print">
          <CounterfactualPanel
            key={baseRequest.case_id}
            baseRequest={baseRequest}
            targetStudent={details.targetStudent}
          />
        </div>
      )}

      {/* Supporting Passages Table */}
      {citedPassages.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-display text-2xl font-medium text-ink">
            Exact supporting passages <span className="font-mono text-sm text-ink-muted font-normal tabular-nums">({citedPassages.length})</span>
          </h2>
          <div className="overflow-x-auto border-t border-b border-line">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-3 pr-4 font-medium">Document</th>
                  <th className="py-3 pr-4 font-medium">Supporting fact</th>
                  <th className="py-3 pr-4 font-medium">Exact quote</th>
                  <th className="py-3 font-medium text-right">Location</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {citedPassages.map((p, idx) => (
                  <tr key={idx}>
                    <td className="py-3.5 pr-4 font-mono font-medium text-accent whitespace-nowrap">
                      {p.docId}
                    </td>
                    <td className="py-3.5 pr-4 text-ink">{p.claim}</td>
                    <td className="py-3.5 pr-4 text-ink-muted italic max-w-md">
                      &ldquo;{p.quote}&rdquo;
                    </td>
                    <td className="py-3.5 text-right font-mono text-ink-muted tabular-nums whitespace-nowrap">
                      Line {p.lineNumber}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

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
                  <th className="py-3 font-medium">Explanation</th>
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

      {/* Missing Info & Unresolved Conflicts */}
      {(details.missingInformation.length > 0 || details.unresolvedConflicts.length > 0) && (
        <section className="grid grid-cols-1 gap-8 border-t border-line pt-8 lg:grid-cols-2">
          {details.missingInformation.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="font-display text-lg font-medium text-[#8a5a12] dark:text-[#e0ae5e] flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                Missing information
              </h2>
              <ul className="divide-y divide-line text-xs text-ink">
                {details.missingInformation.map((msg, i) => (
                  <li key={i} className="py-2 leading-relaxed">{msg}</li>
                ))}
              </ul>
            </div>
          )}

          {details.unresolvedConflicts.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="font-display text-lg font-medium text-[#8c2323] dark:text-[#e07a7a] flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                Unresolved conflicting records
              </h2>
              <ul className="divide-y divide-line text-xs text-ink">
                {details.unresolvedConflicts.map((c, i) => (
                  <li key={i} className="py-2 leading-relaxed">
                    <span className="font-semibold">{c.subject}: </span>
                    <span className="text-ink-muted">{c.description}</span>{' '}
                    (<span className="font-mono text-accent">{c.docIds.join(', ')}</span>)
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Replaced & Excluded Documents */}
      <section className="grid grid-cols-1 gap-8 border-t border-line pt-8 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">
            Replaced documents <span className="font-mono text-xs text-ink-muted font-normal tabular-nums">({supersededRecords.length})</span>
          </h2>
          {supersededRecords.length === 0 ? (
            <p className="text-xs text-ink-muted">No documents were replaced in this case.</p>
          ) : (
            <ul className="divide-y divide-line border-t border-b border-line text-xs">
              {supersededRecords.map((d) => (
                <li key={d.docId} className="py-2.5 flex items-start justify-between gap-4">
                  <span className="font-mono font-medium text-[#8a5a12] dark:text-[#e0ae5e] shrink-0">
                    {d.docId}
                    {d.supersededBy.length > 0 && (
                      <span className="text-ink-muted font-sans font-normal"> → {d.supersededBy.join(', ')}</span>
                    )}
                  </span>
                  <span className="text-ink-muted text-right">{d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">
            Excluded documents <span className="font-mono text-xs text-ink-muted font-normal tabular-nums">({otherExcludedDocs.length})</span>
          </h2>
          {otherExcludedDocs.length === 0 ? (
            <p className="text-xs text-ink-muted">No additional documents were excluded.</p>
          ) : (
            <ul className="divide-y divide-line border-t border-b border-line text-xs max-h-72 overflow-y-auto print:max-h-none print:overflow-visible pr-1">
              {otherExcludedDocs.map((d) => (
                <li key={d.docId} className="py-2.5 flex items-start justify-between gap-4">
                  <span className="font-mono font-medium text-ink shrink-0">
                    {d.docId}{' '}
                    <span className="text-ink-muted font-sans font-normal">
                      ({excludedCategoryLabel(d.category)})
                    </span>
                  </span>
                  <span className="text-ink-muted text-right">{d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
