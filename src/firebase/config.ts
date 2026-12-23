import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  getFirestore,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const OWNER_EMAIL = 'leonardoangulo2977@gmail.com';

export const firebaseApp = initializeApp(firebaseConfig);
// Several persistence fallbacks so installed phone apps never hang waiting on storage
export const auth = initializeAuth(firebaseApp, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

// Enable multi-tab IndexedDB persistence so brief WiFi drops never interrupt a shift
function createDb() {
  try {
    return initializeFirestore(firebaseApp, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager(),
      }),
    });
  } catch {
    // Some phone browsers refuse persistent storage: fall back to memory so the app still opens
    try {
      return initializeFirestore(firebaseApp, { localCache: memoryLocalCache() });
    } catch {
      return getFirestore(firebaseApp);
    }
  }
}
export const db = createDb();
