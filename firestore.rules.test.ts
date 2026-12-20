/**
 * Firebase Firestore Emulator security rules test suite for CONTEXT IQ.
 *
 * Run with Java 11+ and @firebase/rules-unit-testing installed:
 *   npm i -D @firebase/rules-unit-testing
 *   npx firebase emulators:exec --only firestore "npx tsx firestore.rules.test.ts"
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';

const PROJECT_ID = 'demo-context-iq-rules';
const ALICE_UID = 'aliceUser001';
const BOB_UID = 'bobUser002';
const ADMIN_UID = 'adminUser001';

async function main() {
  const testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync('firestore.rules', 'utf8'),
    },
  });

  try {
    await testEnv.clearFirestore();

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const aliceDb = testEnv
      .authenticatedContext(ALICE_UID, { email: 'alice@example.com', email_verified: true })
      .firestore();
    const bobDb = testEnv
      .authenticatedContext(BOB_UID, { email: 'bob@example.com', email_verified: true })
      .firestore();
    const unverifiedDb = testEnv
      .authenticatedContext('unverifiedUser1', { email: 'unv@example.com', email_verified: false })
      .firestore();
    const adminDb = testEnv
      .authenticatedContext(ADMIN_UID, { email: 'admin@example.com', email_verified: true, admin: true })
      .firestore();

    // 1. Unauthenticated user creating a profile: DENIED
    await assertFails(
      setDoc(doc(unauthDb, 'users', ALICE_UID), {
        uid: ALICE_UID,
        displayName: 'Alice',
        role: 'viewer',
        schemaVersion: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // 1b. Unverified email creating a profile: DENIED
    await assertFails(
      setDoc(doc(unverifiedDb, 'users', 'unverifiedUser1'), {
        uid: 'unverifiedUser1',
        displayName: 'Unverified',
        role: 'viewer',
        schemaVersion: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // 2. Authenticated user creating their own profile (least-privilege viewer): ALLOWED
    await assertSucceeds(
      setDoc(doc(aliceDb, 'users', ALICE_UID), {
        uid: ALICE_UID,
        displayName: 'Alice Analyst',
        role: 'viewer',
        schemaVersion: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // 2b. Authenticated user creating their own isolated private PII doc: ALLOWED
    await assertSucceeds(
      setDoc(doc(aliceDb, 'users', ALICE_UID, 'private', 'info'), {
        uid: ALICE_UID,
        email: 'alice@example.com',
        updatedAt: serverTimestamp(),
      })
    );

    // 3. Authenticated user updating approved fields in their own profile: ALLOWED
    await assertSucceeds(
      updateDoc(doc(aliceDb, 'users', ALICE_UID), {
        displayName: 'Alice Updated',
        updatedAt: serverTimestamp(),
      })
    );

    // 4. Authenticated user creating another user's profile: DENIED
    await assertFails(
      setDoc(doc(aliceDb, 'users', BOB_UID), {
        uid: BOB_UID,
        displayName: 'Spoofed Bob',
        role: 'viewer',
        schemaVersion: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // 5. Authenticated user updating another user's profile: DENIED
    await assertFails(
      updateDoc(doc(bobDb, 'users', ALICE_UID), {
        displayName: 'Hijacked',
        updatedAt: serverTimestamp(),
      })
    );

    // 5b. Another user reading Alice's private PII doc: DENIED
    await assertFails(getDoc(doc(bobDb, 'users', ALICE_UID, 'private', 'info')));

    // 6. Authenticated user assigning themselves ADMIN on create: DENIED
    await assertFails(
      setDoc(doc(bobDb, 'users', BOB_UID), {
        uid: BOB_UID,
        displayName: 'Bob',
        role: 'admin',
        schemaVersion: 2,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );

    // 6b. Authenticated user assigning themselves ADMIN on update: DENIED
    await assertFails(
      updateDoc(doc(aliceDb, 'users', ALICE_UID), {
        role: 'admin',
        updatedAt: serverTimestamp(),
      })
    );

    // 7. Authenticated user modifying privileged permissions / shadow fields: DENIED
    await assertFails(
      updateDoc(doc(aliceDb, 'users', ALICE_UID), {
        permissions: ['manage_users'],
        admin: true,
        updatedAt: serverTimestamp(),
      })
    );

    // 7b. Authenticated user updating schemaVersion: DENIED
    await assertFails(
      updateDoc(doc(aliceDb, 'users', ALICE_UID), {
        schemaVersion: 3,
        updatedAt: serverTimestamp(),
      })
    );

    // 8. Authorized administrator performing permitted administrative operations: ALLOWED
    await assertSucceeds(getDocs(collection(adminDb, 'users')));
    await assertSucceeds(
      updateDoc(doc(adminDb, 'users', ALICE_UID), {
        role: 'analyst',
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(adminDb, 'systemConfig', 'global'), {
        schemaVersion: 2,
        publicEvaluationEnabled: true,
        requireAuthForInvestigate: false,
        allowSelfRegistrationRole: 'viewer',
        updatedBy: ADMIN_UID,
        updatedAt: serverTimestamp(),
      })
    );
    await assertSucceeds(
      setDoc(doc(adminDb, 'backups', 'bkp-test-1'), {
        ownerId: ADMIN_UID,
        label: 'Test Backup',
        recordCount: 1,
        schemaVersion: 2,
        checksum: 'deadbeef',
        createdAt: serverTimestamp(),
      })
    );

    // 9. Unauthorized user accessing protected collections: DENIED
    await assertFails(getDocs(collection(aliceDb, 'users')));
    await assertFails(getDocs(collection(aliceDb, 'auditLogs')));
    await assertFails(getDocs(collection(aliceDb, 'backups')));
    await assertFails(
      setDoc(doc(aliceDb, 'systemConfig', 'global'), {
        schemaVersion: 2,
        publicEvaluationEnabled: false,
        requireAuthForInvestigate: true,
        allowSelfRegistrationRole: 'viewer',
        updatedBy: ALICE_UID,
        updatedAt: serverTimestamp(),
      })
    );
    await assertFails(deleteDoc(doc(aliceDb, 'users', ALICE_UID)));
    await assertFails(getDoc(doc(unauthDb, 'investigations', 'inv-1')));
    await assertFails(getDoc(doc(aliceDb, 'unmatched', 'secret')));
    await assertFails(
      setDoc(doc(aliceDb, 'unmatched', 'secret'), {
        foo: 'bar',
      })
    );

    // Admin audit log immutability & client write denial
    await assertFails(
      setDoc(doc(aliceDb, 'auditLogs', 'log-fake'), {
        actorUid: ALICE_UID,
        action: 'RBAC_ROLE_UPDATE',
        resourceType: 'user',
        resourceId: ALICE_UID,
        outcome: 'success',
        summary: 'spoofed',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      updateDoc(doc(adminDb, 'auditLogs', 'log-1'), { summary: 'tampered' })
    );
    await assertFails(deleteDoc(doc(adminDb, 'auditLogs', 'log-1')));

    // Client activity stream allowlist & provenance lock
    await assertSucceeds(
      setDoc(doc(aliceDb, 'activityEvents', 'act-1'), {
        actorUid: ALICE_UID,
        action: 'AUTH_SIGN_IN',
        resourceType: 'session',
        resourceId: ALICE_UID,
        outcome: 'success',
        summary: 'Signed in via Google.',
        provenance: 'client',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'activityEvents', 'act-bad'), {
        actorUid: ALICE_UID,
        action: 'RBAC_ROLE_UPDATE',
        resourceType: 'session',
        resourceId: ALICE_UID,
        outcome: 'success',
        summary: 'disallowed privileged action',
        provenance: 'client',
        createdAt: serverTimestamp(),
      })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'activityEvents', 'act-spoof-prov'), {
        actorUid: ALICE_UID,
        action: 'AUTH_SIGN_IN',
        resourceType: 'session',
        resourceId: ALICE_UID,
        outcome: 'success',
        summary: 'spoofed provenance',
        provenance: 'server',
        createdAt: serverTimestamp(),
      })
    );

    // Public settings vs admin-only systemConfig separation
    await assertSucceeds(
      setDoc(doc(adminDb, 'publicSettings', 'app'), {
        schemaVersion: 2,
        publicEvaluationEnabled: true,
        requireAuthForInvestigate: false,
      })
    );
    await assertSucceeds(getDoc(doc(aliceDb, 'publicSettings', 'app')));
    await assertFails(getDoc(doc(aliceDb, 'systemConfig', 'global')));
    await assertFails(
      setDoc(doc(aliceDb, 'publicSettings', 'app'), {
        schemaVersion: 2,
        publicEvaluationEnabled: false,
        requireAuthForInvestigate: true,
      })
    );

    // Complete array validation on investigations (indices beyond [0])
    const baseInv = {
      id: 'inv-array-ok',
      ownerId: ALICE_UID,
      caseId: 'CW-ARR',
      question: 'Eligible?',
      decision: 'eligible',
      verdictLabel: 'ELIGIBLE',
      evidence: ['D1', 'D2', 'D3', 'D4', 'D5'],
      documentCount: 5,
      processingTimeMs: 1,
      source: 'ui',
      usedAi: false,
      asOfDate: '2026-12-19',
      schemaVersion: 2,
      tags: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', 't8', 't9', 't10'],
      requestPayload: {},
      detailsPayload: {},
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await assertSucceeds(setDoc(doc(aliceDb, 'investigations', 'inv-array-ok'), baseInv));
    await assertFails(
      setDoc(doc(aliceDb, 'investigations', 'inv-bad-ev'), {
        ...baseInv,
        id: 'inv-bad-ev',
        evidence: ['D1', 'D2', 'D3', 42, 'D5'],
      })
    );
    await assertFails(
      setDoc(doc(aliceDb, 'investigations', 'inv-bad-tag'), {
        ...baseInv,
        id: 'inv-bad-tag',
        tags: ['t1', 't2', 't3', 't4', 't5', 't6', 't7', ''],
      })
    );

    assert.ok(true);
    console.log('ALL FIRESTORE EMULATOR SECURITY RULES TESTS PASSED');
  } finally {
    await testEnv.cleanup();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
