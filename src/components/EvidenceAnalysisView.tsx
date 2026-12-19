import { AlertCircle, CheckCircle2, Download, FileText, HelpCircle, Printer, ShieldCheck, XCircle } from 'lucide-react';
import type { AiInterpretationResult } from '../../server/geminiInterpreter.ts';
import type { ContextWarRequest, InvestigationDetails } from '../engine/types.ts';
import { exportDecisionReportJson, exportDecisionReportMarkdown } from '../lib/reportExport.ts';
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
  if (!details) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-10 text-center space-y-4">
        <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Evidence Analysis</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Execute an investigation to examine the minimal evidence proof set, verbatim cited passages, explainable decision report, and conflict diagnostics.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('investigate')}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
        >
          Run Investigation
        </button>
      </div>
    );
  }

  const DecisionIcon =
    details.decision === 'eligible'
      ? CheckCircle2
      : details.decision === 'ineligible'
      ? XCircle
      : HelpCircle;

  const decisionColor =
    details.decision === 'eligible'
      ? 'text-emerald-700 dark:text-emerald-400'
      : details.decision === 'ineligible'
      ? 'text-rose-700 dark:text-rose-400'
      : 'text-amber-700 dark:text-amber-400';

  const supersededDocs = details.excludedDocuments.filter((e) => e.category === 'superseded');
  const otherExcludedDocs = details.excludedDocuments.filter((e) => e.category !== 'superseded');
  const citedPassages = details.citedPassages ?? [];
  const report = details.decisionReport;

  return (
    <div className="space-y-6">
      {/* Final Verdict Card & Export Actions */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-gradient-to-br dark:from-[#0D162B] dark:to-[#0B1222] p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2">
            <div className="text-xs font-mono text-cyan-700 dark:text-cyan-400">
              {details.caseId} · As of {details.asOfDate} · {details.processingTimeMs}ms · {details.proofValidation.candidateSubsetsEvaluated} subset(s) evaluated
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <DecisionIcon className={`h-7 w-7 ${decisionColor}`} />
              <h1 className={`font-display text-2xl font-bold uppercase tracking-tight ${decisionColor}`}>
                {details.verdictLabel}
              </h1>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                API: {details.decision}
              </span>
            </div>
            <p className="text-sm text-slate-700 dark:text-slate-300">{details.question}</p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-4 min-w-[260px]">
            <div className="text-xs text-slate-500 dark:text-slate-400">Selected Minimal Evidence ({details.evidence.length} / 5 max)</div>
            <div className="mt-2 font-mono text-lg font-semibold text-cyan-700 dark:text-cyan-300">
              [{details.evidence.join(', ')}]
            </div>
            <div className="mt-2 text-[11px] text-emerald-700 dark:text-emerald-400">
              {details.proofValidation.passed ? 'Proof & Citation Validation Passed' : 'Validation Alert'}
            </div>
          </div>
        </div>

        {/* Export Controls */}
        <div className="no-print flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-slate-200 dark:border-slate-800/80">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Export auditable evidence report grounded verbatim in submitted records.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportDecisionReportJson(details)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Export JSON
            </button>
            <button
              type="button"
              onClick={() => exportDecisionReportMarkdown(details)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="h-3.5 w-3.5" />
              Export Markdown
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              Print Report
            </button>
          </div>
        </div>
      </section>

      {/* Explainable Decision Report Summary */}
      {report && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-4">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Explainable Decision Report</h2>
            <p className="mt-1.5 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{report.executiveSummary}</p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800/80 text-xs">
            <div className="space-y-2">
              <h3 className="font-semibold text-slate-900 dark:text-white">Controlling Documents & Verbatim Passages</h3>
              {report.controllingDocuments.map((ctrl) => (
                <div key={ctrl.docId} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{ctrl.docId} · {ctrl.role}</span>
                    <span className="font-mono text-[11px] text-slate-500 tabular-nums">
                      L{ctrl.lineNumber} ({ctrl.charStart}–{ctrl.charEnd})
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{ctrl.authorityRationale}</p>
                  <blockquote className="mt-1 border-l-2 border-cyan-500 pl-2.5 text-slate-800 dark:text-slate-200 italic">
                    &ldquo;{ctrl.quote}&rdquo;
                  </blockquote>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <h3 className="font-semibold text-slate-900 dark:text-white">Deterministic Guardrail & Remaining Uncertainty</h3>
              <div className="rounded-lg border border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/20 p-3 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" />
                <p className="text-emerald-900 dark:text-emerald-200 leading-relaxed">{report.deterministicGuarantee}</p>
              </div>
              {report.uncertaintyNotes.length === 0 ? (
                <p className="text-slate-500 dark:text-slate-400 pt-1">
                  No unresolved contradictions, missing requirements, or injection warnings remain.
                </p>
              ) : (
                <ul className="space-y-1.5 pt-1 text-slate-700 dark:text-slate-300">
                  {report.uncertaintyNotes.map((note, idx) => (
                    <li key={idx} className="rounded border border-amber-500/20 bg-amber-50/60 dark:bg-amber-950/15 px-3 py-2">
                      {note}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </section>
      )}

      {/* AI Interpretation Guardrail Verification (shown only when Gemini ran) */}
      {aiInterpretation && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 text-xs space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Optional AI Assist Guardrail Check
            </h2>
            <span className="font-mono text-emerald-700 dark:text-emerald-400">
              Deterministic Verdict Locked ({details.decision})
            </span>
          </div>
          <p className="text-slate-600 dark:text-slate-400">
            Model {aiInterpretation.model} returned status <strong className="text-slate-900 dark:text-slate-200">{aiInterpretation.status}</strong> with {aiInterpretation.items.length} provenance item(s) in {aiInterpretation.processingTimeMs}ms. All items are restricted to submitted document IDs and cannot alter the deterministic verdict or evidence subset.
          </p>
        </section>
      )}

      {/* Interactive Evidence DNA Dependency Graph */}
      <EvidenceDnaGraph details={details} />

      {/* Counterfactual Engine */}
      {baseRequest && (
        <div className="no-print">
          <CounterfactualPanel baseRequest={baseRequest} targetStudent={details.targetStudent} />
        </div>
      )}

      {/* Verbatim Cited Passages Table */}
      {citedPassages.length > 0 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Citation-Level Traceability ({citedPassages.length} verbatim passage{citedPassages.length === 1 ? '' : 's'})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">Doc ID</th>
                  <th className="px-5 py-3 font-medium">Claim / Fact</th>
                  <th className="px-5 py-3 font-medium">Verbatim Quote</th>
                  <th className="px-5 py-3 font-medium text-right">Offset</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {citedPassages.map((p, idx) => (
                  <tr key={idx}>
                    <td className="px-5 py-3 font-mono font-semibold text-cyan-700 dark:text-cyan-300 whitespace-nowrap">{p.docId}</td>
                    <td className="px-5 py-3 text-slate-800 dark:text-slate-200">{p.claim}</td>
                    <td className="px-5 py-3 text-slate-700 dark:text-slate-300 italic max-w-md">&ldquo;{p.quote}&rdquo;</td>
                    <td className="px-5 py-3 font-mono text-right text-slate-500 tabular-nums whitespace-nowrap">
                      L{p.lineNumber} · {p.charStart}–{p.charEnd}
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
        <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Policy Requirement Evaluation</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">Requirement</th>
                  <th className="px-5 py-3 font-medium">Policy Threshold</th>
                  <th className="px-5 py-3 font-medium">Observed</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {details.requirementEvaluations.map((ev) => (
                  <tr key={ev.key}>
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-white">{ev.label}</td>
                    <td className="px-5 py-3 font-mono text-slate-700 dark:text-slate-300">{ev.requiredDisplay}</td>
                    <td className="px-5 py-3 font-mono text-slate-800 dark:text-slate-200">{ev.observedDisplay}</td>
                    <td
                      className={`px-5 py-3 font-medium ${
                        ev.status === 'satisfied'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : ev.status === 'violated'
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {ev.status}
                    </td>
                    <td className="px-5 py-3 text-slate-600 dark:text-slate-400">{ev.explanation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Missing Info & Unresolved Conflicts */}
      {(details.missingInformation.length > 0 || details.unresolvedConflicts.length > 0) && (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {details.missingInformation.length > 0 && (
            <div className="rounded-xl border border-amber-500/30 bg-white dark:bg-[#0B1222] p-5 space-y-2.5">
              <h2 className="font-display text-sm font-semibold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                Missing Information
              </h2>
              <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                {details.missingInformation.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          {details.unresolvedConflicts.length > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-white dark:bg-[#0B1222] p-5 space-y-2.5">
              <h2 className="font-display text-sm font-semibold text-rose-800 dark:text-rose-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                Unresolved Equal-Authority Conflicts
              </h2>
              <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                {details.unresolvedConflicts.map((c, i) => (
                  <li key={i}>
                    <span className="font-semibold text-slate-900 dark:text-white">{c.subject}: </span>
                    {c.description} (<span className="font-mono text-cyan-700 dark:text-cyan-300">{c.docIds.join(', ')}</span>)
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Superseded & Excluded Documents */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">Superseded Records ({supersededDocs.length})</h2>
          {supersededDocs.length === 0 ? (
            <p className="text-xs text-slate-500">No superseded records in this investigation.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
              {supersededDocs.map((d) => (
                <li key={d.docId} className="py-2 flex items-start justify-between gap-4">
                  <span className="font-mono font-semibold text-amber-700 dark:text-amber-400">{d.docId}</span>
                  <span className="text-slate-600 dark:text-slate-400 text-right">{d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Excluded Records ({otherExcludedDocs.length})
          </h2>
          {otherExcludedDocs.length === 0 ? (
            <p className="text-xs text-slate-500">No other documents excluded.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800/60 text-xs">
              {otherExcludedDocs.map((d) => (
                <li key={d.docId} className="py-2 flex items-start justify-between gap-4">
                  <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                    {d.docId} <span className="text-slate-500 font-sans">({d.category})</span>
                  </span>
                  <span className="text-slate-600 dark:text-slate-400 text-right">{d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
