import cors from 'cors';
import type { RequestHandler } from 'express';
import helmet from 'helmet';

// Strict headers on every response. No 'unsafe-inline' and no 'unsafe-eval' anywhere.
export function securityHeaders(): RequestHandler {
  return helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'https://res.cloudinary.com'],
        connectSrc: ["'self'", 'https://identitytoolkit.googleapis.com', 'https://securetoken.googleapis.com'],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    // Two years + subdomains + preload is what hstspreload.org requires (browsers ignore it over plain http)
    strictTransportSecurity: { maxAge: 63_072_000, includeSubDomains: true, preload: true },
    referrerPolicy: { policy: 'no-referrer' },
  });
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

// Exact-match allowlist. CORS headers alone only hide the response from a foreign page,
// so writes from an unknown origin are also refused before any handler runs.
export function corsAllowlist(origins: string[]): RequestHandler[] {
  return [
    cors({ origin: origins, methods: ['GET', 'POST'], allowedHeaders: ['Authorization', 'Content-Type'], maxAge: 600 }),
    (req, res, next) => {
      const { origin } = req.headers;
      if (origin && !SAFE_METHODS.has(req.method) && !origins.includes(origin)) {
        res.status(403).json({ error: 'Origin not allowed' });
        return;
      }
      next();
    },
  ];
}
