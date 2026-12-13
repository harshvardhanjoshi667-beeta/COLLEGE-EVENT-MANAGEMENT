import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import {
  auth,
  buildFirestoreErrorInfo,
  db,
  FIREBASE_PROJECT_ID,
  FIRESTORE_COLLECTIONS,
  FIRESTORE_DATABASE_ID,
  firestorePersistenceReady,
  OperationType,
} from '../firebase.ts';

export interface FirebaseDiagnosticResult {
  projectId: string;
  databaseId: string;
  auth: {
    signedIn: boolean;
    uid: string | null;
    email: string | null;
    emailVerified: boolean | null;
    providerIds: string[];
  };
  firestoreWrite: {
    collection: string;
    ok: boolean;
    docId?: string;
    errorCode?: string;
    errorMessage?: string;
    diagnosis: string;
  };
}

/**
 * Diagnostic utility that logs the current Firebase Auth user's email verification status
 * and attempts to write a test document to the 'debug_logs' collection in Firestore.
 * Helps isolate whether a save failure is caused by authentication state or Firestore rules/network.
 */
export async function runFirebaseDiagnostics(): Promise<FirebaseDiagnosticResult> {
  await firestorePersistenceReady;

  const currentUser = auth.currentUser;
  const projectId = FIREBASE_PROJECT_ID;
  const authSummary = {
    signedIn: Boolean(currentUser),
    uid: currentUser?.uid ?? null,
    email: currentUser?.email ?? null,
    emailVerified: currentUser ? currentUser.emailVerified : null,
    providerIds: currentUser?.providerData.map((p) => p.providerId) ?? [],
  };

  console.group('[Firebase Diagnostics]');
  console.log('Firebase config:', {
    projectId,
    databaseId: FIRESTORE_DATABASE_ID,
  });
  console.log('Current Firebase Auth user & email verification status:', authSummary);

  const debugCollectionName = FIRESTORE_COLLECTIONS.debugLogs;
  try {
    const docRef = await addDoc(collection(db, debugCollectionName), {
      uid: (authSummary.uid ?? 'anonymous').slice(0, 128),
      email: (authSummary.email ?? 'anonymous@local').slice(0, 160),
      emailVerified: Boolean(authSummary.emailVerified),
      signedIn: authSummary.signedIn,
      projectId: projectId.slice(0, 128),
      databaseId: FIRESTORE_DATABASE_ID.slice(0, 128),
      clientTimestamp: new Date().toISOString().slice(0, 64),
      createdAt: serverTimestamp(),
      source: 'runFirebaseDiagnostics',
    });

    const result: FirebaseDiagnosticResult = {
      projectId,
      databaseId: FIRESTORE_DATABASE_ID,
      auth: authSummary,
      firestoreWrite: {
        collection: debugCollectionName,
        ok: true,
        docId: docRef.id,
        diagnosis:
          'Firestore write succeeded — verified auth, network, and security rules all allow writing to debug_logs.',
      },
    };
    console.log('[Firebase Diagnostics] Test write succeeded:', result.firestoreWrite);
    console.groupEnd();
    return result;
  } catch (error) {
    const errInfo = buildFirestoreErrorInfo(error, OperationType.CREATE, debugCollectionName);
    let diagnosis = 'Unknown Firestore write failure. Inspect the error code and message above.';

    if (errInfo.code === 'permission-denied') {
      diagnosis = !authSummary.signedIn
        ? 'No signed-in Firebase Auth user (request.auth is null) and Firestore security rules require a verified user.'
        : authSummary.emailVerified === false
          ? 'User is signed in, but emailVerified is false — firestore.rules requires email_verified == true.'
          : 'Verified user is signed in, so Firestore security rules rejected this write (verify deployed firestore.rules).';
    } else if (errInfo.code === 'unavailable' || errInfo.error.includes('offline')) {
      diagnosis = 'Network/connectivity issue or Firestore database is unreachable.';
    } else if (errInfo.code === 'not-found') {
      diagnosis = `Firestore database "${FIRESTORE_DATABASE_ID}" was not found in project "${projectId}".`;
    }

    console.error(
      `[Firebase Diagnostics] Test write to "${debugCollectionName}" FAILED: code="${errInfo.code}" message="${errInfo.error}"`,
      { diagnosis, errInfo }
    );
    console.groupEnd();

    return {
      projectId,
      databaseId: FIRESTORE_DATABASE_ID,
      auth: authSummary,
      firestoreWrite: {
        collection: debugCollectionName,
        ok: false,
        errorCode: errInfo.code,
        errorMessage: errInfo.error,
        diagnosis,
      },
    };
  }
}

declare global {
  interface Window {
    __runFirebaseDiagnostics?: typeof runFirebaseDiagnostics;
  }
}

if (typeof window !== 'undefined') {
  window.__runFirebaseDiagnostics = runFirebaseDiagnostics;
}
