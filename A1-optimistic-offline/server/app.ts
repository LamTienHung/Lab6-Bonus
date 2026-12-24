import express, { type ErrorRequestHandler, type Express } from 'express';
import { ZodError } from 'zod';
import { requireAuth, type VerifyToken } from './auth';
import { CreatePostSchema, PostModel, toWire, type StoredPost, type WirePost } from './post';

export interface Deps {
  verifyToken: VerifyToken;
  publish: (post: WirePost) => Promise<void>;
}

const isDuplicateKey = (err: unknown) =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;

export function createApp({ verifyToken, publish }: Deps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  app.get('/api/v2/posts', async (_req, res) => {
    const posts = await PostModel.find().sort({ createdAt: -1 }).limit(50).lean<StoredPost[]>();
    res.json(posts.map(toWire));
  });

  // Insert first and let the unique index decide. A "find, then insert" check would leave a race window.
  app.post('/api/v2/posts', requireAuth(verifyToken), async (req, res) => {
    const user = res.locals.user;
    if (!user) throw new Error('requireAuth did not set a user');
    const input = CreatePostSchema.parse(req.body);

    try {
      const created = await PostModel.create({ ...input, authorUid: user.uid, username: user.name });
      const post = toWire(created);
      // Best effort: the post is saved, a realtime outage must not fail the request
      await publish(post).catch((err: unknown) => console.error('[realtime]', err));
      res.status(201).json(post);
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      const winner = await PostModel.findOne({
        authorUid: user.uid,
        clientRequestId: input.clientRequestId,
      }).lean<StoredPost>();
      if (!winner) throw err;
      if (winner.caption !== input.caption) {
        res.status(409).json({ error: 'clientRequestId was already used for a different post' });
        return;
      }
      res.status(200).json(toWire(winner)); // replay: stored result, no second row, no second broadcast
    }
  });

  const onError: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
    if (err instanceof ZodError) {
      res.status(400).json({ error: err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') });
      return;
    }
    if (err instanceof Error && 'status' in err && typeof err.status === 'number' && err.status < 500) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error('[error]', err);
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(onError);
  return app;
}
