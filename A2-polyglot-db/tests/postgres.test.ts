import RedisMock from 'ioredis-mock';
import request from 'supertest';
import express from 'express';
import { beforeAll, expect, it, vi } from 'vitest';
import { appendAudit, type AuditEntry } from '../src/audit';
import type { PrismaClient } from '../src/generated/prisma/client';
import { slidingWindowLimit } from '../src/rateLimit';
import { createTestPrisma, grant } from './postgres';

let prisma: PrismaClient;
const entry: AuditEntry = {
  correlationId: crypto.randomUUID(),
  targetId: 'post-1',
  actorId: 'mod',
  action: 'POST_HIDE',
  phase: 'APPLIED',
  reason: "'); DROP TABLE users; --",
};

beforeAll(async () => {
  prisma = await createTestPrisma();
  await grant(prisma, 'mod', 'moderator');
});

it('stores hostile text as plain data', async () => {
  await appendAudit(prisma, entry);
  expect((await prisma.moderationAudit.findFirstOrThrow()).reason).toBe(entry.reason);
  expect(await prisma.user.count()).toBe(1);
});

it('the ledger rejects UPDATE, DELETE and TRUNCATE', async () => {
  await expect(prisma.moderationAudit.updateMany({ data: { reason: 'edited' } })).rejects.toThrow(/append-only/);
  await expect(prisma.moderationAudit.deleteMany()).rejects.toThrow(/append-only/);
  await expect(prisma.$executeRaw`TRUNCATE moderation_audit`).rejects.toThrow(/append-only/);
  expect(await prisma.moderationAudit.count()).toBe(1);
});

it('foreign keys reject unknown actors and protect users that have history', async () => {
  await expect(appendAudit(prisma, { ...entry, actorId: 'ghost' })).rejects.toThrow();
  await expect(prisma.user.delete({ where: { id: 'mod' } })).rejects.toThrow();
});

it('the compliance index covers (target_id, action_timestamp)', async () => {
  const rows = await prisma.$queryRaw<{ indexdef: string }[]>`
    SELECT indexdef FROM pg_indexes WHERE tablename = 'moderation_audit'`;
  expect(rows.some((r) => r.indexdef.includes('(target_id, action_timestamp)'))).toBe(true);
});

it('the rate limit slides over the window boundary', async () => {
  let now = 60_000_000;
  const redis = new RedisMock();
  const app = express().get(
    '/',
    (_req, res, next) => {
      res.locals.user = { uid: 'u', name: 'u' };
      next();
    },
    slidingWindowLimit(redis, { limit: 3, windowSec: 60, now: () => now }),
    (_req, res) => void res.end(),
  );
  const hit = async () => (await request(app).get('/')).status;

  now += 59_000; // end of a window
  expect([await hit(), await hit(), await hit(), await hit()]).toEqual([200, 200, 200, 429]);
  now += 2_000; // a fixed window would allow a fresh burst here
  expect(await hit()).toBe(429);
  now += 120_000;
  expect(await hit()).toBe(200);

  vi.spyOn(console, 'error').mockImplementationOnce(() => {});
  vi.spyOn(redis, 'multi').mockImplementationOnce(() => {
    throw new Error('Redis down');
  });
  expect(await hit()).toBe(503);
});
