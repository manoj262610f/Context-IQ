import { useMemo, useState } from 'react';
import { AlertTriangle, GitCompare, Search, ShieldAlert } from 'lucide-react';
import type { AiInterpretationResult } from '../../server/geminiInterpreter.ts';
import type { InvestigationDetails } from '../engine/types.ts';
import { PolicyTimeline } from './PolicyTimeline.tsx';
import type { PageId } from './Sidebar.tsx';

interface DocumentIntelligenceViewProps {
  details: InvestigationDetails | null;
  aiInterpretation: AiInterpretationResult | null;
  onNavigate: (page: PageId) => void;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const lower = text.toLowerCase();
  const qLower = q.toLowerCase();
  const parts: Array<{ value: string; match: boolean }> = [];
  let cursor = 0;

  while (cursor < text.length) {
    const idx = lower.indexOf(qLower, cursor);
    if (idx === -1) {
      parts.push({ value: text.slice(cursor), match: false });
      break;
    }
    if (idx > cursor) {
      parts.push({ value: text.slice(cursor, idx), match: false });
    }
    parts.push({ value: text.slice(idx, idx + q.length), match: true });
    cursor = idx + q.length;
  }

  return (
    <>
      {parts.map((part, i) =>
        part.match ? (
          <mark
            key={i}
            className="rounded bg-cyan-200 dark:bg-cyan-500/30 text-slate-950 dark:text-cyan-100 px-0.5"
          >
            {part.value}
          </mark>
        ) : (
          <span key={i}>{part.value}</span>
        )
      )}
    </>
  );
}

export function DocumentIntelligenceView({
  details,
  aiInterpretation,
  onNavigate,
}: DocumentIntelligenceViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'selected' | 'superseded' | 'draft' | 'unofficial' | 'conflict'>('all');
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');

  const docs = details?.documentAnalyses ?? [];

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return docs.filter((doc) => {
      if (statusFilter === 'active' && doc.effectiveStatus !== 'active') return false;
      if (statusFilter === 'selected' && doc.roleInDecision !== 'selected_evidence') return false;
      if (statusFilter === 'superseded' && doc.effectiveStatus !== 'superseded') return false;
      if (statusFilter === 'draft' && doc.effectiveStatus !== 'draft') return false;
      if (statusFilter === 'unofficial' && doc.authorityTier !== 'unofficial') return false;
      if (statusFilter === 'conflict' && doc.roleInDecision !== 'conflict_participant') return false;

      if (!q) return true;
      return (
        doc.id.toLowerCase().includes(q) ||
        doc.type.toLowerCase().includes(q) ||
        doc.originalContent.toLowerCase().includes(q) ||
        doc.reason.toLowerCase().includes(q) ||
        (doc.studentScope?.toLowerCase().includes(q) ?? false) ||
        (doc.driveScope?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [docs, searchQuery, statusFilter]);

  if (!details) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-10 text-center space-y-4">
        <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Document Intelligence</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Run an investigation or select a case from the Dashboard to inspect document classification, authority hierarchy, draft vs final status, side-by-side comparisons, and verbatim source passages.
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

  const supersededDocs = docs.filter((d) => d.effectiveStatus === 'superseded');
  const draftDocs = docs.filter((d) => d.effectiveStatus === 'draft');
  const unofficialDocs = docs.filter((d) => d.authorityTier === 'unofficial');
  const conflictDocs = docs.filter((d) => d.roleInDecision === 'conflict_participant');
  const injectionDocs = docs.filter((d) => d.injectionDetected);

  const defaultPair = details.documentComparisons[0];
  const leftId = compareLeftId || defaultPair?.fromDocId || docs[0]?.id || '';
  const rightId = compareRightId || defaultPair?.toDocId || docs[1]?.id || docs[0]?.id || '';
  const leftDoc = docs.find((d) => d.id === leftId);
  const rightDoc = docs.find((d) => d.id === rightId);

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="text-xs text-cyan-700 dark:text-cyan-400 font-mono">
            {details.caseId} · As of {details.asOfDate}
          </div>
          <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white mt-0.5">Document Intelligence</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{details.question}</p>
        </div>
        <div className="flex flex-wrap gap-5 text-xs text-slate-600 dark:text-slate-400 tabular-nums">
          <span>Submitted: <strong className="text-slate-900 dark:text-white">{docs.length}</strong></span>
          <span>Superseded: <strong className="text-amber-700 dark:text-amber-400">{supersededDocs.length}</strong></span>
          <span>Drafts: <strong className="text-slate-900 dark:text-slate-200">{draftDocs.length}</strong></span>
          <span>Unofficial: <strong className="text-slate-900 dark:text-slate-200">{unofficialDocs.length}</strong></span>
          <span>Conflicts: <strong className="text-rose-700 dark:text-rose-400">{conflictDocs.length}</strong></span>
        </div>
      </div>

      {injectionDocs.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-50 dark:bg-amber-950/20 p-4 flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <div className="text-xs space-y-1">
            <div className="font-semibold text-amber-900 dark:text-amber-200">
              Prompt Injection Segments Isolated & Ignored ({injectionDocs.map((d) => d.id).join(', ')})
            </div>
            <p className="text-amber-800 dark:text-slate-300">
              Untrusted instruction-override text inside submitted documents was quarantined before fact extraction.
            </p>
          </div>
        </div>
      )}

      {/* Authority Hierarchy Overview */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5">
        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">Authority Hierarchy Applied</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3.5">
            <div className="font-semibold text-cyan-700 dark:text-cyan-300">Tier 1 · Official Corrections & Exceptions</div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">Explicitly supersedes targeted records or waives base criteria.</p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3.5">
            <div className="font-semibold text-emerald-700 dark:text-emerald-400">Tier 2 · Final Official Policies & Records</div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">Binding eligibility rules and verified academic transcripts.</p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3.5">
            <div className="font-semibold text-amber-700 dark:text-amber-400">Tier 3 · Draft / Superseded Versions</div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">Replaced automatically when an applicable final version exists.</p>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3.5">
            <div className="font-semibold text-slate-600 dark:text-slate-400">Tier 4 · Informal / Unofficial Messages</div>
            <p className="mt-1 text-slate-600 dark:text-slate-400">Cannot override official records or establish verified facts.</p>
          </div>
        </div>
      </section>

      {/* Policy Authority Timeline */}
      <PolicyTimeline details={details} />

      {/* Side-by-Side Document Comparison */}
      {docs.length >= 2 && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <GitCompare className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                Side-by-Side Document Comparison
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Compare superseded policies, corrections, drafts, or equal-authority conflicts verbatim.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select
                value={leftId}
                onChange={(e) => setCompareLeftId(e.target.value)}
                aria-label="Select left comparison document"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
              >
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} ({d.status})
                  </option>
                ))}
              </select>
              <span className="text-slate-500">vs</span>
              <select
                value={rightId}
                onChange={(e) => setCompareRightId(e.target.value)}
                aria-label="Select right comparison document"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] px-2.5 py-1.5 font-mono text-slate-900 dark:text-white"
              >
                {docs.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.id} ({d.status})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {details.documentComparisons.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {details.documentComparisons.map((pair, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => {
                    setCompareLeftId(pair.fromDocId);
                    setCompareRightId(pair.toDocId);
                  }}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] px-3 py-1.5 text-[11px] font-mono text-slate-700 dark:text-slate-300 hover:border-cyan-500 transition-colors"
                >
                  {pair.fromDocId} → {pair.toDocId} ({pair.relationship.replace(/_/g, ' ')})
                </button>
              ))}
            </div>
          )}

          {leftDoc && rightDoc && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{leftDoc.id}</span>
                  <span className="text-slate-500">{leftDoc.authorityTier} · {leftDoc.status}{leftDoc.date ? ` · ${leftDoc.date}` : ''}</span>
                </div>
                <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{leftDoc.originalContent}</p>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  {leftDoc.reason}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-semibold text-cyan-700 dark:text-cyan-300">{rightDoc.id}</span>
                  <span className="text-slate-500">{rightDoc.authorityTier} · {rightDoc.status}{rightDoc.date ? ` · ${rightDoc.date}` : ''}</span>
                </div>
                <p className="text-slate-800 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{rightDoc.originalContent}</p>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
                  {rightDoc.reason}
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Searchable Submitted Documents Matrix */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Submitted Document Graph & Source Passages ({filteredDocs.length} / {docs.length})
          </h2>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search ID, text, scope..."
                aria-label="Search documents"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 w-52"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)}
              aria-label="Filter documents by classification"
              className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
            >
              <option value="all">All Documents</option>
              <option value="selected">Selected Evidence</option>
              <option value="active">Active Official</option>
              <option value="superseded">Superseded / Expired</option>
              <option value="draft">Drafts</option>
              <option value="unofficial">Unofficial</option>
              <option value="conflict">Conflict Participants</option>
            </select>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                <th className="px-5 py-3 font-medium">ID</th>
                <th className="px-5 py-3 font-medium">Classification</th>
                <th className="px-5 py-3 font-medium">Authority · Status</th>
                <th className="px-5 py-3 font-medium">Relationships</th>
                <th className="px-5 py-3 font-medium">Source Passage & Signals</th>
                <th className="px-5 py-3 font-medium">Resolution</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
              {filteredDocs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-8 text-center text-slate-500 dark:text-slate-400">
                    No documents match your current search or filter.
                  </td>
                </tr>
              ) : (
                filteredDocs.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40 align-top">
                    <td className="px-5 py-3.5 font-mono font-semibold text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                      {doc.id}
                    </td>
                    <td className="px-5 py-3.5 text-slate-800 dark:text-slate-200 whitespace-nowrap">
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
                      <div className="text-slate-800 dark:text-slate-200">
                        {doc.authorityTier} · {doc.status}
                      </div>
                      {(doc.date || doc.effectiveFrom || doc.validUntil) && (
                        <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                          {[doc.date, doc.effectiveFrom && `from ${doc.effectiveFrom}`, doc.validUntil && `until ${doc.validUntil}`]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300">
                      {doc.supersedes.length > 0 && (
                        <div className="text-cyan-700 dark:text-cyan-300 font-mono">Supersedes: {doc.supersedes.join(', ')}</div>
                      )}
                      {doc.supersededBy.length > 0 && (
                        <div className="text-amber-700 dark:text-amber-400 font-mono">Superseded by: {doc.supersededBy.join(', ')}</div>
                      )}
                      {doc.supersedes.length === 0 && doc.supersededBy.length === 0 && (
                        <span className="text-slate-500">None</span>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300 max-w-md space-y-1">
                      <div className="text-slate-800 dark:text-slate-200 leading-relaxed">
                        <HighlightedText text={doc.originalContent} query={searchQuery} />
                      </div>
                      {doc.extractedRequirements.map((r) => (
                        <div key={r.id} className="text-blue-700 dark:text-blue-300 text-[11px]">
                          Req: {r.label} ({r.op} {Array.isArray(r.targetValue) ? r.targetValue.join('/') : String(r.targetValue)})
                        </div>
                      ))}
                      {doc.extractedFacts.map((f, i) => (
                        <div key={i} className="text-emerald-700 dark:text-emerald-300 text-[11px]">
                          Fact: {f.label} = {String(f.value)}
                        </div>
                      ))}
                      {doc.extractedExceptions.map((ex, i) => (
                        <div key={i} className="text-cyan-700 dark:text-cyan-300 text-[11px]">
                          Exception: {ex.key} {ex.waivesRequirement ? 'waived' : `relaxed to ${String(ex.relaxedValue)}`}
                        </div>
                      ))}
                      {doc.injectionDetected && (
                        <div className="mt-1 flex items-center gap-1 text-amber-700 dark:text-amber-400 text-[11px]">
                          <AlertTriangle className="h-3 w-3 shrink-0" />
                          Injection neutralized
                        </div>
                      )}
                    </td>
                    <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300 max-w-xs">
                      <div
                        className={`font-medium ${
                          doc.roleInDecision === 'selected_evidence'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : doc.roleInDecision === 'conflict_participant'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {doc.roleInDecision.replace(/_/g, ' ')}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{doc.reason}</div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Optional Gemini Provenance Table */}
      {aiInterpretation && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Gemini Structured Interpretation Provenance (Non-Authoritative)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Model: {aiInterpretation.model} · Status: {aiInterpretation.status} · {aiInterpretation.processingTimeMs}ms
              </p>
            </div>
          </div>

          {aiInterpretation.errorMessage && (
            <p className="text-xs text-amber-700 dark:text-amber-300">{aiInterpretation.errorMessage}</p>
          )}

          {aiInterpretation.items.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 font-medium">Source Doc</th>
                    <th className="py-2 pr-4 font-medium">Fact Type</th>
                    <th className="py-2 pr-4 font-medium">Extracted Fact</th>
                    <th className="py-2 pr-4 font-medium">Authority · Verified</th>
                    <th className="py-2 font-medium text-right">Confidence</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {aiInterpretation.items.map((item, idx) => (
                    <tr key={idx}>
                      <td className="py-2.5 pr-4 font-mono text-cyan-700 dark:text-cyan-300">{item.docId}</td>
                      <td className="py-2.5 pr-4 text-slate-700 dark:text-slate-300">{item.factType}</td>
                      <td className="py-2.5 pr-4 text-slate-800 dark:text-slate-200">{item.extractedFact}</td>
                      <td className="py-2.5 pr-4 text-slate-500 dark:text-slate-400">
                        {item.authority} · {item.verified ? 'verified' : 'unverified'}
                        {item.supersededHint ? ' · superseded hint' : ''}
                      </td>
                      <td className="py-2.5 font-mono text-right text-slate-700 dark:text-slate-300 tabular-nums">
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
