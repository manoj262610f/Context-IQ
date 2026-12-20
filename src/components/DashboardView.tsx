import { ArrowRight, ArrowUpRight } from 'lucide-react';
import type { AiInterpretationResult } from '../../server/geminiInterpreter.ts';
import type { ContextWarRequest, InvestigationDetails } from '../engine/types.ts';
import { verdictLabel, verdictToneClass } from '../lib/terminology.ts';
import type { PageId } from './Sidebar.tsx';

export interface DashboardInvestigationItem {
  id: string;
  caseId: string;
  question: string;
  decision: InvestigationDetails['decision'];
  evidence: string[];
  documentCount: number;
  processingTimeMs: number;
  timestamp: string;
  source: 'api' | 'ui' | 'import' | 'backup_restore';
  usedAi: boolean;
  tags?: string[];
  persisted?: boolean;
  ownerId?: string;
  request?: ContextWarRequest;
  details: InvestigationDetails;
  aiInterpretation?: AiInterpretationResult | null;
}

export interface DashboardMetrics {
  totalInvestigations: number;
  eligibleCount: number;
  ineligibleCount: number;
  insufficientCount: number;
  avgProcessingTimeMs: number;
  avgEvidenceSize: number;
  testAccuracy: number | null;
  evidencePrecision: number | null;
  lastTestScore: number | null;
}

export interface HealthInfo {
  status: string;
  service?: string;
  engine: string;
  geminiConfigured: boolean;
  maxDocuments: number;
  maxEvidenceIds: number;
  recordedInvestigations: number;
}

interface DashboardViewProps {
  metrics: DashboardMetrics;
  investigations: DashboardInvestigationItem[];
  loading: boolean;
  onRunDemoCase: () => void;
  runningDemo: boolean;
  onNavigate: (page: PageId) => void;
  onInspectInvestigation: (item: DashboardInvestigationItem, targetPage?: PageId) => void;
}

export function DashboardView({
  investigations,
  loading,
  onRunDemoCase,
  runningDemo,
  onNavigate,
  onInspectInvestigation,
}: DashboardViewProps) {
  const recent = investigations.slice(0, 6);

  return (
    <div className="space-y-14 sm:space-y-16">
      {/* Editorial Investigation Workspace Opening */}
      <section className="pt-4 sm:pt-8 pb-10 border-b border-line space-y-6">
        <p className="text-xs font-medium tracking-wider uppercase text-ink-muted">
          Evidence Intelligence · Verify. Reason. Prove.
        </p>
        <h1 className="font-display text-3xl sm:text-5xl font-medium tracking-tight text-ink leading-[1.12] max-w-3xl">
          Establish which document governs before deciding.
        </h1>
        <p className="editorial-prose text-base text-ink-muted">
          Context IQ resolves conflicting policies, drafts, official corrections, and records into a clear verdict backed by minimal supporting evidence and verbatim source quotations.
        </p>
        <div className="flex flex-wrap items-center gap-6 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('investigate')}
            className="btn-primary inline-flex items-center gap-2 rounded-md px-5 py-2.5 text-sm font-medium whitespace-nowrap"
          >
            New Investigation
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('judge-demo')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-ink hover:text-accent transition-colors border-b border-line hover:border-accent pb-0.5 whitespace-nowrap"
          >
            Open 30-document walkthrough
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Three-Step Process — open typography, zero cards */}
      <section aria-label="Investigation workflow" className="grid grid-cols-1 md:grid-cols-3 gap-10 pb-12 border-b border-line">
        <div className="space-y-2">
          <div className="font-mono text-xs text-ink-muted">01</div>
          <h2 className="font-display text-xl font-medium text-ink">
            Gather the record
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            State the decision question and add policies, official corrections, approved exceptions, and records from your files.
          </p>
        </div>

        <div className="space-y-2">
          <div className="font-mono text-xs text-ink-muted">02</div>
          <h2 className="font-display text-xl font-medium text-ink">
            Resolve authority
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Drafts, replaced versions, expired directives, rumors, and out-of-scope circulars are set aside so only controlling facts govern.
          </p>
        </div>

        <div className="space-y-2">
          <div className="font-mono text-xs text-ink-muted">03</div>
          <h2 className="font-display text-xl font-medium text-ink">
            Issue the brief
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            Inspect the outcome, trace exact source passages, test what-if changes, and export a print-ready Decision Brief.
          </p>
        </div>
      </section>

      {/* Recent Investigations — Calm Editorial Ledger */}
      <section className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div className="space-y-1">
            <h2 className="font-display text-2xl font-medium text-ink">
              Recent investigations
            </h2>
            <p className="text-sm text-ink-muted">
              {loading
                ? 'Loading your workspace…'
                : recent.length > 0
                  ? 'Resume a review or open its Decision Brief.'
                  : 'Your saved and session reviews appear here. Demonstration cases stay separate.'}
            </p>
          </div>
          {investigations.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="text-xs font-medium text-ink-muted hover:text-ink border-b border-line hover:border-ink pb-0.5 whitespace-nowrap shrink-0 transition-colors"
            >
              View full archive
            </button>
          )}
        </div>

        {recent.length === 0 ? (
          <div className="border-t border-b border-line py-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
            <div className="space-y-1 max-w-lg">
              <p className="text-sm font-medium text-ink">No personal investigations yet</p>
              <p className="text-sm text-ink-muted leading-relaxed">
                Start with your own documents, run the short CW-001 example, or browse 50 prepared scenarios in the Demo Library.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 shrink-0">
              <button
                type="button"
                onClick={onRunDemoCase}
                disabled={runningDemo}
                className="btn-secondary rounded-md px-4 py-2 text-xs font-medium disabled:opacity-50 whitespace-nowrap"
              >
                {runningDemo ? 'Running example…' : 'Try sample case (CW-001)'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('demo-library')}
                className="text-xs font-medium text-accent hover:underline whitespace-nowrap"
              >
                Browse 50-case library
              </button>
            </div>
          </div>
        ) : (
          <div className="border-t border-line divide-y divide-line">
            {recent.map((item) => (
              <div
                key={item.id}
                onClick={() => onInspectInvestigation(item, 'report')}
                className="py-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-surface-subtle/60 px-2 -mx-2 rounded transition-colors cursor-pointer"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-ink-muted">
                    <span className="font-mono text-ink">{item.caseId}</span>
                    <span aria-hidden="true">·</span>
                    <span className={`font-semibold ${verdictToneClass(item.decision)}`}>
                      {verdictLabel(item.decision)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.documentCount} documents</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.timestamp.slice(0, 10)}</span>
                  </div>
                  <p className="text-sm font-medium text-ink truncate">
                    {item.question}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onInspectInvestigation(item, 'report');
                  }}
                  className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-accent whitespace-nowrap shrink-0 transition-colors"
                >
                  Open brief
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Quiet secondary reference links */}
      <section className="grid grid-cols-1 sm:grid-cols-2 gap-8 pt-2">
        <button
          type="button"
          onClick={() => onNavigate('demo-library')}
          className="text-left border-t border-line pt-4 group space-y-1"
        >
          <div className="flex items-center justify-between text-sm font-medium text-ink group-hover:text-accent transition-colors">
            <span>Demo Library</span>
            <ArrowUpRight className="h-4 w-4 text-ink-muted group-hover:text-accent transition-colors" />
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            Explore 50 simulated, engine-verified investigations across seven decision categories. Isolated from personal history.
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('judge-demo')}
          className="text-left border-t border-line pt-4 group space-y-1"
        >
          <div className="flex items-center justify-between text-sm font-medium text-ink group-hover:text-accent transition-colors">
            <span>Flagship 30-Document Walkthrough</span>
            <ArrowUpRight className="h-4 w-4 text-ink-muted group-hover:text-accent transition-colors" />
          </div>
          <p className="text-xs text-ink-muted leading-relaxed">
            Step through a 30-document conflict case from raw inputs to minimal proof, counterfactual reversal, and Decision Brief.
          </p>
        </button>
      </section>
    </div>
  );
}
