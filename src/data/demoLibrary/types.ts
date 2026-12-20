import type {
  ContextDocument,
  ContextWarRequest,
  DecisionType,
  InvestigationDetails,
} from '../../engine/types.ts';

export type DemoCategory =
  | 'Student placement eligibility'
  | 'Scholarship eligibility'
  | 'Admission and academic eligibility'
  | 'Institutional policy conflicts'
  | 'Procurement and vendor compliance'
  | 'HR and organizational policy'
  | 'Regulatory and administrative compliance';

export type DemoComplexity = 'standard' | 'intermediate' | 'challenging';

export type DemoOutcomeGroup =
  | 'eligible'
  | 'ineligible'
  | 'insufficient_info'
  | 'exception_or_conflict';

export interface DemoDocumentMeta extends ContextDocument {
  title: string;
  issuingAuthority: string;
  issueDate: string;
  effectiveDate?: string;
  validUntil?: string;
  applicableScope: string;
  roleHint: string;
}

export interface DemoCaseRecord {
  caseId: string;
  title: string;
  category: DemoCategory;
  complexity: DemoComplexity;
  outcomeGroup: DemoOutcomeGroup;
  expectedDecision: DecisionType;
  verifiedDecision: DecisionType;
  verifiedEvidence: string[];
  expectedExplanation: string;
  summary: string;
  context: string;
  assumptions: string[];
  modelingNote?: string;
  tags: string[];
  simulated: true;
  datasetVersion: string;
  asOfDate: string;
  question: string;
  targetScope: string;
  subjectName: string;
  documentCount: number;
  documents: DemoDocumentMeta[];
  request: ContextWarRequest;
  citedPassagesCount: number;
  controllingPolicyIds: string[];
  supersededDocIds: string[];
  createdAt: string;
}

export interface DemoCaseSummary {
  caseId: string;
  title: string;
  category: DemoCategory;
  complexity: DemoComplexity;
  outcomeGroup: DemoOutcomeGroup;
  expectedDecision: DecisionType;
  verifiedDecision: DecisionType;
  verifiedEvidenceCount: number;
  summary: string;
  tags: string[];
  simulated: true;
  datasetVersion: string;
  asOfDate: string;
  documentCount: number;
  modelingNote?: string;
}

export interface DemoLibraryManifest {
  datasetVersion: string;
  generatedAt: string;
  storageMode: 'bundled_read_only';
  firestoreSeeded: false;
  firestoreNote: string;
  isolatedFromUserHistory: true;
  judgeDemoUnchanged: true;
  totalCases: number;
  totalDocuments: number;
  minDocsPerCase: number;
  maxDocsPerCase: number;
  categoryCounts: Record<DemoCategory, number>;
  outcomeGroupCounts: Record<DemoOutcomeGroup, number>;
  verdictCounts: Record<DecisionType, number>;
  complexityCounts: Record<DemoComplexity, number>;
  challengingCaseCount: number;
  allExpectedVerdictsMatched: boolean;
  allOffsetsVerified: boolean;
  checksumSha256: string;
  cases: DemoCaseSummary[];
}

export interface DemoCaseDetailResponse {
  caseRecord: DemoCaseRecord;
  details: InvestigationDetails;
  apiOutput: {
    decision: DecisionType;
    evidence: string[];
  };
}
