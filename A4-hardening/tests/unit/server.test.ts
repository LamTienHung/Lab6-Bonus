import request from 'supertest';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../server/app';
import { sniffImage } from '../../server/sniff';

const JPEG = Buffer.from('ffd8ffe000104a464946', 'hex');
const PNG = Buffer.from('89504e470d0a1a0a0000000d', 'hex');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const WAV = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVEfmt ')]);
const EXE = Buffer.from('4d5a90000300000004000000', 'hex');

const ORIGIN = 'https://app.test';
const storeAvatar = vi.fn(async () => 'https://cdn.test/a');
const app = createApp({
  origins: [ORIGIN],
  verifyToken: async (token) => {
    if (token !== 'good') throw new Error('bad');
    return { uid: 'u', name: 'u' };
  },
  storeAvatar,
  generate: async function* () {
    yield 'a ';
    yield 'b';
  },
});
const upload = (file: Buffer, name = 'a.png', contentType = 'image/png') =>
  request(app).post('/api/v2/avatar').set('Authorization', 'Bearer good').attach('avatar', file, { filename: name, contentType });

beforeEach(() => storeAvatar.mockClear());

it('sniffs signatures, including truncated and look-alike files', () => {
  expect([JPEG, PNG, WEBP].map(sniffImage)).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  expect([WAV, EXE, PNG.subarray(0, 4), Buffer.alloc(0), Buffer.from('<svg onload=x>')].map(sniffImage)).toEqual(
    Array(5).fill(null),
  );
});

describe('avatar upload', () => {
  it('refuses an executable that claims to be a PNG', async () => {
    expect((await upload(EXE, 'cute.png', 'image/png')).status).toBe(415);
    expect(storeAvatar).not.toHaveBeenCalled();
  });

  it('uses the detected type when the client declares another one', async () => {
    const res = await upload(JPEG, 'run.exe', 'application/x-msdownload');
    expect([res.status, res.body.type]).toEqual([201, 'image/jpeg']);
    expect(storeAvatar).toHaveBeenCalledWith('u', JPEG, 'image/jpeg');
  });

  it('413 above 5 MB, 400 without a file, 401 without a token', async () => {
    expect((await upload(Buffer.concat([JPEG, Buffer.alloc(5 * 1024 * 1024)]))).status).toBe(413);
    expect((await request(app).post('/api/v2/avatar').set('Authorization', 'Bearer good')).status).toBe(400);
    expect((await request(app).post('/api/v2/avatar')).status).toBe(401);
  });
});

it('sends strict headers on every response, errors included', async () => {
  for (const path of ['/api/v2/ai/stream', '/missing']) {
    const { headers } = await request(app).get(path);
    expect(headers['content-security-policy']).toContain("default-src 'none'");
    expect(headers['content-security-policy']).not.toContain('unsafe');
    expect(headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains; preload');
    expect(headers['x-content-type-options']).toBe('nosniff');
    expect(headers['x-powered-by']).toBeUndefined();
  }
});

it('CORS: only listed origins are allowed, and foreign writes are refused', async () => {
  const get = (origin: string) => request(app).get('/api/v2/ai/stream').set('Origin', origin);
  expect((await get(ORIGIN)).headers['access-control-allow-origin']).toBe(ORIGIN);
  expect((await get('https://app.test.evil.com')).headers['access-control-allow-origin']).toBeUndefined();
  expect((await upload(PNG).set('Origin', 'https://evil.test')).status).toBe(403);
  expect((await upload(PNG).set('Origin', 'null')).status).toBe(403);
  expect((await upload(PNG).set('Origin', ORIGIN)).status).toBe(201);
});
