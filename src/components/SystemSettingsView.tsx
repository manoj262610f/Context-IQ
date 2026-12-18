import { Trash2 } from 'lucide-react';
import { HealthInfo } from './DashboardView.tsx';

interface SystemSettingsViewProps {
  health: HealthInfo | null;
  defaultUseAi: boolean;
  onToggleDefaultUseAi: (val: boolean) => void;
  onClearHistory: () => Promise<void>;
  clearing: boolean;
}

export function SystemSettingsView({
  health,
  defaultUseAi,
  onToggleDefaultUseAi,
  onClearHistory,
  clearing,
}: SystemSettingsViewProps) {
  return (
    <div className="space-y-6 max-w-4xl">
      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-6">
        <h1 className="font-display text-lg font-semibold text-white">System Settings</h1>
        <p className="text-xs text-slate-400 mt-1">
          Configure investigation preferences, inspect engine safety invariants, and manage session records.
        </p>
      </section>

      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] divide-y divide-slate-800/80">
        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white">Enable Gemini Document Interpretation by Default</div>
            <p className="text-xs text-slate-400 mt-0.5">
              Runs server-side structured fact provenance extraction alongside the deterministic decision engine during UI investigations.
            </p>
          </div>
          <input
            type="checkbox"
            checked={defaultUseAi}
            onChange={(e) => onToggleDefaultUseAi(e.target.checked)}
            className="h-4 w-4 accent-cyan-500 cursor-pointer"
            aria-label="Enable Gemini Document Interpretation by Default"
          />
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white">Server Gemini API Availability</div>
            <p className="text-xs text-slate-400 mt-0.5">
              Managed via server environment variables. Never exposed to browser bundles.
            </p>
          </div>
          <span className={`font-mono text-xs ${health?.geminiConfigured ? 'text-emerald-400' : 'text-slate-400'}`}>
            {health?.geminiConfigured ? 'Configured on Server' : 'Not Configured (Deterministic Only)'}
          </span>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-white">Clear Recorded Investigation History</div>
            <p className="text-xs text-slate-400 mt-0.5">
              Removes in-memory investigation logs from the current backend session.
            </p>
          </div>
          <button
            type="button"
            onClick={onClearHistory}
            disabled={clearing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-900/40 disabled:opacity-50"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearing ? 'Clearing...' : 'Clear History'}
          </button>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800/80 bg-[#0B1222] p-5">
        <h2 className="font-display text-sm font-semibold text-white mb-3">Engine Security & Determinism Invariants</h2>
        <dl className="divide-y divide-slate-800/80 text-xs">
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-400">Maximum Documents Per Request</dt>
            <dd className="font-mono text-slate-200 tabular-nums">30</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-400">Maximum Cited Evidence IDs</dt>
            <dd className="font-mono text-slate-200 tabular-nums">5</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-400">Minimum Evidence Optimization</dt>
            <dd className="font-mono text-slate-200">Exact Combinatorial Bitmask Search</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-400">Prompt Injection Defense</dt>
            <dd className="font-mono text-slate-200">Untrusted Data Sandboxing & Segment Neutralization</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-400">Cloudflare Workers Compatibility</dt>
            <dd className="font-mono text-slate-200">Zero Node-API Core Engine (worker.ts)</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
