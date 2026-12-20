import type {
  ComparisonOp,
  DecisionType,
  DocumentAnalysis,
  RequirementEvaluation,
} from '../engine/types.ts';

export function verdictLabel(decision: DecisionType): string {
  if (decision === 'eligible') return 'Eligible';
  if (decision === 'ineligible') return 'Not Eligible';
  return 'Insufficient Evidence';
}

export function verdictToneClass(decision: DecisionType): string {
  if (decision === 'eligible') return 'text-[#1b4332] dark:text-[#6ab592]';
  if (decision === 'ineligible') return 'text-[#8c2323] dark:text-[#e07a7a]';
  return 'text-[#8a5a12] dark:text-[#e0ae5e]';
}

export function verdictSurfaceClass(decision: DecisionType): string {
  if (decision === 'eligible') {
    return 'border-[#1b4332]/25 bg-[#eef3f0] dark:border-[#6ab592]/30 dark:bg-[#6ab592]/10';
  }
  if (decision === 'ineligible') {
    return 'border-[#8c2323]/25 bg-[#f7eeee] dark:border-[#e07a7a]/30 dark:bg-[#e07a7a]/10';
  }
  return 'border-[#8a5a12]/25 bg-[#f7f2e8] dark:border-[#e0ae5e]/30 dark:bg-[#e0ae5e]/10';
}

export function documentTypeLabel(rawType: string): string {
  switch (rawType) {
    case 'policy':
      return 'Policy';
    case 'student_record':
      return 'Student record';
    case 'correction':
    case 'official_correction':
      return 'Official correction';
    case 'exception':
      return 'Approved exception';
    case 'circular':
      return 'Circular notice';
    case 'amendment':
      return 'Policy amendment';
    case 'message':
    case 'informal':
      return 'Informal message';
    default:
      return rawType.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

export function excludedCategoryLabel(category: string): string {
  switch (category) {
    case 'superseded':
      return 'Replaced by a newer authoritative document';
    case 'draft':
      return 'Draft — not final';
    case 'unofficial':
      return 'Informal or unofficial source';
    case 'unrelated':
      return 'Not relevant to this case';
    case 'redundant':
      return 'Duplicate or already covered';
    case 'conflict':
      return 'Conflicting record';
    default:
      return category.replace(/_/g, ' ');
  }
}

export function roleInDecisionLabel(role: DocumentAnalysis['roleInDecision']): string {
  switch (role) {
    case 'selected_evidence':
      return 'Essential supporting evidence';
    case 'superseded':
      return 'Replaced by a newer authoritative document';
    case 'draft_excluded':
      return 'Draft — not used';
    case 'unofficial_ignored':
      return 'Unofficial — not used';
    case 'unrelated_excluded':
      return 'Not relevant to this case';
    case 'conflict_participant':
      return 'Conflicting record';
    case 'redundant_excluded':
      return 'Already covered by cited evidence';
    default:
      return role;
  }
}

export function requirementStatusLabel(status: RequirementEvaluation['status']): string {
  switch (status) {
    case 'satisfied':
      return 'Met';
    case 'violated':
      return 'Not met';
    case 'missing':
      return 'Missing information';
    case 'conflicting':
      return 'Conflicting records';
    default:
      return status;
  }
}

export function comparisonOpPhrase(op: ComparisonOp): string {
  switch (op) {
    case '>=':
      return 'at least';
    case '>':
      return 'more than';
    case '<=':
      return 'at most';
    case '<':
      return 'less than';
    case '==':
      return 'equal to';
    case 'in':
      return 'one of';
    case 'bool_true':
      return 'confirmed';
    default:
      return op;
  }
}

export function relationshipLabel(rel: string): string {
  switch (rel) {
    case 'supersedes':
      return 'replaces';
    case 'corrects':
      return 'corrects';
    case 'conflicts':
      return 'conflicts with';
    case 'replaces_draft':
      return 'finalizes draft';
    default:
      return rel.replace(/_/g, ' ');
  }
}

export function friendlyErrorMessage(raw?: string | null, fallback = 'We couldn’t complete this request. Your existing case data has been preserved. Please try again.'): string {
  if (!raw) return fallback;
  if (/permission|forbidden|403/i.test(raw)) {
    return "You don't have permission to perform this action.";
  }
  if (/unauth|401|sign in/i.test(raw)) {
    return 'Please sign in to continue.';
  }
  if (/rate limit|429|too many/i.test(raw)) {
    return 'Too many requests right now. Please wait a moment and try again.';
  }
  if (/offline|network|failed to fetch|unavailable/i.test(raw)) {
    return "We're having trouble connecting right now. Please check your connection and try again.";
  }
  if (/HTTP\s*\d{3}|Firestore|stack|at\s+\w+\s*\(/i.test(raw)) {
    return fallback;
  }
  return raw;
}
