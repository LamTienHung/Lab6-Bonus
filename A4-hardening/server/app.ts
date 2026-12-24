import express, { type ErrorRequestHandler, type Express } from 'express';
import multer, { MulterError } from 'multer';
import { requireAuth, type VerifyToken } from './auth';
import { corsAllowlist, securityHeaders } from './security';
import { sniffImage, type ImageType } from './sniff';

export interface Deps {
  origins: string[];
  verifyToken: VerifyToken;
  storeAvatar: (uid: string, image: Buffer, type: ImageType) => Promise<string>;
  generate: () => AsyncIterable<string>;
  webRoot?: string;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024, files: 1, fields: 0, parts: 1 },
});

export function createApp({ origins, verifyToken, storeAvatar, generate, webRoot }: Deps): Express {
  const app = express();
  app.disable('x-powered-by');
  app.use(securityHeaders());
  app.use(corsAllowlist(origins));

  // Auth runs before multer: anonymous callers cannot make the server buffer 5 MB
  app.post('/api/v2/avatar', requireAuth(verifyToken), upload.single('avatar'), async (req, res) => {
    const user = res.locals.user;
    if (!user) throw new Error('requireAuth did not set a user');
    if (!req.file) {
      res.status(400).json({ error: 'Attach one image in the "avatar" field' });
      return;
    }
    const type = sniffImage(req.file.buffer);
    if (!type) {
      res.status(415).json({ error: 'The file content is not a JPEG, PNG or WebP image' });
      return;
    }
    res.status(201).json({ type, url: await storeAvatar(user.uid, req.file.buffer, type) });
  });

  app.get('/api/v2/ai/stream', async (_req, res) => {
    res.type('text/plain').setHeader('Cache-Control', 'no-store');
    for await (const token of generate()) {
      if (res.destroyed) return; // the reader pressed Stop or left
      res.write(token);
    }
    res.end();
  });

  if (webRoot) app.use(express.static(webRoot));
  app.use((_req, res) => void res.status(404).json({ error: 'Not found' }));

  const onError: ErrorRequestHandler = (err: unknown, _req, res, next) => {
    if (res.headersSent) return next(err);
    if (err instanceof MulterError) {
      const tooLarge = err.code === 'LIMIT_FILE_SIZE';
      res.status(tooLarge ? 413 : 400).json({ error: tooLarge ? 'Image must be 5 MB or smaller' : err.message });
      return;
    }
    console.error('[error]', err);
    res.status(500).json({ error: 'Internal server error' });
  };
  app.use(onError);
  return app;
}
