import React, { createContext, useContext, useEffect, useState, useCallback, useRef } from 'react';
import type { User as FirebaseUser } from 'firebase/auth';
import type { User } from '../types/index.ts';
import {
  auth,
  getUserProfileFromFirestore,
  saveUserProfileToFirestore,
} from '../firebase.ts';
import '../utils/firestoreDiagnostics.ts';
import {
  getFriendlyFirebaseAuthError,
  loginUser,
  loginWithGoogleUser,
  logoutUser,
  registerUser,
  resendVerificationEmailForUser,
  subscribeToAuthState,
  updateFirebaseDisplayName,
} from '../services/authService.ts';
import {
  apiAdminLogin,
  apiFirebaseSync,
  apiGetCurrentUser,
  apiLogin,
  apiUpdateProfile,
  getStoredToken,
  setStoredToken,
} from '../services/api.ts';

export type AuthLoginOutcome =
  | { status: 'verified'; user: User }
  | { status: 'unverified'; email: string };

export interface AuthSignupOutcome {
  verificationRequired: true;
  email: string;
}

interface AuthContextValue {
  user: User | null;
  isAuthReady: boolean;
  firestoreWarning: string | null;
  login: (email: string, password: string) => Promise<AuthLoginOutcome>;
  loginWithGoogle: (defaultRole?: 'student' | 'admin') => Promise<AuthLoginOutcome>;
  loginWithLocalDemo: (email: string, password: string) => Promise<User>;
  loginAsAdmin: (email: string, password: string) => Promise<User>;
  signup: (payload: {
    name: string;
    email: string;
    password: string;
    role: 'student' | 'admin';
    department: string;
    year: string;
  }) => Promise<AuthSignupOutcome>;
  resendVerificationEmail: (credentials?: { email: string; password: string }) => Promise<void>;
  updateProfile: (payload: { name: string; department: string; year: string }) => Promise<User>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function buildFallbackAppUser(firebaseUser: FirebaseUser): User {
  const email = firebaseUser.email || '';
  const fallbackName = email.includes('@') ? email.split('@')[0] : 'Campus User';
  return {
    id: 0,
    name: firebaseUser.displayName?.trim() || fallbackName,
    email,
    role: 'student',
    department: '',
    year: '',
    created_at: firebaseUser.metadata.creationTime || new Date().toISOString(),
    firebase_uid: firebaseUser.uid,
  };
}

/**
 * Loads the persisted Firestore profile for a verified Firebase user and syncs
 * their CampusPulse session token so event registrations and QR tickets work seamlessly.
 */
async function hydrateVerifiedFirebaseUser(firebaseUser: FirebaseUser): Promise<User> {
  const firestoreProfile = await getUserProfileFromFirestore(firebaseUser.uid);
  const fallback = buildFallbackAppUser(firebaseUser);
  const resolvedName = firestoreProfile?.name || fallback.name;
  const resolvedRole = firestoreProfile?.role ?? 'student';
  const resolvedDepartment = firestoreProfile?.department ?? '';
  const resolvedYear = firestoreProfile?.year ?? '';

  try {
    const idToken = await firebaseUser.getIdToken();
    const { token, user: syncedUser } = await apiFirebaseSync({
      idToken,
      name: resolvedName,
      role: resolvedRole,
      department: resolvedDepartment,
      year: resolvedYear,
      isNewProfile: !firestoreProfile,
    });
    setStoredToken(token);
    return syncedUser;
  } catch {
    return {
      ...fallback,
      name: resolvedName,
      role: resolvedRole,
      department: resolvedDepartment,
      year: resolvedYear,
    };
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [firestoreWarning, setFirestoreWarning] = useState<string | null>(null);
  // Prevents onAuthStateChanged from exposing an unverified user during registration, login, or resend
  const authOperationInFlightRef = useRef(false);

  // Enforce emailVerified === true in onAuthStateChanged so unverified users never access protected routes
  useEffect(() => {
    let cancelled = false;

    const unsubscribe = subscribeToAuthState(async (firebaseUser) => {
      if (authOperationInFlightRef.current) {
        return;
      }

      if (firebaseUser) {
        if (firebaseUser.emailVerified === true) {
          try {
            const hydrated = await hydrateVerifiedFirebaseUser(firebaseUser);
            if (!cancelled) {
              setUser(hydrated);
              setIsAuthReady(true);
            }
          } catch {
            if (!cancelled) {
              setUser(buildFallbackAppUser(firebaseUser));
              setIsAuthReady(true);
            }
          }
          return;
        }

        // Unverified Firebase user: immediately block and sign out
        if (!cancelled) {
          setStoredToken(null);
          setUser(null);
        }
        try {
          await logoutUser();
        } catch {
          // Ignore sign-out errors
        } finally {
          if (!cancelled) setIsAuthReady(true);
        }
        return;
      }

      // No active Firebase Auth user; check if a local demo/admin session token exists
      const existingToken = getStoredToken();
      if (!existingToken) {
        if (!cancelled) {
          setUser(null);
          setIsAuthReady(true);
        }
        return;
      }

      try {
        const { user: loadedUser } = await apiGetCurrentUser();
        if (!cancelled) {
          setUser(loadedUser);
        }
      } catch {
        if (!cancelled) {
          setStoredToken(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setIsAuthReady(true);
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const signup = useCallback(
    async (payload: {
      name: string;
      email: string;
      password: string;
      role: 'student' | 'admin';
      department: string;
      year: string;
    }): Promise<AuthSignupOutcome> => {
      authOperationInFlightRef.current = true;
      try {
        const result = await registerUser(payload.email, payload.password, payload.name);
        setStoredToken(null);
        setUser(null);
        return {
          verificationRequired: true,
          email: result.email,
        };
      } catch (err) {
        throw new Error(getFriendlyFirebaseAuthError(err));
      } finally {
        authOperationInFlightRef.current = false;
      }
    },
    []
  );

  const login = useCallback(async (email: string, password: string): Promise<AuthLoginOutcome> => {
    authOperationInFlightRef.current = true;
    try {
      const result = await loginUser(email, password);
      if (result.status === 'unverified') {
        setStoredToken(null);
        setUser(null);
        return { status: 'unverified', email: result.email };
      }

      const verifiedUser = await hydrateVerifiedFirebaseUser(result.firebaseUser);
      setFirestoreWarning(null);
      setUser(verifiedUser);
      return { status: 'verified', user: verifiedUser };
    } catch (err) {
      throw new Error(getFriendlyFirebaseAuthError(err));
    } finally {
      authOperationInFlightRef.current = false;
    }
  }, []);

  const loginWithGoogle = useCallback(async (): Promise<AuthLoginOutcome> => {
    authOperationInFlightRef.current = true;
    try {
      const result = await loginWithGoogleUser();
      if (result.status === 'unverified') {
        setStoredToken(null);
        setUser(null);
        return { status: 'unverified', email: result.email };
      }

      const verifiedUser = await hydrateVerifiedFirebaseUser(result.firebaseUser);
      setFirestoreWarning(null);
      setUser(verifiedUser);
      return { status: 'verified', user: verifiedUser };
    } catch (err) {
      throw new Error(getFriendlyFirebaseAuthError(err));
    } finally {
      authOperationInFlightRef.current = false;
    }
  }, []);

  const resendVerificationEmail = useCallback(
    async (credentials?: { email: string; password: string }): Promise<void> => {
      authOperationInFlightRef.current = true;
      try {
        await resendVerificationEmailForUser(credentials);
      } catch (err) {
        throw new Error(getFriendlyFirebaseAuthError(err));
      } finally {
        authOperationInFlightRef.current = false;
      }
    },
    []
  );

  const loginWithLocalDemo = useCallback(async (email: string, password: string): Promise<User> => {
    const { token, user: loggedInUser } = await apiLogin({ email, password });
    setStoredToken(token);
    setUser(loggedInUser);
    return loggedInUser;
  }, []);

  const loginAsAdmin = useCallback(async (email: string, password: string): Promise<User> => {
    authOperationInFlightRef.current = true;
    try {
      const { token, user: adminUser } = await apiAdminLogin({ email, password });
      if (auth.currentUser) {
        try {
          await logoutUser();
        } catch {
          // Ignore Firebase sign-out errors
        }
      }
      setFirestoreWarning(null);
      setStoredToken(token);
      setUser(adminUser);
      return adminUser;
    } finally {
      authOperationInFlightRef.current = false;
    }
  }, []);

  const updateProfile = useCallback(
    async (payload: { name: string; department: string; year: string }): Promise<User> => {
      const firebaseUser = auth.currentUser;
      if (firebaseUser && firebaseUser.emailVerified) {
        await updateFirebaseDisplayName(payload.name);
        const saved = await saveUserProfileToFirestore(firebaseUser, {
          name: payload.name.trim(),
          department: payload.department.trim(),
          year: payload.year.trim(),
        });
        setFirestoreWarning(
          saved ? null : 'Profile updated locally, but syncing to Cloud Firestore failed.'
        );
      }

      if (getStoredToken()) {
        const { user: updatedUser } = await apiUpdateProfile(payload);
        setUser(updatedUser);
        return updatedUser;
      }

      const fallbackUpdated: User = {
        ...(user ?? (firebaseUser ? buildFallbackAppUser(firebaseUser) : {
          id: 0,
          name: payload.name.trim(),
          email: '',
          role: 'student',
          department: payload.department.trim(),
          year: payload.year.trim(),
          created_at: new Date().toISOString(),
        })),
        name: payload.name.trim(),
        department: payload.department.trim(),
        year: payload.year.trim(),
      };
      setUser(fallbackUpdated);
      return fallbackUpdated;
    },
    [user]
  );

  const logout = useCallback(async () => {
    setFirestoreWarning(null);
    setStoredToken(null);
    setUser(null);
    if (auth.currentUser) {
      try {
        await logoutUser();
      } catch {
        // Ignore signOut errors if already signed out
      }
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthReady,
        firestoreWarning,
        login,
        loginWithGoogle,
        loginWithLocalDemo,
        loginAsAdmin,
        signup,
        resendVerificationEmail,
        updateProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return ctx;
}
