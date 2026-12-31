import { useCallback, useEffect, useState } from 'react';
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import desktopOAuthConfig from '../../desktop/oauth-config.json';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../services/firebaseClient.ts';
import {
  cancelDesktopGoogleOAuth,
  isTauriDesktop,
  startDesktopGoogleOAuth,
} from '../services/desktopBridge.ts';
import { resolveDesktopOAuthClientId } from '../../shared/validation/oauthValidation.ts';

export interface AuthenticatedAccount {
  id: string;
  name: string;
  email: string;
  avatarUrl: string | null;
}

function isSafeHttpUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.trim() === '') return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function mapFirebaseUser(user: User): AuthenticatedAccount {
  const displayName =
    user.displayName?.trim() ||
    (user.email ? user.email.split('@')[0] : 'Account');

  return {
    id: user.uid,
    name: displayName.slice(0, 120),
    email: (user.email ?? '').slice(0, 254),
    avatarUrl: isSafeHttpUrl(user.photoURL) ? user.photoURL.slice(0, 500) : null,
  };
}

async function syncUserProfile(user: User): Promise<void> {
  if (!user.email || !user.emailVerified) return;

  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  const nowIso = new Date().toISOString();
  const displayName = (
    user.displayName?.trim() || user.email.split('@')[0] || 'Account'
  ).slice(0, 120);
  const avatarUrl = isSafeHttpUrl(user.photoURL) ? user.photoURL.slice(0, 500) : null;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid: user.uid,
        display_name: displayName,
        email: user.email.slice(0, 254),
        avatar_url: avatarUrl,
        created_at: nowIso,
        updated_at: nowIso,
      });
    } else {
      await updateDoc(ref, {
        display_name: displayName,
        email: user.email.slice(0, 254),
        avatar_url: avatarUrl,
        updated_at: nowIso,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function formatAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Sign-in was cancelled.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Please allow pop-ups in your browser to sign in with Google.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error. Check your internet connection and try again.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google sign-in is not enabled in Firebase Authentication for this project.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/invalid-idp-response') {
    return 'Firebase rejected the Google ID token. Verify that your Desktop OAuth Client ID belongs to the same Google Cloud project as Firebase.';
  }
  if (code === 'auth/user-disabled') {
    return 'This Google account has been disabled.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in method.';
  }
  return 'Unable to sign in with Google. Please try again.';
}

export function useFirebaseAuth() {
  const [account, setAccount] = useState<AuthenticatedAccount | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [isBusy, setIsBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      if (user) {
        setAccount(mapFirebaseUser(user));
        setAuthError(null);
        void syncUserProfile(user).catch(() => {
          // Profile sync failure is logged cleanly inside handleFirestoreError
        });
      } else {
        setAccount(null);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    setIsBusy(true);
    try {
      if (isTauriDesktop()) {
        const validation = resolveDesktopOAuthClientId(
          import.meta.env.VITE_GOOGLE_OAUTH_CLIENT_ID,
          desktopOAuthConfig.desktopClientId,
          firebaseConfig.oAuthClientId,
        );
        if (!validation.ok) {
          throw new Error(validation.error);
        }
        const result = await startDesktopGoogleOAuth(validation.clientId);
        const googleCred = GoogleAuthProvider.credential(
          result.idToken,
          result.accessToken ?? undefined,
        );
        const credential = await signInWithCredential(auth, googleCred);
        setAccount(mapFirebaseUser(credential.user));
      } else {
        const credential = await signInWithPopup(auth, googleProvider);
        setAccount(mapFirebaseUser(credential.user));
      }
    } catch (error) {
      if (typeof error === 'string' && error.trim().length > 0) {
        setAuthError(error);
      } else if (
        error instanceof Error &&
        isTauriDesktop() &&
        !('code' in error) &&
        error.message.trim().length > 0
      ) {
        setAuthError(error.message);
      } else {
        setAuthError(formatAuthError(error));
      }
    } finally {
      setIsBusy(false);
    }
  }, []);

  const cancelSignIn = useCallback(async () => {
    if (isTauriDesktop()) {
      await cancelDesktopGoogleOAuth();
    }
  }, []);

  const signOut = useCallback(async () => {
    setAuthError(null);
    setIsBusy(true);
    try {
      await firebaseSignOut(auth);
      setAccount(null);
    } catch {
      setAuthError('Unable to sign out right now. Please try again.');
    } finally {
      setIsBusy(false);
    }
  }, []);

  return {
    account,
    authReady,
    isLoading: !authReady,
    isBusy,
    authError,
    signInWithGoogle,
    cancelSignIn,
    signOut,
  };
}
