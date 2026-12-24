import 'dotenv/config';
import mongoose from 'mongoose';
import Pusher from 'pusher';
import { z } from 'zod';
import { createApp } from './app';
import { firebaseVerifier } from './firebase';
import { PostModel } from './post';

const required = z.string().min(1);
const env = z
  .object({
    PORT: z.coerce.number().int().positive().default(8090),
    MONGODB_URI: z.string().startsWith('mongodb'),
    FIREBASE_PROJECT_ID: required,
    FIREBASE_CLIENT_EMAIL: z.email(),
    FIREBASE_PRIVATE_KEY: required.transform((k) => k.replace(/\\n/g, '\n')),
    PUSHER_APP_ID: required,
    PUSHER_KEY: required,
    PUSHER_SECRET: required,
    PUSHER_CLUSTER: required,
  })
  .parse(process.env);

const pusher = new Pusher({
  appId: env.PUSHER_APP_ID,
  key: env.PUSHER_KEY,
  secret: env.PUSHER_SECRET,
  cluster: env.PUSHER_CLUSTER,
  useTLS: true,
});

await mongoose.connect(env.MONGODB_URI);
await PostModel.init(); // the unique index must exist before the first request is accepted

createApp({
  verifyToken: firebaseVerifier({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY,
  }),
  publish: async (post) => {
    await pusher.trigger('posts', 'inserted', post);
  },
}).listen(env.PORT, () => console.log(`[api] http://localhost:${env.PORT}`));
