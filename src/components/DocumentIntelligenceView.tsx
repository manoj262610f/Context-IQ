import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { InvestigationDetails } from '../engine/types.ts';
import { AiInterpretationResult } from '../../server/geminiInterpreter.ts';
import { PolicyTimeline } from './PolicyTimeline.tsx';
import { PageId } from './Sidebar.tsx';

interface DocumentIntelligenceViewProps {
  details: InvestigationDetails | null;
  aiInterpretation: AiInterpretationResult | null;
  onNavigate: (page: PageId) => void;
}

export function DocumentIntelligenceView({
  details,
  aiInterpretation,
  onNavigate,
}: DocumentIntelligenceViewProps) {
  if (!details) {
    return (
      <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-10 text-center space-y-4">
        <h1 className="font-display text-lg font-semibold text-white">Document Intelligence</h1>
        <p className="text-sm text-slate-400 max-w-md mx-auto">
          Run an investigation or select a case from the Dashboard to inspect document classification, authority hierarchy, draft vs final status, and supersession chains.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('investigate')}
          className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors"
        >
          Create Investigation
        </button>
      </div>
    );
  }

  const supersededDocs = details.documentAnalyses.filter((d) => d.effectiveStatus === 'superseded');
  const draftDocs = details.documentAnalyses.filter((d) => d.effectiveStatus === 'draft');
  const unofficialDocs = details.documentAnalyses.filter((d) => d.authorityTier === 'unofficial');
  const conflictDocs = details.documentAnalyses.filter((d) => d.roleInDecision === 'conflict_participant');
  const injectionDocs = details.documentAnalyses.filter((d) => d.injectionDetected);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="text-xs text-cyan-400 font-mono">{details.caseId}</div>
          <h1 className="font-display text-lg font-semibold text-white mt-0.5">Document Intelligence</h1>
          <p className="text-xs text-slate-400 mt-0.5">{details.question}</p>
        </div>
        <div className="flex flex-wrap gap-5 text-xs text-slate-400 tabular-nums">
          <span>Submitted: <strong className="text-white">{details.documentAnalyses.length}</strong></span>
          <span>Superseded: <strong className="text-amber-400">{supersededDocs.length}</strong></span>
          <span>Drafts: <strong className="text-slate-200">{draftDocs.length}</strong></span>
          <span>Unofficial: <strong className="text-slate-200">{unofficialDocs.length}</strong></span>
          <span>Conflicts: <strong className="text-rose-400">{conflictDocs.length}</strong></span>
        </div>
      </div>

      {injectionDocs.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/20 p-4 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <div className="font-semibold text-amber-200">
              Prompt Injection Segments Isolated & Ignored ({injectionDocs.map((d) => d.id).join(', ')})
            </div>
            <p className="text-slate-300">
              Untrusted instruction-override text inside submitted documents was neutralized before fact extraction.
            </p>
          </div>
        </div>
      )}

      {/* Authority Hierarchy Overview */}
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5">
        <h2 className="font-display text-sm font-semibold text-white mb-3">Authority Hierarchy Applied</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3.5">
            <div className="font-semibold text-cyan-300">Tier 1 · Official Corrections & Exceptions</div>
            <p className="mt-1 text-slate-400">Explicitly supersedes targeted records or waives base criteria.</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3.5">
            <div className="font-semibold text-emerald-400">Tier 2 · Final Official Policies & Records</div>
            <p className="mt-1 text-slate-400">Binding eligibility rules and verified academic transcripts.</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3.5">
            <div className="font-semibold text-amber-400">Tier 3 · Draft / Superseded Versions</div>
            <p className="mt-1 text-slate-400">Replaced automatically when an applicable final version exists.</p>
          </div>
          <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3.5">
            <div className="font-semibold text-slate-400">Tier 4 · Informal / Unofficial Messages</div>
            <p className="mt-1 text-slate-400">Cannot override official records or establish verified facts.</p>
          </div>
        </div>
      </section>

      {/* Policy Authority Timeline */}
      <PolicyTimeline details={details} />

      {/* Submitted Documents Matrix */}
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-800/80">
          <h2 className="font-display text-sm font-semibold text-white">Submitted Document Graph & Classification</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 text-slate-400">
                <th className="px-5 py-3 font-medium">ID</th>
                <th className="px-5 py-3 font-medium">Classification</th>
                <th className="px-5 py-3 font-medium">Authority · Status</th>
                <th className="px-5 py-3 font-medium">Relationships</th>
                <th className="px-5 py-3 font-medium">Extracted Signals</th>
                <th className="px-5 py-3 font-medium">Resolution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {details.documentAnalyses.map((doc) => (
                <tr key={doc.id} className="hover:bg-slate-900/40 align-top">
                  <td className="px-5 py-3.5 font-mono font-semibold text-cyan-300 whitespace-nowrap">
                    {doc.id}
                  </td>
                  <td className="px-5 py-3.5 text-slate-200 whitespace-nowrap">
                    <div>{doc.type}</div>
                    {(doc.driveScope || doc.studentScope) && (
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {[doc.driveScope && `drive: ${doc.driveScope}`, doc.studentScope && `student: ${doc.studentScope}`]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 whitespace-nowrap">
                    <div className="text-slate-200">
                      {doc.authorityTier} · {doc.status}
                    </div>
                    {doc.date && <div className="text-[11px] text-slate-500 font-mono mt-0.5">{doc.date}</div>}
                  </td>
                  <td className="px-5 py-3.5 text-slate-300">
                    {doc.supersedes.length > 0 && (
                      <div className="text-cyan-300 font-mono">Supersedes: {doc.supersedes.join(', ')}</div>
                    )}
                    {doc.supersededBy.length > 0 && (
                      <div className="text-amber-400 font-mono">Superseded by: {doc.supersededBy.join(', ')}</div>
                    )}
                    {doc.supersedes.length === 0 && doc.supersededBy.length === 0 && (
                      <span className="text-slate-500">None</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-slate-300 max-w-xs">
                    {doc.extractedRequirements.map((r) => (
                      <div key={r.id} className="text-blue-300">
                        Req: {r.label} ({r.op} {Array.isArray(r.targetValue) ? r.targetValue.join('/') : String(r.targetValue)})
                      </div>
                    ))}
                    {doc.extractedFacts.map((f, i) => (
                      <div key={i} className="text-emerald-300">
                        Fact: {f.label} = {String(f.value)}
                      </div>
                    ))}
                    {doc.extractedExceptions.map((ex, i) => (
                      <div key={i} className="text-cyan-300">
                        Exception: {ex.key} {ex.waivesRequirement ? 'waived' : `relaxed to ${String(ex.relaxedValue)}`}
                      </div>
                    ))}
                    {doc.injectionDetected && (
                      <div className="mt-1 flex items-center gap-1 text-amber-400">
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        Injection neutralized
                      </div>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-slate-300 max-w-xs">
                    <div
                      className={`font-medium ${
                        doc.roleInDecision === 'selected_evidence'
                          ? 'text-emerald-400'
                          : doc.roleInDecision === 'conflict_participant'
                          ? 'text-rose-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {doc.roleInDecision.replace(/_/g, ' ')}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{doc.reason}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Optional Gemini Provenance Table */}
      {aiInterpretation && (
        <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-white">
                Gemini Structured Interpretation Provenance
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Model: {aiInterpretation.model} · Status: {aiInterpretation.status} · {aiInterpretation.processingTimeMs}ms
              </p>
            </div>
          </div>

          {aiInterpretation.errorMessage && (
            <p className="text-xs text-amber-300">{aiInterpretation.errorMessage}</p>
          )}

          {aiInterpretation.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-800/80 text-slate-400">
                    <th className="py-2 pr-4 font-medium">Source Doc</th>
                    <th className="py-2 pr-4 font-medium">Fact Type</th>
                    <th className="py-2 pr-4 font-medium">Extracted Fact</th>
                    <th className="py-2 pr-4 font-medium">Authority · Verified</th>
                    <th className="py-2 font-medium text-right">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {aiInterpretation.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 pr-4 font-mono text-cyan-300">{item.docId}</td>
                      <td className="py-2.5 pr-4 text-slate-300">{item.factType}</td>
                      <td className="py-2.5 pr-4 text-slate-200">{item.extractedFact}</td>
                      <td className="py-2.5 pr-4 text-slate-400">
                        {item.authority} · {item.verified ? 'verified' : 'unverified'}
                        {item.supersededHint ? ' · superseded hint' : ''}
                      </td>
                      <td className="py-2.5 font-mono text-right text-slate-300 tabular-nums">
                        {Math.round(item.confidence * 100)}%
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
