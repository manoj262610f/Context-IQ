import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp, GitCompare, Search, ShieldAlert } from 'lucide-react';
import type { AiInterpretationResult } from '../../server/geminiInterpreter.ts';
import type { InvestigationDetails } from '../engine/types.ts';
import {
  comparisonOpPhrase,
  documentTypeLabel,
  relationshipLabel,
  roleInDecisionLabel,
} from '../lib/terminology.ts';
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
            className="rounded-sm bg-[color-mix(in_srgb,var(--accent)_18%,transparent)] text-ink px-0.5"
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
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeFilters, setActiveFilters] = useState<
    Set<'selected' | 'official' | 'draft' | 'unofficial' | 'superseded' | 'conflict'>
  >(() => new Set());
  const toggleFilter = (
    key: 'selected' | 'official' | 'draft' | 'unofficial' | 'superseded' | 'conflict'
  ) => {
    setActiveFilters((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const [compareLeftId, setCompareLeftId] = useState<string>('');
  const [compareRightId, setCompareRightId] = useState<string>('');
  const [showCompare, setShowCompare] = useState(false);
  const [expandedDocIds, setExpandedDocIds] = useState<Set<string>>(() => new Set());

  const docs = details?.documentAnalyses ?? [];

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchInput), 140);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    setSearchInput('');
    setDebouncedQuery('');
    setActiveFilters(new Set());
    setCompareLeftId('');
    setCompareRightId('');
    setShowCompare(false);
    setExpandedDocIds(new Set());
  }, [details?.caseId]);

  const isDocSuperseded = (doc: (typeof docs)[number]) =>
    Boolean(doc.isSuperseded || doc.effectiveStatus === 'superseded' || doc.supersededBy.length > 0);

  const toggleDoc = (id: string) => {
    setExpandedDocIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const filteredDocs = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    return docs.filter((doc) => {
      if (activeFilters.has('selected') && doc.roleInDecision !== 'selected_evidence') return false;
      if (activeFilters.has('official') && doc.authorityTier !== 'official') return false;
      if (activeFilters.has('draft') && doc.effectiveStatus !== 'draft') return false;
      if (activeFilters.has('unofficial') && doc.authorityTier !== 'unofficial') return false;
      if (activeFilters.has('superseded') && !isDocSuperseded(doc)) return false;
      if (activeFilters.has('conflict') && doc.roleInDecision !== 'conflict_participant') return false;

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
  }, [docs, debouncedQuery, activeFilters]);

  if (!details) {
    return (
      <div className="max-w-2xl py-16 space-y-5">
        <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-ink-muted">
          Source archive
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
          Documents
        </h1>
        <p className="text-base text-ink-muted leading-relaxed editorial-prose">
          Run an investigation or open a saved case from History to read every submitted record, trace authority revisions, and compare passages side by side.
        </p>
        <div className="pt-2 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => onNavigate('investigate')}
            className="btn-primary rounded-md px-5 py-2.5 text-sm font-medium"
          >
            New Investigation
          </button>
          <button
            type="button"
            onClick={() => onNavigate('history')}
            className="btn-secondary rounded-md px-5 py-2.5 text-sm font-medium"
          >
            Open History
          </button>
        </div>
      </div>
    );
  }

  const supersededDocs = docs.filter((d) => isDocSuperseded(d));
  const draftDocs = docs.filter((d) => d.effectiveStatus === 'draft');
  const unofficialDocs = docs.filter((d) => d.authorityTier === 'unofficial');
  const conflictDocs = docs.filter((d) => d.roleInDecision === 'conflict_participant');
  const injectionDocs = docs.filter((d) => d.injectionDetected);

  const defaultPair = details.documentComparisons[0];
  const validIds = new Set(docs.map((d) => d.id));
  const leftId =
    (compareLeftId && validIds.has(compareLeftId) ? compareLeftId : '') ||
    defaultPair?.fromDocId ||
    docs[0]?.id ||
    '';
  const rightId =
    (compareRightId && validIds.has(compareRightId) ? compareRightId : '') ||
    defaultPair?.toDocId ||
    docs[1]?.id ||
    docs[0]?.id ||
    '';
  const leftDoc = docs.find((d) => d.id === leftId);
  const rightDoc = docs.find((d) => d.id === rightId);

  const statusTone = (doc: (typeof docs)[number]) => {
    if (doc.roleInDecision === 'selected_evidence') return 'text-accent font-medium';
    if (doc.roleInDecision === 'conflict_participant') return 'text-[var(--verdict-ineligible)] font-medium';
    if (isDocSuperseded(doc)) return 'text-[var(--verdict-insufficient)] font-medium';
    if (doc.effectiveStatus === 'draft') return 'text-ink-muted italic';
    if (doc.authorityTier === 'unofficial') return 'text-ink-muted';
    return 'text-ink';
  };

  return (
    <div className="space-y-10">
      {/* Masthead */}
      <header className="pb-8 border-b border-line flex flex-col lg:flex-row lg:items-end lg:justify-between gap-6">
        <div className="space-y-2.5 max-w-3xl">
          <div className="text-xs text-ink-muted tabular-nums flex flex-wrap items-center gap-2">
            <span className="font-mono text-ink">{details.caseId}</span>
            <span aria-hidden="true">·</span>
            <span>Evaluated as of {details.asOfDate}</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Submitted Documents
          </h1>
          <p className="text-base text-ink-muted leading-relaxed editorial-prose">
            {details.question}
          </p>
        </div>

        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs text-ink-muted tabular-nums shrink-0">
          <div>
            <dt className="inline">Records </dt>
            <dd className="inline font-semibold text-ink">{docs.length}</dd>
          </div>
          <div>
            <dt className="inline">Replaced </dt>
            <dd className="inline font-semibold text-[var(--verdict-insufficient)]">{supersededDocs.length}</dd>
          </div>
          <div>
            <dt className="inline">Drafts </dt>
            <dd className="inline font-semibold text-ink">{draftDocs.length}</dd>
          </div>
          <div>
            <dt className="inline">Unofficial </dt>
            <dd className="inline font-semibold text-ink">{unofficialDocs.length}</dd>
          </div>
          {conflictDocs.length > 0 && (
            <div>
              <dt className="inline">Conflicts </dt>
              <dd className="inline font-semibold text-[var(--verdict-ineligible)]">{conflictDocs.length}</dd>
            </div>
          )}
        </dl>
      </header>

      {/* Isolated prompt-injection warning */}
      {injectionDocs.length > 0 && (
        <div className="rounded-md bg-[color-mix(in_srgb,var(--verdict-insufficient)_8%,transparent)] border border-[color-mix(in_srgb,var(--verdict-insufficient)_28%,transparent)] px-4 py-3.5 flex items-start gap-3">
          <ShieldAlert className="h-4 w-4 text-[var(--verdict-insufficient)] shrink-0 mt-0.5" />
          <div className="text-sm space-y-0.5">
            <div className="font-medium text-ink">
              Instruction-override text ignored ({injectionDocs.map((d) => d.id).join(', ')})
            </div>
            <p className="text-xs text-ink-muted leading-relaxed">
              Passages inside these records attempted to alter the evaluation rules and were isolated before verifying facts.
            </p>
          </div>
        </div>
      )}

      {/* Search, Filter & Document Reading List */}
      <section className="space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="flex items-baseline gap-3">
            <h2 className="font-display text-xl font-semibold text-ink">
              Source Ledger
            </h2>
            <span className="text-xs text-ink-muted tabular-nums">
              {filteredDocs.length} of {docs.length}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search ID or passage..."
                aria-label="Search documents"
                className="rounded-md border border-line bg-surface pl-8 pr-3 py-1.5 text-xs text-ink placeholder:text-ink-muted w-56 focus:border-accent focus:outline-none"
              />
            </div>

            {docs.length >= 2 && (
              <button
                type="button"
                onClick={() => setShowCompare((v) => !v)}
                className="btn-secondary whitespace-nowrap"
              >
                <GitCompare className="h-3.5 w-3.5" />
                {showCompare ? 'Hide comparison' : 'Compare two'}
              </button>
            )}
          </div>
        </div>

        {/* Combinable classification filters */}
        <div
          role="group"
          aria-label="Filter documents by classification"
          className="flex flex-wrap items-center gap-2 text-xs"
        >
          {(
            [
              { key: 'selected', label: 'Supporting evidence' },
              { key: 'official', label: 'Official records' },
              { key: 'draft', label: 'Drafts' },
              { key: 'unofficial', label: 'Unofficial' },
              { key: 'superseded', label: 'Replaced' },
              { key: 'conflict', label: 'Conflicting' },
            ] as const
          ).map(({ key, label }) => {
            const active = activeFilters.has(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={active}
                onClick={() => toggleFilter(key)}
                className={`rounded-md border px-2.5 py-1 transition-colors whitespace-nowrap ${
                  active
                    ? 'border-accent bg-accent-soft text-accent font-medium'
                    : 'border-line bg-surface text-ink-muted hover:text-ink hover:bg-surface-subtle'
                }`}
              >
                {label}
              </button>
            );
          })}
          {(activeFilters.size > 0 || searchInput.trim().length > 0) && (
            <button
              type="button"
              onClick={() => {
                setActiveFilters(new Set());
                setSearchInput('');
                setDebouncedQuery('');
              }}
              className="ml-1 font-medium text-accent hover:underline"
            >
              Reset filters
            </button>
          )}
        </div>

        {/* Expandable Side-by-Side Comparison */}
        {showCompare && docs.length >= 2 && (
          <div className="rounded-md border border-line bg-surface p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-line">
              <p className="text-xs text-ink-muted">
                Read two records verbatim side by side to verify revisions or conflicts.
              </p>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={leftId}
                  onChange={(e) => setCompareLeftId(e.target.value)}
                  aria-label="Select left comparison document"
                  className="rounded-md border border-line bg-canvas px-2.5 py-1 font-mono text-ink focus:border-accent focus:outline-none"
                >
                  {docs.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.id} ({d.status})
                    </option>
                  ))}
                </select>
                <span className="text-ink-muted">vs</span>
                <select
                  value={rightId}
                  onChange={(e) => setCompareRightId(e.target.value)}
                  aria-label="Select right comparison document"
                  className="rounded-md border border-line bg-canvas px-2.5 py-1 font-mono text-ink focus:border-accent focus:outline-none"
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
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                {details.documentComparisons.map((pair, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      setCompareLeftId(pair.fromDocId);
                      setCompareRightId(pair.toDocId);
                    }}
                    className="font-mono text-accent underline underline-offset-4 decoration-line hover:decoration-accent transition-colors"
                  >
                    {pair.fromDocId} → {pair.toDocId}{' '}
                    <span className="font-sans text-ink-muted">
                      ({relationshipLabel(pair.relationship)})
                    </span>
                  </button>
                ))}
              </div>
            )}

            {leftDoc && rightDoc && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1">
                {[leftDoc, rightDoc].map((doc) => (
                  <article key={doc.id} className="space-y-2.5">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 pb-1.5 border-b border-line">
                      <span className="font-mono text-sm font-semibold text-ink">{doc.id}</span>
                      <span className="text-xs text-ink-muted tabular-nums">
                        {doc.authorityTier} · {doc.status}
                        {doc.date ? ` · ${doc.date}` : ''}
                      </span>
                    </div>
                    <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap">
                      {doc.originalContent}
                    </p>
                    <p className="text-xs text-ink-muted leading-relaxed">{doc.reason}</p>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Open Hairline Document List */}
        <div className="divide-y divide-line border-t border-b border-line">
          {filteredDocs.length === 0 ? (
            <div className="py-12 text-center text-sm text-ink-muted">
              No records match your current search or filter.
            </div>
          ) : (
            filteredDocs.map((doc) => {
              const isExpanded = expandedDocIds.has(doc.id);
              const superseded = isDocSuperseded(doc);
              const hasSignals =
                doc.extractedRequirements.length > 0 ||
                doc.extractedFacts.length > 0 ||
                doc.extractedExceptions.length > 0 ||
                doc.supersedes.length > 0 ||
                doc.supersededBy.length > 0;

              return (
                <article
                  key={doc.id}
                  className={`py-5 transition-colors ${superseded ? 'opacity-80' : ''}`}
                >
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-start">
                    {/* Left identity column */}
                    <div className="md:col-span-3 space-y-1">
                      <div className="flex items-baseline gap-2.5">
                        <span className="font-mono text-sm font-semibold text-ink">
                          {doc.id}
                        </span>
                        <span className="text-xs text-ink-muted">
                          {documentTypeLabel(doc.type)}
                        </span>
                      </div>
                      <div className={`text-xs ${statusTone(doc)}`}>
                        {roleInDecisionLabel(doc.roleInDecision)}
                      </div>
                      <div className="text-[11px] text-ink-muted tabular-nums">
                        {doc.authorityTier} · {doc.status}
                        {doc.date ? ` · ${doc.date}` : ''}
                      </div>
                    </div>

                    {/* Center full text passage */}
                    <div className="md:col-span-7 space-y-2">
                      <p
                        className={`text-sm leading-relaxed editorial-prose whitespace-pre-wrap ${
                          superseded ? 'text-ink-muted' : 'text-ink'
                        }`}
                      >
                        <HighlightedText text={doc.originalContent} query={debouncedQuery} />
                      </p>

                      {(doc.supersedes.length > 0 || doc.supersededBy.length > 0) && (
                        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                          {doc.supersedes.length > 0 && (
                            <span className="text-accent font-mono">
                              Replaces {doc.supersedes.join(', ')}
                            </span>
                          )}
                          {doc.supersededBy.length > 0 && (
                            <span className="text-[var(--verdict-insufficient)] font-mono">
                              Replaced by {doc.supersededBy.join(', ')}
                            </span>
                          )}
                        </div>
                      )}

                      {doc.injectionDetected && (
                        <div className="inline-flex items-center gap-1.5 text-xs text-[var(--verdict-insufficient)]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>Instruction-override text ignored</span>
                        </div>
                      )}

                      <p className="text-xs text-ink-muted leading-relaxed">{doc.reason}</p>
                    </div>

                    {/* Right expand metadata toggle */}
                    <div className="md:col-span-2 md:text-right">
                      {hasSignals && (
                        <button
                          type="button"
                          onClick={() => toggleDoc(doc.id)}
                          aria-expanded={isExpanded}
                          className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:opacity-80 transition-opacity"
                        >
                          <span>{isExpanded ? 'Hide details' : 'Details'}</span>
                          {isExpanded ? (
                            <ChevronUp className="h-3.5 w-3.5" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Tucked technical & extracted signals */}
                  {isExpanded && hasSignals && (
                    <div className="mt-4 md:ml-[25%] pt-3 border-t border-line grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {doc.extractedRequirements.map((r) => (
                        <div key={r.id} className="space-y-0.5">
                          <div className="text-[11px] uppercase tracking-wider text-ink-muted">
                            Criterion
                          </div>
                          <div className="text-ink">
                            {r.label} ({comparisonOpPhrase(r.op)}{' '}
                            {Array.isArray(r.targetValue)
                              ? r.targetValue.join(' or ')
                              : String(r.targetValue)}
                            )
                          </div>
                        </div>
                      ))}
                      {doc.extractedFacts.map((f, i) => (
                        <div key={i} className="space-y-0.5">
                          <div className="text-[11px] uppercase tracking-wider text-ink-muted">
                            Record detail
                          </div>
                          <div className="text-ink">
                            {f.label} — <span className="font-mono">{String(f.value)}</span>
                          </div>
                        </div>
                      ))}
                      {doc.extractedExceptions.map((ex, i) => (
                        <div key={i} className="space-y-0.5">
                          <div className="text-[11px] uppercase tracking-wider text-ink-muted">
                            Exception
                          </div>
                          <div className="text-accent">
                            {ex.key.replace(/_/g, ' ')}{' '}
                            {ex.waivesRequirement
                              ? 'waived'
                              : `adjusted to ${String(ex.relaxedValue)}`}
                          </div>
                        </div>
                      ))}
                      {(doc.driveScope || doc.studentScope || doc.effectiveFrom || doc.validUntil) && (
                        <div className="space-y-0.5 sm:col-span-2 text-ink-muted tabular-nums">
                          {[
                            doc.driveScope && `Drive: ${doc.driveScope}`,
                            doc.studentScope && `Subject: ${doc.studentScope}`,
                            doc.effectiveFrom && `From ${doc.effectiveFrom}`,
                            doc.validUntil && `Until ${doc.validUntil}`,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })
          )}
        </div>
      </section>

      {/* Policy Authority Timeline */}
      <PolicyTimeline key={details.caseId} details={details} />

      {/* Quiet Authority Hierarchy Reference */}
      <details className="border-t border-line pt-4">
        <summary className="cursor-pointer text-xs font-medium text-ink-muted hover:text-ink transition-colors">
          Authority hierarchy applied to this review
        </summary>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-xs">
          <div className="space-y-1">
            <div className="font-medium text-ink">1. Official corrections &amp; exceptions</div>
            <p className="text-ink-muted leading-relaxed">
              Explicitly supersede targeted records or adjust baseline requirements.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-medium text-ink">2. Final official policies &amp; records</div>
            <p className="text-ink-muted leading-relaxed">
              Binding eligibility criteria and verified source records.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-medium text-ink">3. Draft &amp; replaced versions</div>
            <p className="text-ink-muted leading-relaxed">
              Set aside automatically when a controlling final document applies.
            </p>
          </div>
          <div className="space-y-1">
            <div className="font-medium text-ink">4. Informal &amp; unofficial messages</div>
            <p className="text-ink-muted leading-relaxed">
              Cannot override official records or establish verified facts.
            </p>
          </div>
        </div>
      </details>

      {/* Optional Assisted Reading Notes */}
      {aiInterpretation && aiInterpretation.items.length > 0 && (
        <details className="border-t border-line pt-4">
          <summary className="cursor-pointer text-xs font-medium text-ink-muted hover:text-ink transition-colors">
            Assisted reading notes (reference only · {aiInterpretation.items.length})
          </summary>
          <p className="mt-2 text-xs text-ink-muted">
            Generated to help scan lengthy files; cannot alter the verified decision or controlling records.
          </p>
          <div className="mt-3 divide-y divide-line border-t border-line text-xs">
            {aiInterpretation.items.map((item, idx) => (
              <div key={idx} className="py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2">
                <span className="sm:col-span-2 font-mono text-ink">{item.docId}</span>
                <span className="sm:col-span-2 text-ink-muted">{item.factType}</span>
                <span className="sm:col-span-6 text-ink">{item.extractedFact}</span>
                <span className="sm:col-span-2 sm:text-right text-ink-muted">
                  {item.authority} · {item.verified ? 'verified' : 'unverified'}
                </span>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
