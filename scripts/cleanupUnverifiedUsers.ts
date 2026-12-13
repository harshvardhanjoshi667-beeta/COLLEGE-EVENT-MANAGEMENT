/**
 * Maintenance script to identify and optionally delete incomplete or unverified user
 * documents in the Firestore 'users' collection that do not match current Firebase Auth records.
 *
 * Usage (runs in SAFE dry-run mode by default):
 *   npx tsx scripts/cleanupUnverifiedUsers.ts
 *   npx tsx scripts/cleanupUnverifiedUsers.ts --delete
 *   npx tsx scripts/cleanupUnverifiedUsers.ts --project campusplus-77108 --database "(default)" --delete
 *
 * Authentication:
 *   Uses Google Application Default Credentials (ADC) — run `gcloud auth application-default login`
 *   or grant IAM roles `roles/datastore.user` and `roles/firebaseauth.viewer` to the runtime service account.
 */
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type UserRecord } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import firebaseConfig from '../firebase-applet-config.json' with { type: 'json' };

const DEFAULT_PROJECT_ID = process.env.FIREBASE_PROJECT_ID || firebaseConfig.projectId || 'campusplus-77108';
const DEFAULT_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || firebaseConfig.firestoreDatabaseId || '(default)';
const USERS_COLLECTION = 'users';
const BATCH_LIMIT = 500;

interface CliOptions {
  projectId: string;
  databaseId: string;
  applyDelete: boolean;
}

interface FlaggedUserDoc {
  docId: string;
  docEmail: string | null;
  authEmail: string | null;
  emailVerified: boolean | null;
  reasons: string[];
}

function parseCliArgs(argv: string[]): CliOptions {
  let projectId = DEFAULT_PROJECT_ID;
  let databaseId = DEFAULT_DATABASE_ID;
  let applyDelete = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--delete' || arg === '--confirm') {
      applyDelete = true;
    } else if (arg === '--project' && argv[i + 1]) {
      projectId = argv[++i];
    } else if (arg === '--database' && argv[i + 1]) {
      databaseId = argv[++i];
    }
  }

  return { projectId, databaseId, applyDelete };
}

async function fetchAllAuthUsers(adminAuth: ReturnType<typeof getAuth>): Promise<Map<string, UserRecord>> {
  const map = new Map<string, UserRecord>();
  let nextPageToken: string | undefined;

  do {
    const result = await adminAuth.listUsers(1000, nextPageToken);
    for (const user of result.users) {
      map.set(user.uid, user);
    }
    nextPageToken = result.pageToken;
  } while (nextPageToken);

  return map;
}

function evaluateDocument(
  docId: string,
  data: Record<string, unknown>,
  authUser: UserRecord | undefined
): string[] {
  const reasons: string[] = [];

  if (!authUser) {
    reasons.push('no_matching_auth_record');
  } else {
    if (authUser.email && !authUser.emailVerified) {
      reasons.push('unverified_auth_email');
    }
    const docEmail = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const authEmail = (authUser.email || '').trim().toLowerCase();
    if (authEmail && docEmail && docEmail !== authEmail) {
      reasons.push('email_mismatch_with_auth');
    }
  }

  const hasName = typeof data.name === 'string' && data.name.trim().length > 0;
  const hasEmail = typeof data.email === 'string' && data.email.trim().length > 0;
  const hasRole = typeof data.role === 'string' && data.role.trim().length > 0;
  const hasCreatedAt = data.createdAt !== undefined && data.createdAt !== null;

  if (!hasName || !hasEmail || !hasRole || !hasCreatedAt) {
    const missing: string[] = [];
    if (!hasName) missing.push('name');
    if (!hasEmail) missing.push('email');
    if (!hasRole) missing.push('role');
    if (!hasCreatedAt) missing.push('createdAt');
    reasons.push(`incomplete_fields(${missing.join(',')})`);
  }

  return reasons;
}

async function main() {
  const { projectId, databaseId, applyDelete } = parseCliArgs(process.argv.slice(2));

  console.log('[Cleanup] Starting Firestore users audit', {
    projectId,
    databaseId,
    collection: USERS_COLLECTION,
    mode: applyDelete ? 'DELETE' : 'DRY_RUN',
  });

  const adminApp = getApps().length ? getApp() : initializeApp({ projectId });
  const adminAuth = getAuth(adminApp);
  const adminDb =
    databaseId && databaseId !== '(default)'
      ? getFirestore(adminApp, databaseId)
      : getFirestore(adminApp);

  const authUsersByUid = await fetchAllAuthUsers(adminAuth);
  console.log(`[Cleanup] Loaded ${authUsersByUid.size} Firebase Auth user(s).`);

  const snapshot = await adminDb.collection(USERS_COLLECTION).get();
  console.log(`[Cleanup] Loaded ${snapshot.size} Firestore document(s) from "${USERS_COLLECTION}".`);

  const flagged: FlaggedUserDoc[] = [];
  for (const docSnap of snapshot.docs) {
    const data = docSnap.data() as Record<string, unknown>;
    const authUser = authUsersByUid.get(docSnap.id);
    const reasons = evaluateDocument(docSnap.id, data, authUser);

    if (reasons.length > 0) {
      flagged.push({
        docId: docSnap.id,
        docEmail: typeof data.email === 'string' ? data.email : null,
        authEmail: authUser?.email ?? null,
        emailVerified: authUser ? authUser.emailVerified : null,
        reasons,
      });
    }
  }

  if (flagged.length === 0) {
    console.log('[Cleanup] All Firestore user documents are complete and match verified Auth records.');
    return;
  }

  console.log(`\n[Cleanup] Flagged ${flagged.length} inconsistent/incomplete document(s):`);
  for (const item of flagged) {
    console.log(
      `  - users/${item.docId} | docEmail=${item.docEmail ?? 'none'} | authEmail=${item.authEmail ?? 'none'} | emailVerified=${String(item.emailVerified)} | reasons=${item.reasons.join(', ')}`
    );
  }

  if (!applyDelete) {
    console.log(
      '\n[Cleanup] Dry-run complete — no documents were deleted. Re-run with --delete to remove the flagged documents.'
    );
    return;
  }

  let deletedCount = 0;
  for (let i = 0; i < flagged.length; i += BATCH_LIMIT) {
    const chunk = flagged.slice(i, i + BATCH_LIMIT);
    const batch = adminDb.batch();
    for (const item of chunk) {
      batch.delete(adminDb.collection(USERS_COLLECTION).doc(item.docId));
    }
    await batch.commit();
    deletedCount += chunk.length;
    console.log(`[Cleanup] Deleted batch (${deletedCount}/${flagged.length})...`);
  }

  console.log(`[Cleanup] Finished. Deleted ${deletedCount} document(s) from "${USERS_COLLECTION}".`);
}

main().catch((err) => {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : 'unknown';
  console.error('[Cleanup] Failed:', {
    code,
    message: err instanceof Error ? err.message : String(err),
  });
  process.exitCode = 1;
});
