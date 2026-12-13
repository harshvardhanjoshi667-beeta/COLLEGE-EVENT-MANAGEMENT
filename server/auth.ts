import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db.ts';

/**
 * Secret used to sign and verify JSON Web Tokens (JWT).
 * Set JWT_SECRET in your environment for production deployments.
 */
const JWT_SECRET = process.env.JWT_SECRET || 'campuspulse-dev-jwt-secret-change-in-production';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'student' | 'admin';
  department: string;
  year: string;
  created_at: string;
  firebase_uid?: string | null;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

const FIREBASE_PROJECT_ID = 'campusplus-77108';
const FIREBASE_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  const response = await fetch(FIREBASE_CERTS_URL);
  if (!response.ok) {
    throw new Error('Unable to fetch Google Firebase public verification certificates.');
  }

  const cacheControl = response.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSeconds = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;

  cachedCerts = (await response.json()) as Record<string, string>;
  certsExpiresAt = Date.now() + maxAgeSeconds * 1000;
  return cachedCerts;
}

export interface VerifiedFirebaseToken {
  uid: string;
  email: string;
  name?: string;
}

/**
 * Cryptographically verifies a Firebase Auth ID token against project campusplus-77108
 * using Google's official RS256 x509 certificates (no service account private key required).
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const decodedHeader = jwt.decode(idToken, { complete: true }) as
    | { header?: { kid?: string } }
    | null;
  const kid = decodedHeader?.header?.kid;
  if (!kid) {
    throw new Error('Invalid Firebase ID token header.');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[kid];
  if (!cert) {
    throw new Error('Firebase ID token signing key not recognized.');
  }

  const verified = jwt.verify(idToken, cert, {
    algorithms: ['RS256'],
    audience: FIREBASE_PROJECT_ID,
    issuer: `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`,
  }) as { sub?: string; email?: string; name?: string; email_verified?: boolean };

  if (!verified.sub || !verified.email) {
    throw new Error('Firebase ID token is missing required user identity claims.');
  }

  if (verified.email_verified !== true) {
    throw new Error('Email address is not verified. Please verify your email first.');
  }

  return {
    uid: verified.sub,
    email: verified.email.toLowerCase(),
    name: verified.name,
  };
}

/**
 * Generates a signed JWT valid for 7 days containing the user's ID and role.
 */
export function signAuthToken(user: Pick<AuthUser, 'id' | 'email' | 'role'>): string {
  return jwt.sign(
    { userId: user.id, email: user.email, role: user.role },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
}

/**
 * Verifies a raw JWT token string and returns the fresh user row from SQLite.
 */
export function resolveUserFromToken(token?: string | null): AuthUser | undefined {
  if (!token) {
    return undefined;
  }

  try {
    const payload = jwt.verify(token.trim(), JWT_SECRET) as { userId: number };
    const row = db
      .prepare('SELECT id, name, email, role, department, year, created_at FROM users WHERE id = ?')
      .get(payload.userId) as AuthUser | undefined;
    return row;
  } catch {
    return undefined;
  }
}

/**
 * Reads a Bearer token from the Authorization header and fetches the fresh
 * user row from SQLite so deleted users or changed roles take effect immediately.
 */
function resolveUserFromRequest(req: Request): AuthUser | undefined {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return undefined;
  }
  return resolveUserFromToken(header.slice('Bearer '.length));
}

/**
 * Middleware: attaches req.user if a valid token is provided, otherwise continues as guest.
 */
export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  req.user = resolveUserFromRequest(req);
  next();
}

/**
 * Middleware: requires a valid authenticated session (returns 401 otherwise).
 */
export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const user = resolveUserFromRequest(req);
  if (!user) {
    res.status(401).json({ error: 'Authentication required. Please log in to continue.' });
    return;
  }
  req.user = user;
  next();
}

/**
 * Middleware: requires the authenticated user to have the 'admin' role (returns 403 otherwise).
 */
export function requireAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Organizer or admin privileges are required for this action.' });
    return;
  }
  next();
}
