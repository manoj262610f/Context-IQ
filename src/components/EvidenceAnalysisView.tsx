import { AlertCircle, CheckCircle2, HelpCircle, XCircle } from 'lucide-react';
import { ContextWarRequest, InvestigationDetails } from '../engine/types.ts';
import { CounterfactualPanel } from './CounterfactualPanel.tsx';
import { EvidenceDnaGraph } from './EvidenceDnaGraph.tsx';
import { PageId } from './Sidebar.tsx';

interface EvidenceAnalysisViewProps {
  details: InvestigationDetails | null;
  baseRequest: ContextWarRequest | null;
  onNavigate: (page: PageId) => void;
}

export function EvidenceAnalysisView({ details, baseRequest, onNavigate }: EvidenceAnalysisViewProps) {
  if (!details) {
    return (
      <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-10 text-center space-y-4">
        <h1 className="font-display text-lg font-semibold text-white">Evidence Analysis</h1>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Execute an investigation to examine the minimal evidence proof set, excluded documents, missing records, and conflict diagnostics.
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
      ? 'text-emerald-400'
      : details.decision === 'ineligible'
      ? 'text-rose-400'
      : 'text-amber-400';

  const supersededDocs = details.excludedDocuments.filter((e) => e.category === 'superseded');
  const otherExcludedDocs = details.excludedDocuments.filter((e) => e.category !== 'superseded');

  return (
    <div className="space-y-6">
      {/* Final Verdict Card */}
      <section className="rounded-xl border border-slate-800/80 bg-gradient-to-br from-[#0D162B] to-[#0B1222] p-6">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-2">
            <div className="text-xs font-mono text-cyan-400">
              {details.caseId} · Processed in {details.processingTimeMs}ms · {details.proofValidation.candidateSubsetsEvaluated} subset(s) evaluated
            </div>
            <div className="flex items-center gap-3">
              <DecisionIcon className={`h-7 w-7 ${decisionColor}`} />
              <h1 className={`font-display text-2xl font-bold uppercase tracking-tight ${decisionColor}`}>
                {details.decision}
              </h1>
            </div>
            <p className="text-sm text-slate-300">{details.question}</p>
          </div>

          <div className="rounded-lg border border-slate-800 bg-[#060B16] p-4 min-w-[260px]">
            <div className="text-xs text-slate-400">Selected Minimal Evidence ({details.evidence.length} / 5 max)</div>
            <div className="mt-2 font-mono text-lg font-semibold text-cyan-300">
              [{details.evidence.join(', ')}]
            </div>
            <div className="mt-2 text-[11px] text-emerald-400">
              {details.proofValidation.passed ? 'Proof Validation Passed' : 'Validation Alert'}
            </div>
          </div>
        </div>
      </section>

      {/* Interactive Evidence DNA Dependency Graph */}
      <EvidenceDnaGraph details={details} />

      {/* Counterfactual Engine */}
      {baseRequest && <CounterfactualPanel baseRequest={baseRequest} />}

      {/* Why Each Selected Evidence Document Is Necessary */}
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222]">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h2 className="font-display text-sm font-semibold text-white">Selected Evidence Proof Obligations</h2>
        </div>
        <div className="divide-y divide-slate-800/60">
          {details.evidenceJustifications.map((item) => (
            <div key={item.docId} className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-3">
                <span className="font-mono text-sm font-semibold text-cyan-300">{item.docId}</span>
                <span className="text-xs text-slate-400">· {item.role}</span>
              </div>
              <p className="text-xs text-slate-300">{item.necessity}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Requirement Evaluations */}
      {details.requirementEvaluations.length > 0 && (
        <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80">
            <h2 className="font-display text-sm font-semibold text-white">Policy Requirement Evaluation</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800/80 text-slate-400">
                  <th className="px-5 py-3 font-medium">Requirement</th>
                  <th className="px-5 py-3 font-medium">Policy Threshold</th>
                  <th className="px-5 py-3 font-medium">Observed</th>
                  <th className="px-5 py-3 font-medium">Status</th>
                  <th className="px-5 py-3 font-medium">Explanation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {details.requirementEvaluations.map((ev) => (
                  <tr key={ev.key}>
                    <td className="px-5 py-3 font-medium text-white">{ev.label}</td>
                    <td className="px-5 py-3 font-mono text-slate-300">{ev.requiredDisplay}</td>
                    <td className="px-5 py-3 font-mono text-slate-200">{ev.observedDisplay}</td>
                    <td
                      className={`px-5 py-3 font-medium ${
                        ev.status === 'satisfied'
                          ? 'text-emerald-400'
                          : ev.status === 'violated'
                          ? 'text-rose-400'
                          : 'text-amber-400'
                      }`}
                    >
                      {ev.status}
                    </td>
                    <td className="px-5 py-3 text-slate-400">{ev.explanation}</td>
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
            <div className="rounded-xl border border-amber-500/30 bg-[#0B1222] p-5 space-y-2.5">
              <h2 className="font-display text-sm font-semibold text-amber-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                Missing Information
              </h2>
              <ul className="space-y-1.5 text-xs text-slate-300">
                {details.missingInformation.map((msg, i) => (
                  <li key={i}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          {details.unresolvedConflicts.length > 0 && (
            <div className="rounded-xl border border-rose-500/30 bg-[#0B1222] p-5 space-y-2.5">
              <h2 className="font-display text-sm font-semibold text-rose-300 flex items-center gap-2">
                <AlertCircle className="h-4 w-4" />
                Unresolved Equal-Authority Conflicts
              </h2>
              <ul className="space-y-2 text-xs text-slate-300">
                {details.unresolvedConflicts.map((c, i) => (
                  <li key={i}>
                    <span className="font-semibold text-white">{c.subject}: </span>
                    {c.description} (<span className="font-mono text-cyan-300">{c.docIds.join(', ')}</span>)
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      {/* Superseded & Excluded Documents */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">Superseded Records ({supersededDocs.length})</h2>
          {supersededDocs.length === 0 ? (
            <p className="text-xs text-slate-500">No superseded records in this investigation.</p>
          ) : (
            <ul className="divide-y divide-slate-800/60 text-xs">
              {supersededDocs.map((d) => (
                <li key={d.docId} className="py-2 flex items-start justify-between gap-4">
                  <span className="font-mono font-semibold text-amber-400">{d.docId}</span>
                  <span className="text-slate-400 text-right">{d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-3">
          <h2 className="font-display text-sm font-semibold text-white">
            Excluded Records ({otherExcludedDocs.length})
          </h2>
          {otherExcludedDocs.length === 0 ? (
            <p className="text-xs text-slate-500">No other documents excluded.</p>
          ) : (
            <ul className="divide-y divide-slate-800/60 text-xs">
              {otherExcludedDocs.map((d) => (
                <li key={d.docId} className="py-2 flex items-start justify-between gap-4">
                  <span className="font-mono font-semibold text-slate-300">
                    {d.docId} <span className="text-slate-500 font-sans">({d.category})</span>
                  </span>
                  <span className="text-slate-400 text-right">{d.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
