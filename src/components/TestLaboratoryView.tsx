import { Fragment, useState } from 'react';
import { CheckCircle2, Play, RotateCcw, Shield, XCircle } from 'lucide-react';
import { apiUrl } from '../lib/api.ts';
import { ReliabilityRunReport } from '../tests/reliabilitySuite.ts';
import { ScoredTestResult, TestCaseDefinition } from '../tests/testSuite.ts';

export interface TestRunSummary {
  totalTests: number;
  passedTests: number;
  failedTests: number;
  decisionAccuracy: number;
  averagePrecision: number;
  averageRecall: number;
  averageScore: number;
  invalidResponseCount: number;
  demoCaseScore: number;
  regressionPassed: boolean;
}

interface TestLaboratoryViewProps {
  cases: TestCaseDefinition[];
  results: ScoredTestResult[] | null;
  summary: TestRunSummary | null;
  running: boolean;
  onRunAll: () => Promise<void>;
  onRunSingle: (caseId: string) => Promise<void>;
  onLoadCaseIntoInvestigator: (tc: TestCaseDefinition) => void;
}

const DEFAULT_CUSTOM_JSON = JSON.stringify(
  {
    case_id: 'CUSTOM-01',
    question: 'Does Maya qualify for the Nexa placement drive?',
    documents: [
      { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: 'Minimum CGPA 7.0 and zero active backlogs.' },
      { id: 'D2', type: 'student_record', authority: 'official', content: 'Maya CGPA is 7.6.' },
      { id: 'D3', type: 'student_record', authority: 'official', content: 'Maya has zero active backlogs.' },
    ],
  },
  null,
  2
);

export function TestLaboratoryView({
  cases,
  results,
  summary,
  running,
  onRunAll,
  onRunSingle,
  onLoadCaseIntoInvestigator,
}: TestLaboratoryViewProps) {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [customJson, setCustomJson] = useState(DEFAULT_CUSTOM_JSON);
  const [customOutput, setCustomOutput] = useState<string | null>(null);
  const [customError, setCustomError] = useState<string | null>(null);
  const [runningCustom, setRunningCustom] = useState(false);

  const [reliabilitySeed, setReliabilitySeed] = useState(20260901);
  const [reliabilityReport, setReliabilityReport] = useState<ReliabilityRunReport | null>(null);
  const [runningReliability, setRunningReliability] = useState(false);

  const runReliabilityArena = async () => {
    setRunningReliability(true);
    try {
      const res = await fetch(apiUrl('/api/tests/reliability/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed: reliabilitySeed }),
      });
      if (res.ok) {
        setReliabilityReport(await res.json());
      }
    } finally {
      setRunningReliability(false);
    }
  };

  const resultMap = new Map((results ?? []).map((r) => [r.id, r]));
  const categories = ['all', 'eligibility', 'disqualification', 'missing_info', 'authority_resolution', 'conflicts', 'minimization', 'validation', 'security'];

  const filteredCases =
    filterCategory === 'all' ? cases : cases.filter((c) => c.category === filterCategory);

  const runCustomTest = async () => {
    setCustomError(null);
    setCustomOutput(null);
    setRunningCustom(true);
    try {
      const parsed = JSON.parse(customJson);
      const res = await fetch(apiUrl('/api/tests/custom'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ request: parsed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setCustomError(data.error || `HTTP ${res.status}`);
      } else {
        setCustomOutput(JSON.stringify(data.actual, null, 2));
      }
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : 'Invalid JSON or network error.');
    } finally {
      setRunningCustom(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Run Controls */}
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-semibold text-white">Reliability Arena & Test Laboratory</h1>
          <p className="text-xs text-slate-400 mt-0.5">
            {cases.length} core benchmark cases plus 108 seeded reliability stress tests (135 total) with permutation, noise, conflict, and validation checks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void runReliabilityArena()}
            disabled={runningReliability}
            className="inline-flex items-center gap-2 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-4 py-2.5 text-xs font-semibold text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50 whitespace-nowrap"
          >
            <Shield className="h-3.5 w-3.5" />
            {runningReliability ? 'Running 135 Tests...' : 'Run 135-Case Reliability Arena'}
          </button>

          <button
            type="button"
            onClick={onRunAll}
            disabled={running}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 transition-colors whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running Core Tests...' : `Run ${cases.length} Core Tests`}
          </button>
        </div>
      </section>

      {/* Reliability Arena Report */}
      {reliabilityReport && (
        <section className="rounded-xl border border-cyan-500/30 bg-[#0B1222] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Reliability Arena Execution Report ({reliabilityReport.totalCasesExecuted} Deterministic Cases)
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Deterministic Seed: <span className="font-mono text-cyan-300">{reliabilityReport.seed}</span> · Avg Latency:{' '}
                <span className="font-mono text-white tabular-nums">{reliabilityReport.avgProcessingTimeMs}ms</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="rel-seed" className="text-xs text-slate-400">Seed</label>
              <input
                id="rel-seed"
                type="number"
                value={reliabilitySeed}
                onChange={(e) => setReliabilitySeed(Number(e.target.value) || 20260901)}
                className="w-28 rounded-md border border-slate-800 bg-[#060B16] px-2.5 py-1 font-mono text-xs text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3">
              <div className="text-[11px] text-slate-400">Total Executed</div>
              <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                {reliabilityReport.passedCases}/{reliabilityReport.totalCasesExecuted}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3">
              <div className="text-[11px] text-slate-400">Decision Accuracy</div>
              <div className="mt-1 font-mono text-xl font-semibold text-emerald-400 tabular-nums">
                {reliabilityReport.decisionAccuracy}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3">
              <div className="text-[11px] text-slate-400">Exact Evidence Accuracy</div>
              <div className="mt-1 font-mono text-xl font-semibold text-cyan-300 tabular-nums">
                {reliabilityReport.exactEvidenceAccuracy}%
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3">
              <div className="text-[11px] text-slate-400">Invalid Responses</div>
              <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                {reliabilityReport.invalidResponseCount}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3">
              <div className="text-[11px] text-slate-400">Regression Failures</div>
              <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                {reliabilityReport.regressionFailures}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3">
              <div className="text-[11px] text-slate-400">Avg Latency</div>
              <div className="mt-1 font-mono text-xl font-semibold text-white tabular-nums">
                {reliabilityReport.avgProcessingTimeMs}ms
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="py-2 pr-4 font-medium">Coverage Category</th>
                  <th className="py-2 pr-4 font-medium text-right">Passed / Total</th>
                  <th className="py-2 pr-4 font-medium text-right">Decision Acc.</th>
                  <th className="py-2 pr-4 font-medium text-right">Exact Evidence Acc.</th>
                  <th className="py-2 font-medium text-right">Avg Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {reliabilityReport.categoryBreakdown.map((cat) => (
                  <tr key={cat.category}>
                    <td className="py-2 pr-4 font-mono text-slate-200">{cat.category}</td>
                    <td className="py-2 pr-4 font-mono text-right text-slate-300 tabular-nums">
                      {cat.passed}/{cat.total}
                    </td>
                    <td className="py-2 pr-4 font-mono text-right text-emerald-400 tabular-nums">
                      {cat.decisionAccuracy}%
                    </td>
                    <td className="py-2 pr-4 font-mono text-right text-cyan-300 tabular-nums">
                      {cat.exactEvidenceAccuracy}%
                    </td>
                    <td className="py-2 font-mono text-right text-slate-400 tabular-nums">
                      {cat.avgTimeMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Summary KPIs */}
      {summary && (
        <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
          <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-4">
            <div className="text-xs text-slate-400">Decision Accuracy</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
              {summary.decisionAccuracy}%
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              {summary.passedTests} / {summary.totalTests} passed
            </div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-4">
            <div className="text-xs text-slate-400">Evidence Precision</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">
              {summary.averagePrecision}%
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Exact ID match ratio</div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-4">
            <div className="text-xs text-slate-400">Evidence Recall</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-cyan-300 tabular-nums">
              {summary.averageRecall}%
            </div>
            <div className="mt-1 text-[11px] text-slate-500">Required proof coverage</div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-4">
            <div className="text-xs text-slate-400">Benchmark Score</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-white tabular-nums">
              {summary.averageScore} / 100
            </div>
            <div className="mt-1 text-[11px] text-slate-500">40 decision + 60 evidence</div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-4">
            <div className="text-xs text-slate-400">Demo Case (CW-001)</div>
            <div className="mt-1.5 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
              {summary.demoCaseScore} / 100
            </div>
            <div className="mt-1 text-[11px] text-slate-500">D1, D3, D5 exact match</div>
          </div>

          <div className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-4">
            <div className="text-xs text-slate-400">Regression & Invalid</div>
            <div className="mt-1.5 font-mono text-base font-semibold text-white tabular-nums">
              {summary.regressionPassed ? 'Noise Invariant OK' : 'Regression Fail'}
            </div>
            <div className="mt-1 text-[11px] text-slate-500 tabular-nums">
              Invalid responses: {summary.invalidResponseCount}
            </div>
          </div>
        </section>
      )}

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setFilterCategory(cat)}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
              filterCategory === cat
                ? 'bg-blue-600/20 text-cyan-300 border border-blue-500/40'
                : 'bg-[#0B1222] text-slate-400 border border-slate-800 hover:text-white'
            }`}
          >
            {cat.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      {/* Test Cases Table */}
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-800/80 text-slate-400">
                <th className="px-5 py-3 font-medium">ID</th>
                <th className="px-5 py-3 font-medium">Test Scenario</th>
                <th className="px-5 py-3 font-medium">Expected</th>
                <th className="px-5 py-3 font-medium">Actual</th>
                <th className="px-5 py-3 font-medium text-right">Score</th>
                <th className="px-5 py-3 font-medium text-right">Status</th>
                <th className="px-5 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {filteredCases.map((tc) => {
                const res = resultMap.get(tc.id);
                const isExpanded = expandedId === tc.id;

                return (
                  <Fragment key={tc.id}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : tc.id)}
                      className="hover:bg-slate-900/40 cursor-pointer"
                    >
                      <td className="px-5 py-3 font-mono font-semibold text-cyan-300 whitespace-nowrap">
                        {tc.id}
                      </td>
                      <td className="px-5 py-3 text-slate-200">{tc.title}</td>
                      <td className="px-5 py-3 font-mono text-slate-400 whitespace-nowrap">
                        {tc.kind === 'validation_reject'
                          ? 'HTTP 400'
                          : `${tc.expectedDecision} · [${(tc.acceptedEvidenceSets?.[0] ?? []).join(', ')}]`}
                      </td>
                      <td className="px-5 py-3 font-mono text-slate-300 whitespace-nowrap">
                        {res
                          ? tc.kind === 'validation_reject'
                            ? res.passed
                              ? 'HTTP 400 Rejected'
                              : res.actualDecision
                            : `${res.actualDecision} · [${res.actualEvidence.join(', ')}]`
                          : 'Not run'}
                      </td>
                      <td className="px-5 py-3 font-mono text-right text-white tabular-nums whitespace-nowrap">
                        {res ? `${res.totalScore}/100` : '—'}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {!res ? (
                          <span className="text-slate-500">Pending</span>
                        ) : res.passed ? (
                          <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-rose-400 font-medium">
                            <XCircle className="h-3.5 w-3.5" />
                            Fail
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => onRunSingle(tc.id)}
                            disabled={running}
                            className="text-blue-400 hover:text-cyan-300 font-medium"
                          >
                            Run
                          </button>
                          {tc.kind !== 'validation_reject' && (
                            <button
                              type="button"
                              onClick={() => onLoadCaseIntoInvestigator(tc)}
                              className="text-slate-400 hover:text-white"
                            >
                              Inspect
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr key={`${tc.id}-detail`} className="bg-[#060B16]">
                        <td colSpan={7} className="px-5 py-4">
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                            <div>
                              <div className="font-semibold text-slate-300 mb-1">Payload Request</div>
                              <pre className="rounded-lg border border-slate-800 bg-[#0B1222] p-3 font-mono text-[11px] text-slate-300 overflow-x-auto max-h-56">
                                {JSON.stringify(tc.request, null, 2)}
                              </pre>
                            </div>
                            <div className="space-y-2">
                              <div className="font-semibold text-slate-300">Scoring Breakdown</div>
                              {res ? (
                                <dl className="divide-y divide-slate-800/80 rounded-lg border border-slate-800 bg-[#0B1222] p-3">
                                  <div className="py-1.5 flex justify-between">
                                    <dt className="text-slate-400">Decision Points (max 40)</dt>
                                    <dd className="font-mono text-white tabular-nums">{res.decisionPoints}</dd>
                                  </div>
                                  <div className="py-1.5 flex justify-between">
                                    <dt className="text-slate-400">Evidence Points (max 60)</dt>
                                    <dd className="font-mono text-cyan-300 tabular-nums">{res.evidencePoints}</dd>
                                  </div>
                                  <div className="py-1.5 flex justify-between">
                                    <dt className="text-slate-400">Precision / Recall</dt>
                                    <dd className="font-mono text-slate-200 tabular-nums">
                                      {Math.round(res.precision * 100)}% / {Math.round(res.recall * 100)}%
                                    </dd>
                                  </div>
                                  <div className="py-1.5 flex justify-between">
                                    <dt className="text-slate-400">Execution Time</dt>
                                    <dd className="font-mono text-slate-200 tabular-nums">{res.executionTimeMs}ms</dd>
                                  </div>
                                </dl>
                              ) : (
                                <p className="text-slate-500">Click Run to compute exact scoring breakdown.</p>
                              )}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Custom Test Case Runner */}
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-white">Custom Test Case Runner</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Execute arbitrary JSON payloads directly against the backend deterministic engine.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCustomJson(DEFAULT_CUSTOM_JSON);
                setCustomOutput(null);
                setCustomError(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={runCustomTest}
              disabled={runningCustom}
              className="rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-500 disabled:opacity-50"
            >
              {runningCustom ? 'Running...' : 'Execute Custom Test'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <textarea
            value={customJson}
            onChange={(e) => setCustomJson(e.target.value)}
            rows={10}
            className="w-full rounded-lg border border-slate-800 bg-[#060B16] p-3 font-mono text-xs text-slate-200 focus:border-cyan-400 focus:outline-none"
          />
          <div className="rounded-lg border border-slate-800 bg-[#060B16] p-3 font-mono text-xs">
            <div className="text-slate-400 mb-2">Engine Response</div>
            {customError ? (
              <pre className="text-rose-400 whitespace-pre-wrap">{customError}</pre>
            ) : customOutput ? (
              <pre className="text-emerald-300 whitespace-pre-wrap">{customOutput}</pre>
            ) : (
              <p className="text-slate-500">Click Execute Custom Test to view output.</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
