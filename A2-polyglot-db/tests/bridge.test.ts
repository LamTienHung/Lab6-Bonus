import RedisMock from 'ioredis-mock';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { createApp } from '../src/app';
import { FeedItem } from '../src/feedItem';
import { startFeedStream } from '../src/feedStream';
import type { PrismaClient } from '../src/generated/prisma/client';
import { createTestPrisma, grant } from './postgres';

let replSet: MongoMemoryReplSet;
let prisma: PrismaClient;
let app: ReturnType<typeof createApp>;
let stream: Awaited<ReturnType<typeof startFeedStream>>;
const publish = vi.fn(async (_event: string, _payload: object) => {});

const as = (uid: string) => ({ Authorization: `Bearer ${uid}` });
const createPost = async (caption: string) => {
  const body = { kind: 'post', caption, clientRequestId: crypto.randomUUID() };
  const res = await request(app).post('/api/v2/feed').set(as('author')).send(body);
  expect(res.status).toBe(201);
  return { id: res.body._id as string, body };
};
const moderate = (id: string, action: string, uid = 'mod') =>
  request(app).post(`/api/v2/moderation/feed/${id}`).set(as(uid)).send({ action, reason: 'Doxxing' });

beforeAll(async () => {
  [replSet, prisma] = await Promise.all([MongoMemoryReplSet.create(), createTestPrisma()]);
  await mongoose.connect(replSet.getUri());
  await FeedItem.init();
  await grant(prisma, 'mod', 'moderator');
  await grant(prisma, 'root', 'admin');
  stream = await startFeedStream(publish);
  app = createApp({
    prisma,
    redis: new RedisMock(),
    verifyToken: async (uid) => ({ uid, name: uid }),
    cloudinary: { cloudName: 'demo', apiKey: 'key', apiSecret: 'fake-secret' },
  });
});
afterAll(async () => {
  await stream?.stop();
  await mongoose.disconnect();
  await replSet?.stop();
});

it('a new item reaches realtime through the change stream; a replay does not', async () => {
  const { id, body } = await createPost('Hello');
  await vi.waitFor(() =>
    expect(publish).toHaveBeenCalledWith('inserted', expect.objectContaining({ _id: id, caption: 'Hello' })),
  );
  const replay = await request(app).post('/api/v2/feed').set(as('author')).send(body);
  expect([replay.status, replay.body._id]).toEqual([200, id]);
  expect(await FeedItem.countDocuments({ clientRequestId: body.clientRequestId })).toBe(1);
});

it('stores each kind with its own fields and rejects a mixed payload', async () => {
  const streak = { kind: 'streak', caption: 'Again', club: 'Man Dan FC', losses: 7 };
  const post = (extra: object) =>
    request(app)
      .post('/api/v2/feed')
      .set(as('author'))
      .send({ ...streak, clientRequestId: crypto.randomUUID(), ...extra });
  expect((await post({})).body).toMatchObject(streak);
  expect((await post({ videoUrl: 'https://cdn.test/a.mp4' })).status).toBe(400);
});

it('hiding updates MongoDB, writes the PostgreSQL ledger and broadcasts the removal', async () => {
  const { id } = await createPost('Bad');
  expect((await moderate(id, 'POST_HIDE')).status).toBe(200);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledWith('removed', { _id: id }));

  const feed = await request(app).get('/api/v2/feed');
  expect(feed.body.map((i: { _id: string }) => i._id)).not.toContain(id);
  const audit = await request(app).get(`/api/v2/moderation/audit/${id}`).set(as('mod'));
  expect(audit.body.map((r: { phase: string }) => r.phase)).toEqual(['APPLIED', 'REQUESTED']);
});

it('a MongoDB failure is recorded as FAILED', async () => {
  const { id } = await createPost('Unlucky');
  vi.spyOn(console, 'error').mockImplementationOnce(() => {});
  vi.spyOn(FeedItem, 'updateOne').mockImplementationOnce(() => {
    throw new Error('Mongo down');
  });
  expect((await moderate(id, 'POST_HIDE')).status).toBe(500);
  const rows = await prisma.moderationAudit.findMany({ where: { targetId: id }, orderBy: { id: 'asc' } });
  expect(rows.map((r) => r.phase)).toEqual(['REQUESTED', 'FAILED']);
});

it('RBAC: members cannot moderate, moderators cannot grant roles, admins can', async () => {
  const { id } = await createPost('Target');
  expect((await moderate(id, 'POST_HIDE', 'author')).status).toBe(403);
  const grantUrl = '/api/v2/admin/users/author/roles/moderator';
  expect((await request(app).put(grantUrl).set(as('mod'))).status).toBe(403);
  expect((await request(app).put(grantUrl).set(as('root'))).status).toBe(204);
  expect((await request(app).put(grantUrl).set(as('root'))).status).toBe(204);
  expect(await prisma.moderationAudit.count({ where: { targetId: 'user:author' } })).toBe(1);
  expect((await moderate(id, 'POST_HIDE', 'author')).status).toBe(200);
});

it('signing needs a token, never leaks the secret, and is limited per user', async () => {
  const sign = (uid?: string) =>
    request(app)
      .post('/api/v2/media/sign')
      .set(uid ? as(uid) : {})
      .send({ mimeType: 'image/png', size: 1000 });
  expect((await sign()).status).toBe(401);
  const statuses: number[] = [];
  for (let i = 0; i < 11; i++) {
    const res = await sign('uploader');
    statuses.push(res.status);
    expect(JSON.stringify(res.body)).not.toContain('fake-secret');
  }
  expect(statuses.filter((s) => s === 200)).toHaveLength(10);
  expect(statuses.at(-1)).toBe(429);
  expect((await sign('someone-else')).status).toBe(200);
});
