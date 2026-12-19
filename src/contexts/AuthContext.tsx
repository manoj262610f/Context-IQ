import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, BOOTSTRAP_ADMIN_EMAIL, googleProvider, testConnection } from '../lib/firebase.ts';
import { ensureUserProfile, logAuditEvent } from '../lib/firestoreStore.ts';
import type { UserProfileRecord, UserRole } from '../lib/firestoreStore.ts';

interface AuthContextValue {
  authReady: boolean;
  user: User | null;
  profile: UserProfileRecord | null;
  role: UserRole;
  isAdmin: boolean;
  firestoreOnline: boolean;
  authError: string | null;
  signingIn: boolean;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    void testConnection().then((res) => setFirestoreOnline(res.online));
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthError(null);
      if (nextUser) {
        try {
          const loaded = await ensureUserProfile(nextUser);
          setProfile(loaded);
        } catch (err) {
          setAuthError(err instanceof Error ? err.message : 'Unable to load workspace profile.');
          setProfile(null);
        }
      } else {
        setProfile(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        const loaded = await ensureUserProfile(cred.user);
        setProfile(loaded);
        await logAuditEvent(cred.user.uid, {
          action: 'AUTH_SIGN_IN',
          resourceType: 'session',
          resourceId: cred.user.uid,
          outcome: 'success',
          summary: `Signed in via Google (${loaded.role} role).`,
        });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign-in cancelled or failed.';
      setAuthError(message);
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async () => {
    const uid = auth.currentUser?.uid;
    try {
      if (uid) {
        await logAuditEvent(uid, {
          action: 'AUTH_SIGN_OUT',
          resourceType: 'session',
          resourceId: uid,
          outcome: 'success',
          summary: 'User signed out of Context IQ workspace.',
        });
      }
      await signOut(auth);
      setProfile(null);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const role: UserRole =
    profile?.role ??
    (user?.emailVerified && user.email?.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase()
      ? 'admin'
      : 'viewer');

  const isAdmin = role === 'admin';

  return (
    <AuthContext.Provider
      value={{
        authReady,
        user,
        profile,
        role,
        isAdmin,
        firestoreOnline,
        authError,
        signingIn,
        signInWithGoogle,
        signOutUser,
        getIdToken,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
