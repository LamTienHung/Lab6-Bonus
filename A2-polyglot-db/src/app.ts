import { randomUUID } from 'node:crypto';
import { v2 as cloudinary } from 'cloudinary';
import express, { type ErrorRequestHandler, type Express, type Response } from 'express';
import type { Redis } from 'ioredis';
import { isValidObjectId } from 'mongoose';
import { z, ZodError } from 'zod';
import { appendAudit } from './audit';
import { requireAuth, type AuthUser, type VerifyToken } from './auth';
import { CreateFeedItemSchema, FeedItem, toWire, type FeedItemDoc } from './feedItem';
import type { PrismaClient } from './generated/prisma/client';
import { slidingWindowLimit } from './rateLimit';
import { ensureUser, requireRole, ROLES } from './rbac';

export interface Deps {
  prisma: PrismaClient;
  redis: Redis;
  verifyToken: VerifyToken;
  cloudinary: { cloudName: string; apiKey: string; apiSecret: string };
}

const SignSchema = z.strictObject({
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
  size: z.int().positive().max(5 * 1024 * 1024),
});
const ModerateSchema = z.strictObject({
  action: z.enum(['POST_HIDE', 'POST_RESTORE']),
  reason: z.string().trim().min(3).max(500),
});
const RoleParams = z.object({ uid: z.string().min(1).max(128), role: z.enum(ROLES) });

const httpError = (status: number, message: string) => Object.assign(new Error(message), { status });
const isDuplicateKey = (err: unknown) =>
  typeof err === 'object' && err !== null && 'code' in err && err.code === 11000;

function currentUser(res: Response): AuthUser {
  const user = res.locals.user as AuthUser | undefined;
  if (!user) throw httpError(401, 'Unauthorized');
  return user;
}

export function createApp({ prisma, redis, verifyToken, cloudinary: media }: Deps): Express {
  const app = express();
  const auth = requireAuth(verifyToken);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  // ---- MongoDB: feed ----
  app.get('/api/v2/feed', async (_req, res) => {
    const items = await FeedItem.find({ hidden: false }).sort({ createdAt: -1 }).limit(50).lean<FeedItemDoc[]>();
    res.json(items.map(toWire));
  });

  app.post('/api/v2/feed', auth, async (req, res) => {
    const user = currentUser(res);
    const input = CreateFeedItemSchema.parse(req.body);
    await ensureUser(prisma, user);
    try {
      const created = await FeedItem.create({ ...input, authorUid: user.uid });
      res.status(201).json(toWire(created.toObject())); // the change stream broadcasts it
    } catch (err) {
      if (!isDuplicateKey(err)) throw err;
      const existing = await FeedItem.findOne({
        authorUid: user.uid,
        clientRequestId: input.clientRequestId,
      }).lean<FeedItemDoc>();
      if (!existing) throw err;
      res.status(200).json(toWire(existing));
    }
  });

  // ---- PostgreSQL + MongoDB: moderation ----
  // No transaction can span both databases. The ledger records the intent before MongoDB changes and the outcome
  // after, so no change is ever unlogged; a REQUESTED row without an outcome marks a crash to investigate.
  app.post('/api/v2/moderation/feed/:id', auth, requireRole(prisma, 'moderator', 'admin'), async (req, res) => {
    const { action, reason } = ModerateSchema.parse(req.body);
    const targetId = String(req.params.id);
    if (!isValidObjectId(targetId) || !(await FeedItem.exists({ _id: targetId }))) {
      throw httpError(404, 'Feed item not found');
    }
    const entry = { correlationId: randomUUID(), targetId, actorId: currentUser(res).uid, action, reason };

    await appendAudit(prisma, { ...entry, phase: 'REQUESTED' });
    try {
      const result = await FeedItem.updateOne({ _id: targetId }, { $set: { hidden: action === 'POST_HIDE' } });
      if (result.matchedCount === 0) throw httpError(404, 'Feed item not found');
    } catch (err) {
      await appendAudit(prisma, { ...entry, phase: 'FAILED' });
      throw err;
    }
    await appendAudit(prisma, { ...entry, phase: 'APPLIED' });
    res.json({ correlationId: entry.correlationId, targetId, action });
  });

  app.get('/api/v2/moderation/audit/:targetId', auth, requireRole(prisma, 'moderator', 'admin'), async (req, res) => {
    const rows = await prisma.moderationAudit.findMany({
      where: { targetId: String(req.params.targetId) },
      orderBy: [{ actionTimestamp: 'desc' }, { id: 'desc' }], // served by (target_id, action_timestamp)
      take: 100,
    });
    res.json(rows.map((row) => ({ ...row, id: row.id.toString() })));
  });

  // ---- PostgreSQL: roles (one database, so the change and its log share a transaction) ----
  app.put('/api/v2/admin/users/:uid/roles/:role', auth, requireRole(prisma, 'admin'), async (req, res) => {
    const { uid, role } = RoleParams.parse(req.params);
    const actorId = currentUser(res).uid;
    if (!(await prisma.user.findUnique({ where: { id: uid } }))) throw httpError(404, 'User not found');
    await prisma.$transaction(async (tx) => {
      const { id: roleId } = await tx.role.findUniqueOrThrow({ where: { name: role } });
      const { count } = await tx.userRole.createMany({ data: [{ userId: uid, roleId }], skipDuplicates: true });
      if (count === 0) return; // already granted: nothing changed, nothing to log
      await appendAudit(tx, {
        correlationId: randomUUID(),
        targetId: `user:${uid}`,
        actorId,
        action: 'ROLE_GRANT',
        phase: 'APPLIED',
        reason: `Granted role ${role}`,
      });
    });
    res.status(204).end();
  });

  // ---- Redis: quota in front of the signing endpoint ----
  app.post('/api/v2/media/sign', auth, slidingWindowLimit(redis, { limit: 10, windowSec: 60 }), (req, res) => {
    SignSchema.parse(req.body);
    const params = {
      timestamp: Math.round(Date.now() / 1000),
      folder: `lab6/bonus/${currentUser(res).uid}`,
      public_id: randomUUID(),
      allowed_formats: 'jpg,png,webp',
    };
    res.json({
      uploadUrl: `https://api.cloudinary.com/v1_1/${media.cloudName}/image/upload`,
      fields: {
        ...params,
        api_key: media.apiKey,
        signature: cloudinary.utils.api_sign_request(params, media.apiSecret),
      },
    });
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
