import { Fragment, useState } from 'react';
import { CheckCircle2, FlaskConical, Play, RotateCcw, Shield, ShieldCheck, XCircle } from 'lucide-react';
import { apiUrl } from '../lib/api.ts';
import type { EvaluationRunSummaryRecord } from '../lib/firestoreStore.ts';
import type { IndependentEvaluationReport } from '../tests/independentEvalSuite.ts';
import type { IntegrityAuditReport } from '../tests/integritySuite.ts';
import type { ReliabilityRunReport } from '../tests/reliabilitySuite.ts';
import type { ScoredTestResult, TestCaseDefinition } from '../tests/testSuite.ts';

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
  onSaveEvalRun?: (run: Omit<EvaluationRunSummaryRecord, 'id' | 'ownerId' | 'timestamp'>) => Promise<void>;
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
  onSaveEvalRun,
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
  const [reliabilityError, setReliabilityError] = useState<string | null>(null);

  const [integrityReport, setIntegrityReport] = useState<IntegrityAuditReport | null>(null);
  const [runningIntegrity, setRunningIntegrity] = useState(false);
  const [integrityError, setIntegrityError] = useState<string | null>(null);

  const [independentSeed, setIndependentSeed] = useState(20261218);
  const [independentReport, setIndependentReport] = useState<IndependentEvaluationReport | null>(null);
  const [runningIndependent, setRunningIndependent] = useState(false);
  const [independentError, setIndependentError] = useState<string | null>(null);

  const runIntegrityAudit = async () => {
    setRunningIntegrity(true);
    setIntegrityError(null);
    try {
      const res = await fetch(apiUrl('/api/tests/integrity/run'), { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setIntegrityError(err.error || `HTTP ${res.status}`);
        return;
      }
      const data = (await res.json()) as IntegrityAuditReport;
      setIntegrityReport(data);
      if (onSaveEvalRun) {
        void onSaveEvalRun({
          suiteType: 'integrity',
          totalCases: data.totalChecks,
          passedCases: data.passedChecks,
          failedCases: data.totalChecks - data.passedChecks,
          passRate: data.totalChecks > 0 ? Math.round((data.passedChecks / data.totalChecks) * 100) : 0,
          avgLatencyMs: data.avgLatencyMs,
          seed: 0,
          notes: `Citations ${data.citationVerbatimRate}%, consistency ${data.consistencyRate}%`,
        });
      }
    } catch (err) {
      setIntegrityError(err instanceof Error ? err.message : 'Failed to run integrity audit.');
    } finally {
      setRunningIntegrity(false);
    }
  };

  const runReliabilityArena = async () => {
    setRunningReliability(true);
    setReliabilityError(null);
    try {
      const res = await fetch(apiUrl('/api/tests/reliability/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed: reliabilitySeed }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setReliabilityError(err.error || `HTTP ${res.status}`);
        return;
      }
      const data = (await res.json()) as ReliabilityRunReport;
      setReliabilityReport(data);
      if (onSaveEvalRun) {
        void onSaveEvalRun({
          suiteType: 'reliability',
          totalCases: data.totalCasesExecuted,
          passedCases: data.passedCases,
          failedCases: data.totalCasesExecuted - data.passedCases,
          passRate: data.decisionAccuracy,
          avgLatencyMs: data.avgProcessingTimeMs,
          seed: data.seed,
          notes: `Exact evidence ${data.exactEvidenceAccuracy}%`,
        });
      }
    } catch (err) {
      setReliabilityError(err instanceof Error ? err.message : 'Failed to run reliability arena.');
    } finally {
      setRunningReliability(false);
    }
  };

  const runIndependentEvaluation = async () => {
    setRunningIndependent(true);
    setIndependentError(null);
    try {
      const res = await fetch(apiUrl('/api/tests/independent/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seed: independentSeed }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setIndependentError(err.error || `HTTP ${res.status}`);
        return;
      }
      const data = (await res.json()) as IndependentEvaluationReport;
      setIndependentReport(data);
      if (onSaveEvalRun) {
        void onSaveEvalRun({
          suiteType: 'independent',
          totalCases: data.totalCases,
          passedCases: data.passedCases,
          failedCases: data.failedCases,
          passRate: data.decisionAccuracy,
          avgLatencyMs: data.avgLatencyMs,
          seed: data.seed,
          notes: `${data.categoryCount} categories, permutation invariance ${data.permutationInvarianceRate}%, offsets ${data.citationOffsetAccuracy}%`,
        });
      }
    } catch (err) {
      setIndependentError(err instanceof Error ? err.message : 'Failed to run independent evaluation.');
    } finally {
      setRunningIndependent(false);
    }
  };

  const resultMap = new Map((results ?? []).map((r) => [r.id, r]));
  const categories = [
    'all',
    'eligibility',
    'disqualification',
    'missing_info',
    'authority_resolution',
    'conflicts',
    'minimization',
    'validation',
    'security',
  ];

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
    <div className="space-y-10">
      {/* Masthead & Suite Controls */}
      <header className="border-b border-line pb-6 space-y-5">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
            Verification reference
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Reliability Arena &amp; Test Laboratory
          </h1>
          <p className="text-sm text-ink-muted">
            {cases.length} development benchmark cases, 135 reliability tests, integrity checks, and a separated 220-case independent adversarial suite.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRunAll}
            disabled={running}
            className="btn-primary whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Play className="h-3.5 w-3.5" />
            {running ? 'Running core tests…' : `Run ${cases.length} core tests`}
          </button>

          <button
            type="button"
            onClick={() => void runReliabilityArena()}
            disabled={runningReliability}
            className="btn-secondary whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <Shield className="h-3.5 w-3.5" />
            {runningReliability ? 'Running 135 tests…' : '135-case reliability arena'}
          </button>

          <button
            type="button"
            onClick={() => void runIntegrityAudit()}
            disabled={runningIntegrity}
            className="btn-secondary whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            {runningIntegrity ? 'Checking integrity…' : 'Integrity audit'}
          </button>

          <button
            type="button"
            onClick={() => void runIndependentEvaluation()}
            disabled={runningIndependent}
            className="btn-secondary whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FlaskConical className="h-3.5 w-3.5" />
            {runningIndependent ? 'Running 220 unseen…' : '220-case independent eval'}
          </button>
        </div>
      </header>

      {reliabilityError && (
        <p role="alert" className="text-xs text-[#8c2323] dark:text-[#e07a7a]">
          Reliability arena failed: {reliabilityError}
        </p>
      )}

      {integrityError && (
        <p role="alert" className="text-xs text-[#8c2323] dark:text-[#e07a7a]">
          Integrity audit failed: {integrityError}
        </p>
      )}

      {independentError && (
        <p role="alert" className="text-xs text-[#8c2323] dark:text-[#e07a7a]">
          Independent evaluation failed: {independentError}
        </p>
      )}

      {/* Independent Adversarial Evaluation Report */}
      {independentReport && (
        <section className="space-y-5 border-b border-line pb-10">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">
                Unseen adversarial corpus · Separated from dev benchmarks
              </p>
              <h2 className="font-display text-2xl font-medium text-ink mt-0.5">
                Independent evaluation ({independentReport.passedCases}/{independentReport.totalCases} passed · {independentReport.categoryCount} categories)
              </h2>
              <p className="text-xs text-ink-muted mt-1 tabular-nums">
                Seed <span className="font-mono text-ink">{independentReport.seed}</span> · False eligible: {independentReport.falseEligibleCount} · False ineligible: {independentReport.falseIneligibleCount} · Invalid responses: {independentReport.invalidResponseCount} · Avg latency: {independentReport.avgLatencyMs}ms
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="ind-seed" className="text-xs text-ink-muted">Seed</label>
              <input
                id="ind-seed"
                type="number"
                value={independentSeed}
                onChange={(e) => setIndependentSeed(Number(e.target.value) || 20261218)}
                className="w-28 rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-6 border-t border-b border-line py-4 md:grid-cols-3 lg:grid-cols-5">
            <div>
              <dt className="text-[11px] text-ink-muted">Decision accuracy</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-[#1b4332] dark:text-[#6ab592] tabular-nums">
                {independentReport.decisionAccuracy}%
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Exact evidence</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-accent tabular-nums">
                {independentReport.exactEvidenceAccuracy}%
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Permutation invariance</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                {independentReport.permutationInvarianceRate}%
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Citation offsets</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-[#1b4332] dark:text-[#6ab592] tabular-nums">
                {independentReport.citationOffsetAccuracy}%
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Avg latency</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                {independentReport.avgLatencyMs}ms
              </dd>
            </div>
          </dl>

          <div className="overflow-x-auto max-h-80 overflow-y-auto border-b border-line">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-canvas">
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-2 pr-4 font-medium">Unseen category</th>
                  <th className="py-2 pr-4 font-medium text-right">Passed / Total</th>
                  <th className="py-2 pr-4 font-medium text-right">Decision</th>
                  <th className="py-2 pr-4 font-medium text-right">Exact evidence</th>
                  <th className="py-2 font-medium text-right">Order invariant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {independentReport.categories.map((cat) => (
                  <tr key={cat.category}>
                    <td className="py-2 pr-4 font-mono text-ink">{cat.category}</td>
                    <td className="py-2 pr-4 font-mono text-right text-ink-muted tabular-nums">
                      {cat.passed}/{cat.total}
                    </td>
                    <td className="py-2 pr-4 font-mono text-right text-[#1b4332] dark:text-[#6ab592] tabular-nums">
                      {cat.decisionAccuracy}%
                    </td>
                    <td className="py-2 pr-4 font-mono text-right text-accent tabular-nums">
                      {cat.exactEvidenceAccuracy}%
                    </td>
                    <td className="py-2 font-mono text-right text-ink tabular-nums">
                      {cat.permutationInvariance}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {independentReport.failures.length > 0 && (
            <div className="rounded-md bg-surface-subtle p-4 space-y-1.5 text-xs">
              <div className="font-semibold text-[#8c2323] dark:text-[#e07a7a]">
                Failures detected ({independentReport.failures.length})
              </div>
              {independentReport.failures.slice(0, 10).map((f) => (
                <div key={f.id} className="font-mono text-[11px] text-ink">
                  {f.id} [{f.category}]:{' '}
                  {f.failureReason ||
                    `expected ${f.expectedDecision} [${f.expectedEvidence.join(',')}], got ${f.actualDecision} [${f.actualEvidence.join(',')}]`}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Integrity Audit Report */}
      {integrityReport && (
        <section className="space-y-4 border-b border-line pb-10">
          <div>
            <h2 className="font-display text-2xl font-medium text-ink">
              Integrity, citation &amp; boundary-date audit ({integrityReport.passedChecks}/{integrityReport.totalChecks} passed)
            </h2>
            <p className="text-xs text-ink-muted mt-1 tabular-nums">
              Verbatim citations: {integrityReport.citationVerbatimRate}% · Reversed-order consistency: {integrityReport.consistencyRate}% · Boundary dates: {integrityReport.boundaryDateAccuracy}% · Avg latency: {integrityReport.avgLatencyMs}ms
            </p>
          </div>
          <div className="overflow-x-auto border-t border-b border-line">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-2.5 pr-4 font-medium">ID</th>
                  <th className="py-2.5 pr-4 font-medium">Category</th>
                  <th className="py-2.5 pr-4 font-medium">Check</th>
                  <th className="py-2.5 pr-4 font-medium">Actual</th>
                  <th className="py-2.5 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {integrityReport.results.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 pr-4 font-mono text-accent whitespace-nowrap">{r.id}</td>
                    <td className="py-2.5 pr-4 font-mono text-ink-muted whitespace-nowrap">{r.category}</td>
                    <td className="py-2.5 pr-4 text-ink">{r.title}</td>
                    <td className="py-2.5 pr-4 font-mono text-ink-muted">{r.actual}</td>
                    <td
                      className={`py-2.5 font-medium text-right whitespace-nowrap ${
                        r.passed
                          ? 'text-[#1b4332] dark:text-[#6ab592]'
                          : 'text-[#8c2323] dark:text-[#e07a7a]'
                      }`}
                    >
                      {r.passed ? 'Pass' : 'Fail'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Reliability Arena Report */}
      {reliabilityReport && (
        <section className="space-y-5 border-b border-line pb-10">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 className="font-display text-2xl font-medium text-ink">
                Reliability arena ({reliabilityReport.totalCasesExecuted} deterministic cases)
              </h2>
              <p className="text-xs text-ink-muted mt-1">
                Seed <span className="font-mono text-ink">{reliabilityReport.seed}</span> · Avg latency:{' '}
                <span className="font-mono text-ink tabular-nums">{reliabilityReport.avgProcessingTimeMs}ms</span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="rel-seed" className="text-xs text-ink-muted">Seed</label>
              <input
                id="rel-seed"
                type="number"
                value={reliabilitySeed}
                onChange={(e) => setReliabilitySeed(Number(e.target.value) || 20260901)}
                className="w-28 rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>
          </div>

          <dl className="grid grid-cols-2 gap-6 border-t border-b border-line py-4 md:grid-cols-3 lg:grid-cols-6">
            <div>
              <dt className="text-[11px] text-ink-muted">Total executed</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                {reliabilityReport.passedCases}/{reliabilityReport.totalCasesExecuted}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Decision accuracy</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-[#1b4332] dark:text-[#6ab592] tabular-nums">
                {reliabilityReport.decisionAccuracy}%
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Exact evidence</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-accent tabular-nums">
                {reliabilityReport.exactEvidenceAccuracy}%
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Invalid responses</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                {reliabilityReport.invalidResponseCount}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Regression failures</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                {reliabilityReport.regressionFailures}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] text-ink-muted">Avg latency</dt>
              <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
                {reliabilityReport.avgProcessingTimeMs}ms
              </dd>
            </div>
          </dl>

          <div className="overflow-x-auto border-b border-line">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-2 pr-4 font-medium">Coverage category</th>
                  <th className="py-2 pr-4 font-medium text-right">Passed / Total</th>
                  <th className="py-2 pr-4 font-medium text-right">Decision acc.</th>
                  <th className="py-2 pr-4 font-medium text-right">Exact evidence</th>
                  <th className="py-2 font-medium text-right">Avg time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {reliabilityReport.categoryBreakdown.map((cat) => (
                  <tr key={cat.category}>
                    <td className="py-2 pr-4 font-mono text-ink">{cat.category}</td>
                    <td className="py-2 pr-4 font-mono text-right text-ink-muted tabular-nums">
                      {cat.passed}/{cat.total}
                    </td>
                    <td className="py-2 pr-4 font-mono text-right text-[#1b4332] dark:text-[#6ab592] tabular-nums">
                      {cat.decisionAccuracy}%
                    </td>
                    <td className="py-2 pr-4 font-mono text-right text-accent tabular-nums">
                      {cat.exactEvidenceAccuracy}%
                    </td>
                    <td className="py-2 font-mono text-right text-ink-muted tabular-nums">
                      {cat.avgTimeMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Core Benchmark Summary */}
      {summary && (
        <dl className="grid grid-cols-2 gap-6 border-b border-line pb-6 md:grid-cols-3 lg:grid-cols-6">
          <div>
            <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Decision accuracy</dt>
            <dd className="mt-1 font-display text-2xl font-semibold text-[#1b4332] dark:text-[#6ab592] tabular-nums">
              {summary.decisionAccuracy}%
            </dd>
            <dd className="text-[11px] text-ink-muted tabular-nums">
              {summary.passedTests} / {summary.totalTests} passed
            </dd>
          </div>

          <div>
            <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Precision</dt>
            <dd className="mt-1 font-display text-2xl font-semibold text-accent tabular-nums">
              {summary.averagePrecision}%
            </dd>
            <dd className="text-[11px] text-ink-muted">Exact ID match</dd>
          </div>

          <div>
            <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Recall</dt>
            <dd className="mt-1 font-display text-2xl font-semibold text-accent tabular-nums">
              {summary.averageRecall}%
            </dd>
            <dd className="text-[11px] text-ink-muted">Required coverage</dd>
          </div>

          <div>
            <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Benchmark score</dt>
            <dd className="mt-1 font-display text-2xl font-semibold text-ink tabular-nums">
              {summary.averageScore}/100
            </dd>
            <dd className="text-[11px] text-ink-muted">40 decision + 60 evidence</dd>
          </div>

          <div>
            <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">CW-001</dt>
            <dd className="mt-1 font-display text-2xl font-semibold text-[#1b4332] dark:text-[#6ab592] tabular-nums">
              {summary.demoCaseScore}/100
            </dd>
            <dd className="text-[11px] text-ink-muted">D1, D3, D5 exact</dd>
          </div>

          <div>
            <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Regression</dt>
            <dd className="mt-1 font-medium text-sm text-ink">
              {summary.regressionPassed ? 'Noise invariant OK' : 'Regression fail'}
            </dd>
            <dd className="text-[11px] text-ink-muted tabular-nums">
              Invalid: {summary.invalidResponseCount}
            </dd>
          </div>
        </dl>
      )}

      {/* Category Filter */}
      <div className="space-y-4">
        <div className="flex items-center gap-1 overflow-x-auto border-b border-line">
          {categories.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setFilterCategory(cat)}
              className={`px-3 py-2 text-xs whitespace-nowrap transition-colors border-b-2 -mb-px capitalize ${
                filterCategory === cat
                  ? 'border-accent font-medium text-ink'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              {cat.replace(/_/g, ' ')}
            </button>
          ))}
        </div>

        {/* Test Cases Table */}
        <div className="overflow-x-auto border-b border-line">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-ink-muted">
                <th className="py-3 pr-4 font-medium">ID</th>
                <th className="py-3 pr-4 font-medium">Test scenario</th>
                <th className="py-3 pr-4 font-medium">Expected</th>
                <th className="py-3 pr-4 font-medium">Actual</th>
                <th className="py-3 pr-4 font-medium text-right">Score</th>
                <th className="py-3 pr-4 font-medium text-right">Status</th>
                <th className="py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredCases.map((tc) => {
                const res = resultMap.get(tc.id);
                const isExpanded = expandedId === tc.id;

                return (
                  <Fragment key={tc.id}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : tc.id)}
                      className="hover:bg-surface-subtle/50 cursor-pointer transition-colors"
                    >
                      <td className="py-3 pr-4 font-mono font-medium text-accent whitespace-nowrap">
                        {tc.id}
                      </td>
                      <td className="py-3 pr-4 text-ink">{tc.title}</td>
                      <td className="py-3 pr-4 font-mono text-ink-muted whitespace-nowrap">
                        {tc.kind === 'validation_reject'
                          ? 'HTTP 400'
                          : `${tc.expectedDecision} · [${(tc.acceptedEvidenceSets?.[0] ?? []).join(', ')}]`}
                      </td>
                      <td className="py-3 pr-4 font-mono text-ink whitespace-nowrap">
                        {res
                          ? tc.kind === 'validation_reject'
                            ? res.passed
                              ? 'HTTP 400 Rejected'
                              : res.actualDecision
                            : `${res.actualDecision} · [${res.actualEvidence.join(', ')}]`
                          : 'Not run'}
                      </td>
                      <td className="py-3 pr-4 font-mono text-right text-ink tabular-nums whitespace-nowrap">
                        {res ? `${res.totalScore}/100` : '—'}
                      </td>
                      <td className="py-3 pr-4 text-right whitespace-nowrap">
                        {!res ? (
                          <span className="text-ink-muted">Pending</span>
                        ) : res.passed ? (
                          <span className="inline-flex items-center gap-1 text-[#1b4332] dark:text-[#6ab592] font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#8c2323] dark:text-[#e07a7a] font-medium">
                            <XCircle className="h-3.5 w-3.5" />
                            Fail
                          </span>
                        )}
                      </td>
                      <td className="py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => onRunSingle(tc.id)}
                            disabled={running}
                            className="text-accent hover:underline font-medium"
                          >
                            Run
                          </button>
                          {tc.kind !== 'validation_reject' && (
                            <button
                              type="button"
                              onClick={() => onLoadCaseIntoInvestigator(tc)}
                              className="text-ink-muted hover:text-ink"
                            >
                              Inspect
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr key={`${tc.id}-detail`} className="bg-surface-subtle/50">
                        <td colSpan={7} className="px-4 py-4">
                          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2 text-xs">
                            <div>
                              <div className="font-medium text-ink mb-1.5">Payload request</div>
                              <pre className="rounded-md border border-line bg-surface p-3 font-mono text-[11px] text-ink overflow-x-auto max-h-56">
                                {JSON.stringify(tc.request, null, 2)}
                              </pre>
                            </div>
                            <div className="space-y-2">
                              <div className="font-medium text-ink">Official scoring breakdown (40 + 60 = 100)</div>
                              {res ? (
                                <dl className="divide-y divide-line border-t border-b border-line">
                                  <div className="py-2 flex justify-between gap-4">
                                    <dt className="text-ink-muted">Decision points (max 40)</dt>
                                    <dd className="font-mono text-ink tabular-nums">{res.decisionPoints}</dd>
                                  </div>
                                  <div className="py-2 flex justify-between gap-4">
                                    <dt className="text-ink-muted">Expected vs submitted evidence</dt>
                                    <dd className="font-mono text-ink tabular-nums text-right">
                                      [{res.expectedEvidence.join(', ')}] vs [{res.actualEvidence.join(', ')}]
                                    </dd>
                                  </div>
                                  {(() => {
                                    const expSet = new Set(res.expectedEvidence);
                                    const subSet = new Set(res.actualEvidence);
                                    const matchingIds = res.actualEvidence.filter((id) => expSet.has(id));
                                    const denom = subSet.size + expSet.size;
                                    return (
                                      <div className="py-2 flex justify-between gap-4">
                                        <dt className="text-ink-muted">Official evidence formula</dt>
                                        <dd className="font-mono text-accent tabular-nums text-right">
                                          {denom > 0
                                            ? `120 × ${matchingIds.length} ÷ (${subSet.size} + ${expSet.size}) = ${res.evidencePoints} / 60`
                                            : `${res.evidencePoints} / 60`}
                                        </dd>
                                      </div>
                                    );
                                  })()}
                                  <div className="py-2 flex justify-between gap-4">
                                    <dt className="text-ink-muted">Precision / recall</dt>
                                    <dd className="font-mono text-ink tabular-nums">
                                      {Math.round(res.precision * 100)}% / {Math.round(res.recall * 100)}%
                                    </dd>
                                  </div>
                                  <div className="py-2 flex justify-between gap-4">
                                    <dt className="text-ink-muted">Execution time</dt>
                                    <dd className="font-mono text-ink tabular-nums">{res.executionTimeMs}ms</dd>
                                  </div>
                                </dl>
                              ) : (
                                <p className="text-ink-muted">Click Run to compute exact scoring breakdown.</p>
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
      </div>

      {/* Custom Test Case Runner */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-0.5">
            <h2 className="font-display text-2xl font-medium text-ink">Custom test case runner</h2>
            <p className="text-xs text-ink-muted">
              Execute arbitrary JSON payloads directly against the deterministic backend engine.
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
              className="btn-secondary"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              onClick={runCustomTest}
              disabled={runningCustom}
              className="btn-primary disabled:opacity-50"
            >
              {runningCustom ? 'Running…' : 'Execute custom test'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <textarea
            value={customJson}
            onChange={(e) => setCustomJson(e.target.value)}
            rows={10}
            className="w-full rounded-md border border-line bg-surface p-3.5 font-mono text-xs text-ink focus:border-accent focus:outline-none"
          />
          <div className="rounded-md border border-line bg-surface-subtle p-4 font-mono text-xs">
            <div className="text-ink-muted mb-2">Engine response</div>
            {customError ? (
              <pre className="text-[#8c2323] dark:text-[#e07a7a] whitespace-pre-wrap">{customError}</pre>
            ) : customOutput ? (
              <pre className="text-[#1b4332] dark:text-[#6ab592] whitespace-pre-wrap">{customOutput}</pre>
            ) : (
              <p className="text-ink-muted font-sans">Click &ldquo;Execute custom test&rdquo; to view output.</p>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
