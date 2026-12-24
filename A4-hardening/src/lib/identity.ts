import type { Auth } from 'firebase/auth';

export interface Identity {
  uid: string;
  getToken: () => Promise<string>;
}

// Accepted only by server/demo.ts, which listens on 127.0.0.1; it is not a credential
const DEMO: Identity = { uid: 'demo-user', getToken: async () => 'demo-token' };

async function firebaseIdentity(auth: Auth): Promise<Identity> {
  const { signInAnonymously } = await import('firebase/auth');
  await auth.authStateReady(); // reuse the persisted user across reloads
  const user = auth.currentUser ?? (await signInAnonymously(auth)).user;
  return { uid: user.uid, getToken: () => user.getIdToken() }; // refreshes itself when expired
}

let identity: Promise<Identity> | undefined;

// Firebase anonymous sign-in when VITE_FIREBASE_* is configured, otherwise the local demo user
export function getIdentity(): Promise<Identity> {
  identity ??= (async () => {
    const { VITE_FIREBASE_API_KEY: apiKey, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID } = import.meta.env;
    if (!apiKey) return DEMO;
    const [{ initializeApp }, { getAuth }] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
    const app = initializeApp({ apiKey, authDomain: VITE_FIREBASE_AUTH_DOMAIN, projectId: VITE_FIREBASE_PROJECT_ID });
    return firebaseIdentity(getAuth(app));
  })().catch((err: unknown) => {
    identity = undefined; // sign-in failed offline: try again on the next call
    throw err;
  });
  return identity;
}
