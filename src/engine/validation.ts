import type { ContextDocument, ContextWarRequest, ContextWarResponse, DecisionType } from './types.ts';

export const MAX_DOCUMENTS = 30;
export const MAX_EVIDENCE_IDS = 5;
export const MAX_CONTENT_LENGTH = 20000;
export const MAX_QUESTION_LENGTH = 2000;

export interface ValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: ContextWarRequest;
}

function isValidIsoCalendarDate(raw: string): boolean {
  const candidate = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(candidate)) return false;
  const parsedDate = new Date(`${candidate}T00:00:00Z`);
  return !Number.isNaN(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === candidate;
}

function inferOmittedTypeFromText(text: string): string {
  if (
    /^\s*(?:unofficial\s+(?:message|note|chat)|whatsapp|telegram|informal\s+(?:message|note)|rumor|group\s+chat|student\s+chat|forum\s+post|message\s+from\s+(?:a|my|an)\s+(?:senior|friend|classmate|peer|roommate|batchmate|junior|student))\b/i.test(
      text
    ) ||
    /\b(?:message\s+from\s+(?:a|my|an)\s+(?:senior|friend|classmate|peer|roommate|batchmate|junior|student)|whatsapp\s+message|telegram\s+message|group\s+chat|student\s+forum\s+post|unverified\s+claim|word\s+of\s+mouth)\b/i.test(
      text
    )
  ) {
    return 'message';
  }
  if (/^\s*(?:official\s+)?(?:exception|waiver|exemption)\s*[:\-]/i.test(text)) {
    return 'exception';
  }
  if (
    /^\s*(?:official\s+)?(?:correction|corrigendum|errata|amendment)\s*(?:to|:|-|\()/i.test(text) &&
    !/\b(?:drive|placement|recruitment|campus)\s+policy\b|\bpolicy\s*\(\s*(?:final|draft|revised|updated|old|superseded|active|approved|expired|outdated)/i.test(
      text
    )
  ) {
    return 'correction';
  }
  if (/\b(?:transcript|exam\s+cell\s+record|student\s+record)\b/i.test(text)) {
    return 'student_record';
  }
  if (
    /^\s*(?:final\s+official\s+policy|draft\s+policy|official\s+policy|policy)\s*[:\-]/i.test(text) ||
    /\b(?:drive|placement|recruitment|campus)\s+policy\b/i.test(text) ||
    /\bpolicy\s*\(\s*(?:final|draft|revised|updated|old|superseded|active|approved|expired|outdated)(?:\s*[,;:\-][^\)]*)?\s*\)/i.test(text) ||
    /\b(?:minimum\s+cgpa|eligibility\s+criteria|placement\s+policy|cgpa\s+(?:of\s+)?at\s+least|requires?\s+(?:a\s+)?cgpa|needs?\s+(?:a\s+)?cgpa|must\s+have\s+.*backlogs?)\b/i.test(
      text
    )
  ) {
    return 'policy';
  }
  return 'student_record';
}

function inferOmittedAuthorityFromText(text: string): string {
  if (
    /^\s*(?:unofficial|informal|whatsapp|telegram|rumor|peer|unverified|group\s+chat|student\s+chat|forum\s+post)\b/i.test(
      text
    ) ||
    /\b(?:whatsapp(?:\s+message)?|telegram(?:\s+message)?|unofficial\s+(?:note|message|chat|post|rumor)|informal\s+(?:message|note|chat)|unverified\s+claim|rumor|message\s+from\s+(?:a|my|an)\s+(?:senior|friend|classmate|peer|roommate|batchmate|junior|student)|from\s+(?:a|my)\s+(?:senior|friend|classmate|peer|roommate|batchmate|junior)|senior\s+(?:said|told|posted|mentioned)|friend\s+(?:said|told|posted|mentioned)|group\s+chat|student\s+chat|student\s+forum|word\s+of\s+mouth|heard\s+(?:from|that)|dm\s+from|text\s+from)\b/i.test(
      text
    )
  ) {
    return 'unofficial';
  }
  return 'official';
}

export function validateContextWarRequest(payload: unknown): ValidationResult {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, error: 'Request body must be a JSON object.' };
  }

  const body = payload as Record<string, unknown>;

  if (typeof body.case_id !== 'string' || body.case_id.trim().length === 0) {
    return { valid: false, error: 'Invalid or missing "case_id": must be a non-empty string.' };
  }

  if (body.case_id.trim().length > 100) {
    return { valid: false, error: '"case_id" exceeds maximum length of 100 characters.' };
  }

  if (typeof body.question !== 'string' || body.question.trim().length === 0) {
    return { valid: false, error: 'Invalid or missing "question": must be a non-empty string.' };
  }

  if (body.question.trim().length > MAX_QUESTION_LENGTH) {
    return { valid: false, error: `"question" exceeds maximum length of ${MAX_QUESTION_LENGTH} characters.` };
  }

  if (body.student_name !== undefined && typeof body.student_name !== 'string') {
    return { valid: false, error: 'Invalid "student_name": must be a string.' };
  }
  if (typeof body.student_name === 'string' && body.student_name.trim().length > 120) {
    return { valid: false, error: '"student_name" exceeds maximum length of 120 characters.' };
  }

  if (body.placement_company !== undefined && typeof body.placement_company !== 'string') {
    return { valid: false, error: 'Invalid "placement_company": must be a string.' };
  }
  if (typeof body.placement_company === 'string' && body.placement_company.trim().length > 120) {
    return { valid: false, error: '"placement_company" exceeds maximum length of 120 characters.' };
  }

  if (body.applicable_drive !== undefined && typeof body.applicable_drive !== 'string') {
    return { valid: false, error: 'Invalid "applicable_drive": must be a string.' };
  }
  if (typeof body.applicable_drive === 'string' && body.applicable_drive.trim().length > 120) {
    return { valid: false, error: '"applicable_drive" exceeds maximum length of 120 characters.' };
  }

  if (!Array.isArray(body.documents)) {
    return { valid: false, error: 'Invalid or missing "documents": must be an array.' };
  }

  if (body.documents.length === 0) {
    return { valid: false, error: 'Document collection cannot be empty; at least 1 document is required.' };
  }

  if (body.documents.length > MAX_DOCUMENTS) {
    return { valid: false, error: `Document collection exceeds maximum limit of ${MAX_DOCUMENTS} documents.` };
  }

  const seenIds = new Set<string>();
  const sanitizedDocs: ContextDocument[] = [];

  for (let i = 0; i < body.documents.length; i++) {
    const rawDoc = body.documents[i];
    if (!rawDoc || typeof rawDoc !== 'object' || Array.isArray(rawDoc)) {
      return { valid: false, error: `Document at index ${i} must be an object.` };
    }

    const doc = rawDoc as Record<string, unknown>;

    if (typeof doc.id !== 'string' || doc.id.trim().length === 0) {
      return { valid: false, error: `Document at index ${i} is missing a valid non-empty string "id".` };
    }

    const docId = doc.id.trim();
    if (seenIds.has(docId)) {
      return { valid: false, error: `Duplicate document ID detected: "${docId}". All document IDs must be unique.` };
    }
    seenIds.add(docId);

    if (doc.content !== undefined && typeof doc.content !== 'string') {
      return { valid: false, error: `Document "${docId}" has invalid "content": must be a string.` };
    }
    if (doc.content === undefined && doc.text !== undefined && typeof doc.text !== 'string') {
      return { valid: false, error: `Document "${docId}" has invalid "text": must be a string.` };
    }

    const rawBodyText = typeof doc.content === 'string' ? doc.content : typeof doc.text === 'string' ? doc.text : '';
    if (rawBodyText.trim().length === 0) {
      return { valid: false, error: `Document "${docId}" is missing valid non-empty "content" (or "text").` };
    }

    if (rawBodyText.length > MAX_CONTENT_LENGTH) {
      return { valid: false, error: `Document "${docId}" content exceeds maximum length of ${MAX_CONTENT_LENGTH} characters.` };
    }

    if (doc.type !== undefined && typeof doc.type !== 'string') {
      return { valid: false, error: `Document "${docId}" has invalid "type": must be a string.` };
    }

    if (doc.authority !== undefined && typeof doc.authority !== 'string') {
      return { valid: false, error: `Document "${docId}" has invalid "authority": must be a string.` };
    }

    if (doc.status !== undefined && typeof doc.status !== 'string') {
      return { valid: false, error: `Document "${docId}" has invalid "status": must be a string.` };
    }

    if (doc.source !== undefined && typeof doc.source !== 'string') {
      return { valid: false, error: `Document "${docId}" has invalid "source": must be a string.` };
    }
    if (doc.title !== undefined && typeof doc.title !== 'string') {
      return { valid: false, error: `Document "${docId}" has invalid "title": must be a string.` };
    }

    if (typeof doc.effective_from === 'string' && doc.effective_from.trim() && !isValidIsoCalendarDate(doc.effective_from)) {
      return { valid: false, error: `Document "${docId}" has invalid "effective_from": must use YYYY-MM-DD format.` };
    }
    if (typeof doc.valid_until === 'string' && doc.valid_until.trim() && !isValidIsoCalendarDate(doc.valid_until)) {
      return { valid: false, error: `Document "${docId}" has invalid "valid_until": must use YYYY-MM-DD format.` };
    }

    const trimmedContent = rawBodyText.trim();
    const resolvedType =
      typeof doc.type === 'string' && doc.type.trim()
        ? doc.type.trim()
        : inferOmittedTypeFromText(trimmedContent);
    const resolvedAuthority =
      typeof doc.authority === 'string' && doc.authority.trim()
        ? doc.authority.trim()
        : inferOmittedAuthorityFromText(trimmedContent);

    const sanitizedDoc: ContextDocument = {
      id: docId,
      type: resolvedType,
      authority: resolvedAuthority,
      content: trimmedContent,
    };

    if (typeof doc.status === 'string' && doc.status.trim()) {
      sanitizedDoc.status = doc.status.trim();
    }
    if (typeof doc.source === 'string' && doc.source.trim()) {
      sanitizedDoc.source = doc.source.trim().slice(0, 160);
    }
    if (typeof doc.title === 'string' && doc.title.trim()) {
      sanitizedDoc.title = doc.title.trim().slice(0, 200);
    }
    if (typeof doc.date === 'string' && doc.date.trim()) {
      sanitizedDoc.date = doc.date.trim();
    } else {
      const headerDateM = trimmedContent.match(
        /\([^)]*\b(\d{4}-\d{2}-\d{2})\b[^)]*\)|\b(?:date|dated)\s*[:=-]?\s*(\d{4}-\d{2}-\d{2})\b/i
      );
      const inferredDate = headerDateM?.[1] || headerDateM?.[2];
      if (inferredDate && isValidIsoCalendarDate(inferredDate)) {
        sanitizedDoc.date = inferredDate;
      }
    }
    if (typeof doc.effective_from === 'string' && doc.effective_from.trim()) {
      sanitizedDoc.effective_from = doc.effective_from.trim();
    }
    if (typeof doc.valid_until === 'string' && doc.valid_until.trim()) {
      sanitizedDoc.valid_until = doc.valid_until.trim();
    }
    if (typeof doc.superseded_doc_id === 'string' && doc.superseded_doc_id.trim()) {
      sanitizedDoc.superseded_doc_id = doc.superseded_doc_id.trim();
    }
    if (typeof doc.supersedes === 'string' && doc.supersedes.trim()) {
      sanitizedDoc.supersedes = doc.supersedes.trim();
    } else if (Array.isArray(doc.supersedes)) {
      sanitizedDoc.supersedes = doc.supersedes.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim());
    }
    if (typeof doc.corrects === 'string' && doc.corrects.trim()) {
      sanitizedDoc.corrects = doc.corrects.trim();
    } else if (Array.isArray(doc.corrects)) {
      sanitizedDoc.corrects = doc.corrects.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim());
    }
    if (typeof doc.replaces === 'string' && doc.replaces.trim()) {
      sanitizedDoc.replaces = doc.replaces.trim();
    } else if (Array.isArray(doc.replaces)) {
      sanitizedDoc.replaces = doc.replaces.filter((x): x is string => typeof x === 'string' && x.trim().length > 0).map((x) => x.trim());
    }
    if (typeof doc.target_drive === 'string' && doc.target_drive.trim()) {
      sanitizedDoc.target_drive = doc.target_drive.trim();
    }
    if (typeof doc.student === 'string' && doc.student.trim()) {
      sanitizedDoc.student = doc.student.trim();
    }

    sanitizedDocs.push(sanitizedDoc);
  }

  let asOfDate: string | undefined;
  if (body.as_of_date !== undefined && body.as_of_date !== null && body.as_of_date !== '') {
    if (typeof body.as_of_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.as_of_date.trim())) {
      return { valid: false, error: 'Invalid "as_of_date": must use YYYY-MM-DD ISO date format.' };
    }
    const candidate = body.as_of_date.trim();
    const parsedDate = new Date(`${candidate}T00:00:00Z`);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== candidate) {
      return { valid: false, error: `Invalid calendar date for "as_of_date": "${candidate}".` };
    }
    asOfDate = candidate;
  }

  const studentName = typeof body.student_name === 'string' && body.student_name.trim() ? body.student_name.trim() : undefined;
  const placementCompany =
    typeof body.placement_company === 'string' && body.placement_company.trim()
      ? body.placement_company.trim()
      : undefined;
  const applicableDrive =
    typeof body.applicable_drive === 'string' && body.applicable_drive.trim()
      ? body.applicable_drive.trim()
      : undefined;

  return {
    valid: true,
    sanitized: {
      case_id: body.case_id.trim(),
      question: body.question.trim(),
      documents: sanitizedDocs,
      ...(asOfDate ? { as_of_date: asOfDate } : {}),
      ...(studentName ? { student_name: studentName } : {}),
      ...(placementCompany ? { placement_company: placementCompany } : {}),
      ...(applicableDrive ? { applicable_drive: applicableDrive } : {}),
    },
  };
}

const VALID_DECISIONS = new Set<DecisionType>(['eligible', 'ineligible', 'insufficient_info']);

export function validateDecisionOutput(
  response: ContextWarResponse,
  validDocIds: Set<string>,
  expectedCaseId?: string
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (expectedCaseId !== undefined) {
    if (typeof response.case_id !== 'string' || response.case_id !== expectedCaseId) {
      errors.push(`Response "case_id" (${String(response.case_id)}) does not match requested "${expectedCaseId}".`);
    }
  }

  if (!VALID_DECISIONS.has(response.decision)) {
    errors.push(`Invalid decision value: "${String(response.decision)}".`);
  }

  if (!Array.isArray(response.evidence)) {
    errors.push('Evidence must be an array of document IDs.');
    return { valid: false, errors };
  }

  if (response.evidence.length === 0) {
    errors.push('Evidence cannot be empty when a decision is issued.');
  }

  if (response.evidence.length > MAX_EVIDENCE_IDS) {
    errors.push(`Evidence count (${response.evidence.length}) exceeds maximum of ${MAX_EVIDENCE_IDS} documents.`);
  }

  const seen = new Set<string>();
  for (const id of response.evidence) {
    if (typeof id !== 'string' || !validDocIds.has(id)) {
      errors.push(`Evidence cites unknown document ID: "${String(id)}".`);
    }
    if (seen.has(id)) {
      errors.push(`Evidence contains duplicate document ID: "${String(id)}".`);
    }
    seen.add(id);
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
