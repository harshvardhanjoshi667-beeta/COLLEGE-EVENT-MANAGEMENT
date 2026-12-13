import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  reload,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type Unsubscribe,
  type User as FirebaseUser,
} from 'firebase/auth';
import { auth, googleProvider, saveUserProfileToFirestore } from '../firebase.ts';

export interface RegisterResult {
  email: string;
}

export type LoginResult =
  | { status: 'verified'; firebaseUser: FirebaseUser }
  | { status: 'unverified'; email: string };

const isDevEnvironment = Boolean(import.meta.env?.DEV);

/**
 * Emits structured auth debug logs in development environments only.
 * Never logs passwords, tokens, or sensitive credentials.
 */
function logAuthDebug(event: string, details?: Record<string, unknown>): void {
  if (!isDevEnvironment) return;
  const timestamp = new Date().toISOString();
  if (details) {
    console.debug(`[AuthService] ${timestamp} | ${event}`, details);
  } else {
    console.debug(`[AuthService] ${timestamp} | ${event}`);
  }
}

function getFirebaseErrorCode(error: unknown): string {
  return typeof error === 'object' && error !== null && 'code' in error
    ? String((error as { code: unknown }).code)
    : 'unknown';
}

/**
 * Translates Firebase Authentication error codes into clear, user-friendly messages.
 */
export function getFriendlyFirebaseAuthError(error: unknown): string {
  const code = getFirebaseErrorCode(error);

  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please log in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password is too weak. Please enter at least 6 characters.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/too-many-requests':
      return 'Too many requests. Please wait a moment and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before completing.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not enabled in Firebase Console (campusplus-77108 → Authentication → Sign-in method).';
    case 'auth/unauthorized-domain':
      return `Add "${window.location.hostname}" to Authorized Domains in Firebase Console (campusplus-77108 → Authentication → Settings → Authorized domains).`;
    default:
      return error instanceof Error ? error.message : 'Firebase authentication failed.';
  }
}

/**
 * Subscribes to Firebase onAuthStateChanged and logs auth state & email verification status in dev.
 */
export function subscribeToAuthState(
  callback: (firebaseUser: FirebaseUser | null) => void | Promise<void>
): Unsubscribe {
  return onAuthStateChanged(auth, (firebaseUser) => {
    if (firebaseUser) {
      logAuthDebug('onAuthStateChanged: user present', {
        uid: firebaseUser.uid,
        email: firebaseUser.email,
        emailVerified: firebaseUser.emailVerified,
        status: firebaseUser.emailVerified ? 'authenticated_verified' : 'blocked_unverified',
      });
    } else {
      logAuthDebug('onAuthStateChanged: signed out', {
        uid: null,
        emailVerified: false,
      });
    }
    void callback(firebaseUser);
  });
}

/**
 * Registers a user with email/password, saves/merges users/{uid} in Firestore,
 * sends the verification email, and immediately signs them out so they are not logged in automatically.
 */
export async function registerUser(
  email: string,
  password: string,
  displayName?: string
): Promise<RegisterResult> {
  const trimmedEmail = email.trim();
  logAuthDebug('registerUser: started', { email: trimmedEmail });

  let credential;
  try {
    credential = await createUserWithEmailAndPassword(auth, trimmedEmail, password);
    logAuthDebug('registerUser: account created', {
      uid: credential.user.uid,
      email: credential.user.email,
      emailVerified: credential.user.emailVerified,
    });
  } catch (error) {
    logAuthDebug('registerUser: failed', {
      email: trimmedEmail,
      code: getFirebaseErrorCode(error),
    });
    throw error;
  }

  try {
    if (displayName && displayName.trim()) {
      await updateProfile(credential.user, { displayName: displayName.trim() });
    }

    // Create/merge users/{uid} while the user is authenticated before forced sign-out
    await saveUserProfileToFirestore(credential.user, {
      name: displayName?.trim() || credential.user.displayName || undefined,
      email: credential.user.email || trimmedEmail,
      photoURL: credential.user.photoURL ?? null,
    });

    await sendEmailVerification(credential.user);
    logAuthDebug('registerUser: verification email sent', {
      uid: credential.user.uid,
      email: credential.user.email,
    });
  } catch (error) {
    logAuthDebug('registerUser: verification email failed', {
      uid: credential.user.uid,
      code: getFirebaseErrorCode(error),
    });
    throw error;
  } finally {
    // Always sign out immediately so unverified users are never signed in automatically
    await signOut(auth);
    logAuthDebug('registerUser: forced sign-out complete (awaiting verification)', {
      email: credential.user.email || trimmedEmail,
    });
  }

  return { email: credential.user.email || trimmedEmail };
}

/**
 * Logs in a user with email/password, creates/merges users/{uid} in Firestore,
 * and enforces email verification. Unverified users are immediately signed out.
 */
export async function loginUser(email: string, password: string): Promise<LoginResult> {
  const trimmedEmail = email.trim();
  logAuthDebug('loginUser: started', { email: trimmedEmail });

  let credential;
  try {
    credential = await signInWithEmailAndPassword(auth, trimmedEmail, password);
  } catch (error) {
    logAuthDebug('loginUser: failed', {
      email: trimmedEmail,
      code: getFirebaseErrorCode(error),
    });
    throw error;
  }

  // Refresh user state from Firebase Auth so recent verification clicks are detected
  await reload(credential.user);
  logAuthDebug('loginUser: verification status checked', {
    uid: credential.user.uid,
    email: credential.user.email,
    emailVerified: credential.user.emailVerified,
  });

  // Create/merge users/{uid} on login while authenticated
  await saveUserProfileToFirestore(credential.user);

  if (!credential.user.emailVerified) {
    await signOut(auth);
    logAuthDebug('loginUser: blocked unverified user and signed out', {
      uid: credential.user.uid,
      email: credential.user.email || trimmedEmail,
    });
    return {
      status: 'unverified',
      email: credential.user.email || trimmedEmail,
    };
  }

  logAuthDebug('loginUser: verified login granted', {
    uid: credential.user.uid,
    email: credential.user.email,
  });

  return {
    status: 'verified',
    firebaseUser: credential.user,
  };
}

/**
 * Signs in with Google via Firebase Auth popup, saves/merges users/{uid} in Firestore,
 * and requires emailVerified === true.
 */
export async function loginWithGoogleUser(): Promise<LoginResult> {
  logAuthDebug('loginWithGoogleUser: started');

  let credential;
  try {
    credential = await signInWithPopup(auth, googleProvider);
  } catch (error) {
    logAuthDebug('loginWithGoogleUser: failed', {
      code: getFirebaseErrorCode(error),
    });
    throw error;
  }

  logAuthDebug('loginWithGoogleUser: verification status checked', {
    uid: credential.user.uid,
    email: credential.user.email,
    emailVerified: credential.user.emailVerified,
  });

  await saveUserProfileToFirestore(credential.user);

  if (!credential.user.emailVerified) {
    await signOut(auth);
    logAuthDebug('loginWithGoogleUser: blocked unverified Google user and signed out', {
      uid: credential.user.uid,
      email: credential.user.email || '',
    });
    return {
      status: 'unverified',
      email: credential.user.email || '',
    };
  }

  return {
    status: 'verified',
    firebaseUser: credential.user,
  };
}

/**
 * Resends the verification email by calling sendEmailVerification on the current user instance.
 * If the user was already signed out to block unverified access, briefly signs in with the
 * provided credentials to send the email and immediately signs back out.
 */
export async function resendVerificationEmailForUser(credentials?: {
  email: string;
  password: string;
}): Promise<void> {
  if (auth.currentUser) {
    logAuthDebug('resendVerificationEmail: using active auth.currentUser', {
      uid: auth.currentUser.uid,
      email: auth.currentUser.email,
    });
    await sendEmailVerification(auth.currentUser);
    logAuthDebug('resendVerificationEmail: sent via auth.currentUser');
    return;
  }

  if (credentials?.email && credentials?.password) {
    const trimmedEmail = credentials.email.trim();
    logAuthDebug('resendVerificationEmail: re-authenticating briefly to resend', {
      email: trimmedEmail,
    });
    const credential = await signInWithEmailAndPassword(auth, trimmedEmail, credentials.password);
    try {
      await reload(credential.user);
      if (credential.user.emailVerified) {
        throw new Error('Your email is already verified. Please click Login to continue.');
      }
      await sendEmailVerification(credential.user);
      logAuthDebug('resendVerificationEmail: verification email resent', {
        uid: credential.user.uid,
        email: credential.user.email,
      });
    } finally {
      await signOut(auth);
    }
    return;
  }

  throw new Error('Please return to Login and sign in with your email and password to resend the verification email.');
}

/**
 * Updates displayName in Firebase Authentication and merges into Firestore users/{uid}.
 */
export async function updateFirebaseDisplayName(displayName: string): Promise<void> {
  if (!auth.currentUser) return;
  const trimmed = displayName.trim();
  await updateProfile(auth.currentUser, { displayName: trimmed });
  await saveUserProfileToFirestore(auth.currentUser, { name: trimmed });
  logAuthDebug('updateFirebaseDisplayName: updated', {
    uid: auth.currentUser.uid,
  });
}

/**
 * Signs out the current Firebase Authentication user.
 */
export async function logoutUser(): Promise<void> {
  const uid = auth.currentUser?.uid ?? null;
  await signOut(auth);
  logAuthDebug('logoutUser: signed out', { previousUid: uid });
}
