import { useMemo, useState } from 'react';
import { ArrowRight, Search, Trash2 } from 'lucide-react';
import type { InvestigationDetails } from '../engine/types.ts';
import { verdictLabel, verdictToneClass } from '../lib/terminology.ts';
import type { DashboardInvestigationItem } from './DashboardView.tsx';
import type { PageId } from './Sidebar.tsx';

interface HistoryViewProps {
  investigations: DashboardInvestigationItem[];
  storageMode: 'cloud' | 'session';
  canDeleteItem: (item: DashboardInvestigationItem) => boolean;
  onDeleteInvestigation: (id: string) => Promise<string | null | void>;
  onOpenInvestigation: (item: DashboardInvestigationItem, targetPage: PageId) => void;
  onNavigate: (page: PageId) => void;
}

export function HistoryView({
  investigations,
  storageMode,
  canDeleteItem,
  onDeleteInvestigation,
  onOpenInvestigation,
  onNavigate,
}: HistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'all' | InvestigationDetails['decision']>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'case'>('newest');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = investigations.filter((item) => {
      if (decisionFilter !== 'all' && item.decision !== decisionFilter) return false;
      if (!q) return true;
      return (
        item.caseId.toLowerCase().includes(q) ||
        item.question.toLowerCase().includes(q) ||
        item.evidence.some((id) => id.toLowerCase().includes(q))
      );
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'oldest') return a.timestamp.localeCompare(b.timestamp);
      if (sortBy === 'case') return a.caseId.localeCompare(b.caseId);
      return b.timestamp.localeCompare(a.timestamp);
    });
  }, [investigations, searchQuery, decisionFilter, sortBy]);

  const handleConfirmDelete = async (id: string) => {
    setDeletingId(id);
    setDeleteError(null);
    try {
      const errMsg = await onDeleteInvestigation(id);
      if (typeof errMsg === 'string' && errMsg) {
        setDeleteError(errMsg);
      }
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Could not remove this saved record. Please try again.'
      );
    } finally {
      setDeletingId(null);
      setConfirmDeleteId(null);
    }
  };

  return (
    <div className="space-y-8">
      <header className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-line pb-6">
        <div className="space-y-1.5">
          <p className="text-xs text-ink-muted">
            {storageMode === 'cloud' ? 'Saved to your account' : 'Current session only'}
          </p>
          <h1 className="font-display text-3xl font-medium tracking-tight text-ink">
            Investigation archive
          </h1>
          <p className="text-sm text-ink-muted max-w-xl">
            Reopen any completed review to inspect its Decision Brief, supporting evidence, or original documents. Demonstration runs are excluded.
          </p>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('investigate')}
          className="btn-primary rounded-md px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0 self-start sm:self-end"
        >
          New Investigation
        </button>
      </header>

      {deleteError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-4 rounded-md border border-[#8c2323]/30 bg-[#f7eeee] dark:bg-[#e07a7a]/10 px-4 py-3 text-xs text-[#8c2323] dark:text-[#e07a7a]"
        >
          <span>{deleteError}</span>
          <button
            type="button"
            onClick={() => setDeleteError(null)}
            className="shrink-0 font-medium underline hover:no-underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {investigations.length > 0 && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-xs text-ink-muted tabular-nums">
            Showing {filtered.length} of {investigations.length} investigation{investigations.length === 1 ? '' : 's'}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search case or question…"
                aria-label="Search investigation history"
                className="rounded-md border border-line bg-surface pl-8 pr-3 py-1.5 text-xs text-ink placeholder:text-ink-muted/70 w-56"
              />
            </div>
            <select
              value={decisionFilter}
              onChange={(e) => setDecisionFilter(e.target.value as 'all' | InvestigationDetails['decision'])}
              aria-label="Filter history by verdict"
              className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="all">All verdicts</option>
              <option value="eligible">Eligible</option>
              <option value="ineligible">Not Eligible</option>
              <option value="insufficient_info">Insufficient Evidence</option>
            </select>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'case')}
              aria-label="Sort investigation history"
              className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="case">Case ID</option>
            </select>
          </div>
        </div>
      )}

      {investigations.length === 0 ? (
        <div className="py-16 text-center space-y-4 border-b border-line">
          <p className="font-display text-xl text-ink">No saved investigations yet</p>
          <p className="text-sm text-ink-muted max-w-md mx-auto">
            Start a new investigation to build your archive. Walkthrough and Demo Library runs remain separate from your personal history.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('investigate')}
            className="btn-primary rounded-md px-4 py-2 text-xs font-medium"
          >
            Start New Investigation
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-12 text-center text-sm text-ink-muted border-t border-b border-line">
          No investigations match your search or filter.
        </div>
      ) : (
        <div className="border-t border-line divide-y divide-line">
          {filtered.map((item) => {
            const isConfirming = confirmDeleteId === item.id;
            const canDelete = item.persisted && canDeleteItem(item);

            return (
              <article
                key={item.id}
                className="py-5 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-ink-muted">
                    <span className="font-mono font-medium text-ink">{item.caseId}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${verdictToneClass(item.decision)}`}>
                      {verdictLabel(item.decision)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.documentCount} docs</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.timestamp.slice(0, 10)}</span>
                    {item.evidence.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{item.evidence.join(', ')}</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-sm sm:text-base font-medium text-ink leading-snug">
                    {item.question}
                  </h2>
                </div>

                <div className="shrink-0">
                  {isConfirming ? (
                    <div className="flex items-center gap-3 text-xs">
                      <span className="text-ink-muted">Delete this record?</span>
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => void handleConfirmDelete(item.id)}
                        className="font-medium text-[#8c2323] dark:text-[#e07a7a] hover:underline disabled:opacity-50"
                      >
                        {deletingId === item.id ? 'Removing…' : 'Confirm'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="text-ink-muted hover:text-ink"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-center gap-4 text-xs">
                      <button
                        type="button"
                        onClick={() => onOpenInvestigation(item, 'report')}
                        className="inline-flex items-center gap-1 font-medium text-accent hover:underline whitespace-nowrap"
                      >
                        Open brief
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInvestigation(item, 'evidence')}
                        className="text-ink-muted hover:text-ink whitespace-nowrap"
                      >
                        Evidence
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenInvestigation(item, 'documents')}
                        className="text-ink-muted hover:text-ink whitespace-nowrap"
                      >
                        Docs
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          aria-label={`Delete saved investigation ${item.caseId}`}
                          className="text-ink-muted hover:text-[#8c2323] dark:hover:text-[#e07a7a] transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
