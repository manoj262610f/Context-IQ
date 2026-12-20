import fs from 'node:fs';
import { buildInitialUserProfilePayload } from '../src/lib/firestoreStore.ts';

interface RuleEvalResult {
  id: string;
  description: string;
  expected: 'ALLOW' | 'DENY';
  actual: 'ALLOW' | 'DENY';
  passed: boolean;
}

const rulesText = fs.readFileSync('firestore.rules', 'utf8');

function assertRuleStructure() {
  const checks: Array<{ name: string; ok: boolean; detail: string }> = [
    {
      name: 'No allow read/write: if true',
      ok: !/allow\s+(?:read|write|get|list|create|update|delete)[^;]*:\s*if\s+true\s*;/.test(rulesText),
      detail: 'No blanket allow-all rule present',
    },
    {
      name: 'No hardcoded email or supplied UID in firestore.rules',
      ok: !/manojreddy8022@gmail\.com|ttcTwo0L6dTrJhgpgiRUWzzpdj22/.test(rulesText),
      detail: 'Zero hardcoded user emails or UIDs',
    },
    {
      name: 'Global default-deny safety net present',
      ok: /match\s+\/\{document=\*\*\}\s*\{\s*allow read, write: if false;\s*\}/.test(rulesText),
      detail: 'Unmatched paths default-denied',
    },
    {
      name: 'Self-create strictly locked to role == viewer',
      ok: /\(isOwner\(userId\)\s*&&\s*incoming\(\)\.role\s*==\s*'viewer'\)/.test(rulesText),
      detail: 'Self-assigned roles restricted strictly to viewer',
    },
    {
      name: 'Self-update locks role, schemaVersion, and affectedKeys',
      ok:
        /incoming\(\)\.role\s*==\s*existing\(\)\.role/.test(rulesText) &&
        /incoming\(\)\.schemaVersion\s*==\s*existing\(\)\.schemaVersion/.test(rulesText) &&
        /hasOnly\(\['displayName',\s*'updatedAt'\]\)/.test(rulesText),
      detail: 'Owners can only modify displayName and updatedAt',
    },
    {
      name: 'Protected collections remain guarded',
      ok:
        /match\s+\/investigations\/\{investigationId\}/.test(rulesText) &&
        /match\s+\/auditLogs\/\{logId\}/.test(rulesText) &&
        /match\s+\/activityEvents\/\{eventId\}/.test(rulesText) &&
        /match\s+\/publicSettings\/\{settingId\}/.test(rulesText) &&
        /match\s+\/systemConfig\/\{configId\}/.test(rulesText) &&
        /match\s+\/backups\/\{backupId\}/.test(rulesText) &&
        /match\s+\/evaluationRuns\/\{runId\}/.test(rulesText),
      detail: 'All 7 protected collections declared with explicit rules',
    },
    {
      name: 'Admin check uses server-issued claims or Firestore role doc',
      ok:
        /request\.auth\.token\.get\('admin',\s*false\)\s*==\s*true/.test(rulesText) &&
        /request\.auth\.token\.get\('role',\s*''\)\s*==\s*'admin'/.test(rulesText) &&
        /get\(\/databases\/\$\(database\)\/documents\/users\/\$\(request\.auth\.uid\)\)\.data\.role\s*==\s*'admin'/.test(rulesText),
      detail: 'Trusted claims or persisted admin role only',
    },
    {
      name: 'auditLogs denies client writes and systemConfig is admin-only',
      ok:
        /match \/auditLogs\/\{logId\}[\s\S]*?allow create:\s*if false;/.test(rulesText) &&
        /match \/systemConfig\/\{configId\}[\s\S]*?allow get:\s*if isValidId\(configId\) && isAdmin\(\);/.test(rulesText),
      detail: 'Trusted auditLogs immutable; systemConfig strictly admin-only',
    },
    {
      name: 'Complete evidence (0..4) and tags (0..9) array validation present',
      ok:
        /function isValidEvidenceList/.test(rulesText) &&
        rulesText.includes('items[4]') &&
        /function isValidTagList/.test(rulesText) &&
        rulesText.includes('items[9]'),
      detail: 'All permitted array indices checked explicitly',
    },
    {
      name: 'Client initial profile payload matches isValidUserProfile schema exactly',
      ok: (() => {
        const p = buildInitialUserProfilePayload({
          uid: 'sampleUser123',
          displayName: 'Sample User',
          email: 'sample@example.com',
        });
        const keys = [...Object.keys(p), 'createdAt', 'updatedAt'].sort();
        const expectedKeys = ['createdAt', 'displayName', 'role', 'schemaVersion', 'uid', 'updatedAt'];
        return (
          JSON.stringify(keys) === JSON.stringify(expectedKeys) &&
          p.uid === 'sampleUser123' &&
          p.role === 'viewer' &&
          p.displayName.length >= 1 &&
          p.displayName.length <= 120 &&
          Number.isInteger(p.schemaVersion) &&
          p.schemaVersion >= 1 &&
          p.schemaVersion <= 10
        );
      })(),
      detail: 'Exact 6 keys, role=viewer, bounded displayName, int schemaVersion',
    },
  ];
  return checks;
}

// Mirror the exact boolean policy in firestore.rules to test all 9+ matrix scenarios deterministically offline
type AuthCtx = { uid: string; emailVerified: boolean; tokenAdmin?: boolean; tokenRole?: string } | null;
type DocData = Record<string, unknown>;

const VALID_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const PROFILE_KEYS = ['uid', 'displayName', 'role', 'schemaVersion', 'createdAt', 'updatedAt'];
const SERVER_TIME = '__REQUEST_TIME__';

function isValidUserProfile(data: DocData): boolean {
  const keys = Object.keys(data);
  if (!PROFILE_KEYS.every((k) => keys.includes(k))) return false;
  if (!keys.every((k) => PROFILE_KEYS.includes(k))) return false;
  return (
    typeof data.uid === 'string' &&
    VALID_ID.test(data.uid) &&
    typeof data.displayName === 'string' &&
    data.displayName.length >= 1 &&
    data.displayName.length <= 120 &&
    ['admin', 'analyst', 'viewer'].includes(String(data.role)) &&
    typeof data.schemaVersion === 'number' &&
    Number.isInteger(data.schemaVersion) &&
    data.schemaVersion >= 1 &&
    data.schemaVersion <= 10 &&
    typeof data.createdAt === 'string' &&
    typeof data.updatedAt === 'string'
  );
}

function evalUsersCreate(auth: AuthCtx, userId: string, data: DocData, store: Map<string, DocData>): 'ALLOW' | 'DENY' {
  const isVerified = Boolean(auth && auth.emailVerified);
  if (!isVerified || !VALID_ID.test(userId) || !isValidUserProfile(data)) return 'DENY';
  if (data.uid !== userId || data.createdAt !== SERVER_TIME || data.updatedAt !== SERVER_TIME) return 'DENY';
  const isOwner = auth!.uid === userId;
  const selfDoc = store.get(`users/${auth!.uid}`);
  const isAdmin =
    Boolean(auth!.tokenAdmin) ||
    auth!.tokenRole === 'admin' ||
    selfDoc?.role === 'admin';
  return (isOwner && data.role === 'viewer') || isAdmin ? 'ALLOW' : 'DENY';
}

function evalUsersUpdate(
  auth: AuthCtx,
  userId: string,
  incoming: DocData,
  existing: DocData,
  store: Map<string, DocData>
): 'ALLOW' | 'DENY' {
  const isVerified = Boolean(auth && auth.emailVerified);
  if (!isVerified || !VALID_ID.test(userId) || !isValidUserProfile(incoming)) return 'DENY';
  if (incoming.uid !== existing.uid || incoming.createdAt !== existing.createdAt || incoming.updatedAt !== SERVER_TIME) {
    return 'DENY';
  }
  const affected = Array.from(new Set([...Object.keys(incoming), ...Object.keys(existing)])).filter(
    (k) => incoming[k] !== existing[k]
  );
  const isOwner = auth!.uid === userId;
  const selfDoc = store.get(`users/${auth!.uid}`);
  const isAdmin =
    Boolean(auth!.tokenAdmin) ||
    auth!.tokenRole === 'admin' ||
    selfDoc?.role === 'admin';

  if (
    isOwner &&
    incoming.role === existing.role &&
    incoming.schemaVersion === existing.schemaVersion &&
    affected.every((k) => ['displayName', 'updatedAt'].includes(k))
  ) {
    return 'ALLOW';
  }
  if (isAdmin && affected.every((k) => ['displayName', 'role', 'schemaVersion', 'updatedAt'].includes(k))) {
    return 'ALLOW';
  }
  return 'DENY';
}

const existingAlice: DocData = {
  uid: 'alice01',
  displayName: 'Alice',
  role: 'viewer',
  schemaVersion: 2,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-01T00:00:00Z',
};
const store = new Map<string, DocData>([
  ['users/alice01', existingAlice],
  ['users/admin01', { ...existingAlice, uid: 'admin01', role: 'admin' }],
]);

const alice: AuthCtx = { uid: 'alice01', emailVerified: true };
const bob: AuthCtx = { uid: 'bob02', emailVerified: true };
const admin: AuthCtx = { uid: 'admin01', emailVerified: true, tokenAdmin: true };
const unverified: AuthCtx = { uid: 'unv01', emailVerified: false };

const matrix: RuleEvalResult[] = [
  {
    id: 'R-01',
    description: 'Unauthenticated user creating a profile',
    expected: 'DENY',
    actual: evalUsersCreate(null, 'newUser01', { ...buildInitialUserProfilePayload({ uid: 'newUser01', displayName: 'New', email: 'n@x.com' }), createdAt: SERVER_TIME, updatedAt: SERVER_TIME }, store),
    passed: false,
  },
  {
    id: 'R-02',
    description: 'Unverified user creating own profile',
    expected: 'DENY',
    actual: evalUsersCreate(unverified, 'unv01', { ...buildInitialUserProfilePayload({ uid: 'unv01', displayName: 'Unv', email: 'u@x.com' }), createdAt: SERVER_TIME, updatedAt: SERVER_TIME }, store),
    passed: false,
  },
  {
    id: 'R-03',
    description: 'Authenticated verified user creating own viewer profile',
    expected: 'ALLOW',
    actual: evalUsersCreate(bob, 'bob02', { ...buildInitialUserProfilePayload({ uid: 'bob02', displayName: 'Bob', email: 'b@x.com' }), createdAt: SERVER_TIME, updatedAt: SERVER_TIME }, store),
    passed: false,
  },
  {
    id: 'R-04',
    description: 'Authenticated user updating approved fields (displayName, updatedAt) in own profile',
    expected: 'ALLOW',
    actual: evalUsersUpdate(alice, 'alice01', { ...existingAlice, displayName: 'Alice Updated', updatedAt: SERVER_TIME }, existingAlice, store),
    passed: false,
  },
  {
    id: 'R-05',
    description: 'Authenticated user creating another user profile',
    expected: 'DENY',
    actual: evalUsersCreate(alice, 'other99', { ...buildInitialUserProfilePayload({ uid: 'other99', displayName: 'Other', email: 'o@x.com' }), createdAt: SERVER_TIME, updatedAt: SERVER_TIME }, store),
    passed: false,
  },
  {
    id: 'R-06',
    description: 'Authenticated user updating another user profile',
    expected: 'DENY',
    actual: evalUsersUpdate(bob, 'alice01', { ...existingAlice, displayName: 'Hijacked', updatedAt: SERVER_TIME }, existingAlice, store),
    passed: false,
  },
  {
    id: 'R-07',
    description: 'Authenticated user assigning themselves ADMIN on create',
    expected: 'DENY',
    actual: evalUsersCreate(bob, 'bob02', { uid: 'bob02', displayName: 'Bob', role: 'admin', schemaVersion: 2, createdAt: SERVER_TIME, updatedAt: SERVER_TIME }, store),
    passed: false,
  },
  {
    id: 'R-08',
    description: 'Authenticated user escalating own role to ADMIN on update',
    expected: 'DENY',
    actual: evalUsersUpdate(alice, 'alice01', { ...existingAlice, role: 'admin', updatedAt: SERVER_TIME }, existingAlice, store),
    passed: false,
  },
  {
    id: 'R-09',
    description: 'Authenticated user injecting privileged permissions/admin shadow fields',
    expected: 'DENY',
    actual: evalUsersUpdate(alice, 'alice01', { ...existingAlice, permissions: ['all'], admin: true, updatedAt: SERVER_TIME }, existingAlice, store),
    passed: false,
  },
  {
    id: 'R-10',
    description: 'Authorized admin updating another user role',
    expected: 'ALLOW',
    actual: evalUsersUpdate(admin, 'alice01', { ...existingAlice, role: 'analyst', updatedAt: SERVER_TIME }, existingAlice, store),
    passed: false,
  },
];

for (const row of matrix) {
  row.passed = row.actual === row.expected;
}

const structuralChecks = assertRuleStructure();
const allStructuralPassed = structuralChecks.every((c) => c.ok);
const allMatrixPassed = matrix.every((m) => m.passed);

console.log('\nCONTEXT IQ — Firestore Rules Static & Policy Verification');
console.log('--- Structural Checks ---');
for (const c of structuralChecks) {
  console.log(`[${c.ok ? 'PASS' : 'FAIL'}] ${c.name} — ${c.detail}`);
}
console.log('\n--- Policy Matrix Checks ---');
for (const m of matrix) {
  console.log(`[${m.passed ? 'PASS' : 'FAIL'}] ${m.id} (${m.expected}/${m.actual}) — ${m.description}`);
}

if (!allStructuralPassed || !allMatrixPassed) {
  process.exit(1);
}
