import { useCallback, useEffect, useMemo, useState } from 'react';
import { LogIn, LogOut, Menu, Moon, PlusCircle, Presentation, Sun } from 'lucide-react';
import type { AiInterpretationResult } from '../server/geminiInterpreter.ts';
import { useAuth } from './contexts/AuthContext.tsx';
import type { ContextWarRequest, InvestigationDetails } from './engine/types.ts';
import { apiUrl } from './lib/api.ts';
import {
  deleteInvestigationRecord,
  loadInvestigations,
  logAuditEvent,
  saveEvaluationRun,
  saveInvestigationRecord,
} from './lib/firestoreStore.ts';
import type { EvaluationRunSummaryRecord, PersistedInvestigation } from './lib/firestoreStore.ts';
import type { ScoredTestResult, TestCaseDefinition } from './tests/testSuite.ts';
import { AdversarialLabView } from './components/AdversarialLabView.tsx';
import { ApiDocsView } from './components/ApiDocsView.tsx';
import {
  DashboardView,
} from './components/DashboardView.tsx';
import type {
  DashboardInvestigationItem,
  DashboardMetrics,
  HealthInfo,
} from './components/DashboardView.tsx';
import { DocumentIntelligenceView } from './components/DocumentIntelligenceView.tsx';
import { EvidenceAnalysisView } from './components/EvidenceAnalysisView.tsx';
import { InvestigationView } from './components/InvestigationView.tsx';
import { JudgeDemoView } from './components/JudgeDemoView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import type { PageId } from './components/Sidebar.tsx';
import { SystemSettingsView } from './components/SystemSettingsView.tsx';
import { TestLaboratoryView } from './components/TestLaboratoryView.tsx';
import type { TestRunSummary } from './components/TestLaboratoryView.tsx';

const EMPTY_METRICS: DashboardMetrics = {
  totalInvestigations: 0,
  eligibleCount: 0,
  ineligibleCount: 0,
  insufficientCount: 0,
  avgProcessingTimeMs: 0,
  avgEvidenceSize: 0,
  testAccuracy: null,
  evidencePrecision: null,
  lastTestScore: null,
};

const PAGE_LABELS: Record<PageId, string> = {
  dashboard: 'Dashboard',
  'judge-demo': 'Judge Demo Mode',
  investigate: 'New Eligibility Investigation',
  documents: 'Document Intelligence',
  evidence: 'Evidence Analysis',
  tests: 'Reliability Arena & Test Lab',
  adversarial: 'Adversarial Intelligence Lab',
  'api-docs': 'API Documentation',
  settings: 'System Settings',
};

const VALID_PAGES = new Set<PageId>(Object.keys(PAGE_LABELS) as PageId[]);

function getInitialPage(): PageId {
  if (typeof window === 'undefined') return 'dashboard';
  const hash = window.location.hash.replace(/^#\/?/, '') as PageId;
  return VALID_PAGES.has(hash) ? hash : 'dashboard';
}

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'dark';
  const stored = window.localStorage.getItem('context-iq-theme');
  return stored === 'light' ? 'light' : 'dark';
}

export default function App() {
  const [activePage, setActivePageState] = useState<PageId>(getInitialPage);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);

  const setActivePage = useCallback((page: PageId) => {
    setActivePageState(page);
    if (typeof window !== 'undefined' && window.location.hash !== `#${page}`) {
      window.location.hash = page;
    }
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    window.localStorage.setItem('context-iq-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onHashChange = () => {
      const hash = window.location.hash.replace(/^#\/?/, '') as PageId;
      if (VALID_PAGES.has(hash)) {
        setActivePageState(hash);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const { user, role, isAdmin, signingIn, signInWithGoogle, signOutUser, getIdToken } = useAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics>(EMPTY_METRICS);
  const [investigations, setInvestigations] = useState<DashboardInvestigationItem[]>([]);
  const [persistedInvestigations, setPersistedInvestigations] = useState<PersistedInvestigation[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(true);

  const [activeRequest, setActiveRequest] = useState<ContextWarRequest | null>(null);
  const [activeDetails, setActiveDetails] = useState<InvestigationDetails | null>(null);
  const [activeAi, setActiveAi] = useState<AiInterpretationResult | null>(null);
  const [runningInvestigation, setRunningInvestigation] = useState(false);
  const [investigationError, setInvestigationError] = useState<string | null>(null);
  const [runningDemo, setRunningDemo] = useState(false);

  const [testCases, setTestCases] = useState<TestCaseDefinition[]>([]);
  const [testResults, setTestResults] = useState<ScoredTestResult[] | null>(null);
  const [testSummary, setTestSummary] = useState<TestRunSummary | null>(null);
  const [runningTests, setRunningTests] = useState(false);

  const [defaultUseAi, setDefaultUseAi] = useState(false);
  const [clearingHistory, setClearingHistory] = useState(false);

  const fetchPersistedInvestigations = useCallback(async () => {
    if (!user) {
      setPersistedInvestigations([]);
      return;
    }
    try {
      const items = await loadInvestigations(user, isAdmin);
      setPersistedInvestigations(items);
    } catch {
      // Keep local API history available even if Firestore read fails
    }
  }, [user, isAdmin]);

  useEffect(() => {
    void fetchPersistedInvestigations();
  }, [fetchPersistedInvestigations]);

  const mergedInvestigations = useMemo<DashboardInvestigationItem[]>(() => {
    const byId = new Map<string, DashboardInvestigationItem>();
    for (const p of persistedInvestigations) {
      byId.set(p.id, {
        id: p.id,
        caseId: p.caseId,
        question: p.question,
        decision: p.decision,
        evidence: p.evidence,
        documentCount: p.documentCount,
        processingTimeMs: p.processingTimeMs,
        timestamp: p.timestamp,
        source: p.source,
        usedAi: p.usedAi,
        tags: p.tags,
        persisted: true,
        ownerId: p.ownerId,
        request: p.requestPayload,
        details: p.detailsPayload,
        aiInterpretation: null,
      });
    }
    for (const item of investigations) {
      if (!byId.has(item.id)) {
        byId.set(item.id, { ...item, persisted: false });
      }
    }
    return Array.from(byId.values()).sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));
  }, [persistedInvestigations, investigations]);

  const mergedMetrics = useMemo<DashboardMetrics>(() => {
    const total = mergedInvestigations.length;
    if (total === 0) return metrics;
    const eligibleCount = mergedInvestigations.filter((i) => i.decision === 'eligible').length;
    const ineligibleCount = mergedInvestigations.filter((i) => i.decision === 'ineligible').length;
    const insufficientCount = mergedInvestigations.filter((i) => i.decision === 'insufficient_info').length;
    const avgProcessingTimeMs = Number(
      (mergedInvestigations.reduce((acc, i) => acc + i.processingTimeMs, 0) / total).toFixed(2)
    );
    const avgEvidenceSize = Number(
      (mergedInvestigations.reduce((acc, i) => acc + i.evidence.length, 0) / total).toFixed(2)
    );
    return {
      ...metrics,
      totalInvestigations: total,
      eligibleCount,
      ineligibleCount,
      insufficientCount,
      avgProcessingTimeMs,
      avgEvidenceSize,
    };
  }, [mergedInvestigations, metrics]);

  const fetchDashboardState = useCallback(async () => {
    setLoadingDashboard(true);
    try {
      const [invRes, healthRes, testsRes] = await Promise.all([
        fetch(apiUrl('/api/investigations')),
        fetch(apiUrl('/api/health')),
        fetch(apiUrl('/api/tests/cases')),
      ]);
      let invMetrics: Record<string, unknown> | null = null;
      if (invRes.ok) {
        const data = await invRes.json();
        invMetrics = data.metrics ?? null;
        setMetrics(data.metrics ?? EMPTY_METRICS);
        setInvestigations(data.investigations ?? []);
      }
      if (healthRes.ok) {
        const hData = await healthRes.json();
        setHealth({
          status: hData.status ?? 'ok',
          service: hData.service ?? 'CONTEXT IQ',
          engine: hData.engine ?? (invMetrics?.engine as string | undefined) ?? 'deterministic-exact-optimizer',
          geminiConfigured: Boolean(hData.geminiConfigured ?? invMetrics?.geminiConfigured),
          maxDocuments: Number(hData.maxDocuments ?? invMetrics?.maxDocuments ?? 30),
          maxEvidenceIds: Number(hData.maxEvidenceIds ?? invMetrics?.maxEvidenceIds ?? 5),
          recordedInvestigations: Number(hData.recordedInvestigations ?? invMetrics?.totalInvestigations ?? 0),
        });
      }
      if (testsRes.ok) {
        const tData = await testsRes.json();
        setTestCases(tData.cases ?? []);
        if (tData.lastRun) {
          setTestResults(tData.lastRun.results);
          setTestSummary(tData.lastRun.summary);
        }
      }
    } finally {
      setLoadingDashboard(false);
    }
  }, []);

  useEffect(() => {
    void fetchDashboardState();
  }, [fetchDashboardState]);

  const handleRunInvestigation = async (request: ContextWarRequest, useAi: boolean) => {
    setRunningInvestigation(true);
    setInvestigationError(null);
    try {
      const token = await getIdToken();
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;

      const res = await fetch(apiUrl('/api/investigate'), {
        method: 'POST',
        headers,
        body: JSON.stringify({ ...request, useAi }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInvestigationError(data.error || `Request failed with status ${res.status}`);
        return;
      }
      setActiveRequest(request);
      setActiveDetails(data.details);
      setActiveAi(data.aiInterpretation ?? null);

      if (user && data.record && data.details) {
        try {
          const savedId = await saveInvestigationRecord(user, {
            id: String(data.record.id || `${request.case_id}-${Date.now()}`),
            caseId: request.case_id,
            question: request.question,
            decision: data.details.decision,
            evidence: data.details.evidence,
            documentCount: request.documents.length,
            processingTimeMs: data.details.processingTimeMs,
            source: 'ui',
            usedAi: useAi,
            asOfDate: request.as_of_date,
            request,
            details: data.details,
          });
          await logAuditEvent(user.uid, {
            action: 'INVESTIGATION_SAVE',
            resourceType: 'investigation',
            resourceId: savedId,
            outcome: 'success',
            summary: `Saved ${request.case_id} (${data.details.decision}) with ${data.details.evidence.length} cited evidence IDs.`,
          });
          await fetchPersistedInvestigations();
        } catch {
          // Do not block viewing the verified result if cloud persistence fails
        }
      }

      await fetchDashboardState();
      setActivePage('evidence');
    } catch (err) {
      setInvestigationError(err instanceof Error ? err.message : 'Failed to execute investigation.');
    } finally {
      setRunningInvestigation(false);
    }
  };

  const handleRunDemoCase = async () => {
    setRunningDemo(true);
    try {
      await handleRunInvestigation(
        {
          case_id: 'CW-001',
          question: 'Does the student qualify for the Nexa placement drive?',
          documents: [
            { id: 'D1', type: 'policy', authority: 'official', status: 'final', content: 'Minimum CGPA 7.0 and zero active backlogs.' },
            { id: 'D2', type: 'policy', authority: 'official', status: 'draft', content: 'Minimum CGPA 7.5.' },
            { id: 'D3', type: 'student_record', authority: 'official', content: 'Asha CGPA is 7.2.' },
            { id: 'D5', type: 'student_record', authority: 'official', content: 'Asha has zero active backlogs.' },
          ],
        },
        false
      );
    } finally {
      setRunningDemo(false);
    }
  };

  const handleRunAllTests = async () => {
    setRunningTests(true);
    try {
      const res = await fetch(apiUrl('/api/tests/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      if (res.ok) {
        const data = await res.json();
        setTestResults(data.results);
        setTestSummary(data.summary);
        await fetchDashboardState();
      }
    } finally {
      setRunningTests(false);
    }
  };

  const handleRunSingleTest = async (caseId: string) => {
    setRunningTests(true);
    try {
      const res = await fetch(apiUrl('/api/tests/run'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ caseId }),
      });
      if (res.ok) {
        const data = await res.json();
        setTestResults((prev) => {
          const next = [...(prev ?? [])].filter((r) => r.id !== caseId);
          next.push(data.result);
          return next;
        });
        setTestSummary(data.summary);
        await fetchDashboardState();
      }
    } finally {
      setRunningTests(false);
    }
  };

  const handleInspectInvestigation = (item: DashboardInvestigationItem) => {
    setActiveRequest(item.request ?? null);
    setActiveDetails(item.details);
    setActiveAi(item.aiInterpretation ?? null);
    setActivePage('evidence');
  };

  const handleLoadCaseIntoInvestigator = (tc: TestCaseDefinition) => {
    const req = tc.request as ContextWarRequest;
    void handleRunInvestigation(req, false);
  };

  const handleDeleteSavedInvestigation = async (id: string) => {
    if (!user) return;
    try {
      await deleteInvestigationRecord(id);
      await logAuditEvent(user.uid, {
        action: 'INVESTIGATION_DELETE',
        resourceType: 'investigation',
        resourceId: id,
        outcome: 'success',
        summary: `Deleted saved investigation ${id}.`,
      });
      await fetchPersistedInvestigations();
    } catch {
      // Errors surfaced by Firestore rules logging
    }
  };

  const handleSaveEvalRun = useCallback(
    async (run: Omit<EvaluationRunSummaryRecord, 'id' | 'ownerId' | 'timestamp'>) => {
      if (!user) return;
      try {
        await saveEvaluationRun(user, run);
      } catch {
        // Non-blocking evaluation persistence
      }
    },
    [user]
  );

  const handleClearHistory = async () => {
    setClearingHistory(true);
    try {
      const token = await getIdToken();
      const res = await fetch(apiUrl('/api/investigations'), {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        setInvestigationError(err.error || `Server reset denied (HTTP ${res.status}).`);
        return;
      }
      if (user) {
        await logAuditEvent(user.uid, {
          action: 'SERVER_BUFFER_CLEAR',
          resourceType: 'server_buffer',
          resourceId: 'volatile_history',
          outcome: 'success',
          summary: 'Admin cleared volatile Express investigation buffer.',
        });
      }
      setActiveDetails(null);
      setActiveAi(null);
      await fetchDashboardState();
    } finally {
      setClearingHistory(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#060B16] text-slate-900 dark:text-slate-100">
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        hasActiveInvestigation={Boolean(activeDetails)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Enterprise Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#060B16]/90 backdrop-blur-md px-5 sm:px-8 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-md p-1.5 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <span>Context IQ</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-900 dark:text-slate-100 font-medium truncate">{PAGE_LABELS[activePage]}</span>
              {activeDetails && (activePage === 'documents' || activePage === 'evidence') && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="font-mono text-cyan-700 dark:text-cyan-300">{activeDetails.caseId}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {user ? (
              <div className="hidden md:flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-xs">
                <span className="font-mono text-[10px] uppercase text-cyan-700 dark:text-cyan-300">{role}</span>
                <span className="max-w-[110px] truncate text-slate-700 dark:text-slate-300">
                  {user.displayName?.split(' ')[0] || 'Account'}
                </span>
                <button
                  type="button"
                  onClick={() => void signOutUser()}
                  title="Sign out"
                  aria-label="Sign out"
                  className="text-slate-500 hover:text-rose-600 dark:hover:text-rose-400"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={signingIn}
                className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" />
                {signingIn ? 'Signing In...' : 'Sign In'}
              </button>
            )}
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
              aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
              title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={() => setActivePage('judge-demo')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-cyan-600/30 dark:border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-800 dark:text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap shrink-0"
            >
              <Presentation className="h-3.5 w-3.5" />
              Judge Demo
            </button>
            <button
              type="button"
              onClick={() => setActivePage('investigate')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0"
            >
              <PlusCircle className="h-3.5 w-3.5" />
              New Investigation
            </button>
          </div>
        </header>

        {/* Main Workspace Viewport */}
        <main className="flex-1 px-5 sm:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {activePage === 'dashboard' && (
            <DashboardView
              metrics={mergedMetrics}
              investigations={mergedInvestigations}
              health={health}
              loading={loadingDashboard}
              storageMode={user ? 'firestore' : 'session'}
              canDeleteItem={(item) => Boolean(user && (isAdmin || item.ownerId === user.uid))}
              onDeleteInvestigation={handleDeleteSavedInvestigation}
              onRefresh={() => {
                void fetchDashboardState();
                void fetchPersistedInvestigations();
              }}
              onRunDemoCase={() => void handleRunDemoCase()}
              runningDemo={runningDemo}
              onNavigate={setActivePage}
              onInspectInvestigation={handleInspectInvestigation}
            />
          )}

          {activePage === 'judge-demo' && (
            <JudgeDemoView onInvestigated={fetchDashboardState} />
          )}

          {activePage === 'investigate' && (
            <InvestigationView
              defaultUseAi={defaultUseAi}
              geminiConfigured={Boolean(health?.geminiConfigured)}
              onRunInvestigation={handleRunInvestigation}
              running={runningInvestigation}
              error={investigationError}
              getIdToken={getIdToken}
            />
          )}

          {activePage === 'documents' && (
            <DocumentIntelligenceView
              details={activeDetails}
              aiInterpretation={activeAi}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'evidence' && (
            <EvidenceAnalysisView
              details={activeDetails}
              baseRequest={activeRequest}
              aiInterpretation={activeAi}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'tests' && (
            <TestLaboratoryView
              cases={testCases}
              results={testResults}
              summary={testSummary}
              running={runningTests}
              onRunAll={handleRunAllTests}
              onRunSingle={handleRunSingleTest}
              onLoadCaseIntoInvestigator={handleLoadCaseIntoInvestigator}
              onSaveEvalRun={user ? handleSaveEvalRun : undefined}
            />
          )}

          {activePage === 'adversarial' && <AdversarialLabView />}

          {activePage === 'api-docs' && <ApiDocsView />}

          {activePage === 'settings' && (
            <SystemSettingsView
              health={health}
              defaultUseAi={defaultUseAi}
              onToggleDefaultUseAi={setDefaultUseAi}
              onClearHistory={handleClearHistory}
              clearing={clearingHistory}
              persistedInvestigations={persistedInvestigations}
              onRefreshPersisted={fetchPersistedInvestigations}
            />
          )}
        </main>
      </div>
    </div>
  );
}
