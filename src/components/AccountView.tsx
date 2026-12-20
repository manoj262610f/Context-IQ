import { useEffect, useRef, useState } from 'react';
import { Download, LogIn, LogOut, Moon, Sun, Upload } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext.tsx';
import {
  exportInvestigationsBackup,
  restoreInvestigationsBackup,
} from '../lib/firestoreStore.ts';
import type { PersistedInvestigation } from '../lib/firestoreStore.ts';
import { friendlyErrorMessage } from '../lib/terminology.ts';

interface AccountViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  defaultUseAi: boolean;
  onToggleDefaultUseAi: (value: boolean) => void;
  persistedInvestigations: PersistedInvestigation[];
  onRefreshPersisted: () => Promise<void>;
}

export function AccountView({
  theme,
  onToggleTheme,
  defaultUseAi,
  onToggleDefaultUseAi,
  persistedInvestigations,
  onRefreshPersisted,
}: AccountViewProps) {
  const {
    user,
    profile,
    isAdmin,
    firestoreOnline,
    authError,
    signingIn,
    signInWithGoogle,
    signOutUser,
    updateProfileDisplayName,
  } = useAuth();

  const [displayNameInput, setDisplayNameInput] = useState(
    profile?.displayName || user?.displayName || ''
  );

  useEffect(() => {
    const next = profile?.displayName || user?.displayName || '';
    if (next) setDisplayNameInput(next);
  }, [profile?.displayName, user?.displayName]);

  const [savingName, setSavingName] = useState(false);
  const [busyBackup, setBusyBackup] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  const handleSaveName = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = displayNameInput.trim();
    if (!cleaned) {
      setErrorMessage('Please enter a display name.');
      return;
    }
    setSavingName(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      await updateProfileDisplayName(cleaned);
      setStatusMessage('Display name updated.');
    } catch (err) {
      setErrorMessage(
        friendlyErrorMessage(
          err instanceof Error ? err.message : null,
          'We couldn’t update your display name right now. Please try again.'
        )
      );
    } finally {
      setSavingName(false);
    }
  };

  const handleExportBackup = async () => {
    if (!user) return;
    setBusyBackup(true);
    setStatusMessage(null);
    setErrorMessage(null);
    try {
      const res = await exportInvestigationsBackup(user, isAdmin, persistedInvestigations);
      setStatusMessage(`Saved backup of ${res.count} investigation${res.count === 1 ? '' : 's'}.`);
    } catch (err) {
      setErrorMessage(
        friendlyErrorMessage(
          err instanceof Error ? err.message : null,
          'We couldn’t export your backup right now. Please try again.'
        )
      );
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
        setErrorMessage('That file could not be restored. Make sure it is a valid Context IQ backup file.');
      } else {
        setStatusMessage(
          `Restored ${res.restored} investigation${res.restored === 1 ? '' : 's'}` +
            (res.skippedDuplicates > 0 ? `, skipped ${res.skippedDuplicates} already saved.` : '.')
        );
      }
      await onRefreshPersisted();
    } catch (err) {
      setErrorMessage(
        friendlyErrorMessage(
          err instanceof Error ? err.message : null,
          'We couldn’t restore that backup file. Please check the file and try again.'
        )
      );
    } finally {
      setBusyBackup(false);
      if (restoreInputRef.current) restoreInputRef.current.value = '';
    }
  };

  const displayName = profile?.displayName || user?.displayName || 'Workspace User';

  return (
    <div className="space-y-10 max-w-2xl">
      <header className="space-y-2 border-b border-line pb-6">
        <p className="text-xs font-medium tracking-wider uppercase text-ink-muted">
          Account
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-medium tracking-tight text-ink">
          Account &amp; preferences
        </h1>
        <p className="text-sm text-ink-muted">
          Manage your profile, saved investigations, appearance, and optional assisted reading.
        </p>
      </header>

      {(statusMessage || errorMessage || authError) && (
        <div
          role={errorMessage || authError ? 'alert' : 'status'}
          className={`rounded-md border px-4 py-3 text-xs ${
            errorMessage || authError
              ? 'border-[#8c2323]/30 bg-[#f7eeee] dark:bg-[#e07a7a]/10 text-[#8c2323] dark:text-[#e07a7a]'
              : 'border-[#1b4332]/25 bg-[#eef3f0] dark:bg-[#6ab592]/10 text-[#1b4332] dark:text-[#6ab592]'
          }`}
        >
          {errorMessage || (authError ? friendlyErrorMessage(authError) : null) || statusMessage}
        </div>
      )}

      {/* Profile */}
      <section className="space-y-6 border-b border-line pb-8">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-xl font-medium text-ink">
              {user ? displayName : 'Not signed in'}
            </h2>
            <p className="text-sm text-ink-muted">
              {user
                ? user.email || 'Connected with Google'
                : 'Sign in with Google to save your investigations across sessions.'}
            </p>
            {user && (
              <p className="text-xs text-ink-muted pt-0.5 tabular-nums">
                {firestoreOnline ? 'Synced to your account' : 'Offline — changes sync when reconnected'}
                <span aria-hidden="true" className="mx-2">·</span>
                {persistedInvestigations.length} saved investigation{persistedInvestigations.length === 1 ? '' : 's'}
              </p>
            )}
          </div>

          {user ? (
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              disabled={signingIn}
              className="btn-primary inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              {signingIn ? 'Signing in…' : 'Sign in with Google'}
            </button>
          )}
        </div>

        {user && (
          <form onSubmit={handleSaveName} className="flex flex-col sm:flex-row sm:items-end gap-3 pt-2">
            <div className="flex-1">
              <label
                htmlFor="display-name-input"
                className="block text-xs font-medium text-ink-muted mb-1.5"
              >
                Display name
              </label>
              <input
                id="display-name-input"
                type="text"
                value={displayNameInput}
                onChange={(e) => setDisplayNameInput(e.target.value)}
                maxLength={80}
                placeholder={displayName}
                className="w-full rounded-md border border-line bg-surface px-3 py-2 text-sm text-ink"
              />
            </div>
            <button
              type="submit"
              disabled={savingName}
              className="btn-secondary rounded-md px-4 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              {savingName ? 'Saving…' : 'Save name'}
            </button>
          </form>
        )}
      </section>

      {/* Backup & Restore */}
      {user && (
        <section className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-line pb-8">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-medium text-ink">
              Backup &amp; restore
            </h2>
            <p className="text-xs text-ink-muted">
              Download a JSON copy of your saved investigations or restore from an earlier file.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <input
              ref={restoreInputRef}
              type="file"
              accept=".json,application/json"
              className="sr-only"
              aria-label="Restore backup file"
              onChange={(e) => void handleRestoreFile(e.target.files)}
            />
            <button
              type="button"
              disabled={busyBackup || persistedInvestigations.length === 0}
              onClick={() => void handleExportBackup()}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              Export backup
            </button>
            <button
              type="button"
              disabled={busyBackup}
              onClick={() => restoreInputRef.current?.click()}
              className="btn-secondary inline-flex items-center gap-1.5 rounded-md px-3.5 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5" />
              Restore backup
            </button>
          </div>
        </section>
      )}

      {/* Preferences */}
      <section className="divide-y divide-line border-b border-line">
        <div className="py-6 flex items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-medium text-ink">Appearance</h2>
            <p className="text-xs text-ink-muted">
              Switch between light archival paper and dark charcoal reading mode.
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="btn-secondary inline-flex items-center gap-2 rounded-md px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0"
          >
            {theme === 'dark' ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            <span>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>

        <label className="py-6 flex items-center justify-between gap-4 cursor-pointer">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-medium text-ink">
              Assisted document reading
            </h2>
            <p className="text-xs text-ink-muted max-w-md leading-relaxed">
              Include an optional reading summary when evaluating new investigations. It never changes the verified verdict or supporting evidence.
            </p>
          </div>
          <input
            type="checkbox"
            checked={defaultUseAi}
            onChange={(e) => onToggleDefaultUseAi(e.target.checked)}
            className="h-4 w-4 accent-[#1b4332] dark:accent-[#6ab592] cursor-pointer shrink-0"
            aria-label="Enable assisted document reading by default"
          />
        </label>
      </section>
    </div>
  );
}
