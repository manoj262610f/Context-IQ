import { useCallback, useEffect, useState } from 'react';
import { Menu, PlusCircle, Presentation } from 'lucide-react';
import { AiInterpretationResult } from '../server/geminiInterpreter.ts';
import { ContextWarRequest, InvestigationDetails } from './engine/types.ts';
import { apiUrl } from './lib/api.ts';
import { ScoredTestResult, TestCaseDefinition } from './tests/testSuite.ts';
import { AdversarialLabView } from './components/AdversarialLabView.tsx';
import { ApiDocsView } from './components/ApiDocsView.tsx';
import {
  DashboardInvestigationItem,
  DashboardMetrics,
  DashboardView,
  HealthInfo,
} from './components/DashboardView.tsx';
import { DocumentIntelligenceView } from './components/DocumentIntelligenceView.tsx';
import { EvidenceAnalysisView } from './components/EvidenceAnalysisView.tsx';
import { InvestigationView } from './components/InvestigationView.tsx';
import { JudgeDemoView } from './components/JudgeDemoView.tsx';
import { PageId, Sidebar } from './components/Sidebar.tsx';
import { SystemSettingsView } from './components/SystemSettingsView.tsx';
import { TestLaboratoryView, TestRunSummary } from './components/TestLaboratoryView.tsx';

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

export default function App() {
  const [activePage, setActivePage] = useState<PageId>('dashboard');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [metrics, setMetrics] = useState<DashboardMetrics>(EMPTY_METRICS);
  const [investigations, setInvestigations] = useState<DashboardInvestigationItem[]>([]);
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
      const res = await fetch(apiUrl('/api/investigate'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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
    setActiveAi(null);
    setActivePage('evidence');
  };

  const handleLoadCaseIntoInvestigator = (tc: TestCaseDefinition) => {
    const req = tc.request as ContextWarRequest;
    void handleRunInvestigation(req, false);
  };

  const handleClearHistory = async () => {
    setClearingHistory(true);
    try {
      await fetch(apiUrl('/api/investigations'), { method: 'DELETE' });
      setActiveDetails(null);
      setActiveAi(null);
      await fetchDashboardState();
    } finally {
      setClearingHistory(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[#060B16] text-slate-100">
      <Sidebar
        activePage={activePage}
        onSelectPage={setActivePage}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        hasActiveInvestigation={Boolean(activeDetails)}
      />

      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Enterprise Top Bar */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-4 border-b border-slate-800/80 bg-[#060B16]/90 backdrop-blur-md px-5 sm:px-8 py-3.5">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-md p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-400 truncate">
              <span>Context IQ</span>
              <span aria-hidden="true">/</span>
              <span className="text-slate-100 font-medium truncate">{PAGE_LABELS[activePage]}</span>
              {activeDetails && (activePage === 'documents' || activePage === 'evidence') && (
                <>
                  <span aria-hidden="true">/</span>
                  <span className="font-mono text-cyan-300">{activeDetails.caseId}</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setActivePage('judge-demo')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-500/10 px-3 py-2 text-xs font-medium text-cyan-200 hover:bg-cyan-500/20 transition-colors whitespace-nowrap"
            >
              <Presentation className="h-3.5 w-3.5" />
              Judge Demo
            </button>
            <button
              type="button"
              onClick={() => setActivePage('investigate')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap"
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
              metrics={metrics}
              investigations={investigations}
              health={health}
              loading={loadingDashboard}
              onRefresh={() => void fetchDashboardState()}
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
            />
          )}
        </main>
      </div>
    </div>
  );
}
