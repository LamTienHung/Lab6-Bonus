import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import type { VerifyToken } from './auth';

// Production verifier: Firebase Admin checks signature, expiry and project of the ID token
export function firebaseVerifier(config: { projectId: string; clientEmail: string; privateKey: string }): VerifyToken {
  const auth = getAuth(initializeApp({ credential: cert(config) }));
  return async (token) => {
    const decoded = await auth.verifyIdToken(token);
    const name: unknown = decoded.name;
    return { uid: decoded.uid, name: typeof name === 'string' ? name : (decoded.email ?? 'anonymous') };
  };
}
