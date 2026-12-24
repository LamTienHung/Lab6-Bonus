import { createHash } from 'node:crypto';
import { createApp } from './app';
import { simulatedModel } from './simulatedModel';

// Zero-config local demo: one demo user, avatars are checked but not kept. Loopback only,
// except in the A3 preview container, which sets HOST and publishes the port on 127.0.0.1
const port = Number(process.env.PORT ?? 8093);
createApp({
  origins: [`http://localhost:${port}`, 'http://localhost:5193'],
  verifyToken: async (token) => {
    if (token !== 'demo-token') throw new Error('Unknown demo token');
    return { uid: 'demo-user', name: 'Demo user' };
  },
  storeAvatar: async (_uid, image) =>
    `https://demo.invalid/${createHash('sha256').update(image).digest('hex').slice(0, 12)}`,
  generate: simulatedModel,
  webRoot: 'dist',
}).listen(port, process.env.HOST ?? 'localhost', () => console.log(`[demo] http://localhost:${port}`));
