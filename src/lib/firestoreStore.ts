import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { ContextWarRequest, InvestigationDetails } from '../engine/types.ts';
import { validateContextWarRequest } from '../engine/validation.ts';
import { db, handleFirestoreError, OperationType } from './firebase.ts';

export type UserRole = 'admin' | 'analyst' | 'viewer';

export const CURRENT_SCHEMA_VERSION = 2;
const MAX_PAYLOAD_BYTES = 850_000; // Safe headroom under Firestore 1 MiB document limit

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  role: UserRole;
  schemaVersion: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PersistedInvestigation {
  id: string;
  ownerId: string;
  caseId: string;
  question: string;
  decision: InvestigationDetails['decision'];
  verdictLabel: 'ELIGIBLE' | 'NOT ELIGIBLE' | 'INSUFFICIENT EVIDENCE';
  evidence: string[];
  documentCount: number;
  processingTimeMs: number;
  source: 'api' | 'ui' | 'import' | 'backup_restore';
  usedAi: boolean;
  asOfDate: string;
  schemaVersion: number;
  tags: string[];
  requestPayload: ContextWarRequest;
  detailsPayload: InvestigationDetails;
  timestamp: string;
}

export interface PersistedDocumentMeta {
  docId: string;
  ownerId: string;
  docType: string;
  authority: string;
  status: string;
  contentHash: string;
  charCount: number;
  sourceFormat: string;
}

export interface AuditLogRecord {
  id: string;
  actorUid: string;
  action: string;
  resourceType: string;
  resourceId: string;
  outcome: 'success' | 'denied' | 'error';
  summary: string;
  timestamp: string;
}

export interface PublicSettingsRecord {
  schemaVersion: number;
  publicEvaluationEnabled: boolean;
  requireAuthForInvestigate: boolean;
}

export interface SystemConfigRecord extends PublicSettingsRecord {
  allowSelfRegistrationRole: 'viewer' | 'analyst';
  updatedBy: string;
}

export const ALLOWED_CLIENT_ACTIVITY_ACTIONS = [
  'AUTH_SIGN_IN',
  'AUTH_SIGN_OUT',
  'INVESTIGATION_SAVE',
  'INVESTIGATION_DELETE',
  'BACKUP_EXPORT',
  'BACKUP_RESTORE',
  'REPORT_EXPORT',
] as const;

export type ClientActivityAction = (typeof ALLOWED_CLIENT_ACTIVITY_ACTIONS)[number];
const CLIENT_ACTIVITY_ACTION_SET = new Set<string>(ALLOWED_CLIENT_ACTIVITY_ACTIONS);
const CLIENT_ACTIVITY_RESOURCE_SET = new Set(['session', 'investigation', 'backup', 'report']);

export interface ClientActivityRecord {
  id: string;
  actorUid: string;
  action: ClientActivityAction;
  resourceType: 'session' | 'investigation' | 'backup' | 'report';
  resourceId: string;
  outcome: 'success' | 'error';
  summary: string;
  provenance: 'client';
  timestamp: string;
}

export interface EvaluationRunSummaryRecord {
  id?: string;
  suiteType: 'core' | 'adversarial' | 'reliability' | 'integrity' | 'independent';
  ownerId: string;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  passRate: number;
  avgLatencyMs: number;
  seed: number;
  notes: string;
  timestamp?: string;
}

export interface BackupManifestRecord {
  id: string;
  ownerId: string;
  label: string;
  recordCount: number;
  schemaVersion: number;
  checksum: string;
  timestamp: string;
}

export function sanitizeFirestoreId(raw: string, fallbackPrefix = 'rec'): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 120);
  if (!cleaned) return `${fallbackPrefix}-${Date.now()}`;
  return cleaned;
}

export async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function toVerdictLabel(decision: InvestigationDetails['decision']): PersistedInvestigation['verdictLabel'] {
  if (decision === 'eligible') return 'ELIGIBLE';
  if (decision === 'ineligible') return 'NOT ELIGIBLE';
  return 'INSUFFICIENT EVIDENCE';
}

function formatTimestamp(ts: unknown): string {
  if (ts && typeof ts === 'object' && 'toDate' in ts && typeof (ts as { toDate: () => Date }).toDate === 'function') {
    return (ts as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof ts === 'string' && ts) return ts;
  return new Date().toISOString();
}

/** Safe non-destructive schema migration for v1 -> v2 records */
export function migrateInvestigationSchema(id: string, raw: Record<string, unknown>): PersistedInvestigation | null {
  if (!raw || typeof raw !== 'object') return null;
  const req = raw.requestPayload as ContextWarRequest | undefined;
  const details = raw.detailsPayload as InvestigationDetails | undefined;
  if (!req || !details || !Array.isArray(req.documents)) return null;

  const decision =
    raw.decision === 'eligible' || raw.decision === 'ineligible' || raw.decision === 'insufficient_info'
      ? raw.decision
      : details.decision;

  const evidence = Array.isArray(raw.evidence)
    ? raw.evidence.filter((e): e is string => typeof e === 'string').slice(0, 5)
    : (details.evidence ?? []).slice(0, 5);

  return {
    id,
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : '',
    caseId: typeof raw.caseId === 'string' ? raw.caseId.slice(0, 128) : req.case_id || id,
    question: typeof raw.question === 'string' ? raw.question.slice(0, 2000) : req.question || '',
    decision,
    verdictLabel:
      raw.verdictLabel === 'ELIGIBLE' ||
      raw.verdictLabel === 'NOT ELIGIBLE' ||
      raw.verdictLabel === 'INSUFFICIENT EVIDENCE'
        ? raw.verdictLabel
        : toVerdictLabel(decision),
    evidence,
    documentCount: typeof raw.documentCount === 'number' ? raw.documentCount : req.documents.length,
    processingTimeMs: typeof raw.processingTimeMs === 'number' ? raw.processingTimeMs : details.processingTimeMs ?? 0,
    source:
      raw.source === 'api' || raw.source === 'ui' || raw.source === 'import' || raw.source === 'backup_restore'
        ? raw.source
        : 'ui',
    usedAi: Boolean(raw.usedAi),
    asOfDate: typeof raw.asOfDate === 'string' ? raw.asOfDate.slice(0, 10) : req.as_of_date ?? '',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    tags: Array.isArray(raw.tags)
      ? raw.tags.filter((t): t is string => typeof t === 'string').slice(0, 10)
      : [],
    requestPayload: req,
    detailsPayload: details,
    timestamp: formatTimestamp(raw.updatedAt ?? raw.createdAt),
  };
}

const VALID_UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const inFlightProfiles = new Map<string, Promise<UserProfileRecord>>();

function normalizeDisplayName(user: User, override?: string): string {
  const raw = override ?? user.displayName ?? user.email?.split('@')[0] ?? 'Workspace User';
  const trimmed = raw.trim().slice(0, 120);
  return trimmed.length > 0 ? trimmed : 'Workspace User';
}

export function buildInitialUserProfilePayload(user: Pick<User, 'uid' | 'displayName' | 'email'>): {
  uid: string;
  displayName: string;
  role: 'viewer';
  schemaVersion: number;
} {
  return {
    uid: user.uid,
    displayName: normalizeDisplayName(user as User),
    role: 'viewer',
    schemaVersion: CURRENT_SCHEMA_VERSION,
  };
}

/** Ensures a verified user has a least-privilege profile doc (non-PII) and isolated private email doc. */
export async function ensureUserProfile(user: User): Promise<UserProfileRecord> {
  const uid = user.uid;
  if (!VALID_UID_PATTERN.test(uid)) {
    throw new Error('Authenticated user UID does not match the required Firestore document ID format.');
  }
  if (!user.emailVerified) {
    throw new Error('A verified Google email address is required before creating your workspace profile.');
  }

  const existingPromise = inFlightProfiles.get(uid);
  if (existingPromise) {
    return existingPromise;
  }

  const task = (async (): Promise<UserProfileRecord> => {
    const profilePath = `users/${uid}`;
    const profileRef = doc(db, 'users', uid);

    let snap;
    try {
      snap = await getDoc(profileRef);
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, profilePath);
    }

    let profile: UserProfileRecord;
    if (snap.exists()) {
      const data = snap.data() as Partial<UserProfileRecord>;
      const storedRole: UserRole =
        data.role === 'admin' || data.role === 'analyst' || data.role === 'viewer'
          ? data.role
          : 'viewer';
      profile = {
        uid,
        displayName:
          typeof data.displayName === 'string' && data.displayName.trim().length > 0
            ? data.displayName
            : normalizeDisplayName(user),
        role: storedRole,
        schemaVersion:
          typeof data.schemaVersion === 'number' ? data.schemaVersion : CURRENT_SCHEMA_VERSION,
      };
    } else {
      const initial = buildInitialUserProfilePayload(user);
      try {
        await setDoc(profileRef, {
          uid: initial.uid,
          displayName: initial.displayName,
          role: initial.role,
          schemaVersion: initial.schemaVersion,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.CREATE, profilePath);
      }
      profile = { ...initial };
    }

    // Store email strictly in isolated PII subdocument (create only when missing; no redundant writes)
    if (user.email && user.email.trim().length >= 3) {
      const piiPath = `users/${uid}/private/info`;
      const piiRef = doc(db, 'users', uid, 'private', 'info');
      let piiSnap;
      try {
        piiSnap = await getDoc(piiRef);
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, piiPath);
      }
      if (!piiSnap.exists()) {
        try {
          await setDoc(piiRef, {
            uid,
            email: user.email.trim().slice(0, 254),
            updatedAt: serverTimestamp(),
          });
        } catch (error) {
          handleFirestoreError(error, OperationType.CREATE, piiPath);
        }
      }
    }

    return profile;
  })();

  inFlightProfiles.set(uid, task);
  try {
    return await task;
  } finally {
    inFlightProfiles.delete(uid);
  }
}

/** Updates only the user-approved displayName field on the authenticated user's own profile. */
export async function updateOwnDisplayName(user: User, nextDisplayName: string): Promise<string> {
  const uid = user.uid;
  if (!VALID_UID_PATTERN.test(uid)) {
    throw new Error('Invalid user ID.');
  }
  const cleanName = nextDisplayName.trim().slice(0, 120);
  if (cleanName.length < 1) {
    throw new Error('Display name cannot be empty.');
  }
  const profilePath = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      displayName: cleanName,
      updatedAt: serverTimestamp(),
    });
    return cleanName;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, profilePath);
  }
}

export async function listUsersAdmin(): Promise<UserProfileRecord[]> {
  try {
    const q = query(collection(db, 'users'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as UserProfileRecord;
      return {
        uid: data.uid,
        displayName: data.displayName,
        role: data.role,
        schemaVersion: data.schemaVersion,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'users');
  }
}

export async function updateUserRoleAdmin(targetUid: string, role: UserRole): Promise<void> {
  const safeUid = sanitizeFirestoreId(targetUid, 'user');
  try {
    await updateDoc(doc(db, 'users', safeUid), {
      role,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${safeUid}`);
  }
}

export async function saveInvestigationRecord(
  user: User,
  params: {
    id: string;
    caseId: string;
    question: string;
    decision: InvestigationDetails['decision'];
    evidence: string[];
    documentCount: number;
    processingTimeMs: number;
    source: PersistedInvestigation['source'];
    usedAi: boolean;
    asOfDate?: string;
    tags?: string[];
    request: ContextWarRequest;
    details: InvestigationDetails;
  }
): Promise<string> {
  const ownerId = sanitizeFirestoreId(user.uid, 'user');
  const safeId = sanitizeFirestoreId(params.id, 'inv');
  const safeEvidence = Array.from(new Set(params.evidence)).slice(0, 5);
  const safeTags = (params.tags ?? []).map((t) => t.trim().slice(0, 32)).filter(Boolean).slice(0, 10);

  // Guard Firestore 1 MiB document limit before writing
  const estSize = new TextEncoder().encode(
    JSON.stringify({ req: params.request, det: params.details })
  ).byteLength;
  if (estSize > MAX_PAYLOAD_BYTES) {
    throw new Error('Investigation snapshot exceeds safe 850KB Firestore document limit.');
  }

  const invRef = doc(db, 'investigations', safeId);
  const payload = {
    id: safeId,
    ownerId,
    caseId: params.caseId.slice(0, 128),
    question: params.question.slice(0, 2000),
    decision: params.decision,
    verdictLabel: toVerdictLabel(params.decision),
    evidence: safeEvidence,
    documentCount: Math.max(1, Math.min(30, Math.floor(params.documentCount))),
    processingTimeMs: Math.max(0, Number(params.processingTimeMs) || 0),
    source: params.source,
    usedAi: Boolean(params.usedAi),
    asOfDate: (params.asOfDate ?? '').slice(0, 10),
    schemaVersion: CURRENT_SCHEMA_VERSION,
    tags: safeTags,
    requestPayload: params.request,
    detailsPayload: params.details,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(invRef, payload);

    // Store compact SHA-256 document metadata subrecords for duplicate & version tracking
    const batch = writeBatch(db);
    for (const d of params.request.documents.slice(0, 30)) {
      const safeDocId = sanitizeFirestoreId(d.id, 'doc').slice(0, 64);
      const hash = await sha256Hex(d.content.trim().toLowerCase().replace(/\s+/g, ' '));
      const docMetaRef = doc(db, 'investigations', safeId, 'documents', safeDocId);
      batch.set(docMetaRef, {
        docId: safeDocId,
        ownerId,
        docType: (d.type || 'unknown').slice(0, 64),
        authority: (d.authority || 'unknown').slice(0, 64),
        status: (d.status || 'unspecified').slice(0, 64),
        contentHash: hash,
        charCount: d.content.length,
        sourceFormat: 'text',
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return safeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `investigations/${safeId}`);
  }
}

export async function loadInvestigations(user: User, isAdmin: boolean): Promise<PersistedInvestigation[]> {
  try {
    const baseRef = collection(db, 'investigations');
    const q = isAdmin
      ? query(baseRef, orderBy('updatedAt', 'desc'), limit(50))
      : query(baseRef, where('ownerId', '==', user.uid), limit(50));

    const snap = await getDocs(q);
    const items: PersistedInvestigation[] = [];
    for (const d of snap.docs) {
      const migrated = migrateInvestigationSchema(d.id, d.data() as Record<string, unknown>);
      if (migrated) items.push(migrated);
    }
    items.sort((a, b) => (b.timestamp > a.timestamp ? 1 : -1));
    return items;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'investigations');
  }
}

export async function updateInvestigationTags(id: string, tags: string[]): Promise<void> {
  const safeId = sanitizeFirestoreId(id, 'inv');
  const cleanTags = tags.map((t) => t.trim().slice(0, 32)).filter(Boolean).slice(0, 10);
  try {
    await updateDoc(doc(db, 'investigations', safeId), {
      tags: cleanTags,
      schemaVersion: CURRENT_SCHEMA_VERSION,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `investigations/${safeId}`);
  }
}

export async function deleteInvestigationRecord(id: string): Promise<void> {
  const safeId = sanitizeFirestoreId(id, 'inv');
  try {
    await deleteDoc(doc(db, 'investigations', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `investigations/${safeId}`);
  }
}

/**
 * Appends an allowlisted non-privileged client activity event to /activityEvents.
 * Privileged security audit logs (/auditLogs) reject all client writes.
 */
export async function logAuditEvent(
  actorUid: string,
  entry: Omit<AuditLogRecord, 'id' | 'actorUid' | 'timestamp'>
): Promise<void> {
  if (!CLIENT_ACTIVITY_ACTION_SET.has(entry.action)) return;
  if (!CLIENT_ACTIVITY_RESOURCE_SET.has(entry.resourceType)) return;
  if (entry.outcome !== 'success' && entry.outcome !== 'error') return;

  const safeActor = sanitizeFirestoreId(actorUid, 'user');
  const eventId = sanitizeFirestoreId(`act-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, 'act');
  try {
    await setDoc(doc(db, 'activityEvents', eventId), {
      actorUid: safeActor,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: sanitizeFirestoreId(entry.resourceId, 'res').slice(0, 128),
      outcome: entry.outcome,
      summary: (entry.summary.trim() || entry.action).slice(0, 240),
      provenance: 'client',
      createdAt: serverTimestamp(),
    });
  } catch {
    // Do not interrupt core user flow if activity logging fails while offline
  }
}

export async function loadActivityEvents(): Promise<ClientActivityRecord[]> {
  try {
    const q = query(collection(db, 'activityEvents'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorUid: String(data.actorUid ?? ''),
        action: data.action as ClientActivityAction,
        resourceType: data.resourceType as ClientActivityRecord['resourceType'],
        resourceId: String(data.resourceId ?? ''),
        outcome: data.outcome === 'error' ? 'error' : 'success',
        summary: String(data.summary ?? ''),
        provenance: 'client',
        timestamp: formatTimestamp(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'activityEvents');
  }
}

export async function loadAuditLogs(): Promise<AuditLogRecord[]> {
  try {
    const q = query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        actorUid: String(data.actorUid ?? ''),
        action: String(data.action ?? ''),
        resourceType: String(data.resourceType ?? ''),
        resourceId: String(data.resourceId ?? ''),
        outcome: (data.outcome as AuditLogRecord['outcome']) ?? 'success',
        summary: String(data.summary ?? ''),
        timestamp: formatTimestamp(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'auditLogs');
  }
}

export async function loadPublicSettings(): Promise<PublicSettingsRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'publicSettings', 'app'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      schemaVersion: Number(d.schemaVersion ?? CURRENT_SCHEMA_VERSION),
      publicEvaluationEnabled: Boolean(d.publicEvaluationEnabled ?? true),
      requireAuthForInvestigate: Boolean(d.requireAuthForInvestigate ?? false),
    };
  } catch {
    return null;
  }
}

export async function loadSystemConfig(): Promise<SystemConfigRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'systemConfig', 'global'));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      schemaVersion: Number(d.schemaVersion ?? CURRENT_SCHEMA_VERSION),
      publicEvaluationEnabled: Boolean(d.publicEvaluationEnabled ?? true),
      requireAuthForInvestigate: Boolean(d.requireAuthForInvestigate ?? false),
      allowSelfRegistrationRole: d.allowSelfRegistrationRole === 'analyst' ? 'analyst' : 'viewer',
      updatedBy: String(d.updatedBy ?? ''),
    };
  } catch {
    return null;
  }
}

export async function saveSystemConfig(adminUid: string, config: Omit<SystemConfigRecord, 'updatedBy'>): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'systemConfig', 'global'), {
      schemaVersion: config.schemaVersion,
      publicEvaluationEnabled: config.publicEvaluationEnabled,
      requireAuthForInvestigate: config.requireAuthForInvestigate,
      allowSelfRegistrationRole: config.allowSelfRegistrationRole,
      updatedBy: sanitizeFirestoreId(adminUid, 'admin'),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'publicSettings', 'app'), {
      schemaVersion: config.schemaVersion,
      publicEvaluationEnabled: config.publicEvaluationEnabled,
      requireAuthForInvestigate: config.requireAuthForInvestigate,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemConfig/global');
  }
}

export async function saveEvaluationRun(
  user: User,
  run: Omit<EvaluationRunSummaryRecord, 'id' | 'ownerId' | 'timestamp'>
): Promise<string> {
  const runId = sanitizeFirestoreId(`eval-${run.suiteType}-${Date.now()}`, 'eval');
  try {
    await setDoc(doc(db, 'evaluationRuns', runId), {
      suiteType: run.suiteType,
      ownerId: sanitizeFirestoreId(user.uid, 'user'),
      totalCases: Math.max(0, Math.floor(run.totalCases)),
      passedCases: Math.max(0, Math.floor(run.passedCases)),
      failedCases: Math.max(0, Math.floor(run.failedCases)),
      passRate: Math.max(0, Math.min(100, Number(run.passRate))),
      avgLatencyMs: Math.max(0, Number(run.avgLatencyMs)),
      seed: Math.floor(run.seed),
      notes: run.notes.slice(0, 500),
      createdAt: serverTimestamp(),
    });
    return runId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `evaluationRuns/${runId}`);
  }
}

export async function loadEvaluationRuns(user: User, isAdmin: boolean): Promise<EvaluationRunSummaryRecord[]> {
  try {
    const baseRef = collection(db, 'evaluationRuns');
    const q = isAdmin
      ? query(baseRef, orderBy('createdAt', 'desc'), limit(40))
      : query(baseRef, where('ownerId', '==', user.uid), limit(40));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        suiteType: data.suiteType as EvaluationRunSummaryRecord['suiteType'],
        ownerId: String(data.ownerId ?? ''),
        totalCases: Number(data.totalCases ?? 0),
        passedCases: Number(data.passedCases ?? 0),
        failedCases: Number(data.failedCases ?? 0),
        passRate: Number(data.passRate ?? 0),
        avgLatencyMs: Number(data.avgLatencyMs ?? 0),
        seed: Number(data.seed ?? 0),
        notes: String(data.notes ?? ''),
        timestamp: formatTimestamp(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'evaluationRuns');
  }
}

export async function exportInvestigationsBackup(
  user: User,
  isAdmin: boolean,
  records: PersistedInvestigation[],
  label = 'Manual Backup'
): Promise<{ filename: string; checksum: string; count: number }> {
  const payloadData = records.map((r) => ({
    id: r.id,
    caseId: r.caseId,
    question: r.question,
    decision: r.decision,
    verdictLabel: r.verdictLabel,
    evidence: r.evidence,
    documentCount: r.documentCount,
    processingTimeMs: r.processingTimeMs,
    source: r.source,
    usedAi: r.usedAi,
    asOfDate: r.asOfDate,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    tags: r.tags,
    requestPayload: r.requestPayload,
    detailsPayload: r.detailsPayload,
    timestamp: r.timestamp,
  }));

  const serializedRecords = JSON.stringify(payloadData);
  const checksum = await sha256Hex(serializedRecords);

  const backupDoc = {
    format: 'context-iq-backup',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    recordCount: payloadData.length,
    checksum,
    records: payloadData,
  };

  if (isAdmin) {
    const backupId = sanitizeFirestoreId(`bkp-${Date.now()}`, 'bkp');
    try {
      await setDoc(doc(db, 'backups', backupId), {
        ownerId: sanitizeFirestoreId(user.uid, 'admin'),
        label: label.slice(0, 160),
        recordCount: payloadData.length,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        checksum,
        createdAt: serverTimestamp(),
      });
    } catch {
      // Allow local download even if Firestore manifest write fails
    }
  }

  const blob = new Blob([JSON.stringify(backupDoc, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const filename = `context-iq-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);

  await logAuditEvent(user.uid, {
    action: 'BACKUP_EXPORT',
    resourceType: 'backup',
    resourceId: filename,
    outcome: 'success',
    summary: `Exported ${payloadData.length} investigation records (checksum ${checksum.slice(0, 12)}).`,
  });

  return { filename, checksum, count: payloadData.length };
}

export async function restoreInvestigationsBackup(
  user: User,
  rawJson: string,
  existingIds: Set<string>
): Promise<{ restored: number; skippedDuplicates: number; errors: string[] }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { restored: 0, skippedDuplicates: 0, errors: ['Invalid JSON backup file.'] };
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray((parsed as { records?: unknown[] }).records)) {
    return { restored: 0, skippedDuplicates: 0, errors: ['Backup must contain a "records" array.'] };
  }

  const backupObj = parsed as { checksum?: string; records: unknown[] };
  if (backupObj.checksum && typeof backupObj.checksum === 'string') {
    const computed = await sha256Hex(JSON.stringify(backupObj.records));
    if (computed !== backupObj.checksum) {
      return {
        restored: 0,
        skippedDuplicates: 0,
        errors: ['Backup checksum verification failed. File may have been modified or corrupted.'],
      };
    }
  }

  let restored = 0;
  let skippedDuplicates = 0;
  const errors: string[] = [];

  for (const item of backupObj.records.slice(0, 50)) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const id = sanitizeFirestoreId(String(raw.id ?? `restored-${Date.now()}-${restored}`), 'restored');
    if (existingIds.has(id)) {
      skippedDuplicates++;
      continue;
    }

    const migrated = migrateInvestigationSchema(id, raw);
    if (!migrated) {
      errors.push(`Skipped invalid record "${id}".`);
      continue;
    }

    const validation = validateContextWarRequest(migrated.requestPayload);
    if (!validation.valid || !validation.sanitized) {
      errors.push(`Skipped "${id}": ${validation.error ?? 'failed schema validation'}.`);
      continue;
    }

    try {
      await saveInvestigationRecord(user, {
        id: migrated.id,
        caseId: migrated.caseId,
        question: migrated.question,
        decision: migrated.decision,
        evidence: migrated.evidence,
        documentCount: migrated.documentCount,
        processingTimeMs: migrated.processingTimeMs,
        source: 'backup_restore',
        usedAi: migrated.usedAi,
        asOfDate: migrated.asOfDate,
        tags: migrated.tags,
        request: validation.sanitized,
        details: migrated.detailsPayload,
      });
      existingIds.add(id);
      restored++;
    } catch (err) {
      errors.push(`Failed restoring "${id}": ${err instanceof Error ? err.message : 'Write failed.'}`);
    }
  }

  await logAuditEvent(user.uid, {
    action: 'BACKUP_RESTORE',
    resourceType: 'backup',
    resourceId: `restore-${Date.now()}`,
    outcome: errors.length === 0 ? 'success' : 'error',
    summary: `Restored ${restored} records, skipped ${skippedDuplicates} duplicates, ${errors.length} errors.`,
  });

  return { restored, skippedDuplicates, errors };
}

export async function loadBackupManifests(): Promise<BackupManifestRecord[]> {
  try {
    const q = query(collection(db, 'backups'), orderBy('createdAt', 'desc'), limit(25));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        ownerId: String(data.ownerId ?? ''),
        label: String(data.label ?? ''),
        recordCount: Number(data.recordCount ?? 0),
        schemaVersion: Number(data.schemaVersion ?? 2),
        checksum: String(data.checksum ?? ''),
        timestamp: formatTimestamp(data.createdAt),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'backups');
  }
}
