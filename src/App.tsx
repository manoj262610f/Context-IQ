import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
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
import { friendlyErrorMessage } from './lib/terminology.ts';
import type { ScoredTestResult, TestCaseDefinition } from './tests/testSuite.ts';
import { DashboardView } from './components/DashboardView.tsx';
import type {
  DashboardInvestigationItem,
  DashboardMetrics,
  HealthInfo,
} from './components/DashboardView.tsx';
import { DecisionBriefView } from './components/DecisionBriefView.tsx';
import { DocumentIntelligenceView } from './components/DocumentIntelligenceView.tsx';
import { EvidenceAnalysisView } from './components/EvidenceAnalysisView.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import { HistoryView } from './components/HistoryView.tsx';
import { InvestigationView } from './components/InvestigationView.tsx';
import type { InvestigationDraft } from './components/InvestigationView.tsx';
import { THIRTY_DOC_JUDGE_CASE_ID } from './lib/constants.ts';
import { CASE_PAGES, LIBRARY_PAGES, Sidebar } from './components/Sidebar.tsx';
import type { PageId } from './components/Sidebar.tsx';
import type { TestRunSummary } from './components/TestLaboratoryView.tsx';

// Code-split secondary routes for faster initial paint
const AccountView = lazy(() => import('./components/AccountView.tsx').then((m) => ({ default: m.AccountView })));
const AdminConsoleView = lazy(() => import('./components/AdminConsoleView.tsx').then((m) => ({ default: m.AdminConsoleView })));
const AdversarialLabView = lazy(() => import('./components/AdversarialLabView.tsx').then((m) => ({ default: m.AdversarialLabView })));
const ApiDocsView = lazy(() => import('./components/ApiDocsView.tsx').then((m) => ({ default: m.ApiDocsView })));
const ContextWarLabView = lazy(() => import('./components/ContextWarLabView.tsx').then((m) => ({ default: m.ContextWarLabView })));
const DemoLibraryView = lazy(() => import('./components/DemoLibraryView.tsx').then((m) => ({ default: m.DemoLibraryView })));
const JudgeDemoView = lazy(() => import('./components/JudgeDemoView.tsx').then((m) => ({ default: m.JudgeDemoView })));
const TestLaboratoryView = lazy(() => import('./components/TestLaboratoryView.tsx').then((m) => ({ default: m.TestLaboratoryView })));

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

const VALID_PAGES = new Set<PageId>([
  'dashboard',
  'investigate',
  'documents',
  'evidence',
  'report',
  'history',
  'account',
  'judge-demo',
  'context-war-lab',
  'demo-library',
  'tests',
  'adversarial',
  'api-docs',
  'admin',
]);

function resolveHashPage(rawHash: string): PageId {
  const cleaned = rawHash.replace(/^#\/?/, '');
  if (cleaned === 'settings') return 'account';
  return VALID_PAGES.has(cleaned as PageId) ? (cleaned as PageId) : 'dashboard';
}

function getInitialPage(): PageId {
  if (typeof window === 'undefined') return 'dashboard';
  return resolveHashPage(window.location.hash);
}

function getInitialTheme(): 'dark' | 'light' {
  if (typeof window === 'undefined') return 'light';
  const stored = window.localStorage.getItem('context-iq-theme');
  return stored === 'dark' ? 'dark' : 'light';
}

function RouteFallback() {
  return (
    <div className="py-16 text-center text-sm text-ink-muted">
      Loading view…
    </div>
  );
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
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'auto' });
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
      setActivePageState(resolveHashPage(window.location.hash));
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const {
    user,
    isAdmin,
    authError,
    clearAuthError,
    signingIn,
    signInWithGoogle,
    signOutUser,
    getIdToken,
  } = useAuth();
  const [metrics, setMetrics] = useState<DashboardMetrics>(EMPTY_METRICS);
  const [investigations, setInvestigations] = useState<DashboardInvestigationItem[]>([]);
  const [persistedInvestigations, setPersistedInvestigations] = useState<PersistedInvestigation[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loadingDashboard, setLoadingDashboard] = useState(true);

  const [activeRequest, setActiveRequest] = useState<ContextWarRequest | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem('context-iq-active-case');
      return raw ? (JSON.parse(raw).request as ContextWarRequest) ?? null : null;
    } catch {
      return null;
    }
  });
  const [activeDetails, setActiveDetails] = useState<InvestigationDetails | null>(() => {
    if (typeof window === 'undefined') return null;
    try {
      const raw = window.sessionStorage.getItem('context-iq-active-case');
      return raw ? (JSON.parse(raw).details as InvestigationDetails) ?? null : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      if (activeDetails) {
        window.sessionStorage.setItem(
          'context-iq-active-case',
          JSON.stringify({ request: activeRequest, details: activeDetails })
        );
      } else {
        window.sessionStorage.removeItem('context-iq-active-case');
      }
    } catch {
      // Ignore storage quota or restricted context errors
    }
  }, [activeRequest, activeDetails]);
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
  const [investigationDraft, setInvestigationDraft] = useState<InvestigationDraft | null>(null);

  const fetchPersistedInvestigations = useCallback(async () => {
    if (!user) {
      setPersistedInvestigations([]);
      return;
    }
    try {
      const items = await loadInvestigations(user, isAdmin);
      setPersistedInvestigations(items);
    } catch {
      // Keep local session history available even if cloud read fails
    }
  }, [user, isAdmin]);

  useEffect(() => {
    void fetchPersistedInvestigations();
  }, [fetchPersistedInvestigations]);

  // Keep demo walkthrough runs separate from ordinary user history
  const mergedInvestigations = useMemo<DashboardInvestigationItem[]>(() => {
    const byId = new Map<string, DashboardInvestigationItem>();
    for (const p of persistedInvestigations) {
      if (p.caseId === THIRTY_DOC_JUDGE_CASE_ID) continue;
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
      if (item.caseId === THIRTY_DOC_JUDGE_CASE_ID) continue;
      if (!byId.has(item.id)) {
        byId.set(item.id, { ...item, persisted: false });
      }
    }
    return Array.from(byId.values()).sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));
  }, [persistedInvestigations, investigations]);

  const mergedMetrics = useMemo<DashboardMetrics>(() => {
    const total = mergedInvestigations.length;
    if (total === 0) return { ...metrics, totalInvestigations: 0, eligibleCount: 0, ineligibleCount: 0, insufficientCount: 0 };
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

  const handleRunInvestigation = async (
    request: ContextWarRequest,
    useAi: boolean,
    targetPage: PageId = 'report'
  ) => {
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
        setInvestigationError(
          friendlyErrorMessage(
            data.error,
            "We couldn't complete this investigation. Your existing case data has been preserved. Please try again."
          )
        );
        return;
      }
      setActiveRequest(request);
      setActiveDetails(data.details);
      setActiveAi(data.aiInterpretation ?? null);

      if (user && data.record && data.details && request.case_id !== THIRTY_DOC_JUDGE_CASE_ID) {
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
          // Non-blocking cloud persistence
        }
      }

      await fetchDashboardState();
      setActivePage(targetPage);
    } catch (err) {
      setInvestigationError(
        friendlyErrorMessage(
          err instanceof Error ? err.message : null,
          "We couldn't complete this investigation. Your existing case data has been preserved. Please try again."
        )
      );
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
            { id: 'D4', type: 'message', authority: 'unofficial', content: 'Nexa now requires CGPA 8.0.' },
            { id: 'D5', type: 'student_record', authority: 'official', content: 'Asha has zero active backlogs.' },
          ],
        },
        false,
        'report'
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

  const handleInspectInvestigation = (
    item: DashboardInvestigationItem,
    targetPage: PageId = 'report'
  ) => {
    setActiveRequest(item.request ?? null);
    setActiveDetails(item.details);
    setActiveAi(item.aiInterpretation ?? null);
    setActivePage(targetPage);
  };

  const handleLoadCaseIntoInvestigator = (tc: TestCaseDefinition) => {
    const req = tc.request as ContextWarRequest;
    void handleRunInvestigation(req, false, 'evidence');
  };

  const handleDeleteSavedInvestigation = async (id: string): Promise<string | null> => {
    if (!user) return 'Sign in to remove saved investigations.';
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
      return null;
    } catch (err) {
      return friendlyErrorMessage(
        err instanceof Error ? err.message : null,
        'Could not remove this saved investigation. Please try again.'
      );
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
        setInvestigationError(
          res.status === 401 || res.status === 403
            ? "You don't have permission to perform this action."
            : 'Could not clear temporary records right now. Please try again.'
        );
        return;
      }
      setActiveDetails(null);
      setActiveAi(null);
      await fetchDashboardState();
    } finally {
      setClearingHistory(false);
    }
  };

  const showCaseSubnav =
    Boolean(activeDetails) &&
    (activePage === 'documents' || activePage === 'evidence' || activePage === 'report');
  const showLibrarySubnav = LIBRARY_PAGES.some((p) => p.id === activePage);

  return (
    <div className="min-h-screen flex flex-col bg-canvas text-ink">
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        mobileOpen={mobileOpen}
        onToggleMobile={() => setMobileOpen((prev) => !prev)}
        onCloseMobile={() => setMobileOpen(false)}
        isAdmin={isAdmin}
        theme={theme}
        onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        isSignedIn={Boolean(user)}
        userFirstName={user?.displayName?.split(' ')[0]}
        signingIn={signingIn}
        onSignIn={() => void signInWithGoogle()}
        onSignOut={() => void signOutUser()}
      />

      {/* Contextual sub-navigation strip — keeps main header minimal */}
      {(showCaseSubnav || showLibrarySubnav) && (
        <div className="no-print border-b border-line bg-surface">
          <div className="mx-auto flex max-w-[1160px] items-center justify-between gap-4 overflow-x-auto px-5 sm:px-8">
            <div className="flex items-center gap-6" role="navigation" aria-label="Section navigation">
              {(showCaseSubnav ? CASE_PAGES : LIBRARY_PAGES).map((item) => {
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={isActive ? 'page' : undefined}
                    onClick={() => setActivePage(item.id)}
                    className={`relative py-2.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      isActive ? 'text-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    {item.label}
                    {isActive && (
                      <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[1.5px] bg-accent" />
                    )}
                  </button>
                );
              })}
            </div>
            {showCaseSubnav && activeDetails && (
              <span className="hidden sm:inline font-mono text-[11px] text-ink-muted whitespace-nowrap shrink-0">
                {activeDetails.caseId}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Main Editorial Workspace */}
      <main className="flex-1 w-full max-w-[1160px] mx-auto px-5 sm:px-8 py-8 sm:py-10">
        {authError && (
          <div
            role="alert"
            className="mb-6 flex items-start justify-between gap-4 rounded-md border border-[#8c2323]/30 bg-[#f7eeee] dark:bg-[#e07a7a]/10 px-4 py-3 text-xs text-[#8c2323] dark:text-[#e07a7a]"
          >
            <span>{friendlyErrorMessage(authError)}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="shrink-0 font-medium underline hover:no-underline"
            >
              Dismiss
            </button>
          </div>
        )}

        <ErrorBoundary resetKey={activePage}>
        <Suspense fallback={<RouteFallback />}>
          {activePage === 'dashboard' && (
            <DashboardView
              metrics={mergedMetrics}
              investigations={mergedInvestigations}
              loading={loadingDashboard}
              onRunDemoCase={() => void handleRunDemoCase()}
              runningDemo={runningDemo}
              onNavigate={setActivePage}
              onInspectInvestigation={handleInspectInvestigation}
            />
          )}

          {activePage === 'investigate' && (
            <InvestigationView
              defaultUseAi={defaultUseAi}
              geminiConfigured={Boolean(health?.geminiConfigured)}
              onRunInvestigation={(req, ai) => handleRunInvestigation(req, ai, 'report')}
              running={runningInvestigation}
              error={investigationError}
              getIdToken={getIdToken}
              initialDraft={investigationDraft}
              onDraftChange={setInvestigationDraft}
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

          {activePage === 'report' && (
            <DecisionBriefView details={activeDetails} onNavigate={setActivePage} />
          )}

          {activePage === 'history' && (
            <HistoryView
              investigations={mergedInvestigations}
              storageMode={user ? 'cloud' : 'session'}
              canDeleteItem={(item) => Boolean(user && (isAdmin || item.ownerId === user.uid))}
              onDeleteInvestigation={handleDeleteSavedInvestigation}
              onOpenInvestigation={handleInspectInvestigation}
              onNavigate={setActivePage}
            />
          )}

          {activePage === 'account' && (
            <AccountView
              theme={theme}
              onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              defaultUseAi={defaultUseAi}
              onToggleDefaultUseAi={setDefaultUseAi}
              persistedInvestigations={persistedInvestigations}
              onRefreshPersisted={fetchPersistedInvestigations}
            />
          )}

          {activePage === 'judge-demo' && (
            <JudgeDemoView
              activeRequest={activeRequest}
              activeDetails={activeDetails}
              onInvestigated={fetchDashboardState}
              onNavigate={setActivePage}
              onInvestigationComplete={(req, det) => {
                setActiveRequest(req);
                setActiveDetails(det);
                setActiveAi(null);
              }}
            />
          )}

          {activePage === 'demo-library' && <DemoLibraryView />}

          {activePage === 'context-war-lab' && (
            <ContextWarLabView
              onOpenInvestigation={(req, det) => {
                setActiveRequest(req);
                setActiveDetails(det);
                setActiveAi(null);
                setActivePage('evidence');
              }}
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

          {activePage === 'admin' && (
            <AdminConsoleView
              onClearHistory={handleClearHistory}
              clearing={clearingHistory}
            />
          )}
        </Suspense>
        </ErrorBoundary>
      </main>

      {/* Quiet Editorial Footer with real user utilities */}
      <footer className="no-print border-t border-line bg-canvas mt-auto">
        <div className="mx-auto flex flex-col sm:flex-row max-w-[1160px] items-start sm:items-center justify-between gap-3 px-5 sm:px-8 py-5 text-xs text-ink-muted">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-display text-sm text-ink">Context IQ</span>
            <span aria-hidden="true">·</span>
            <span>Verify. Reason. Prove.</span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline">Evidence intelligence for high-stakes decisions</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => setActivePage('demo-library')}
              className="hover:text-ink transition-colors whitespace-nowrap"
            >
              Demo Library
            </button>
            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              className="hover:text-ink transition-colors whitespace-nowrap"
            >
              {theme === 'dark' ? 'Light theme' : 'Dark theme'}
            </button>
            {user ? (
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="hover:text-ink transition-colors whitespace-nowrap"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                disabled={signingIn}
                onClick={() => void signInWithGoogle()}
                className="hover:text-ink transition-colors whitespace-nowrap"
              >
                {signingIn ? 'Signing in…' : 'Sign in'}
              </button>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
