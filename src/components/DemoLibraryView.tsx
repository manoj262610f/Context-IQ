import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import type {
  DemoCaseDetailResponse,
  DemoCategory,
  DemoComplexity,
  DemoLibraryManifest,
} from '../data/demoLibrary/types.ts';
import type { DecisionType } from '../engine/types.ts';
import { apiUrl } from '../lib/api.ts';
import { verdictLabel, verdictToneClass } from '../lib/terminology.ts';
import { DemoCaseExplorer } from './DemoCaseExplorer.tsx';

const PAGE_SIZE = 10;

const CATEGORY_OPTIONS: DemoCategory[] = [
  'Student placement eligibility',
  'Scholarship eligibility',
  'Admission and academic eligibility',
  'Institutional policy conflicts',
  'Procurement and vendor compliance',
  'HR and organizational policy',
  'Regulatory and administrative compliance',
];

const CONTROL_CLASS =
  'rounded-md border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-muted/60 focus:border-accent focus:outline-none transition-colors';

export function DemoLibraryView() {
  const [manifest, setManifest] = useState<DemoLibraryManifest | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedDetail, setSelectedDetail] = useState<DemoCaseDetailResponse | null>(null);
  const [loadingCaseId, setLoadingCaseId] = useState<string | null>(null);
  const [caseError, setCaseError] = useState<string | null>(null);

  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | DemoCategory>('all');
  const [verdictFilter, setVerdictFilter] = useState<'all' | DecisionType>('all');
  const [complexityFilter, setComplexityFilter] = useState<'all' | DemoComplexity>('all');
  const [sortBy, setSortBy] = useState<'id' | 'title' | 'date'>('id');
  const [page, setPage] = useState(1);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(apiUrl('/api/demo-library'));
        if (!res.ok) {
          throw new Error('Could not load the demonstration library.');
        }
        const data = (await res.json()) as DemoLibraryManifest;
        if (active) setManifest(data);
      } catch {
        if (active) setError('Could not load the demonstration library right now. Please try again.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, []);

  const filteredCases = useMemo(() => {
    if (!manifest) return [];
    const q = query.trim().toLowerCase();
    const list = manifest.cases.filter((c) => {
      if (categoryFilter !== 'all' && c.category !== categoryFilter) return false;
      if (verdictFilter !== 'all' && c.verifiedDecision !== verdictFilter) return false;
      if (complexityFilter !== 'all' && c.complexity !== complexityFilter) return false;
      if (q) {
        const haystack = `${c.caseId} ${c.title} ${c.summary} ${c.category} ${c.tags.join(' ')}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'title') return a.title.localeCompare(b.title);
      if (sortBy === 'date') return b.asOfDate.localeCompare(a.asOfDate) || a.caseId.localeCompare(b.caseId);
      return a.caseId.localeCompare(b.caseId);
    });
  }, [manifest, query, categoryFilter, verdictFilter, complexityFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filteredCases.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pageItems = filteredCases.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [query, categoryFilter, verdictFilter, complexityFilter, sortBy]);

  const handleOpenCase = async (caseId: string) => {
    setLoadingCaseId(caseId);
    setCaseError(null);
    try {
      const res = await fetch(apiUrl(`/api/demo-library/${encodeURIComponent(caseId)}`));
      if (!res.ok) {
        throw new Error('Could not open demonstration case.');
      }
      const data = (await res.json()) as DemoCaseDetailResponse;
      setSelectedDetail(data);
    } catch {
      setCaseError(`Could not open ${caseId}. Please try again.`);
    } finally {
      setLoadingCaseId(null);
    }
  };

  if (selectedDetail) {
    return <DemoCaseExplorer data={selectedDetail} onBack={() => setSelectedDetail(null)} />;
  }

  return (
    <div className="space-y-8">
      {/* Masthead */}
      <header className="flex flex-col gap-4 border-b border-line pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-[#8a5a12] dark:text-[#e0ae5e]">
            Simulated · Read-only reference corpus
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-ink">
            Demo Library
          </h1>
          <p className="text-sm text-ink-muted leading-relaxed">
            Explore 50 complete, engine-verified investigations across seven decision categories. Demonstration cases remain isolated from your saved personal history.
          </p>
        </div>
        {manifest && (
          <div className="text-xs text-ink-muted lg:text-right shrink-0 space-y-0.5 tabular-nums">
            <div>
              Dataset <span className="font-mono text-ink">v{manifest.datasetVersion}</span>
            </div>
            <div>
              {manifest.totalCases} cases · {manifest.totalDocuments} documents
            </div>
          </div>
        )}
      </header>

      {loading && (
        <p className="py-12 text-center text-sm text-ink-muted">Loading demonstration library…</p>
      )}

      {error && (
        <p role="alert" className="text-xs text-[#8c2323] dark:text-[#e07a7a]">
          {error}
        </p>
      )}

      {caseError && (
        <p role="alert" className="text-xs text-[#8c2323] dark:text-[#e07a7a]">
          {caseError}
        </p>
      )}

      {manifest && !loading && (
        <>
          {/* Calm Inline Summary Strip */}
          <dl className="grid grid-cols-2 gap-y-5 gap-x-6 border-b border-line pb-6 sm:grid-cols-3 lg:grid-cols-6">
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Total cases</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">
                {manifest.totalCases}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Documents</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-ink">
                {manifest.totalDocuments}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Eligible</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#1b4332] dark:text-[#6ab592]">
                {manifest.verdictCounts.eligible}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Not eligible</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#8c2323] dark:text-[#e07a7a]">
                {manifest.verdictCounts.ineligible}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Insufficient</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#8a5a12] dark:text-[#e0ae5e]">
                {manifest.verdictCounts.insufficient_info}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Challenging</dt>
              <dd className="mt-1 font-display text-2xl font-semibold tabular-nums text-accent">
                {manifest.challengingCaseCount}
              </dd>
            </div>
          </dl>

          {/* Search & Filters */}
          <div className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
              <div className="lg:col-span-2 relative">
                <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by title, ID, or keyword…"
                  aria-label="Search demonstration investigations"
                  className={`${CONTROL_CLASS} w-full pl-9`}
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'all' | DemoCategory)}
                aria-label="Filter by category"
                className={CONTROL_CLASS}
              >
                <option value="all">All categories</option>
                {CATEGORY_OPTIONS.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <select
                value={verdictFilter}
                onChange={(e) => setVerdictFilter(e.target.value as 'all' | DecisionType)}
                aria-label="Filter by verdict"
                className={CONTROL_CLASS}
              >
                <option value="all">All verdicts</option>
                <option value="eligible">Eligible</option>
                <option value="ineligible">Not Eligible</option>
                <option value="insufficient_info">Insufficient Evidence</option>
              </select>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={complexityFilter}
                  onChange={(e) => setComplexityFilter(e.target.value as 'all' | DemoComplexity)}
                  aria-label="Filter by complexity"
                  className={CONTROL_CLASS}
                >
                  <option value="all">Any level</option>
                  <option value="standard">Standard</option>
                  <option value="intermediate">Intermediate</option>
                  <option value="challenging">Challenging</option>
                </select>

                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as 'id' | 'title' | 'date')}
                  aria-label="Sort investigations"
                  className={CONTROL_CLASS}
                >
                  <option value="id">Sort: ID</option>
                  <option value="title">Sort: Title</option>
                  <option value="date">Sort: Date</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between text-xs text-ink-muted">
              <span className="tabular-nums">
                Showing {filteredCases.length} of {manifest.totalCases} simulated investigations
              </span>
              {(query || categoryFilter !== 'all' || verdictFilter !== 'all' || complexityFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setCategoryFilter('all');
                    setVerdictFilter('all');
                    setComplexityFilter('all');
                  }}
                  className="font-medium text-accent hover:underline"
                >
                  Reset filters
                </button>
              )}
            </div>
          </div>

          {/* Open Ledger Table */}
          <div>
            {pageItems.length === 0 ? (
              <p className="py-12 text-center text-sm text-ink-muted border-t border-b border-line">
                No demonstration cases match the selected filters.
              </p>
            ) : (
              <div className="overflow-x-auto border-t border-b border-line">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-ink-muted">
                      <th className="py-3 pr-4 font-medium whitespace-nowrap">Case ID</th>
                      <th className="py-3 pr-4 font-medium">Investigation</th>
                      <th className="py-3 pr-4 font-medium whitespace-nowrap">Category</th>
                      <th className="py-3 pr-4 font-medium whitespace-nowrap">Verdict</th>
                      <th className="py-3 pr-4 font-medium whitespace-nowrap text-right">Docs</th>
                      <th className="py-3 pr-4 font-medium whitespace-nowrap">Date</th>
                      <th className="py-3 font-medium whitespace-nowrap text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {pageItems.map((item) => (
                      <tr
                        key={item.caseId}
                        className="hover:bg-surface-subtle/60 transition-colors"
                      >
                        <td className="py-4 pr-4 font-mono font-medium text-accent whitespace-nowrap align-top">
                          {item.caseId}
                        </td>
                        <td className="py-4 pr-4 min-w-[260px] align-top">
                          <div className="font-medium text-ink leading-snug">
                            {item.title}
                          </div>
                          <p className="text-ink-muted mt-0.5 leading-relaxed line-clamp-2">
                            {item.summary}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-[11px] text-ink-muted">
                            <span className="text-[#8a5a12] dark:text-[#e0ae5e]">Simulated</span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize">{item.complexity}</span>
                            {item.outcomeGroup === 'exception_or_conflict' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Exception / Conflict</span>
                              </>
                            )}
                          </div>
                        </td>
                        <td className="py-4 pr-4 text-ink-muted align-top">
                          {item.category}
                        </td>
                        <td className="py-4 pr-4 whitespace-nowrap align-top">
                          <span className={`font-medium ${verdictToneClass(item.verifiedDecision)}`}>
                            {verdictLabel(item.verifiedDecision)}
                          </span>
                        </td>
                        <td className="py-4 pr-4 text-right font-mono tabular-nums text-ink-muted whitespace-nowrap align-top">
                          {item.documentCount}
                        </td>
                        <td className="py-4 pr-4 font-mono tabular-nums text-ink-muted whitespace-nowrap align-top">
                          {item.asOfDate}
                        </td>
                        <td className="py-4 text-right whitespace-nowrap align-top">
                          <button
                            type="button"
                            disabled={loadingCaseId === item.caseId}
                            onClick={() => void handleOpenCase(item.caseId)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline disabled:opacity-50"
                          >
                            {loadingCaseId === item.caseId ? 'Opening…' : 'Open'}
                            <ArrowRight className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* Pagination */}
            {filteredCases.length > PAGE_SIZE && (
              <div className="flex items-center justify-between pt-4 text-xs text-ink-muted">
                <span className="tabular-nums">
                  Page {currentPage} of {totalPages}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="btn-secondary py-1.5 px-2.5 disabled:opacity-40"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                    Previous
                  </button>
                  <button
                    type="button"
                    disabled={currentPage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="btn-secondary py-1.5 px-2.5 disabled:opacity-40"
                  >
                    Next
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
