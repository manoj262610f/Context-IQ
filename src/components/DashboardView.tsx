import { useMemo, useState } from 'react';
import { ArrowRight, Cloud, HardDrive, Play, RefreshCw, Search, Trash2 } from 'lucide-react';
import type { AiInterpretationResult } from '../../server/geminiInterpreter.ts';
import type { ContextWarRequest, InvestigationDetails } from '../engine/types.ts';
import type { PageId } from './Sidebar.tsx';

export interface DashboardInvestigationItem {
  id: string;
  caseId: string;
  question: string;
  decision: InvestigationDetails['decision'];
  evidence: string[];
  documentCount: number;
  processingTimeMs: number;
  timestamp: string;
  source: 'api' | 'ui' | 'import' | 'backup_restore';
  usedAi: boolean;
  tags?: string[];
  persisted?: boolean;
  ownerId?: string;
  request?: ContextWarRequest;
  details: InvestigationDetails;
  aiInterpretation?: AiInterpretationResult | null;
}

export interface DashboardMetrics {
  totalInvestigations: number;
  eligibleCount: number;
  ineligibleCount: number;
  insufficientCount: number;
  avgProcessingTimeMs: number;
  avgEvidenceSize: number;
  testAccuracy: number | null;
  evidencePrecision: number | null;
  lastTestScore: number | null;
}

export interface HealthInfo {
  status: string;
  service?: string;
  engine: string;
  geminiConfigured: boolean;
  maxDocuments: number;
  maxEvidenceIds: number;
  recordedInvestigations: number;
}

interface DashboardViewProps {
  metrics: DashboardMetrics;
  investigations: DashboardInvestigationItem[];
  health: HealthInfo | null;
  loading: boolean;
  storageMode?: 'firestore' | 'session';
  canDeleteItem?: (item: DashboardInvestigationItem) => boolean;
  onDeleteInvestigation?: (id: string) => Promise<void>;
  onRefresh: () => void;
  onRunDemoCase: () => void;
  runningDemo: boolean;
  onNavigate: (page: PageId) => void;
  onInspectInvestigation: (item: DashboardInvestigationItem) => void;
}

function formatDecisionLabel(d: InvestigationDetails['decision']): string {
  if (d === 'eligible') return 'ELIGIBLE';
  if (d === 'ineligible') return 'NOT ELIGIBLE';
  return 'INSUFFICIENT EVIDENCE';
}

function decisionTextColor(d: InvestigationDetails['decision']): string {
  if (d === 'eligible') return 'text-emerald-700 dark:text-emerald-400';
  if (d === 'ineligible') return 'text-rose-700 dark:text-rose-400';
  return 'text-amber-700 dark:text-amber-400';
}

export function DashboardView({
  metrics,
  investigations,
  health,
  loading,
  storageMode = 'session',
  canDeleteItem,
  onDeleteInvestigation,
  onRefresh,
  onRunDemoCase,
  runningDemo,
  onNavigate,
  onInspectInvestigation,
}: DashboardViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [decisionFilter, setDecisionFilter] = useState<'all' | InvestigationDetails['decision']>('all');

  const total = metrics.totalInvestigations;
  const eligiblePct = total > 0 ? Math.round((metrics.eligibleCount / total) * 100) : 0;
  const ineligiblePct = total > 0 ? Math.round((metrics.ineligibleCount / total) * 100) : 0;
  const insufficientPct = total > 0 ? Math.max(0, 100 - eligiblePct - ineligiblePct) : 0;

  const filteredInvestigations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return investigations.filter((item) => {
      if (decisionFilter !== 'all' && item.decision !== decisionFilter) return false;
      if (!q) return true;
      return (
        item.caseId.toLowerCase().includes(q) ||
        item.question.toLowerCase().includes(q) ||
        item.evidence.some((id) => id.toLowerCase().includes(q)) ||
        (item.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [investigations, searchQuery, decisionFilter]);

  return (
    <div className="space-y-6">
      {/* Header Summary Banner */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-gradient-to-br dark:from-[#0D162B] dark:via-[#0B1222] dark:to-[#08101E] p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="space-y-2 max-w-2xl">
            <p className="text-xs font-medium text-cyan-700 dark:text-cyan-400">
              Evidence Intelligence · Campus Placement Eligibility Verification
            </p>
            <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Verify the facts. Resolve the conflicts. Prove the decision.
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Deterministic authority hierarchy, official correction chaining, verbatim source attribution, and exact combinatorial evidence minimization capped at 5 distinct records per verdict.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onRunDemoCase}
              disabled={runningDemo}
              className="inline-flex items-center gap-2 rounded-lg border border-cyan-600/30 dark:border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-sm font-medium text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <Play className="h-4 w-4" />
              {runningDemo ? 'Running Demo...' : 'Run Demo Case (CW-001)'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('investigate')}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              New Investigation
              <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Primary KPI Grid */}
      <section aria-label="Investigation Metrics">
        <div className="grid grid-cols-2 lg:grid-cols-6 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Total Investigations</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {loading ? '—' : metrics.totalInvestigations}
            </div>
            <div className="mt-1 text-xs text-slate-500">Recorded sessions</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Eligible Decisions</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              {loading ? '—' : metrics.eligibleCount}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">{eligiblePct}% of total</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Not Eligible</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
              {loading ? '—' : metrics.ineligibleCount}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">{ineligiblePct}% of total</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Insufficient Evidence</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-amber-700 dark:text-amber-400 tabular-nums">
              {loading ? '—' : metrics.insufficientCount}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">{insufficientPct}% of total</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Evidence Precision</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
              {metrics.evidencePrecision !== null ? `${metrics.evidencePrecision}%` : 'Not Run'}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {metrics.lastTestScore !== null ? `Score ${metrics.lastTestScore}/100` : 'Run Test Lab'}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
            <div className="text-xs text-slate-500 dark:text-slate-400">Avg Latency</div>
            <div className="mt-2 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
              {total > 0 ? `${metrics.avgProcessingTimeMs}ms` : '—'}
            </div>
            <div className="mt-1 text-xs text-slate-500 tabular-nums">
              {total > 0 ? `Avg ${metrics.avgEvidenceSize} docs cited` : 'Awaiting run'}
            </div>
          </div>
        </div>
      </section>

      {/* Distribution & System Health Split */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Decision Distribution & Evidence Efficiency
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Computed strictly from executed backend investigations.
              </p>
            </div>
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/70 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>

          {total === 0 ? (
            <div className="my-8 flex flex-col items-start justify-center rounded-lg border border-dashed border-slate-300 dark:border-slate-800 p-6">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-200">No investigations executed yet</p>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400">
                Run the canonical Demo Case (CW-001) or execute the 27-case Test Laboratory suite to populate live performance analytics.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={onRunDemoCase}
                  disabled={runningDemo}
                  className="rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
                >
                  Execute CW-001 Demo
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('tests')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  Open Reliability Arena
                </button>
              </div>
            </div>
          ) : (
            <div className="mt-6 space-y-5">
              <div>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-900">
                  {eligiblePct > 0 && (
                    <div
                      className="bg-emerald-500 transition-all"
                      style={{ width: `${eligiblePct}%` }}
                      title={`Eligible: ${eligiblePct}%`}
                    />
                  )}
                  {ineligiblePct > 0 && (
                    <div
                      className="bg-rose-500 transition-all"
                      style={{ width: `${ineligiblePct}%` }}
                      title={`Not Eligible: ${ineligiblePct}%`}
                    />
                  )}
                  {insufficientPct > 0 && (
                    <div
                      className="bg-amber-500 transition-all"
                      style={{ width: `${insufficientPct}%` }}
                      title={`Insufficient Evidence: ${insufficientPct}%`}
                    />
                  )}
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-6 text-xs tabular-nums">
                  <span className="text-emerald-700 dark:text-emerald-400">Eligible: {metrics.eligibleCount} ({eligiblePct}%)</span>
                  <span className="text-rose-700 dark:text-rose-400">Not Eligible: {metrics.ineligibleCount} ({ineligiblePct}%)</span>
                  <span className="text-amber-700 dark:text-amber-400">Insufficient: {metrics.insufficientCount} ({insufficientPct}%)</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800/80 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Average Evidence Set</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                    {metrics.avgEvidenceSize} / 5 max
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Benchmark Decision Accuracy</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                    {metrics.testAccuracy !== null ? `${metrics.testAccuracy}%` : 'Pending run'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">API Contract Endpoint</div>
                  <div className="mt-1 font-mono text-sm font-medium text-slate-800 dark:text-slate-200">
                    POST /api/context-war
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* System Health */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-6 flex flex-col justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">Engine Readiness</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Runtime constraints and deterministic safeguards.
            </p>
          </div>

          <dl className="mt-5 divide-y divide-slate-200 dark:divide-slate-800/80 text-sm">
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-600 dark:text-slate-400">Decision Engine</dt>
              <dd className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                {health?.status === 'ok' || health?.status === 'operational' ? 'Operational' : 'Checking'}
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-600 dark:text-slate-400">Optimization Mode</dt>
              <dd className="font-mono text-xs text-slate-800 dark:text-slate-200">Exact Subset (k ≤ 5)</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-600 dark:text-slate-400">Document Cap</dt>
              <dd className="font-mono text-xs text-slate-800 dark:text-slate-200 tabular-nums">
                {health?.maxDocuments ?? 30} docs / case
              </dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-600 dark:text-slate-400">Citation Grounding</dt>
              <dd className="font-mono text-xs text-slate-800 dark:text-slate-200">Verbatim Offset Verified</dd>
            </div>
            <div className="py-2.5 flex items-center justify-between gap-4">
              <dt className="text-slate-600 dark:text-slate-400">Gemini Interpreter</dt>
              <dd className={`font-mono text-xs ${health?.geminiConfigured ? 'text-cyan-700 dark:text-cyan-300' : 'text-slate-500 dark:text-slate-400'}`}>
                {health?.geminiConfigured ? 'Configured' : 'Standby (Optional)'}
              </dd>
            </div>
          </dl>
        </div>
      </section>

      {/* Recent Investigations Table with Search & Verdict Filter */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222]">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800/80">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">Recent Investigations</h2>
              <span className={`inline-flex items-center gap-1 text-[11px] font-mono ${storageMode === 'firestore' ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                {storageMode === 'firestore' ? <Cloud className="h-3.5 w-3.5" /> : <HardDrive className="h-3.5 w-3.5" />}
                {storageMode === 'firestore' ? 'Durable Cloud History' : 'Session History'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Search by case ID, question, evidence, or tag to reopen Document Intelligence and Evidence Reports.
            </p>
          </div>
          {investigations.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search case, question, ID..."
                  aria-label="Search recent investigations"
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] pl-8 pr-3 py-1.5 text-xs text-slate-900 dark:text-slate-200 placeholder:text-slate-400 dark:placeholder:text-slate-500 w-52"
                />
              </div>
              <select
                value={decisionFilter}
                onChange={(e) => setDecisionFilter(e.target.value as 'all' | InvestigationDetails['decision'])}
                aria-label="Filter investigations by verdict"
                className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] px-2.5 py-1.5 text-xs text-slate-800 dark:text-slate-200"
              >
                <option value="all">All Verdicts ({investigations.length})</option>
                <option value="eligible">Eligible</option>
                <option value="ineligible">Not Eligible</option>
                <option value="insufficient_info">Insufficient Evidence</option>
              </select>
            </div>
          )}
        </div>

        {investigations.length === 0 ? (
          <div className="px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
            No investigations recorded in this session yet.
          </div>
        ) : filteredInvestigations.length === 0 ? (
          <div className="px-6 py-8 text-center text-sm text-slate-500 dark:text-slate-400">
            No investigations match your current search or filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/80 text-xs text-slate-500 dark:text-slate-400">
                  <th className="px-6 py-3 font-medium">Case ID</th>
                  <th className="px-6 py-3 font-medium">Question</th>
                  <th className="px-6 py-3 font-medium">Verdict</th>
                  <th className="px-6 py-3 font-medium">Evidence</th>
                  <th className="px-6 py-3 font-medium text-right">Docs</th>
                  <th className="px-6 py-3 font-medium text-right">Latency</th>
                  <th className="px-6 py-3 font-medium text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {filteredInvestigations.map((item) => (
                  <tr
                    key={item.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-900/50 transition-colors cursor-pointer"
                    onClick={() => onInspectInvestigation(item)}
                  >
                    <td className="px-6 py-3 font-mono text-xs font-medium text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                      <div>{item.caseId}</div>
                      <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                        {item.persisted ? 'Saved' : 'Session'}
                      </div>
                    </td>
                    <td className="px-6 py-3 text-slate-800 dark:text-slate-200 max-w-md">
                      <div className="truncate">{item.question}</div>
                      {item.tags && item.tags.length > 0 && (
                        <div className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          {item.tags.map((t) => `#${t}`).join(' ')}
                        </div>
                      )}
                    </td>
                    <td className={`px-6 py-3 text-xs font-semibold whitespace-nowrap ${decisionTextColor(item.decision)}`}>
                      {formatDecisionLabel(item.decision)}
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      [{item.evidence.join(', ')}]
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 text-right tabular-nums">
                      {item.documentCount}
                    </td>
                    <td className="px-6 py-3 font-mono text-xs text-slate-500 dark:text-slate-400 text-right tabular-nums">
                      {item.processingTimeMs}ms
                    </td>
                    <td className="px-6 py-3 text-right">
                      <div className="inline-flex items-center gap-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onInspectInvestigation(item);
                          }}
                          className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:text-cyan-700 dark:hover:text-cyan-300 whitespace-nowrap"
                        >
                          Analyze
                        </button>
                        {item.persisted && onDeleteInvestigation && (!canDeleteItem || canDeleteItem(item)) && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void onDeleteInvestigation(item.id);
                            }}
                            aria-label={`Delete saved investigation ${item.caseId}`}
                            className="text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
