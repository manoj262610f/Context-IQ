import {
  Activity,
  BookOpen,
  FileSearch,
  FlaskConical,
  LayoutDashboard,
  PlusCircle,
  Presentation,
  Scale,
  Settings,
  ShieldCheck,
  X,
} from 'lucide-react';

export type PageId =
  | 'dashboard'
  | 'judge-demo'
  | 'investigate'
  | 'documents'
  | 'evidence'
  | 'tests'
  | 'adversarial'
  | 'api-docs'
  | 'settings';

interface SidebarProps {
  activePage: PageId;
  onSelectPage: (page: PageId) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  hasActiveInvestigation: boolean;
}

const NAV_ITEMS: Array<{ id: PageId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'judge-demo', label: 'Judge Demo Mode', icon: Presentation },
  { id: 'investigate', label: 'New Investigation', icon: PlusCircle },
  { id: 'documents', label: 'Document Intelligence', icon: FileSearch },
  { id: 'evidence', label: 'Evidence Analysis', icon: Scale },
  { id: 'tests', label: 'Reliability Arena', icon: FlaskConical },
  { id: 'adversarial', label: 'Adversarial Lab', icon: ShieldCheck },
  { id: 'api-docs', label: 'API Documentation', icon: BookOpen },
  { id: 'settings', label: 'System Settings', icon: Settings },
];

export function Sidebar({
  activePage,
  onSelectPage,
  mobileOpen,
  onCloseMobile,
  hasActiveInvestigation,
}: SidebarProps) {
  const navContent = (
    <div className="flex h-full flex-col bg-white dark:bg-[#080F1E] border-r border-slate-200 dark:border-slate-800/80">
      <div className="flex items-center justify-between px-5 py-5 border-b border-slate-200 dark:border-slate-800/80">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-blue-600 to-cyan-500 text-white">
            <Activity className="h-4 w-4 stroke-[2.5]" />
          </div>
          <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            Context IQ
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="lg:hidden rounded-md p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 px-3 py-4 overflow-y-auto" aria-label="Primary Navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;
          const needsCase = (item.id === 'documents' || item.id === 'evidence') && !hasActiveInvestigation;

          return (
            <button
              key={item.id}
              type="button"
              aria-current={isActive ? 'page' : undefined}
              onClick={() => {
                onSelectPage(item.id);
                onCloseMobile();
              }}
              className={`w-full flex items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                isActive
                  ? 'bg-blue-50 dark:bg-blue-600/15 text-blue-700 dark:text-cyan-300 border border-blue-200 dark:border-blue-500/30'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100 border border-transparent'
              }`}
            >
              <span className="flex items-center gap-3 min-w-0">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-blue-600 dark:text-cyan-400' : 'text-slate-400 dark:text-slate-500'}`} />
                <span className="truncate">{item.label}</span>
              </span>
              {needsCase && (
                <span className="text-[11px] text-slate-400 dark:text-slate-600 font-normal">Empty</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-slate-200 dark:border-slate-800/80 text-xs text-slate-500 leading-relaxed">
        Verify the facts. Resolve the conflicts. Prove the decision.
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0">{navContent}</aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/80 backdrop-blur-xs"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">{navContent}</aside>
        </div>
      )}
    </>
  );
}
