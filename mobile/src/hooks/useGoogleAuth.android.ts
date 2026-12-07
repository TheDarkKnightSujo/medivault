import { useState } from 'react';
import { GoogleSignin, isSuccessResponse } from '@react-native-google-signin/google-signin';
import { auth, GoogleAuthProvider, signInWithCredential } from '../config/firebase';
import type { GoogleAuthSuccess, GoogleAuthOptions } from './useGoogleAuth';

const driveScope = 'https://www.googleapis.com/auth/drive.file';
let lastDriveToken: string | null = null;

export async function disconnectGoogleIdentity() {
  lastDriveToken = null;
  if (GoogleSignin.hasPreviousSignIn()) await GoogleSignin.signOut();
}

export function useGoogleAuth(
  onSuccess: (data: GoogleAuthSuccess) => Promise<void> | void,
  onError?: (message: string) => void,
  options: GoogleAuthOptions = {}
) {
  const [isGoogleLoading, setLoading] = useState(false);
  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;

  async function signInWithGoogle() {
    if (!webClientId) {
      onError?.('Google sign-in is unavailable in this build.');
      return;
    }
    setLoading(true);
    try {
      GoogleSignin.configure({ webClientId, scopes: options.requestDrive ? [driveScope] : [] });
      await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
      if (options.requestDrive && lastDriveToken) {
        await GoogleSignin.clearCachedAccessToken(lastDriveToken);
        lastDriveToken = null;
      }
      const result = await GoogleSignin.signIn();
      if (!isSuccessResponse(result)) return;
      if (!result.data.idToken) throw new Error('Google did not return an identity token.');
      if (options.requestDrive && !result.data.scopes.includes(driveScope)) {
        throw new Error('Google Drive access was not granted.');
      }
      const accessToken = options.requestDrive ? (await GoogleSignin.getTokens()).accessToken : null;
      const signIn = await signInWithCredential(auth, GoogleAuthProvider.credential(result.data.idToken));
      lastDriveToken = accessToken;
      await onSuccess({
        idToken: await signIn.user.getIdToken(), email: signIn.user.email || '', googleAccessToken: accessToken
      });
    } catch {
      onError?.(options.requestDrive ? 'Could not connect Google Drive.' : 'Could not sign in with Google.');
    } finally {
      setLoading(false);
    }
  }

  return { signInWithGoogle, isGoogleLoading, isGoogleReady: Boolean(webClientId) };
}
