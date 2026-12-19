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

    if (typeof doc.content !== 'string' || doc.content.trim().length === 0) {
      return { valid: false, error: `Document "${docId}" is missing valid non-empty "content".` };
    }

    if (doc.content.length > MAX_CONTENT_LENGTH) {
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

    const sanitizedDoc: ContextDocument = {
      id: docId,
      type: typeof doc.type === 'string' && doc.type.trim() ? doc.type.trim() : 'student_record',
      authority: typeof doc.authority === 'string' && doc.authority.trim() ? doc.authority.trim() : 'official',
      content: doc.content.trim(),
    };

    if (typeof doc.status === 'string' && doc.status.trim()) {
      sanitizedDoc.status = doc.status.trim();
    }
    if (typeof doc.date === 'string' && doc.date.trim()) {
      sanitizedDoc.date = doc.date.trim();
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

  return {
    valid: true,
    sanitized: {
      case_id: body.case_id.trim(),
      question: body.question.trim(),
      documents: sanitizedDocs,
      ...(asOfDate ? { as_of_date: asOfDate } : {}),
    },
  };
}

const VALID_DECISIONS = new Set<DecisionType>(['eligible', 'ineligible', 'insufficient_info']);

export function validateDecisionOutput(
  response: ContextWarResponse,
  validDocIds: Set<string>
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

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
