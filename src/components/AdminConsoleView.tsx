import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiUrl } from '../lib/api.ts';
import {
  CURRENT_SCHEMA_VERSION,
  listUsersAdmin,
  loadActivityEvents,
  loadAuditLogs,
  loadBackupManifests,
  loadSystemConfig,
  saveSystemConfig,
  updateUserRoleAdmin,
} from '../lib/firestoreStore.ts';
import type {
  AuditLogRecord,
  BackupManifestRecord,
  ClientActivityRecord,
  SystemConfigRecord,
  UserProfileRecord,
  UserRole,
} from '../lib/firestoreStore.ts';
import { friendlyErrorMessage } from '../lib/terminology.ts';

interface ServerAuditEvent {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  statusCode: number;
  actorUid: string;
  outcome: string;
  provenance?: string;
  summary: string;
}

interface ServerAdminStatus {
  status: string;
  adminUid: string;
  requireAuthForEvaluate: boolean;
  corsAllowlistConfigured: boolean;
  geminiConfigured: boolean;
  volatileBufferCount: number;
  serverAuditEventCount: number;
  schemaVersion: number;
}

interface AdminConsoleViewProps {
  onClearHistory: () => Promise<void>;
  clearing: boolean;
}

export function AdminConsoleView({
  onClearHistory,
  clearing,
}: AdminConsoleViewProps) {
  const { user, isAdmin, getIdToken } = useAuth();

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [activityEvents, setActivityEvents] = useState<ClientActivityRecord[]>([]);
  const [backups, setBackups] = useState<BackupManifestRecord[]>([]);
  const [systemConfig, setSystemConfig] = useState<SystemConfigRecord>({
    schemaVersion: CURRENT_SCHEMA_VERSION,
    publicEvaluationEnabled: true,
    requireAuthForInvestigate: false,
    allowSelfRegistrationRole: 'viewer',
    updatedBy: '',
  });
  const [serverStatus, setServerStatus] = useState<ServerAdminStatus | null>(null);
  const [serverLogs, setServerLogs] = useState<ServerAuditEvent[]>([]);
  const [loading, setLoading] = useState(false);

  const loadGovernanceData = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoading(true);
    setErrorMessage(null);
    try {
      const [uList, aLogs, actEvents, bList, cfg] = await Promise.all([
        listUsersAdmin(),
        loadAuditLogs(),
        loadActivityEvents(),
        loadBackupManifests(),
        loadSystemConfig(),
      ]);
      setUsers(uList);
      setAuditLogs(aLogs);
      setActivityEvents(actEvents);
      setBackups(bList);
      if (cfg) setSystemConfig(cfg);

      const token = await getIdToken();
      if (token) {
        const [stRes, lgRes] = await Promise.all([
          fetch(apiUrl('/api/admin/status'), { headers: { Authorization: `Bearer ${token}` } }),
          fetch(apiUrl('/api/admin/audit-logs'), { headers: { Authorization: `Bearer ${token}` } }),
        ]);
        if (stRes.ok) setServerStatus((await stRes.json()) as ServerAdminStatus);
        if (lgRes.ok) {
          const data = (await lgRes.json()) as { events?: ServerAuditEvent[] };
          setServerLogs(data.events ?? []);
        }
      }
    } catch (err) {
      setErrorMessage(
        friendlyErrorMessage(
          err instanceof Error ? err.message : null,
          'Could not load administrative records. Please try again.'
        )
      );
    } finally {
      setLoading(false);
    }
  }, [user, isAdmin, getIdToken]);

  useEffect(() => {
    void loadGovernanceData();
  }, [loadGovernanceData]);

  if (!user || !isAdmin) {
    return (
      <div className="max-w-lg py-16 space-y-3">
        <ShieldAlert className="h-6 w-6 text-ink-muted" />
        <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
          Administration
        </h1>
        <p className="text-sm text-ink-muted leading-relaxed">
          Access denied. Contact your workspace administrator if you believe this is incorrect.
        </p>
      </div>
    );
  }

  const handleRoleChange = async (targetUid: string, nextRole: UserRole) => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await updateUserRoleAdmin(targetUid, nextRole);
      setStatusMessage('Account role updated.');
      await loadGovernanceData();
    } catch (err) {
      setErrorMessage(
        friendlyErrorMessage(
          err instanceof Error ? err.message : null,
          'Could not update that role right now.'
        )
      );
    }
  };

  const handleSaveSystemConfig = async () => {
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await saveSystemConfig(user.uid, {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        publicEvaluationEnabled: systemConfig.publicEvaluationEnabled,
        requireAuthForInvestigate: systemConfig.requireAuthForInvestigate,
        allowSelfRegistrationRole: systemConfig.allowSelfRegistrationRole,
      });
      setStatusMessage('Workspace access policy saved.');
      await loadGovernanceData();
    } catch (err) {
      setErrorMessage(
        friendlyErrorMessage(
          err instanceof Error ? err.message : null,
          'Could not save the access policy right now.'
        )
      );
    }
  };

  return (
    <div className="space-y-10 max-w-5xl">
      {/* Masthead */}
      <header className="flex flex-col gap-4 border-b border-line pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1.5 max-w-2xl">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-ink-muted">
            Restricted workspace controls
          </p>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-ink">
            Administration Console
          </h1>
          <p className="text-sm text-ink-muted">
            Manage access policies, account roles, backup manifests, and separated audit trails.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadGovernanceData()}
          disabled={loading}
          className="btn-secondary whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </header>

      {(statusMessage || errorMessage) && (
        <p
          role={errorMessage ? 'alert' : 'status'}
          className={`border-b pb-3 text-xs ${
            errorMessage
              ? 'border-[#8c2323]/30 dark:border-[#e07a7a]/30 text-[#8c2323] dark:text-[#e07a7a]'
              : 'border-[#1b4332]/25 dark:border-[#6ab592]/25 text-[#1b4332] dark:text-[#6ab592]'
          }`}
        >
          {errorMessage || statusMessage}
        </p>
      )}

      {/* Access Policy & Controls */}
      <section className="space-y-6 border-b border-line pb-10">
        <h2 className="font-display text-2xl font-medium text-ink">
          Access policy &amp; service controls
        </h2>

        {serverStatus && (
          <dl className="grid grid-cols-2 gap-6 border-t border-b border-line py-4 sm:grid-cols-4 text-xs">
            <div>
              <dt className="text-ink-muted">API auth gate</dt>
              <dd className="mt-1 font-mono font-medium text-ink">
                {serverStatus.requireAuthForEvaluate ? 'Enforced' : 'Open contract'}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">CORS allowlist</dt>
              <dd className="mt-1 font-mono font-medium text-ink">
                {serverStatus.corsAllowlistConfigured ? 'Configured' : 'Default'}
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">Temporary buffer</dt>
              <dd className="mt-1 font-mono font-medium text-ink tabular-nums">
                {serverStatus.volatileBufferCount} items
              </dd>
            </div>
            <div>
              <dt className="text-ink-muted">OCR / reading key</dt>
              <dd className="mt-1 font-mono font-medium text-ink">
                {serverStatus.geminiConfigured ? 'Configured' : 'Standby'}
              </dd>
            </div>
          </dl>
        )}

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 text-xs">
          <label className="flex items-center justify-between gap-3 py-2 border-b border-line cursor-pointer">
            <span className="text-ink">Allow public evaluation workspace</span>
            <input
              type="checkbox"
              checked={systemConfig.publicEvaluationEnabled}
              onChange={(e) => setSystemConfig((p) => ({ ...p, publicEvaluationEnabled: e.target.checked }))}
              className="h-4 w-4 accent-[#1b4332] dark:accent-[#6ab592]"
            />
          </label>
          <label className="flex items-center justify-between gap-3 py-2 border-b border-line cursor-pointer">
            <span className="text-ink">Require sign-in for investigation saves</span>
            <input
              type="checkbox"
              checked={systemConfig.requireAuthForInvestigate}
              onChange={(e) => setSystemConfig((p) => ({ ...p, requireAuthForInvestigate: e.target.checked }))}
              className="h-4 w-4 accent-[#1b4332] dark:accent-[#6ab592]"
            />
          </label>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => void handleSaveSystemConfig()}
            className="btn-primary"
          >
            Save access policy
          </button>

          <button
            type="button"
            onClick={() => void onClearHistory()}
            disabled={clearing}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#8c2323]/40 dark:border-[#e07a7a]/40 px-3.5 py-2 text-xs font-medium text-[#8c2323] dark:text-[#e07a7a] hover:bg-[#8c2323]/5 dark:hover:bg-[#e07a7a]/10 disabled:opacity-40 whitespace-nowrap transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearing ? 'Clearing…' : 'Clear temporary server buffer'}
          </button>
        </div>
      </section>

      {/* Users & Roles */}
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-medium text-ink">
          Workspace users &amp; roles{' '}
          <span className="font-mono text-sm text-ink-muted font-normal tabular-nums">({users.length})</span>
        </h2>
        <div className="overflow-x-auto border-t border-b border-line">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-line text-ink-muted">
                <th className="py-3 pr-4 font-medium">User</th>
                <th className="py-3 pr-4 font-medium">ID</th>
                <th className="py-3 font-medium text-right">Role</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {users.map((u) => (
                <tr key={u.uid}>
                  <td className="py-3 pr-4 text-ink font-medium">{u.displayName}</td>
                  <td className="py-3 pr-4 font-mono text-ink-muted">{u.uid.slice(0, 14)}…</td>
                  <td className="py-3 text-right">
                    <select
                      aria-label={`Role for ${u.displayName}`}
                      value={u.role}
                      onChange={(e) => void handleRoleChange(u.uid, e.target.value as UserRole)}
                      className="rounded-md border border-line bg-surface px-2.5 py-1 font-mono text-[11px] text-ink focus:border-accent focus:outline-none"
                    >
                      <option value="viewer">viewer</option>
                      <option value="analyst">analyst</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Backup Manifests */}
      <section className="space-y-3">
        <h2 className="font-display text-2xl font-medium text-ink">
          Backup manifests{' '}
          <span className="font-mono text-sm text-ink-muted font-normal tabular-nums">({backups.length})</span>
        </h2>
        {backups.length === 0 ? (
          <p className="text-xs text-ink-muted">No backup snapshots recorded yet.</p>
        ) : (
          <div className="overflow-x-auto max-h-52 overflow-y-auto border-t border-b border-line">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-line text-ink-muted">
                  <th className="py-2.5 pr-4 font-medium">Timestamp</th>
                  <th className="py-2.5 pr-4 font-medium">Records</th>
                  <th className="py-2.5 font-medium">Checksum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono text-[11px]">
                {backups.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2 pr-4 text-ink-muted">{b.timestamp.slice(0, 19).replace('T', ' ')}</td>
                    <td className="py-2 pr-4 text-ink tabular-nums">{b.recordCount}</td>
                    <td className="py-2 text-accent">{b.checksum.slice(0, 20)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Separated Audit Logs */}
      <div className="grid grid-cols-1 gap-8 border-t border-line pt-8 lg:grid-cols-3">
        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">
            Server audit log <span className="font-mono text-xs text-ink-muted font-normal">({serverLogs.length})</span>
          </h2>
          <div className="divide-y divide-line border-t border-b border-line max-h-64 overflow-y-auto text-[11px] font-mono">
            {serverLogs.map((ev, i) => (
              <div key={`${ev.timestamp}-${i}`} className="py-2.5 space-y-0.5">
                <div className="flex justify-between gap-2 text-ink-muted">
                  <span className={ev.outcome === 'denied' || ev.outcome === 'error' ? 'text-[#8c2323] dark:text-[#e07a7a]' : 'text-[#1b4332] dark:text-[#6ab592]'}>
                    {ev.method} {ev.path} ({ev.statusCode})
                  </span>
                  <span>{ev.timestamp.slice(11, 19)}</span>
                </div>
                <div className="font-sans text-ink">{ev.summary}</div>
              </div>
            ))}
            {serverLogs.length === 0 && (
              <p className="py-3 text-xs font-sans text-ink-muted">No server audit events yet.</p>
            )}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">
            Client activity <span className="font-mono text-xs text-ink-muted font-normal">({activityEvents.length})</span>
          </h2>
          <div className="divide-y divide-line border-t border-b border-line max-h-64 overflow-y-auto text-[11px] font-mono">
            {activityEvents.map((a) => (
              <div key={a.id} className="py-2.5 space-y-0.5">
                <div className="flex justify-between gap-2 text-ink-muted">
                  <span className="text-accent">{a.action}</span>
                  <span>{a.timestamp.slice(11, 19)}</span>
                </div>
                <div className="font-sans text-ink">{a.summary}</div>
              </div>
            ))}
            {activityEvents.length === 0 && (
              <p className="py-3 text-xs font-sans text-ink-muted">No client activity events yet.</p>
            )}
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="font-display text-lg font-medium text-ink">
            Immutable archive <span className="font-mono text-xs text-ink-muted font-normal">({auditLogs.length})</span>
          </h2>
          <div className="divide-y divide-line border-t border-b border-line max-h-64 overflow-y-auto text-[11px] font-mono">
            {auditLogs.map((l) => (
              <div key={l.id} className="py-2.5 space-y-0.5">
                <div className="flex justify-between gap-2 text-ink-muted">
                  <span className="text-ink">{l.action}</span>
                  <span>{l.timestamp.slice(11, 19)}</span>
                </div>
                <div className="font-sans text-ink-muted">{l.summary}</div>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <p className="py-3 text-xs font-sans text-ink-muted">Read-only archive.</p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
