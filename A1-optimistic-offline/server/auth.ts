import type { RequestHandler } from 'express';

export interface AuthUser {
  uid: string;
  name: string;
}
// Injected, so tests and the local demo never need a Firebase service account
export type VerifyToken = (token: string) => Promise<AuthUser>;

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Locals {
      user?: AuthUser;
    }
  }
}

// Bearer guard: a missing, malformed, expired or forged token always ends in 401
export function requireAuth(verify: VerifyToken): RequestHandler {
  return async (req, res, next) => {
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) {
      res.status(401).json({ error: 'Missing Bearer token' });
      return;
    }
    try {
      res.locals.user = await verify(token);
    } catch {
      res.status(401).json({ error: 'Invalid or expired token' });
      return;
    }
    next();
  };
}
