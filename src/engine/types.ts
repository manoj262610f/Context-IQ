export type DecisionType = 'eligible' | 'ineligible' | 'insufficient_info';

export type DocumentType =
  | 'policy'
  | 'student_record'
  | 'correction'
  | 'official_correction'
  | 'exception'
  | 'message'
  | 'informal'
  | 'circular'
  | 'amendment'
  | string;

export type AuthorityLevel = 'official' | 'unofficial' | 'informal' | string;

export type PolicyStatus = 'final' | 'draft' | 'superseded' | 'revoked' | 'active' | 'approved' | string;

export interface ContextDocument {
  id: string;
  type: DocumentType;
  authority: AuthorityLevel;
  status?: PolicyStatus;
  content: string;
  text?: string;
  source?: string;
  title?: string;
  date?: string;
  effective_from?: string;
  valid_until?: string;
  supersedes?: string | string[];
  superseded_doc_id?: string;
  corrects?: string | string[];
  replaces?: string | string[];
  target_drive?: string;
  student?: string;
}

export interface ContextWarRequest {
  case_id: string;
  question: string;
  documents: ContextDocument[];
  as_of_date?: string;
  student_name?: string;
  placement_company?: string;
  applicable_drive?: string;
}

export interface ContextWarResponse {
  case_id?: string;
  decision: DecisionType;
  evidence: string[];
}

export type RequirementKey =
  | 'cgpa'
  | 'active_backlogs'
  | 'history_backlogs'
  | 'attendance'
  | 'tenth_pct'
  | 'twelfth_pct'
  | 'branch'
  | 'batch'
  | 'unplaced'
  | 'disciplinary_clear'
  | 'internship_completed';

export type ComparisonOp = '>=' | '>' | '<=' | '<' | '==' | 'in' | 'bool_true';

export interface PolicyRequirement {
  id: string;
  key: RequirementKey;
  label: string;
  op: ComparisonOp;
  targetValue: number | string[] | boolean;
  sourceDocId: string;
  driveScope?: string;
}

export interface ExtractedFact {
  docId: string;
  key: RequirementKey;
  label: string;
  value: number | string | boolean;
  studentName?: string;
  authorityTier: 'official' | 'unofficial';
  isDraft: boolean;
  isSuperseded: boolean;
  supersededBy?: string;
  correctsDocIds: string[];
  confidence: number;
  rawSnippet: string;
}

export interface PolicyException {
  docId: string;
  key: RequirementKey;
  relaxedOp?: ComparisonOp;
  relaxedValue?: number | string[] | boolean;
  waivesRequirement: boolean;
  studentName?: string;
  driveScope?: string;
  authorityTier: 'official' | 'unofficial';
  isDraft: boolean;
  isSuperseded: boolean;
  rawSnippet: string;
}

export interface CitedPassage {
  docId: string;
  claim: string;
  quote: string;
  charStart: number;
  charEnd: number;
  lineNumber: number;
}

export interface DocumentComparisonPair {
  fromDocId: string;
  toDocId: string;
  relationship: 'supersedes' | 'corrects' | 'conflicts' | 'replaces_draft';
  summary: string;
  fromSnippet: string;
  toSnippet: string;
}

export interface DecisionReportSummary {
  verdictLabel: 'ELIGIBLE' | 'NOT ELIGIBLE' | 'INSUFFICIENT EVIDENCE';
  executiveSummary: string;
  controllingDocuments: Array<{
    docId: string;
    role: string;
    authorityTier?: 'official' | 'unofficial';
    status?: string;
    docType?: string;
    authorityRationale: string;
    quote: string;
    charStart: number;
    charEnd: number;
    lineNumber: number;
  }>;
  rejectedDocuments: Array<{
    docId: string;
    category: 'superseded' | 'draft' | 'unofficial' | 'unrelated' | 'redundant' | 'conflict';
    status?: string;
    isSuperseded?: boolean;
    supersededBy?: string[];
    reason: string;
    quote: string;
  }>;
  timelineSummary: Array<{
    order: number;
    docId: string;
    dateLabel: string;
    statusLabel: string;
    summary: string;
  }>;
  uncertaintyNotes: string[];
  deterministicGuarantee: string;
}

export interface DocumentAnalysis {
  id: string;
  type: string;
  authority: string;
  authorityTier: 'official' | 'unofficial';
  status: 'final' | 'draft' | 'superseded' | 'unofficial' | 'unknown';
  effectiveStatus: 'active' | 'superseded' | 'draft' | 'unofficial' | 'excluded_unrelated';
  isSuperseded: boolean;
  isControllingPolicy: boolean;
  supersededBy: string[];
  supersedes: string[];
  corrects: string[];
  date?: string;
  effectiveFrom?: string;
  validUntil?: string;
  driveScope?: string;
  studentScope?: string;
  originalContent: string;
  extractedRequirements: PolicyRequirement[];
  extractedFacts: ExtractedFact[];
  extractedExceptions: PolicyException[];
  injectionDetected: boolean;
  ignoredSegments: string[];
  roleInDecision: 'selected_evidence' | 'superseded' | 'draft_excluded' | 'unofficial_ignored' | 'unrelated_excluded' | 'conflict_participant' | 'redundant_excluded';
  reason: string;
}

export interface CanonicalDocumentEntry {
  id: string;
  type: string;
  authority: string;
  authorityTier: 'official' | 'unofficial';
  status: 'final' | 'draft' | 'superseded' | 'unofficial' | 'unknown';
  effectiveStatus: 'active' | 'superseded' | 'draft' | 'unofficial' | 'excluded_unrelated';
  isSuperseded: boolean;
  isSelectedEvidence: boolean;
  isControllingPolicy: boolean;
  supersedes: string[];
  supersededBy: string[];
  corrects: string[];
  date?: string;
  effectiveFrom?: string;
  validUntil?: string;
  driveScope?: string;
  studentScope?: string;
  originalContent: string;
  roleInDecision: DocumentAnalysis['roleInDecision'];
  reason: string;
}

export interface SupersededRecordSummary {
  docId: string;
  status: 'draft' | 'superseded';
  supersededBy: string[];
  reason: string;
}

export interface RequirementEvaluation {
  key: RequirementKey;
  label: string;
  status: 'satisfied' | 'violated' | 'missing' | 'conflicting';
  requiredDisplay: string;
  observedDisplay: string;
  policyDocIds: string[];
  supportingDocIds: string[];
  conflictingDocIds: string[];
  exceptionDocIds: string[];
  explanation: string;
}

export interface InvestigationDetails {
  caseId: string;
  question: string;
  decision: DecisionType;
  verdictLabel: 'ELIGIBLE' | 'NOT ELIGIBLE' | 'INSUFFICIENT EVIDENCE';
  asOfDate: string;
  evidence: string[];
  processingTimeMs: number;
  targetDrive?: string;
  targetStudent?: string;
  controllingPolicyIds: string[];
  documentRegistry: CanonicalDocumentEntry[];
  supersededRecords: SupersededRecordSummary[];
  documentAnalyses: DocumentAnalysis[];
  requirementEvaluations: RequirementEvaluation[];
  evidenceJustifications: Array<{
    docId: string;
    role: string;
    necessity: string;
  }>;
  citedPassages: CitedPassage[];
  documentComparisons: DocumentComparisonPair[];
  decisionReport: DecisionReportSummary;
  excludedDocuments: Array<{
    docId: string;
    reason: string;
    category: 'superseded' | 'draft' | 'unofficial' | 'unrelated' | 'redundant';
    status?: string;
    isSuperseded?: boolean;
    supersededBy?: string[];
  }>;
  missingInformation: string[];
  unresolvedConflicts: Array<{
    subject: string;
    docIds: string[];
    description: string;
  }>;
  proofValidation: {
    passed: boolean;
    subsetSize: number;
    candidateSubsetsEvaluated: number;
    checks: string[];
  };
}
