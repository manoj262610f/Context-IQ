import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Cloud,
  Download,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import { apiUrl } from '../lib/api.ts';
import {
  CURRENT_SCHEMA_VERSION,
  exportInvestigationsBackup,
  listUsersAdmin,
  loadAuditLogs,
  loadBackupManifests,
  loadSystemConfig,
  logAuditEvent,
  restoreInvestigationsBackup,
  saveSystemConfig,
  updateUserRoleAdmin,
} from '../lib/firestoreStore.ts';
import type {
  AuditLogRecord,
  BackupManifestRecord,
  PersistedInvestigation,
  SystemConfigRecord,
  UserProfileRecord,
  UserRole,
} from '../lib/firestoreStore.ts';
import type { HealthInfo } from './DashboardView.tsx';

interface ServerAuditEvent {
  id: string;
  timestamp: string;
  method: string;
  path: string;
  statusCode: number;
  actorUid: string;
  outcome: string;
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

interface SystemSettingsViewProps {
  health: HealthInfo | null;
  defaultUseAi: boolean;
  onToggleDefaultUseAi: (val: boolean) => void;
  onClearHistory: () => Promise<void>;
  clearing: boolean;
  persistedInvestigations: PersistedInvestigation[];
  onRefreshPersisted: () => Promise<void>;
}

export function SystemSettingsView({
  health,
  defaultUseAi,
  onToggleDefaultUseAi,
  onClearHistory,
  clearing,
  persistedInvestigations,
  onRefreshPersisted,
}: SystemSettingsViewProps) {
  const {
    user,
    profile,
    role,
    isAdmin,
    firestoreOnline,
    authError,
    signingIn,
    signInWithGoogle,
    signOutUser,
    getIdToken,
  } = useAuth();

  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [busyBackup, setBusyBackup] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const [users, setUsers] = useState<UserProfileRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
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
  const [loadingGovernance, setLoadingGovernance] = useState(false);

  const loadGovernanceData = useCallback(async () => {
    if (!user || !isAdmin) return;
    setLoadingGovernance(true);
    setErrorMessage(null);
    try {
      const [uList, aLogs, bList, cfg] = await Promise.all([
        listUsersAdmin(),
        loadAuditLogs(),
        loadBackupManifests(),
        loadSystemConfig(),
      ]);
      setUsers(uList);
      setAuditLogs(aLogs);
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
      setErrorMessage(err instanceof Error ? err.message : 'Failed to load governance records.');
    } finally {
      setLoadingGovernance(false);
    }
  }, [user, isAdmin, getIdToken]);

  useEffect(() => {
    void loadGovernanceData();
  }, [loadGovernanceData]);

  const handleExportBackup = async () => {
    if (!user) return;
    setBusyBackup(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await exportInvestigationsBackup(user, isAdmin, persistedInvestigations);
      setStatusMessage(`Exported ${res.count} saved records to ${res.filename} (SHA-256: ${res.checksum.slice(0, 12)}).`);
      if (isAdmin) await loadGovernanceData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Backup export failed.');
    } finally {
      setBusyBackup(false);
    }
  };

  const handleRestoreFile = async (files: FileList | null) => {
    if (!user || !files || files.length === 0) return;
    setBusyBackup(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const raw = await files[0].text();
      const existingIds = new Set(persistedInvestigations.map((r) => r.id));
      const res = await restoreInvestigationsBackup(user, raw, existingIds);
      if (res.errors.length > 0 && res.restored === 0) {
        setErrorMessage(res.errors.join(' '));
      } else {
        setStatusMessage(
          `Restored ${res.restored} record(s), skipped ${res.skippedDuplicates} duplicate(s)${res.errors.length ? `, ${res.errors.length} error(s)` : ''}.`
        );
      }
      await onRefreshPersisted();
      if (isAdmin) await loadGovernanceData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Backup restore failed.');
    } finally {
      setBusyBackup(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const handleRoleChange = async (targetUid: string, nextRole: UserRole) => {
    if (!user || !isAdmin) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await updateUserRoleAdmin(targetUid, nextRole);
      await logAuditEvent(user.uid, {
        action: 'RBAC_ROLE_UPDATE',
        resourceType: 'user',
        resourceId: targetUid,
        outcome: 'success',
        summary: `Changed role of ${targetUid} to ${nextRole}.`,
      });
      setStatusMessage(`Updated role for ${targetUid} to ${nextRole}.`);
      await loadGovernanceData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Role update failed.');
    }
  };

  const handleSaveSystemConfig = async () => {
    if (!user || !isAdmin) return;
    setErrorMessage(null);
    setStatusMessage(null);
    try {
      await saveSystemConfig(user.uid, {
        schemaVersion: CURRENT_SCHEMA_VERSION,
        publicEvaluationEnabled: systemConfig.publicEvaluationEnabled,
        requireAuthForInvestigate: systemConfig.requireAuthForInvestigate,
        allowSelfRegistrationRole: systemConfig.allowSelfRegistrationRole,
      });
      await logAuditEvent(user.uid, {
        action: 'SYSTEM_CONFIG_UPDATE',
        resourceType: 'systemConfig',
        resourceId: 'global',
        outcome: 'success',
        summary: `publicEval=${systemConfig.publicEvaluationEnabled}, requireAuth=${systemConfig.requireAuthForInvestigate}`,
      });
      setStatusMessage('Saved governance configuration.');
      await loadGovernanceData();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Failed to save configuration.');
    }
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-6">
        <h1 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          System Settings &amp; Security Governance
        </h1>
        <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
          Manage Google authentication, durable cloud persistence, backup/recovery, role-based access, and audit logs.
        </p>
      </section>

      {(statusMessage || errorMessage || authError) && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs ${
            errorMessage || authError
              ? 'border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300'
              : 'border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          {errorMessage || authError || statusMessage}
        </div>
      )}

      {/* Account, Persistence & Backup */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] divide-y divide-slate-200 dark:divide-slate-800/80">
        <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Cloud className={`h-4 w-4 ${firestoreOnline ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'}`} />
              <span className="text-sm font-medium text-slate-900 dark:text-white">
                {user ? profile?.displayName || user.displayName || 'Signed In User' : 'Workspace Authentication'}
              </span>
              {user && (
                <span className="font-mono text-[11px] uppercase px-2 py-0.5 rounded border border-cyan-500/30 bg-cyan-500/10 text-cyan-800 dark:text-cyan-300">
                  {role}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {user
                ? `Cloud persistence active (${firestoreOnline ? 'connected' : 'offline cache'}) · ${persistedInvestigations.length} saved investigations.`
                : 'Sign in with Google to save investigations across sessions, export verified backups, and access role-protected controls.'}
            </p>
          </div>
          {user ? (
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3.5 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={signingIn}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              {signingIn ? 'Signing In...' : 'Sign In with Google'}
            </button>
          )}
        </div>

        {user && (
          <div className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <div className="text-sm font-medium text-slate-900 dark:text-white">Backup &amp; Recovery (SHA-256 Verified)</div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                Export saved investigations with an integrity checksum, or safely restore while skipping duplicates and validating schemas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                aria-label="Restore backup JSON"
                onChange={(e) => void handleRestoreFile(e.target.files)}
              />
              <button
                type="button"
                disabled={busyBackup || persistedInvestigations.length === 0}
                onClick={() => void handleExportBackup()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-600/30 dark:border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20 disabled:opacity-50 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5" />
                Export Backup
              </button>
              <button
                type="button"
                disabled={busyBackup}
                onClick={() => restoreInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Restore JSON
              </button>
            </div>
          </div>
        )}

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">Enable Gemini Document Interpretation by Default</div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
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
            <div className="text-sm font-medium text-slate-900 dark:text-white">Server Gemini API Availability</div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Required for live scanned-PDF/image OCR and optional document interpretation. Never exposed to browsers.
            </p>
          </div>
          <span className={`font-mono text-xs ${health?.geminiConfigured ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
            {health?.geminiConfigured ? 'Configured on Server' : 'Not Configured (Deterministic Only)'}
          </span>
        </div>

        <div className="p-5 flex items-center justify-between gap-4">
          <div>
            <div className="text-sm font-medium text-slate-900 dark:text-white">Reset Volatile Server Investigation Buffer</div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Protected admin endpoint (<code className="font-mono text-cyan-700 dark:text-cyan-300">DELETE /api/investigations</code>). Does not delete durable cloud records.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onClearHistory()}
            disabled={clearing || !isAdmin}
            title={!isAdmin ? 'Admin sign-in required' : 'Clear volatile server buffer'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-50 dark:bg-rose-950/30 px-3.5 py-2 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-100 dark:hover:bg-rose-900/40 disabled:opacity-40 whitespace-nowrap shrink-0"
          >
            <Trash2 className="h-3.5 w-3.5" />
            {clearing ? 'Clearing...' : isAdmin ? 'Clear Server Buffer' : 'Admin Only'}
          </button>
        </div>
      </section>

      {/* Admin Governance Section */}
      {isAdmin && (
        <section className="space-y-6">
          <div className="rounded-xl border border-cyan-500/30 bg-white dark:bg-[#0B1222] p-5 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-cyan-600 dark:text-cyan-400" />
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Administrator Governance &amp; Access Policy
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadGovernanceData()}
                disabled={loadingGovernance}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                {loadingGovernance ? 'Refreshing...' : 'Refresh'}
              </button>
            </div>

            {serverStatus && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3">
                  <div className="text-slate-500 dark:text-slate-400">API Auth Gate</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">
                    {serverStatus.requireAuthForEvaluate ? 'Enforced' : 'Open Contract'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3">
                  <div className="text-slate-500 dark:text-slate-400">CORS Allowlist</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">
                    {serverStatus.corsAllowlistConfigured ? 'Configured' : 'Default'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3">
                  <div className="text-slate-500 dark:text-slate-400">Server Buffer</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    {serverStatus.volatileBufferCount} items
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-3">
                  <div className="text-slate-500 dark:text-slate-400">Schema Version</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white tabular-nums">
                    v{serverStatus.schemaVersion}
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800/80 text-xs">
              <label className="flex items-center justify-between gap-3">
                <span className="text-slate-700 dark:text-slate-300">Allow Public Evaluation Workspace</span>
                <input
                  type="checkbox"
                  checked={systemConfig.publicEvaluationEnabled}
                  onChange={(e) => setSystemConfig((p) => ({ ...p, publicEvaluationEnabled: e.target.checked }))}
                  className="h-4 w-4 accent-cyan-500"
                />
              </label>
              <label className="flex items-center justify-between gap-3">
                <span className="text-slate-700 dark:text-slate-300">Require Sign-In for Investigation Saves</span>
                <input
                  type="checkbox"
                  checked={systemConfig.requireAuthForInvestigate}
                  onChange={(e) => setSystemConfig((p) => ({ ...p, requireAuthForInvestigate: e.target.checked }))}
                  className="h-4 w-4 accent-cyan-500"
                />
              </label>
            </div>
            <div>
              <button
                type="button"
                onClick={() => void handleSaveSystemConfig()}
                className="rounded-lg bg-cyan-600 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-cyan-500"
              >
                Save Access Policy
              </button>
            </div>
          </div>

          {/* RBAC User Management */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Workspace Users &amp; Roles ({users.length})
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4 font-medium">User</th>
                    <th className="py-2 pr-4 font-medium">UID</th>
                    <th className="py-2 font-medium text-right">Role</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                  {users.map((u) => (
                    <tr key={u.uid}>
                      <td className="py-2 pr-4 text-slate-800 dark:text-slate-200">{u.displayName}</td>
                      <td className="py-2 pr-4 font-mono text-slate-500 dark:text-slate-400">{u.uid.slice(0, 14)}…</td>
                      <td className="py-2 text-right">
                        <select
                          aria-label={`Role for ${u.displayName}`}
                          value={u.role}
                          onChange={(e) => void handleRoleChange(u.uid, e.target.value as UserRole)}
                          className="rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060B16] px-2 py-1 font-mono text-[11px] text-slate-800 dark:text-slate-200"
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
          </div>

          {/* Backup Manifests */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-3">
            <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
              Backup Manifest History ({backups.length})
            </h3>
            {backups.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">No backup snapshots recorded yet.</p>
            ) : (
              <div className="overflow-x-auto max-h-48 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-4 font-medium">Timestamp</th>
                      <th className="py-2 pr-4 font-medium">Records</th>
                      <th className="py-2 font-medium">Checksum (SHA-256)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-mono text-[11px]">
                    {backups.map((b) => (
                      <tr key={b.id}>
                        <td className="py-1.5 pr-4 text-slate-600 dark:text-slate-300">{b.timestamp.slice(0, 19).replace('T', ' ')}</td>
                        <td className="py-1.5 pr-4 text-slate-800 dark:text-slate-200">{b.recordCount}</td>
                        <td className="py-1.5 text-cyan-700 dark:text-cyan-300">{b.checksum.slice(0, 20)}…</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Audit Logs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Workspace Audit Log ({auditLogs.length})
              </h3>
              <div className="space-y-2 max-h-60 overflow-y-auto text-[11px] font-mono">
                {auditLogs.map((l) => (
                  <div key={l.id} className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-2">
                    <div className="flex justify-between text-slate-500 dark:text-slate-400">
                      <span className="text-cyan-700 dark:text-cyan-300">{l.action}</span>
                      <span>{l.timestamp.slice(11, 19)}</span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 mt-0.5">{l.summary}</div>
                  </div>
                ))}
                {auditLogs.length === 0 && <p className="text-xs font-sans text-slate-500">No workspace audit entries yet.</p>}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5 space-y-3">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                API Operational Audit Log ({serverLogs.length})
              </h3>
              <div className="space-y-2 max-h-60 overflow-y-auto text-[11px] font-mono">
                {serverLogs.map((ev) => (
                  <div key={ev.id} className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060B16] p-2">
                    <div className="flex justify-between text-slate-500 dark:text-slate-400">
                      <span className={ev.outcome === 'denied' || ev.outcome === 'error' ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-400'}>
                        {ev.method} {ev.path} ({ev.statusCode})
                      </span>
                      <span>{ev.timestamp.slice(11, 19)}</span>
                    </div>
                    <div className="text-slate-700 dark:text-slate-300 mt-0.5">{ev.summary}</div>
                  </div>
                ))}
                {serverLogs.length === 0 && <p className="text-xs font-sans text-slate-500">No server audit events yet.</p>}
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Engine Security & Determinism Invariants */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B1222] p-5">
        <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">Engine Security &amp; Determinism Invariants</h2>
        <dl className="divide-y divide-slate-200 dark:divide-slate-800/80 text-xs">
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Maximum Documents Per Request</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-200 tabular-nums">30</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Maximum Cited Evidence IDs</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-200 tabular-nums">5</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Minimum Evidence Optimization</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-200">Exact Combinatorial Bitmask Search</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Citation Grounding Guarantee</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-200">Verbatim Offset Verification</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">API Rate Limiting &amp; Security Headers</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-200">180 req/min mutations · nosniff · Referrer-Policy</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Prompt Injection Defense</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-200">Untrusted Data Sandboxing &amp; Segment Neutralization</dd>
          </div>
          <div className="py-2.5 flex justify-between gap-4">
            <dt className="text-slate-600 dark:text-slate-400">Hosting &amp; Persistence Architecture</dt>
            <dd className="font-mono text-slate-900 dark:text-slate-200">Same-Origin Express + Firebase Auth &amp; Firestore</dd>
          </div>
        </dl>
      </section>
    </div>
  );
}
