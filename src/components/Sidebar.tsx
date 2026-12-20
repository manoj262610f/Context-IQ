import { Menu, X } from 'lucide-react';

export type PageId =
  | 'dashboard'
  | 'investigate'
  | 'documents'
  | 'evidence'
  | 'report'
  | 'history'
  | 'account'
  | 'judge-demo'
  | 'context-war-lab'
  | 'demo-library'
  | 'tests'
  | 'adversarial'
  | 'api-docs'
  | 'admin';

export const CASE_PAGES: Array<{ id: PageId; label: string }> = [
  { id: 'documents', label: 'Documents' },
  { id: 'evidence', label: 'Evidence Analysis' },
  { id: 'report', label: 'Decision Brief' },
];

export const LIBRARY_PAGES: Array<{ id: PageId; label: string }> = [
  { id: 'demo-library', label: 'Demo Library' },
  { id: 'context-war-lab', label: 'Context War Lab' },
  { id: 'judge-demo', label: '30-Doc Walkthrough' },
  { id: 'tests', label: 'Reliability Testing' },
  { id: 'adversarial', label: 'Conflict Testing' },
  { id: 'api-docs', label: 'Developer Reference' },
];

interface TopNavProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  mobileOpen: boolean;
  onToggleMobile: () => void;
  onCloseMobile: () => void;
  isAdmin: boolean;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  isSignedIn: boolean;
  userFirstName?: string;
  signingIn: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function Sidebar({
  activePage,
  onSelectPage,
  mobileOpen,
  onToggleMobile,
  onCloseMobile,
  isAdmin,
  theme,
  onToggleTheme,
  isSignedIn,
  userFirstName,
  signingIn,
  onSignIn,
  onSignOut,
}: TopNavProps) {
  const isLibraryActive = LIBRARY_PAGES.some((p) => p.id === activePage);
  const isWorkspaceActive =
    activePage === 'dashboard' ||
    activePage === 'documents' ||
    activePage === 'evidence' ||
    activePage === 'report';

  const navItems: Array<{ id: PageId; label: string; active: boolean }> = [
    { id: 'dashboard', label: 'Workspace', active: isWorkspaceActive },
    { id: 'demo-library', label: 'Library', active: isLibraryActive },
    { id: 'history', label: 'History', active: activePage === 'history' },
    { id: 'account', label: isSignedIn && userFirstName ? userFirstName : 'Account', active: activePage === 'account' },
    ...(isAdmin ? [{ id: 'admin' as PageId, label: 'Admin', active: activePage === 'admin' }] : []),
  ];

  const handleNav = (page: PageId) => {
    onSelectPage(page);
    onCloseMobile();
  };

  return (
    <>
      <header className="no-print sticky top-0 z-30 border-b border-line bg-canvas/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-[1160px] items-center justify-between gap-8 px-5 sm:px-8">
          {/* Zone 1: Wordmark */}
          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            className="font-display text-xl font-medium tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            Context IQ
          </button>

          {/* Zone 2: Clean single-line navigation links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={item.active ? 'page' : undefined}
                onClick={() => handleNav(item.id)}
                className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors ${
                  item.active
                    ? 'text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[1.5px] bg-accent"
                  />
                )}
              </button>
            ))}
          </nav>

          {/* Zone 3: Primary action */}
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleNav('investigate')}
              className="btn-primary rounded-md px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              New Investigation
            </button>
            <button
              type="button"
              onClick={onToggleMobile}
              aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
              aria-expanded={mobileOpen}
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-md border border-line text-ink hover:bg-surface-subtle transition-colors"
            >
              {mobileOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {mobileOpen && (
        <div className="no-print md:hidden fixed inset-x-0 top-14 z-40 border-b border-line bg-surface px-5 py-5 space-y-5">
          <nav className="flex flex-col space-y-1" aria-label="Mobile navigation">
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-current={item.active ? 'page' : undefined}
                onClick={() => handleNav(item.id)}
                className={`flex items-center justify-between py-2.5 text-sm font-medium border-b border-line/60 last:border-b-0 text-left ${
                  item.active ? 'text-accent' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="space-y-1 pt-2 border-t border-line">
            <div className="text-[11px] font-medium text-ink-muted pb-1">
              Demonstration &amp; Verification
            </div>
            {LIBRARY_PAGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`block w-full py-1.5 text-left text-xs ${
                  activePage === item.id ? 'text-accent font-medium' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between gap-4 pt-3 border-t border-line text-xs">
            <button
              type="button"
              onClick={onToggleTheme}
              className="text-ink-muted hover:text-ink font-medium"
            >
              Switch to {theme === 'dark' ? 'light' : 'dark'} mode
            </button>
            {isSignedIn ? (
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  onCloseMobile();
                }}
                className="text-ink-muted hover:text-ink font-medium"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => {
                  onSignIn();
                  onCloseMobile();
                }}
                className="text-accent font-medium"
              >
                {signingIn ? 'Signing in…' : 'Sign in'}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}
