import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app';
import { PostModel } from '../../server/post';

// Real mongod: the point of these tests is the unique index, which a mock cannot prove
let mongod: MongoMemoryServer;
const publish = vi.fn(async () => {});
const app = createApp({
  verifyToken: async (token) => {
    if (!token.startsWith('user-')) throw new Error('bad token');
    return { uid: token, name: token };
  },
  publish,
});
const send = (body: object, token = 'user-a') =>
  request(app).post('/api/v2/posts').set('Authorization', `Bearer ${token}`).send(body);

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri());
  await PostModel.init();
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongod?.stop();
});
beforeEach(async () => {
  await PostModel.deleteMany({});
  publish.mockReset().mockResolvedValue(undefined);
});

it('20 concurrent submits with one key create one row and one broadcast', async () => {
  const body = { caption: 'Round 14', clientRequestId: crypto.randomUUID() };
  const responses = await Promise.all(Array.from({ length: 20 }, () => send(body)));
  expect(responses.filter((r) => r.status === 201)).toHaveLength(1);
  expect(responses.filter((r) => r.status === 200)).toHaveLength(19);
  expect(new Set(responses.map((r) => r.body._id)).size).toBe(1);
  expect(await PostModel.countDocuments()).toBe(1);
  expect(publish).toHaveBeenCalledTimes(1);
});

it('the key is scoped to its author', async () => {
  const body = { caption: 'Same key', clientRequestId: crypto.randomUUID() };
  expect((await send(body, 'user-a')).status).toBe(201);
  const other = await send(body, 'user-b');
  expect(other.status).toBe(201);
  expect(other.body.authorUid).toBe('user-b');
});

it('reusing a key for different content is refused', async () => {
  const clientRequestId = crypto.randomUUID();
  await send({ caption: 'First', clientRequestId });
  expect((await send({ caption: 'Second', clientRequestId })).status).toBe(409);
});

it('401 without a valid token, 400 on a bad body, nothing stored', async () => {
  const body = { caption: 'x', clientRequestId: crypto.randomUUID() };
  expect((await request(app).post('/api/v2/posts').send(body)).status).toBe(401);
  expect((await send(body, 'forged')).status).toBe(401);
  expect((await send({ ...body, clientRequestId: 'abc' })).status).toBe(400);
  expect((await send({ ...body, authorUid: 'someone-else' })).status).toBe(400);
  expect(await PostModel.countDocuments()).toBe(0);
});

it('a realtime outage does not fail a saved post', async () => {
  vi.spyOn(console, 'error').mockImplementationOnce(() => {});
  publish.mockRejectedValueOnce(new Error('Pusher down'));
  expect((await send({ caption: 'x', clientRequestId: crypto.randomUUID() })).status).toBe(201);
});
