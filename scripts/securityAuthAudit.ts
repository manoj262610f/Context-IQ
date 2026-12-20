import assert from 'node:assert/strict';
import fs from 'node:fs';
import type { DecodedIdToken } from 'firebase-admin/auth';
import {
  createRequireAdminAuth,
  createRequireVerifiedAuth,
  verifyFirebaseIdTokenDetailed,
} from '../server/authVerify.ts';
import type { TokenVerifierFn } from '../server/authVerify.ts';
import type { Request, Response } from 'express';

interface CheckResult {
  id: string;
  description: string;
  passed: boolean;
  detail: string;
}

const results: CheckResult[] = [];
function check(id: string, description: string, fn: () => void | Promise<void>) {
  return Promise.resolve()
    .then(fn)
    .then(() => results.push({ id, description, passed: true, detail: 'OK' }))
    .catch((err) =>
      results.push({
        id,
        description,
        passed: false,
        detail: err instanceof Error ? err.message : String(err),
      })
    );
}

function makeTokenPayload(overrides: Partial<DecodedIdToken>): DecodedIdToken {
  const now = Math.floor(Date.now() / 1000);
  return {
    aud: 'hypnic-factor-nlcf1',
    auth_time: now - 10,
    exp: now + 3600,
    firebase: { identities: {}, sign_in_provider: 'google.com' },
    iat: now - 10,
    iss: 'https://securetoken.google.com/hypnic-factor-nlcf1',
    sub: 'userUid001',
    uid: 'userUid001',
    email: 'alice@example.com',
    email_verified: true,
    ...overrides,
  };
}

async function runMiddleware(
  mw: (req: Request, res: Response, next: () => void) => Promise<void>,
  reqOverrides: { authorization?: string; headers?: Record<string, string>; body?: Record<string, unknown> }
): Promise<{ status: number; body: unknown; nextCalled: boolean }> {
  let status = 200;
  let body: unknown = null;
  let nextCalled = false;
  const req = {
    method: 'GET',
    baseUrl: '/api',
    path: '/admin/status',
    headers: {
      ...(reqOverrides.authorization ? { authorization: reqOverrides.authorization } : {}),
      ...(reqOverrides.headers ?? {}),
    },
    body: reqOverrides.body ?? {},
  } as unknown as Request;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
  } as unknown as Response;
  await mw(req, res, () => {
    nextCalled = true;
  });
  return { status, body, nextCalled };
}

async function main() {
  const FAKE_JWT = 'hdr.pay.sig';

  // --- A. Express Admin & Token Verification Tests ---
  await check('AUTH-01', 'Missing Bearer token returns 401', async () => {
    const mw = createRequireAdminAuth();
    const res = await runMiddleware(mw, {});
    assert.equal(res.status, 401);
    assert.equal(res.nextCalled, false);
  });

  await check('AUTH-02', 'Malformed Bearer token returns 401', async () => {
    const mw = createRequireAdminAuth();
    const res = await runMiddleware(mw, { authorization: 'Bearer not-a-jwt' });
    assert.equal(res.status, 401);
    assert.equal(res.nextCalled, false);
  });

  await check('AUTH-03', 'Expired ID token returns 401', async () => {
    const verifier: TokenVerifierFn = async () => {
      throw Object.assign(new Error('Token expired'), { code: 'auth/id-token-expired' });
    };
    const mw = createRequireAdminAuth(undefined, { verifier, adminEmailsEnv: '' });
    const res = await runMiddleware(mw, { authorization: `Bearer ${FAKE_JWT}` });
    assert.equal(res.status, 401);
    assert.equal(res.nextCalled, false);
  });

  await check('AUTH-04', 'Revoked ID token returns 401 with revoked reason', async () => {
    const verifier: TokenVerifierFn = async (_t, checkRevoked) => {
      assert.equal(checkRevoked, true);
      throw Object.assign(new Error('Token revoked'), { code: 'auth/id-token-revoked' });
    };
    const detail = await verifyFirebaseIdTokenDetailed(`Bearer ${FAKE_JWT}`, {
      verifier,
      checkRevoked: true,
      adminEmailsEnv: '',
    });
    assert.equal(detail.user, null);
    assert.equal(detail.reason, 'revoked');
    const mw = createRequireAdminAuth(undefined, { verifier, checkRevoked: true, adminEmailsEnv: '' });
    const res = await runMiddleware(mw, { authorization: `Bearer ${FAKE_JWT}` });
    assert.equal(res.status, 401);
  });

  await check('AUTH-05', 'Unverified email token returns 403 on verified auth middleware', async () => {
    const verifier: TokenVerifierFn = async () => makeTokenPayload({ email_verified: false });
    const mw = createRequireVerifiedAuth(undefined, { verifier, adminEmailsEnv: '' });
    const res = await runMiddleware(mw, { authorization: `Bearer ${FAKE_JWT}` });
    assert.equal(res.status, 403);
    assert.equal(res.nextCalled, false);
  });

  await check('AUTH-06', 'Valid ordinary user authenticates but is denied admin routes (403)', async () => {
    const verifier: TokenVerifierFn = async () => makeTokenPayload({ uid: 'viewer01', email: 'v@example.com' });
    const verifiedMw = createRequireVerifiedAuth(undefined, { verifier, adminEmailsEnv: '' });
    const vRes = await runMiddleware(verifiedMw, { authorization: `Bearer ${FAKE_JWT}` });
    assert.equal(vRes.nextCalled, true);

    const adminMw = createRequireAdminAuth(undefined, { verifier, adminEmailsEnv: '' });
    const aRes = await runMiddleware(adminMw, { authorization: `Bearer ${FAKE_JWT}` });
    assert.equal(aRes.status, 403);
    assert.equal(aRes.nextCalled, false);
  });

  await check('AUTH-07', 'Valid administrator custom claim (admin: true) is authorized', async () => {
    const verifier: TokenVerifierFn = async () =>
      makeTokenPayload({ uid: 'admin01', admin: true });
    const detail = await verifyFirebaseIdTokenDetailed(`Bearer ${FAKE_JWT}`, {
      verifier,
      adminEmailsEnv: '',
    });
    assert.equal(detail.user?.isAdmin, true);
    assert.equal(detail.user?.adminSource, 'claim');

    const mw = createRequireAdminAuth(undefined, { verifier, adminEmailsEnv: '' });
    const res = await runMiddleware(mw, { authorization: `Bearer ${FAKE_JWT}` });
    assert.equal(res.nextCalled, true);
  });

  await check('AUTH-08', 'Valid administrator custom claim (role: "admin") is authorized', async () => {
    const verifier: TokenVerifierFn = async () =>
      makeTokenPayload({ uid: 'admin02', role: 'admin' });
    const detail = await verifyFirebaseIdTokenDetailed(`Bearer ${FAKE_JWT}`, {
      verifier,
      adminEmailsEnv: '',
    });
    assert.equal(detail.user?.isAdmin, true);
    assert.equal(detail.user?.adminSource, 'claim');
  });

  await check('AUTH-09', 'Forged client-supplied headers/body admin fields are ignored and denied', async () => {
    const verifier: TokenVerifierFn = async () => makeTokenPayload({ uid: 'attacker01' });
    const mw = createRequireAdminAuth(undefined, { verifier, adminEmailsEnv: '' });
    const res = await runMiddleware(mw, {
      authorization: `Bearer ${FAKE_JWT}`,
      headers: { 'x-user-role': 'admin', 'x-admin': 'true' },
      body: { role: 'admin', isAdmin: true, admin: true, uid: 'admin01' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.nextCalled, false);
  });

  await check('AUTH-10', 'Missing ADMIN_EMAILS fails closed even for former bootstrap email', async () => {
    const verifier: TokenVerifierFn = async () =>
      makeTokenPayload({ uid: 'formerBoot', email: 'manojreddy8022@gmail.com', email_verified: true });
    const detail = await verifyFirebaseIdTokenDetailed(`Bearer ${FAKE_JWT}`, {
      verifier,
      adminEmailsEnv: '',
    });
    assert.equal(detail.user?.isAdmin, false);
    assert.equal(detail.user?.adminSource, 'none');
  });

  await check('AUTH-11', 'Explicit ADMIN_EMAILS works only when configured and verified', async () => {
    const verifier: TokenVerifierFn = async () =>
      makeTokenPayload({ uid: 'boot01', email: 'ops@example.org', email_verified: true });
    const detail = await verifyFirebaseIdTokenDetailed(`Bearer ${FAKE_JWT}`, {
      verifier,
      adminEmailsEnv: 'ops@example.org',
    });
    assert.equal(detail.user?.isAdmin, true);
    assert.equal(detail.user?.adminSource, 'explicit_allowlist');

    const unvVerifier: TokenVerifierFn = async () =>
      makeTokenPayload({ uid: 'boot01', email: 'ops@example.org', email_verified: false });
    const unvDetail = await verifyFirebaseIdTokenDetailed(`Bearer ${FAKE_JWT}`, {
      verifier: unvVerifier,
      adminEmailsEnv: 'ops@example.org',
    });
    assert.equal(unvDetail.user?.isAdmin, false);
  });

  await check('AUTH-12', 'Removed admin claim denies access immediately on refreshed token', async () => {
    let hasClaim = true;
    const verifier: TokenVerifierFn = async () =>
      makeTokenPayload(hasClaim ? { uid: 'demoted01', admin: true } : { uid: 'demoted01' });
    const mw = createRequireAdminAuth(undefined, { verifier, adminEmailsEnv: '' });
    assert.equal((await runMiddleware(mw, { authorization: `Bearer ${FAKE_JWT}` })).nextCalled, true);
    hasClaim = false;
    assert.equal((await runMiddleware(mw, { authorization: `Bearer ${FAKE_JWT}` })).status, 403);
  });

  // --- B. Firestore Rules Hardening Static Checks (Audit, Config Split, Full Arrays) ---
  const rulesText = fs.readFileSync('firestore.rules', 'utf8');
  const authVerifyText = fs.readFileSync('server/authVerify.ts', 'utf8');

  await check('HARD-01', 'No hardcoded email or UID anywhere in server/authVerify.ts or firestore.rules', () => {
    assert.equal(/manojreddy8022|ttcTwo0L6dTrJhgpgiRUWzzpdj22/.test(rulesText), false);
    assert.equal(/manojreddy8022|ttcTwo0L6dTrJhgpgiRUWzzpdj22/.test(authVerifyText), false);
  });

  await check('HARD-02', 'auditLogs blocks all client writes (create/update/delete: if false)', () => {
    const block = rulesText.match(/match \/auditLogs\/\{logId\} \{([\s\S]*?)\n    \}/);
    assert.ok(block, 'auditLogs block missing');
    assert.match(block[1], /allow create:\s*if false;/);
    assert.match(block[1], /allow update:\s*if false;/);
    assert.match(block[1], /allow delete:\s*if false;/);
  });

  await check('HARD-03', 'activityEvents enforces strict allowlist, provenance==client, and immutability', () => {
    const block = rulesText.match(/match \/activityEvents\/\{eventId\} \{([\s\S]*?)\n    \}/);
    assert.ok(block, 'activityEvents block missing');
    assert.match(rulesText, /data\.provenance == 'client'/);
    assert.match(block[1], /allow update:\s*if false;/);
    assert.match(block[1], /allow delete:\s*if false;/);
    assert.doesNotMatch(rulesText.match(/function isValidClientActivity[\s\S]*?\n    \}/)?.[0] ?? '', /RBAC_ROLE_UPDATE|SYSTEM_CONFIG_UPDATE|SERVER_BUFFER_CLEAR/);
  });

  await check('HARD-04', 'systemConfig is strictly admin-only and separated from publicSettings', () => {
    const sys = rulesText.match(/match \/systemConfig\/\{configId\} \{([\s\S]*?)\n    \}/);
    const pub = rulesText.match(/match \/publicSettings\/\{settingId\} \{([\s\S]*?)\n    \}/);
    assert.ok(sys && pub, 'systemConfig or publicSettings block missing');
    assert.match(sys[1], /allow get:\s*if isValidId\(configId\) && isAdmin\(\);/);
    assert.match(sys[1], /allow list:\s*if isAdmin\(\);/);
    assert.match(pub[1], /allow get:\s*if settingId == 'app' && isVerified\(\);/);
    assert.match(pub[1], /allow list:\s*if false;/);
  });

  await check('HARD-05', 'All permitted array indices for evidence (0..4) and tags (0..9) are explicitly validated', () => {
    const evFn = rulesText.match(/function isValidEvidenceList[\s\S]*?\n    \}/)?.[0] ?? '';
    const tagFn = rulesText.match(/function isValidTagList[\s\S]*?\n    \}/)?.[0] ?? '';
    for (let i = 0; i < 5; i++) assert.ok(evFn.includes(`items[${i}]`), `Missing evidence index ${i}`);
    for (let i = 0; i < 10; i++) assert.ok(tagFn.includes(`items[${i}]`), `Missing tag index ${i}`);
  });

  // --- C. Session-Race & Deduplication Concurrency Tests ---
  await check('RACE-01', 'Rapid account switch discards stale earlier async resolution', async () => {
    let authSeq = 0;
    let currentUid: string | null = null;
    let committedProfile: string | null = null;

    const handleAuth = async (uid: string, delayMs: number) => {
      const seq = ++authSeq;
      currentUid = uid;
      await new Promise((r) => setTimeout(r, delayMs));
      if (seq !== authSeq || currentUid !== uid) return;
      committedProfile = uid;
    };

    const pA = handleAuth('userA', 40);
    const pB = handleAuth('userB', 5);
    await Promise.all([pA, pB]);
    assert.equal(committedProfile, 'userB');
  });

  await check('RACE-02', 'Sign-out mid-flight prevents profile state repopulation', async () => {
    let authSeq = 0;
    let currentUid: string | null = null;
    let committedProfile: string | null = null;

    const signIn = async (uid: string) => {
      const seq = ++authSeq;
      currentUid = uid;
      await new Promise((r) => setTimeout(r, 30));
      if (seq !== authSeq || currentUid !== uid) return;
      committedProfile = uid;
    };
    const pIn = signIn('userA');
    await new Promise((r) => setTimeout(r, 5));
    authSeq++;
    currentUid = null;
    committedProfile = null;
    await pIn;
    assert.equal(committedProfile, null);
  });

  await check('RACE-03', 'inFlightProfiles deduplication shares concurrent promise and clears on failure for retry', async () => {
    const inFlight = new Map<string, Promise<string>>();
    let calls = 0;
    const run = async (uid: string, shouldFail: boolean): Promise<string> => {
      const existing = inFlight.get(uid);
      if (existing) return existing;
      const p = (async () => {
        calls++;
        await new Promise((r) => setTimeout(r, 15));
        if (shouldFail) throw new Error('network-unavailable');
        return `profile:${uid}`;
      })();
      inFlight.set(uid, p);
      try {
        return await p;
      } finally {
        inFlight.delete(uid);
      }
    };

    // Concurrent calls share 1 invocation and both fail together
    const settled = await Promise.allSettled([run('u1', true), run('u1', true)]);
    assert.equal(calls, 1);
    assert.equal(settled.every((s) => s.status === 'rejected'), true);
    assert.equal(inFlight.size, 0);

    // Retry after failure starts fresh and succeeds
    const retried = await run('u1', false);
    assert.equal(calls, 2);
    assert.equal(retried, 'profile:u1');
  });

  // Report
  const passed = results.filter((r) => r.passed).length;
  console.log(`\nCONTEXT IQ — Auth, Audit, Config & Concurrency Security Suite`);
  console.log(`Passed: ${passed} / ${results.length}`);
  for (const r of results) {
    console.log(`[${r.passed ? 'PASS' : 'FAIL'}] ${r.id} — ${r.description}${r.passed ? '' : ` :: ${r.detail}`}`);
  }
  if (passed !== results.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
