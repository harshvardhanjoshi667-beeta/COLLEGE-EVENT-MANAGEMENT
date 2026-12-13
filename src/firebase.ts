import { initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User as FirebaseUser } from 'firebase/auth';
import {
  doc,
  enableIndexedDbPersistence,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

/**
 * Provisioned Firebase configuration loaded from firebase-applet-config.json.
 */
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

export const FIRESTORE_COLLECTIONS = {
  users: 'users',
  debugLogs: 'debug_logs',
} as const;

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const googleProvider = new GoogleAuthProvider();

/**
 * Enable IndexedDB offline persistence before any other Firestore operation runs
 * so cached campus events and user data remain accessible without a network connection.
 */
export const firestorePersistenceReady: Promise<boolean> =
  typeof window !== 'undefined'
    ? enableIndexedDbPersistence(db)
        .then(() => {
          console.log('[Firebase] Firestore offline persistence enabled (IndexedDB)');
          return true;
        })
        .catch((error: unknown) => {
          const { code, message } = extractFirestoreError(error);
          if (code === 'failed-precondition') {
            console.warn(
              '[Firebase] Offline persistence could not be enabled because multiple tabs are open.',
              { code, message }
            );
          } else if (code === 'unimplemented') {
            console.warn(
              '[Firebase] This browser does not support all features required for Firestore offline persistence.',
              { code, message }
            );
          } else {
            console.warn('[Firebase] Failed to enable Firestore offline persistence.', {
              code,
              message,
            });
          }
          return false;
        })
    : Promise.resolve(false);

// Log active Firebase projectId and Firestore database ID on app start
console.log('[Firebase] Initialized', {
  projectId: FIREBASE_PROJECT_ID,
  databaseId: FIRESTORE_DATABASE_ID,
  collections: Object.values(FIRESTORE_COLLECTIONS),
});

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  code: string;
  error: string;
  operationType: OperationType;
  path: string | null;
  projectId: string;
  databaseId: string;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function extractFirestoreError(error: unknown): { code: string; message: string } {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : 'unknown';
  const message = error instanceof Error ? error.message : String(error);
  return { code, message };
}

/**
 * Builds structured context for any failed Firestore read or write.
 */
export function buildFirestoreErrorInfo(
  error: unknown,
  operationType: OperationType,
  path: string | null
): FirestoreErrorInfo {
  const { code, message } = extractFirestoreError(error);
  return {
    code,
    error: message,
    operationType,
    path,
    projectId: FIREBASE_PROJECT_ID,
    databaseId: FIRESTORE_DATABASE_ID,
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo = buildFirestoreErrorInfo(error, operationType, path);
  console.error(
    `[Firestore ${operationType.toUpperCase()} FAILED] path="${path}" code="${errInfo.code}" message="${errInfo.error}"`,
    errInfo
  );
  throw new Error(JSON.stringify(errInfo));
}

/**
 * Startup connectivity check against Firestore.
 * A "permission-denied" response from the server confirms Firestore is reachable under default-deny rules.
 */
async function testConnection() {
  await firestorePersistenceReady;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    const { code, message } = extractFirestoreError(error);
    if (code === 'permission-denied') {
      return;
    }
    if (message.includes('the client is offline') || code === 'unavailable') {
      console.error('Please check your Firebase configuration.', { code, message });
    }
  }
}
void testConnection();

export interface FirestoreUserProfile {
  uid: string;
  name: string;
  email: string;
  photoURL: string;
  role: 'student' | 'admin';
  department: string;
  year: string;
}

export interface UserProfileSaveOverrides {
  name?: string;
  email?: string;
  photoURL?: string | null;
  department?: string;
  year?: string;
}

function sanitizeDisplayName(rawName: string | undefined | null, fallbackEmail: string): string {
  const trimmed = (rawName ?? '').trim();
  if (trimmed.length >= 2) return trimmed.slice(0, 80);
  const localPart = fallbackEmail.includes('@') ? fallbackEmail.split('@')[0].trim() : '';
  if (localPart.length >= 2) return localPart.slice(0, 80);
  return 'Campus User';
}

/**
 * Reads a verified user's persisted profile document from Cloud Firestore at /users/{uid}.
 */
export async function getUserProfileFromFirestore(
  uid: string
): Promise<FirestoreUserProfile | null> {
  await firestorePersistenceReady;
  const userPath = `${FIRESTORE_COLLECTIONS.users}/${uid}`;
  try {
    const snap = await getDoc(doc(db, FIRESTORE_COLLECTIONS.users, uid));
    if (!snap.exists()) {
      return null;
    }
    const data = snap.data();
    return {
      uid: typeof data.uid === 'string' ? data.uid : uid,
      name: typeof data.name === 'string' ? data.name : '',
      email: typeof data.email === 'string' ? data.email : '',
      photoURL: typeof data.photoURL === 'string' ? data.photoURL : '',
      role: data.role === 'admin' ? 'admin' : 'student',
      department: typeof data.department === 'string' ? data.department : '',
      year: typeof data.year === 'string' ? data.year : '',
    };
  } catch (error) {
    const errInfo = buildFirestoreErrorInfo(error, OperationType.GET, userPath);
    console.error(
      `[Firestore GET FAILED] path="${userPath}" code="${errInfo.code}" message="${errInfo.error}"`,
      errInfo
    );
    return null;
  }
}

/**
 * Creates or updates users/{uid} strictly adhering to firebase-blueprint.json and firestore.rules.
 * Requires verified email (matches firestore.rules isVerified() gate).
 * Logs "User profile saved" on success and logs full error code + message on any failure.
 */
export async function saveUserProfileToFirestore(
  firebaseUser: FirebaseUser,
  overrides?: UserProfileSaveOverrides
): Promise<boolean> {
  if (!firebaseUser.emailVerified) {
    // Verified-only writes enforced by firestore.rules; skip until email is verified
    return false;
  }

  await firestorePersistenceReady;
  const userPath = `${FIRESTORE_COLLECTIONS.users}/${firebaseUser.uid}`;
  const userRef = doc(db, FIRESTORE_COLLECTIONS.users, firebaseUser.uid);

  const resolvedEmail = (overrides?.email ?? firebaseUser.email ?? '').trim().slice(0, 160);
  const resolvedName = sanitizeDisplayName(
    overrides?.name ?? firebaseUser.displayName,
    resolvedEmail
  );
  const resolvedPhotoURL = (
    overrides?.photoURL !== undefined ? (overrides.photoURL ?? '') : (firebaseUser.photoURL ?? '')
  ).slice(0, 512);
  const resolvedDepartment = (overrides?.department ?? '').trim().slice(0, 80);
  const resolvedYear = (overrides?.year ?? '').trim().slice(0, 40);

  let docExists = false;
  try {
    const existingSnap = await getDoc(userRef);
    docExists = existingSnap.exists();
  } catch (readError) {
    const errInfo = buildFirestoreErrorInfo(readError, OperationType.GET, userPath);
    console.error(
      `[Firestore GET FAILED] path="${userPath}" code="${errInfo.code}" message="${errInfo.error}"`,
      errInfo
    );
  }

  try {
    if (!docExists) {
      await setDoc(userRef, {
        uid: firebaseUser.uid.slice(0, 128),
        name: resolvedName,
        email: resolvedEmail,
        photoURL: resolvedPhotoURL,
        role: 'student',
        department: resolvedDepartment,
        year: resolvedYear,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const updatePayload: Record<string, unknown> = {
        name: resolvedName,
        photoURL: resolvedPhotoURL,
        updatedAt: serverTimestamp(),
      };
      if (overrides?.department !== undefined) {
        updatePayload.department = resolvedDepartment;
      }
      if (overrides?.year !== undefined) {
        updatePayload.year = resolvedYear;
      }
      await updateDoc(userRef, updatePayload);
    }

    console.log('User profile saved', {
      uid: firebaseUser.uid,
      path: userPath,
      created: !docExists,
    });
    return true;
  } catch (writeError) {
    const errInfo = buildFirestoreErrorInfo(
      writeError,
      docExists ? OperationType.UPDATE : OperationType.CREATE,
      userPath
    );
    console.error(
      `[Firestore WRITE FAILED] path="${userPath}" code="${errInfo.code}" message="${errInfo.error}"`,
      errInfo
    );
    return false;
  }
}
