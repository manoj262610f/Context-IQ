import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { auth, googleProvider, testConnection } from '../lib/firebase.ts';
import { ensureUserProfile, logAuditEvent, updateOwnDisplayName } from '../lib/firestoreStore.ts';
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
  clearAuthError: () => void;
  updateProfileDisplayName: (nextDisplayName: string) => Promise<void>;
  getIdToken: () => Promise<string | null>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfileRecord | null>(null);
  const [claimAdmin, setClaimAdmin] = useState(false);
  const [firestoreOnline, setFirestoreOnline] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const authSeqRef = useRef(0);

  useEffect(() => {
    void testConnection().then((res) => setFirestoreOnline(res.online));
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      if (!active) return;
      const seq = ++authSeqRef.current;
      setUser(nextUser);
      setAuthError(null);
      if (nextUser) {
        try {
          const [loaded, tokenResult] = await Promise.all([
            ensureUserProfile(nextUser),
            nextUser.getIdTokenResult().catch(() => null),
          ]);
          if (!active || seq !== authSeqRef.current || auth.currentUser?.uid !== nextUser.uid) return;
          setProfile(loaded);
          const claims = tokenResult?.claims ?? {};
          setClaimAdmin(Boolean(claims.admin === true || claims.role === 'admin'));
        } catch (err) {
          if (!active || seq !== authSeqRef.current) return;
          setAuthError(err instanceof Error ? err.message : 'Unable to load workspace profile.');
          setProfile(null);
          setClaimAdmin(false);
        }
      } else {
        setProfile(null);
        setClaimAdmin(false);
      }
      if (active && seq === authSeqRef.current) {
        setAuthReady(true);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (cred.user) {
        const expectedUid = cred.user.uid;
        const [loaded, tokenResult] = await Promise.all([
          ensureUserProfile(cred.user),
          cred.user.getIdTokenResult().catch(() => null),
        ]);
        if (auth.currentUser?.uid === expectedUid) {
          setProfile(loaded);
          const claims = tokenResult?.claims ?? {};
          setClaimAdmin(Boolean(claims.admin === true || claims.role === 'admin'));
        }
        await logAuditEvent(expectedUid, {
          action: 'AUTH_SIGN_IN',
          resourceType: 'session',
          resourceId: expectedUid,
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
      setClaimAdmin(false);
      setAuthError(null);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-out failed.');
    }
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const updateProfileDisplayName = useCallback(async (nextDisplayName: string) => {
    if (!auth.currentUser) {
      throw new Error('Sign in with Google before updating your profile.');
    }
    setAuthError(null);
    const updatedName = await updateOwnDisplayName(auth.currentUser, nextDisplayName);
    setProfile((prev) => (prev ? { ...prev, displayName: updatedName } : prev));
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (!auth.currentUser) return null;
    try {
      return await auth.currentUser.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const role: UserRole = claimAdmin ? 'admin' : profile?.role ?? 'viewer';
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
        clearAuthError,
        updateProfileDisplayName,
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
