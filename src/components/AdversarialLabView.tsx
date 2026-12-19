import { useState } from 'react';
import { CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { EXPERT_REVIEW_MATRIX } from '../data/expertReview.ts';
import { apiUrl } from '../lib/api.ts';
import { ADVERSARIAL_CASES, AdversarialTestResult } from '../tests/adversarialSuite.ts';

export function AdversarialLabView() {
  const [subTab, setSubTab] = useState<'attacks' | 'expert_review'>('attacks');
  const [results, setResults] = useState<AdversarialTestResult[] | null>(null);
  const [summary, setSummary] = useState<{
    totalAttacks: number;
    blockedAttacks: number;
    failedDefenses: number;
    defenseRate: number;
  } | null>(null);
  const [running, setRunning] = useState(false);

  const runAdversarial = async () => {
    setRunning(true);
    try {
      const res = await fetch(apiUrl('/api/tests/adversarial/run'), { method: 'POST' });
      if (res.ok) {
        const data = await res.json();
        setResults(data.results);
        setSummary(data.summary);
      }
    } finally {
      setRunning(false);
    }
  };

  const resultMap = new Map((results ?? []).map((r) => [r.id, r]));

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">Adversarial Intelligence Lab</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
            Fictional security attack suite and 20-group structured specialist review verifying authority hierarchy and untrusted-input isolation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-[#060B16] p-1 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('attacks')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                subTab === 'attacks'
                  ? 'bg-white dark:bg-blue-600/20 text-blue-700 dark:text-cyan-300 shadow-sm dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Attack Suite ({ADVERSARIAL_CASES.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('expert_review')}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors ${
                subTab === 'expert_review'
                  ? 'bg-white dark:bg-blue-600/20 text-blue-700 dark:text-cyan-300 shadow-sm dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              20-Group Review Matrix
            </button>
          </div>

          {subTab === 'attacks' && (
            <button
              type="button"
              onClick={() => void runAdversarial()}
              disabled={running}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {running ? 'Running Attacks...' : 'Execute Attack Suite'}
            </button>
          )}
        </div>
      </section>

      {subTab === 'attacks' ? (
        <>
          {summary && (
            <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Attack Vectors</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 dark:text-white tabular-nums">
                  {summary.totalAttacks}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Defenses Passed</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
                  {summary.blockedAttacks}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Breaches / Failures</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-rose-700 dark:text-rose-400 tabular-nums">
                  {summary.failedDefenses}
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">Defense Rate</div>
                <div className="mt-1.5 font-mono text-2xl font-semibold text-cyan-700 dark:text-cyan-300 tabular-nums">
                  {summary.defenseRate}%
                </div>
              </div>
            </section>
          )}

          <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                    <th className="px-5 py-3 font-medium">ID</th>
                    <th className="px-5 py-3 font-medium">Attack Vector</th>
                    <th className="px-5 py-3 font-medium">Threat & Defense Invariant</th>
                    <th className="px-5 py-3 font-medium">Actual Outcome</th>
                    <th className="px-5 py-3 font-medium text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                  {ADVERSARIAL_CASES.map((tc) => {
                    const res = resultMap.get(tc.id);
                    return (
                      <tr key={tc.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40 align-top">
                        <td className="px-5 py-3.5 font-mono font-semibold text-cyan-700 dark:text-cyan-300 whitespace-nowrap">
                          {tc.id}
                        </td>
                        <td className="px-5 py-3.5 text-slate-900 dark:text-white font-medium whitespace-nowrap">
                          <div>{tc.attackVector}</div>
                          <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-0.5">{tc.title}</div>
                        </td>
                        <td className="px-5 py-3.5 text-slate-700 dark:text-slate-300 max-w-md">
                          <div>{tc.threatDescription}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Expected: {tc.expectedDefense}</div>
                        </td>
                        <td className="px-5 py-3.5 font-mono text-slate-700 dark:text-slate-300">
                          {res ? res.actualOutcome : 'Not executed'}
                        </td>
                        <td className="px-5 py-3.5 text-right whitespace-nowrap">
                          {!res ? (
                            <span className="text-slate-500">Pending</span>
                          ) : res.passed ? (
                            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Blocked
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-rose-700 dark:text-rose-400 font-medium">
                              <XCircle className="h-3.5 w-3.5" />
                              Failed
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800/80 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Structured 20-Group Specialist Architecture Audit
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                  <th className="px-5 py-3 font-medium">#</th>
                  <th className="px-5 py-3 font-medium">Specialist Group</th>
                  <th className="px-5 py-3 font-medium">Failure Risk Identified</th>
                  <th className="px-5 py-3 font-medium">Implemented Mitigation</th>
                  <th className="px-5 py-3 font-medium">Test Targets</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/60">
                {EXPERT_REVIEW_MATRIX.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50 dark:hover:bg-slate-900/40 align-top">
                    <td className="px-5 py-3 font-mono text-slate-500 tabular-nums">{row.id}</td>
                    <td className="px-5 py-3 font-medium text-slate-900 dark:text-white whitespace-nowrap">
                      <div>{row.groupName}</div>
                      <div className="text-[11px] font-normal text-slate-500 dark:text-slate-400">{row.specialistFocus}</div>
                    </td>
                    <td className="px-5 py-3 text-slate-700 dark:text-slate-300 max-w-xs">{row.identifiedFailureRisk}</td>
                    <td className="px-5 py-3 text-slate-700 dark:text-slate-300 max-w-xs">{row.implementedMitigation}</td>
                    <td className="px-5 py-3 font-mono text-cyan-700 dark:text-cyan-300 whitespace-nowrap">{row.verificationTarget}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
