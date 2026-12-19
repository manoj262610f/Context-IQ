import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const BOOTSTRAP_ADMIN_EMAIL = 'manojreddy8022@gmail.com';

export interface VerifiedFirebaseUser {
  uid: string;
  email?: string;
  emailVerified: boolean;
  isAdmin: boolean;
  exp: number;
}

interface JwkEntry {
  kid: string;
  kty: string;
  alg?: string;
  n: string;
  e: string;
}

let cachedProjectId: string | null = null;
let cachedKeys: Map<string, crypto.KeyObject> = new Map();
let cacheExpiresAt = 0;

function getFirebaseProjectId(): string | null {
  if (process.env.FIREBASE_PROJECT_ID) return process.env.FIREBASE_PROJECT_ID;
  if (cachedProjectId) return cachedProjectId;
  try {
    const cfgPath = path.resolve(__dirname, '../firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        cachedProjectId = parsed.projectId;
        return cachedProjectId;
      }
    }
  } catch {
    return null;
  }
  return null;
}

async function getGooglePublicKey(kid: string): Promise<crypto.KeyObject | null> {
  const now = Date.now();
  if (cachedKeys.has(kid) && now < cacheExpiresAt) {
    return cachedKeys.get(kid) ?? null;
  }

  try {
    const res = await fetch(JWKS_URL);
    if (!res.ok) return null;
    const cacheControl = res.headers.get('cache-control') ?? '';
    const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
    const maxAgeMs = maxAgeMatch ? Number(maxAgeMatch[1]) * 1000 : 3_600_000;
    const data = (await res.json()) as { keys?: JwkEntry[] };
    const nextMap = new Map<string, crypto.KeyObject>();
    for (const jwk of data.keys ?? []) {
      if (!jwk.kid || jwk.kty !== 'RSA') continue;
      const keyObj = crypto.createPublicKey({ key: jwk as unknown as crypto.JsonWebKey, format: 'jwk' });
      nextMap.set(jwk.kid, keyObj);
    }
    cachedKeys = nextMap;
    cacheExpiresAt = now + Math.max(60_000, maxAgeMs);
    return cachedKeys.get(kid) ?? null;
  } catch {
    return null;
  }
}

function base64UrlDecode(segment: string): Buffer {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
  return Buffer.from(padded, 'base64');
}

/**
 * Verifies a Firebase ID token RS256 signature and claims using Google's public JWKS.
 * Requires zero IAM permissions and works cleanly on Cloud Run / Starter Tier projects.
 */
export async function verifyFirebaseIdToken(authHeader: string | undefined): Promise<VerifiedFirebaseUser | null> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const projectId = getFirebaseProjectId();
  if (!projectId) return null;

  try {
    const header = JSON.parse(base64UrlDecode(parts[0]).toString('utf8')) as { alg?: string; kid?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;

    const publicKey = await getGooglePublicKey(header.kid);
    if (!publicKey) return null;

    const signedData = Buffer.from(`${parts[0]}.${parts[1]}`, 'utf8');
    const signature = base64UrlDecode(parts[2]);
    const validSig = crypto.verify('RSA-SHA256', signedData, publicKey, signature);
    if (!validSig) return null;

    const payload = JSON.parse(base64UrlDecode(parts[1]).toString('utf8')) as {
      iss?: string;
      aud?: string;
      sub?: string;
      exp?: number;
      iat?: number;
      email?: string;
      email_verified?: boolean;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    if (payload.iss !== `https://securetoken.google.com/${projectId}`) return null;
    if (payload.aud !== projectId) return null;
    if (!payload.sub || typeof payload.sub !== 'string' || payload.sub.length > 128) return null;
    if (typeof payload.exp !== 'number' || payload.exp <= nowSec) return null;
    if (typeof payload.iat !== 'number' || payload.iat > nowSec + 60) return null;

    const emailVerified = Boolean(payload.email_verified);
    const adminAllowlist = (process.env.ADMIN_EMAILS || BOOTSTRAP_ADMIN_EMAIL)
      .split(',')
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);

    const isAdmin =
      emailVerified &&
      typeof payload.email === 'string' &&
      adminAllowlist.includes(payload.email.toLowerCase());

    return {
      uid: payload.sub,
      email: payload.email,
      emailVerified,
      isAdmin,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}
