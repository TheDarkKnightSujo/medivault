import { useRef, useState } from 'react';
import { auth, GoogleAuthProvider, signInWithPopup } from '../config/firebase';
import type { GoogleAuthOptions, GoogleAuthSuccess } from './useGoogleAuth';

export async function disconnectGoogleIdentity() {}

export function useGoogleAuth(
  onSuccess: (data: GoogleAuthSuccess) => Promise<void> | void,
  onError?: (message: string) => void,
  options: GoogleAuthOptions = {}
) {
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);
  const inProgress = useRef(false);

  async function signInWithGoogle() {
    if (inProgress.current) return;
    inProgress.current = true;
    setIsGoogleLoading(true);

    try {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: options.requestDrive ? 'consent select_account' : 'select_account' });
      if (options.requestDrive) provider.addScope('https://www.googleapis.com/auth/drive.file');

      const result = await signInWithPopup(auth, provider);
      await onSuccess({
        idToken: await result.user.getIdToken(),
        email: result.user.email || '',
        googleAccessToken: options.requestDrive
          ? GoogleAuthProvider.credentialFromResult(result)?.accessToken ?? null
          : null
      });
    } catch (error) {
      const code = (error as { code?: string } | null)?.code;
      switch (code) {
        case 'auth/popup-blocked':
          onError?.('Allow pop-ups for this site, then try Google sign-in again.');
          break;
        case 'auth/popup-closed-by-user':
          onError?.('The Google sign-in window closed. Try again to continue.');
          break;
        case 'auth/unauthorized-domain':
          onError?.('This site is not authorized for Google sign-in. Open the configured MediVault address and try again.');
          break;
        case 'auth/network-request-failed':
          onError?.('Could not reach Google. Check your connection and try again.');
          break;
        default:
          onError?.(options.requestDrive ? 'Could not connect Google Drive.' : 'Could not sign in with Google. Try again or use email sign-in.');
      }
    } finally {
      inProgress.current = false;
      setIsGoogleLoading(false);
    }
  }

  return { signInWithGoogle, isGoogleLoading, isGoogleReady: true };
}
