import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import { createApp } from './app';
import { PostModel } from './post';

// Zero-config local demo: throwaway MongoDB, one demo user, real-time off, loopback only
const mongod = await MongoMemoryServer.create();
await mongoose.connect(mongod.getUri());
await PostModel.init();

createApp({
  verifyToken: async (token) => {
    if (token !== 'demo-token') throw new Error('Unknown demo token');
    return { uid: 'demo-user', name: 'Demo user' };
  },
  publish: async () => {},
}).listen(8090, '127.0.0.1', () => console.log('[demo api] http://127.0.0.1:8090'));
