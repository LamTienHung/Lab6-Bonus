import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { Redis } from 'ioredis';
import mongoose from 'mongoose';
import Pusher from 'pusher';
import { z } from 'zod';
import { createApp } from './app';
import { FeedItem } from './feedItem';
import { startFeedStream } from './feedStream';
import { firebaseVerifier } from './firebase';
import { PrismaClient } from './generated/prisma/client';

const required = z.string().min(1);
const env = z
  .object({
    PORT: z.coerce.number().int().positive().default(8091),
    DATABASE_URL: z.string().startsWith('postgres'),
    MONGODB_URI: z.string().startsWith('mongodb'),
    REDIS_URL: z.string().startsWith('redis'),
    FIREBASE_PROJECT_ID: required,
    FIREBASE_CLIENT_EMAIL: z.email(),
    FIREBASE_PRIVATE_KEY: required.transform((k) => k.replace(/\\n/g, '\n')),
    CLOUDINARY_CLOUD_NAME: required,
    CLOUDINARY_API_KEY: required,
    CLOUDINARY_API_SECRET: required,
    PUSHER_APP_ID: required,
    PUSHER_KEY: required,
    PUSHER_SECRET: required,
    PUSHER_CLUSTER: required,
  })
  .parse(process.env);

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: env.DATABASE_URL }) });
const redis = new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 });
redis.on('error', (err) => console.error('[redis]', err.message));
const pusher = new Pusher({
  appId: env.PUSHER_APP_ID,
  key: env.PUSHER_KEY,
  secret: env.PUSHER_SECRET,
  cluster: env.PUSHER_CLUSTER,
  useTLS: true,
});

await mongoose.connect(env.MONGODB_URI);
await FeedItem.init(); // unique index first, requests second
const stream = await startFeedStream(async (event, payload) => {
  await pusher.trigger('feed', event, payload);
});

const server = createApp({
  prisma,
  redis,
  verifyToken: firebaseVerifier({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY,
  }),
  cloudinary: {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    apiSecret: env.CLOUDINARY_API_SECRET,
  },
}).listen(env.PORT, () => console.log(`[api] http://localhost:${env.PORT}`));

async function shutdown(): Promise<void> {
  server.close();
  await stream.stop();
  await Promise.allSettled([mongoose.disconnect(), prisma.$disconnect(), redis.quit()]);
  process.exit(0);
}
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
