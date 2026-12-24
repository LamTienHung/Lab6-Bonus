import 'dotenv/config';
import { v2 as cloudinary } from 'cloudinary';
import { z } from 'zod';
import { createApp } from './app';
import { firebaseVerifier } from './firebase';
import { simulatedModel } from './simulatedModel';

const required = z.string().min(1);
const env = z
  .object({
    PORT: z.coerce.number().int().positive().default(8093),
    CORS_ORIGINS: required.transform((s) => s.split(',').map((o) => o.trim())).pipe(z.array(z.url())),
    FIREBASE_PROJECT_ID: required,
    FIREBASE_CLIENT_EMAIL: z.email(),
    FIREBASE_PRIVATE_KEY: required.transform((k) => k.replace(/\\n/g, '\n')),
    CLOUDINARY_CLOUD_NAME: required,
    CLOUDINARY_API_KEY: required,
    CLOUDINARY_API_SECRET: required,
  })
  .parse(process.env);

cloudinary.config({
  cloud_name: env.CLOUDINARY_CLOUD_NAME,
  api_key: env.CLOUDINARY_API_KEY,
  api_secret: env.CLOUDINARY_API_SECRET,
});

createApp({
  origins: env.CORS_ORIGINS,
  verifyToken: firebaseVerifier({
    projectId: env.FIREBASE_PROJECT_ID,
    clientEmail: env.FIREBASE_CLIENT_EMAIL,
    privateKey: env.FIREBASE_PRIVATE_KEY,
  }),
  // The server picks folder and name; nothing from the client's file name is reused
  storeAvatar: (uid, image) =>
    new Promise((resolve, reject) => {
      const options = { folder: 'lab6/bonus/avatars', public_id: uid, overwrite: true, resource_type: 'image' as const };
      cloudinary.uploader
        .upload_stream(options, (err, result) =>
          result ? resolve(result.secure_url) : reject(new Error(err?.message ?? 'Upload failed')),
        )
        .end(image);
    }),
  generate: simulatedModel,
  webRoot: 'dist',
}).listen(env.PORT, () => console.log(`[api] http://localhost:${env.PORT}`));
