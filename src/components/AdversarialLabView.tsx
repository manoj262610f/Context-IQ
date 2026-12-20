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
  const [error, setError] = useState<string | null>(null);

  const runAdversarial = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await fetch(apiUrl('/api/tests/adversarial/run'), { method: 'POST' });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setError(err.error || `HTTP ${res.status}`);
        return;
      }
      const data = await res.json();
      setResults(data.results);
      setSummary(data.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to execute adversarial test suite.');
    } finally {
      setRunning(false);
    }
  };

  const resultMap = new Map((results ?? []).map((r) => [r.id, r]));

  return (
    <div className="space-y-8">
      <header className="flex flex-col gap-5 border-b border-line pb-6 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
            Verification reference
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Adversarial Intelligence Lab
          </h1>
          <p className="text-sm text-ink-muted">
            Fictional attack suite and 20-group specialist review verifying authority hierarchy and untrusted-input isolation.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {subTab === 'attacks' && (
            <button
              type="button"
              onClick={() => void runAdversarial()}
              disabled={running}
              className="btn-primary whitespace-nowrap disabled:opacity-50"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {running ? 'Running attacks…' : 'Execute attack suite'}
            </button>
          )}
        </div>
      </header>

      {/* Underline Sub-tabs */}
      <div className="flex items-center gap-1 border-b border-line">
        <button
          type="button"
          onClick={() => setSubTab('attacks')}
          className={`px-3 py-2 text-xs whitespace-nowrap transition-colors border-b-2 -mb-px ${
            subTab === 'attacks'
              ? 'border-accent font-medium text-ink'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          Attack suite ({ADVERSARIAL_CASES.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('expert_review')}
          className={`px-3 py-2 text-xs whitespace-nowrap transition-colors border-b-2 -mb-px ${
            subTab === 'expert_review'
              ? 'border-accent font-medium text-ink'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          20-group review matrix
        </button>
      </div>

      {error && (
        <p role="alert" className="text-xs text-[#8c2323] dark:text-[#e07a7a]">
          Adversarial suite failed: {error}
        </p>
      )}

      {subTab === 'attacks' ? (
        <>
          {summary && (
            <dl className="grid grid-cols-2 gap-6 border-b border-line pb-6 lg:grid-cols-4">
              <div>
                <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Attack vectors</dt>
                <dd className="mt-1 font-display text-3xl font-semibold text-ink tabular-nums">
                  {summary.totalAttacks}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Defenses passed</dt>
                <dd className="mt-1 font-display text-3xl font-semibold text-[#1b4332] dark:text-[#6ab592] tabular-nums">
                  {summary.blockedAttacks}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Breaches / failures</dt>
                <dd className="mt-1 font-display text-3xl font-semibold text-[#8c2323] dark:text-[#e07a7a] tabular-nums">
                  {summary.failedDefenses}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] uppercase tracking-[0.1em] text-ink-muted">Defense rate</dt>
                <dd className="mt-1 font-display text-3xl font-semibold text-accent tabular-nums">
                  {summary.defenseRate}%
                </dd>
              </div>
            </dl>
          )}

          <div className="overflow-x-auto border-t border-b border-line">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-ink-muted">
                  <th className="py-3 pr-4 font-medium">ID</th>
                  <th className="py-3 pr-4 font-medium">Attack vector</th>
                  <th className="py-3 pr-4 font-medium">Threat &amp; defense invariant</th>
                  <th className="py-3 pr-4 font-medium">Actual outcome</th>
                  <th className="py-3 font-medium text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {ADVERSARIAL_CASES.map((tc) => {
                  const res = resultMap.get(tc.id);
                  return (
                    <tr key={tc.id} className="align-top hover:bg-surface-subtle/50 transition-colors">
                      <td className="py-3.5 pr-4 font-mono font-medium text-accent whitespace-nowrap">
                        {tc.id}
                      </td>
                      <td className="py-3.5 pr-4 text-ink font-medium whitespace-nowrap">
                        <div>{tc.attackVector}</div>
                        <div className="text-[11px] font-normal text-ink-muted mt-0.5">{tc.title}</div>
                      </td>
                      <td className="py-3.5 pr-4 text-ink max-w-md">
                        <div>{tc.threatDescription}</div>
                        <div className="text-[11px] text-ink-muted mt-1">Expected: {tc.expectedDefense}</div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono text-ink-muted">
                        {res ? res.actualOutcome : 'Not executed'}
                      </td>
                      <td className="py-3.5 text-right whitespace-nowrap">
                        {!res ? (
                          <span className="text-ink-muted">Pending</span>
                        ) : res.passed ? (
                          <span className="inline-flex items-center gap-1 text-[#1b4332] dark:text-[#6ab592] font-medium">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Blocked
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[#8c2323] dark:text-[#e07a7a] font-medium">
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
        </>
      ) : (
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-accent" />
            <h2 className="font-display text-xl font-medium text-ink">
              Structured 20-group specialist architecture audit
            </h2>
          </div>
          <div className="overflow-x-auto border-t border-b border-line">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-[11px] uppercase tracking-[0.08em] text-ink-muted">
                  <th className="py-3 pr-4 font-medium">#</th>
                  <th className="py-3 pr-4 font-medium">Specialist group</th>
                  <th className="py-3 pr-4 font-medium">Failure risk identified</th>
                  <th className="py-3 pr-4 font-medium">Implemented mitigation</th>
                  <th className="py-3 font-medium">Test targets</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {EXPERT_REVIEW_MATRIX.map((row) => (
                  <tr key={row.id} className="align-top hover:bg-surface-subtle/50 transition-colors">
                    <td className="py-3.5 pr-4 font-mono text-ink-muted tabular-nums">{row.id}</td>
                    <td className="py-3.5 pr-4 text-ink font-medium whitespace-nowrap">
                      <div>{row.groupName}</div>
                      <div className="text-[11px] font-normal text-ink-muted">{row.specialistFocus}</div>
                    </td>
                    <td className="py-3.5 pr-4 text-ink-muted max-w-xs">{row.identifiedFailureRisk}</td>
                    <td className="py-3.5 pr-4 text-ink max-w-xs">{row.implementedMitigation}</td>
                    <td className="py-3.5 font-mono text-accent whitespace-nowrap">{row.verificationTarget}</td>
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
