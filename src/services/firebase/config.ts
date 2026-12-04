import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  terminate, clearIndexedDbPersistence, connectFirestoreEmulator, type Firestore,
} from 'firebase/firestore';
import { connectStorageEmulator, getStorage, type FirebaseStorage } from 'firebase/storage';
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';

/**
 * Local development against the Firebase emulators (`npm run emulators`, then
 * `npm run dev:emu`). Uses an emulator-only "demo-" project, so nothing reaches the real one.
 * Never on in a production build.
 */
export const emulatorMode = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === '1';

const firebaseConfig = emulatorMode
  ? {
      apiKey: 'demo-key',
      authDomain: 'demo-stub-live.firebaseapp.com',
      projectId: 'demo-stub-live',
      storageBucket: 'demo-stub-live.appspot.com',
      messagingSenderId: '000000000000',
      appId: '1:000:web:000',
    }
  : {
      apiKey: import.meta.env.VITE_FIREBASE_API_KEY || 'demo-key',
      authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || 'demo.firebaseapp.com',
      projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || 'demo-project',
      storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || 'demo.appspot.com',
      messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '000000000000',
      appId: import.meta.env.VITE_FIREBASE_APP_ID || '1:000:web:000',
    };

export const isFirebaseConfigured = emulatorMode || !!import.meta.env.VITE_FIREBASE_API_KEY;

/**
 * App Check's reCAPTCHA Enterprise site key ("The Stub Live App Check" in the-stub-live, allowed on
 * the-stub-live.web.app, .firebaseapp.com and localhost): public by design, like the Firebase
 * config above. Empty, App Check would not start. Never started under the emulators, which
 * cannot check real tokens.
 */
export const APP_CHECK_SITE_KEY = '6Lc_Qz8uAAAAAJUn7afql2MTW_QoGs2ZV4h-rl1H';

let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let storage: FirebaseStorage;
let functions: Functions;

/**
 * Firestore with an on-device cache, so the archive opens offline and reopens without waiting
 * for the network. This is the only local copy of a user's stubs.
 */
function createDb(firebaseApp: FirebaseApp): Firestore {
  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
      // An empty optional field is skipped instead of failing the whole save.
      ignoreUndefinedProperties: true,
    });
  } catch {
    // Already initialised (hot reload) or no IndexedDB: carry on with the in-memory cache.
    return getFirestore(firebaseApp);
  }
}

try {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  // App Check first, so the very first database and function calls carry its token.
  if (!emulatorMode && APP_CHECK_SITE_KEY && typeof window !== 'undefined') {
    initializeAppCheck(app, { provider: new ReCaptchaEnterpriseProvider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true });
  }
  db = createDb(app);
  storage = getStorage(app);
  functions = getFunctions(app, 'us-east1');
  if (emulatorMode) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8686);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
  }
} catch (e) {
  console.warn('Firebase initialization failed:', e);
  app = initializeApp(firebaseConfig, 'fallback');
  auth = getAuth(app);
  db = getFirestore(app);
  storage = getStorage(app);
  functions = getFunctions(app, 'us-east1');
}

/**
 * Wipe the on-device Firestore cache. Call after sign-out, so one person's private stubs are
 * not left on a shared device. Firestore cannot be used again until the page reloads.
 */
export async function clearLocalCache(): Promise<void> {
  try {
    await terminate(db);
    await clearIndexedDbPersistence(db);
  } catch (err) {
    // Fails while the app is open in another tab; that tab clears it when it signs out.
    console.warn('Could not clear the local Firestore cache:', err);
  }
}

export { auth, db, storage, functions };
export default app;
