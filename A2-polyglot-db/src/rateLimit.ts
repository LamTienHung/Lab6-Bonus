import type { RequestHandler } from 'express';
import type { Redis } from 'ioredis';

interface Options {
  limit: number;
  windowSec: number;
  now?: () => number;
}

// Sliding-window counter: the current fixed window plus the still-relevant share of the previous one.
// Unlike a plain fixed window, it does not allow a double burst around the window boundary.
export function slidingWindowLimit(redis: Redis, { limit, windowSec, now = Date.now }: Options): RequestHandler {
  return async (_req, res, next) => {
    const uid = res.locals.user?.uid;
    if (!uid) throw new Error('slidingWindowLimit must run after requireAuth');

    const seconds = now() / 1000;
    const window = Math.floor(seconds / windowSec);
    const elapsed = (seconds % windowSec) / windowSec;
    const key = (w: number) => `rl:sign:${uid}:${w}`;

    let used: number;
    try {
      // MULTI runs INCR and EXPIRE as one unit, so a crash cannot leave a counter that never expires
      const replies = await redis
        .multi()
        .incr(key(window))
        .expire(key(window), windowSec * 2)
        .get(key(window - 1))
        .exec();
      const [current, , previous] = replies ?? [];
      const error = current?.[0] ?? previous?.[0];
      if (!current || error) throw error ?? new Error('Transaction aborted');
      used = Number(current[1]) + Number(previous?.[1] ?? 0) * (1 - elapsed);
    } catch (err) {
      // Fail closed: signing costs money, so no quota check means no signature
      console.error('[rate limit]', err);
      res.status(503).json({ error: 'Upload signing is temporarily unavailable' });
      return;
    }

    if (used > limit) {
      res.setHeader('Retry-After', Math.ceil(windowSec * (1 - elapsed)));
      res.status(429).json({ error: 'Too many upload requests' });
      return;
    }
    next();
  };
}
