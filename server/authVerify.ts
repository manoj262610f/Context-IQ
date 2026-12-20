import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { DecodedIdToken } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  isAdmin: boolean;
  adminSource: 'claim' | 'explicit_allowlist' | 'none';
  exp: number;
  claims: Record<string, unknown>;
}

export type AuthFailureReason =
  | 'missing_header'
  | 'malformed_token'
  | 'admin_init_failed'
  | 'invalid_or_expired'
  | 'revoked'
  | 'unverified_email';

export interface AuthVerifyResult {
  user: VerifiedFirebaseUser | null;
  reason?: AuthFailureReason;
}

export type TokenVerifierFn = (token: string, checkRevoked: boolean) => Promise<DecodedIdToken>;

function getFirebaseProjectId(): string | null {
  const fromEnv = process.env.FIREBASE_PROJECT_ID?.trim();
  if (fromEnv && fromEnv !== 'remixed-project-id') return fromEnv;
  try {
    const cfgPath = path.resolve(__dirname, '../firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    }
  } catch {
    return null;
  }
  return null;
}

let initFailed = false;

function getAdminAuthVerifier(): TokenVerifierFn | null {
  const projectId = getFirebaseProjectId();
  if (!projectId || initFailed) return null;
  try {
    const app = getApps().length > 0 ? getApp() : initializeApp({ projectId });
    const adminAuth = getAuth(app);
    return (token: string, checkRevoked: boolean) => adminAuth.verifyIdToken(token, checkRevoked);
  } catch {
    initFailed = true;
    return null;
  }
}

/**
 * Evaluates explicit fail-closed bootstrap allowlist from ADMIN_EMAILS.
 * NEVER falls back to any hardcoded email or UID. Empty/unset disables allowlist completely.
 */
function parseExplicitAdminEmails(envValue: string | undefined): Set<string> {
  if (!envValue || !envValue.trim()) return new Set();
  return new Set(
    envValue
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.length >= 3 && e.includes('@'))
  );
}

export function isRevocationCheckEnabled(): boolean {
  return process.env.FIREBASE_CHECK_REVOCATION === 'true';
}

export interface VerifyOptions {
  checkRevoked?: boolean;
  verifier?: TokenVerifierFn;
  adminEmailsEnv?: string;
}

/**
 * Verifies a Firebase ID token using the official Firebase Admin SDK.
 * Signature, issuer, audience, expiration, and subject are verified cryptographically.
 * Revocation checking runs when FIREBASE_CHECK_REVOCATION=true (requires IAM roles/firebaseauth.viewer
 * on a user-owned project) and fails closed if verification fails.
 */
export async function verifyFirebaseIdTokenDetailed(
  authHeader: string | undefined,
  options: VerifyOptions = {}
): Promise<AuthVerifyResult> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { user: null, reason: 'missing_header' };
  }
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((p) => p.length === 0)) {
    return { user: null, reason: 'malformed_token' };
  }

  const verifier = options.verifier ?? getAdminAuthVerifier();
  if (!verifier) {
    return { user: null, reason: 'admin_init_failed' };
  }

  const checkRevoked = options.checkRevoked ?? isRevocationCheckEnabled();

  let decoded: DecodedIdToken;
  try {
    decoded = await verifier(token, checkRevoked);
  } catch (err) {
    const code =
      err && typeof err === 'object' && 'code' in err
        ? String((err as { code?: unknown }).code ?? '')
        : '';
    if (code === 'auth/id-token-revoked') {
      return { user: null, reason: 'revoked' };
    }
    return { user: null, reason: 'invalid_or_expired' };
  }

  if (!decoded || typeof decoded.uid !== 'string' || decoded.uid.length === 0 || decoded.uid.length > 128) {
    return { user: null, reason: 'invalid_or_expired' };
  }

  const emailVerified = Boolean(decoded.email_verified);
  const hasAdminClaim = decoded.admin === true || decoded.role === 'admin';

  // Fail-closed explicit ADMIN_EMAILS override — inactive unless explicitly configured
  const explicitEmails = parseExplicitAdminEmails(options.adminEmailsEnv ?? process.env.ADMIN_EMAILS);
  const matchesAllowlist =
    emailVerified &&
    typeof decoded.email === 'string' &&
    explicitEmails.size > 0 &&
    explicitEmails.has(decoded.email.toLowerCase());

  const isAdmin = emailVerified && (hasAdminClaim || matchesAllowlist);
  const adminSource: VerifiedFirebaseUser['adminSource'] = !isAdmin
    ? 'none'
    : hasAdminClaim
      ? 'claim'
      : 'explicit_allowlist';

  return {
    user: {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified,
      isAdmin,
      adminSource,
      exp: decoded.exp,
      claims: {
        admin: decoded.admin === true,
        role: typeof decoded.role === 'string' ? decoded.role : undefined,
      },
    },
  };
}

export async function verifyFirebaseIdToken(
  authHeader: string | undefined,
  options: VerifyOptions = {}
): Promise<VerifiedFirebaseUser | null> {
  const result = await verifyFirebaseIdTokenDetailed(authHeader, options);
  return result.user;
}

export type AuditRecorderFn = (event: {
  method: string;
  path: string;
  statusCode: number;
  actorUid: string;
  outcome: 'success' | 'denied' | 'error';
  provenance: 'server' | 'client_activity';
  summary: string;
}) => void;

export interface AuthenticatedRequest extends Request {
  verifiedUser?: VerifiedFirebaseUser;
}

/**
 * Reusable Express middleware requiring a valid, verified Firebase ID token.
 * Denies access (401) on missing, malformed, expired, revoked, or unverified tokens.
 */
export function createRequireVerifiedAuth(
  recordAudit?: AuditRecorderFn,
  options: VerifyOptions = {}
) {
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    const result = await verifyFirebaseIdTokenDetailed(req.headers.authorization, options);
    if (!result.user || !result.user.emailVerified) {
      const statusCode = result.user && !result.user.emailVerified ? 403 : 401;
      const reason = result.user && !result.user.emailVerified ? 'unverified_email' : result.reason ?? 'unauthorized';
      recordAudit?.({
        method: req.method,
        path: `${req.baseUrl}${req.path}`,
        statusCode,
        actorUid: result.user?.uid ?? 'anonymous',
        outcome: 'denied',
        provenance: 'server',
        summary: `Rejected authentication (${reason}).`,
      });
      res.status(statusCode).json({
        error:
          statusCode === 403
            ? 'Verified email address required.'
            : reason === 'revoked'
              ? 'Session has been revoked. Please sign in again.'
              : 'Verified Firebase Bearer token required.',
      });
      return;
    }
    req.verifiedUser = result.user;
    next();
  };
}

/**
 * Reusable Express middleware requiring a verified Firebase ID token with trusted admin authorization.
 * Fails closed (401/403) when token is missing, invalid, revoked, unverified, or lacks admin privileges.
 */
export function createRequireAdminAuth(
  recordAudit?: AuditRecorderFn,
  options: VerifyOptions = {}
) {
  const requireVerified = createRequireVerifiedAuth(recordAudit, options);
  return async (req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> => {
    await requireVerified(req, res, () => {
      const user = req.verifiedUser;
      if (!user || !user.isAdmin) {
        recordAudit?.({
          method: req.method,
          path: `${req.baseUrl}${req.path}`,
          statusCode: 403,
          actorUid: user?.uid ?? 'anonymous',
          outcome: 'denied',
          provenance: 'server',
          summary: 'Blocked non-admin access to privileged endpoint.',
        });
        res.status(403).json({ error: 'Administrator privileges required.' });
        return;
      }
      next();
    });
  };
}
