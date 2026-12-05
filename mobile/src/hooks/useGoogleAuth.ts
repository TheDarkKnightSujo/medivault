import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import {
  auth,
  googleProvider,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signInWithCredential
} from '../config/firebase';

WebBrowser.maybeCompleteAuthSession();

const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';

export interface GoogleAuthSuccess {
  idToken: string;
  email: string;
  googleAccessToken?: string | null;
}

export function useGoogleAuth(
  onSuccess: (data: GoogleAuthSuccess) => Promise<void> | void,
  onError?: (message: string) => void,
  options: { allowRedirect?: boolean } = {}
) {
  const [isGoogleLoading, setIsGoogleLoading] = useState(false);

  const webClientId = process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID;
  const androidClientId = process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID;
  const iosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
  const redirectUri = process.env.EXPO_PUBLIC_GOOGLE_REDIRECT_URI;

  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: webClientId || undefined,
    androidClientId: androidClientId || undefined,
    iosClientId: iosClientId || undefined,
    redirectUri: redirectUri || undefined,
    scopes: ['openid', 'profile', 'email', DRIVE_SCOPE]
  });

  useEffect(() => {
    if (!response) return;

    if (response.type === 'success') {
      (async () => {
        setIsGoogleLoading(true);
        try {
          const accessToken = response.authentication?.accessToken || response.params?.access_token || null;
          const idToken = response.authentication?.idToken || response.params?.id_token || null;

          if (!idToken && !accessToken) {
            throw new Error('No access token or ID token received from Google.');
          }
          const credential = GoogleAuthProvider.credential(idToken, accessToken || undefined);
          const { user } = await signInWithCredential(auth, credential);
          await onSuccess({
            idToken: await user.getIdToken(),
            email: user.email || '',
            googleAccessToken: accessToken
          });
        } catch (err: any) {
          onError?.(err?.message || 'Google authentication failed.');
        } finally {
          setIsGoogleLoading(false);
        }
      })();
    } else if (response.type === 'error') {
      onError?.(response.error?.message || 'Google sign-in failed.');
    }
  }, [response]);

  const signInWithGoogle = async () => {
    if (Platform.OS === 'web') {
      setIsGoogleLoading(true);
      try {
        googleProvider.addScope(DRIVE_SCOPE);
        const result = await signInWithPopup(auth, googleProvider);
        const credential = GoogleAuthProvider.credentialFromResult(result);
        const accessToken = credential?.accessToken || null;
        await onSuccess({
          idToken: await result.user.getIdToken(),
          email: result.user.email || '',
          googleAccessToken: accessToken
        });
      } catch (err: any) {
        if (err?.code === 'auth/popup-blocked') {
          if (options.allowRedirect === false) {
            onError?.('Allow pop-ups for MediVault and reconnect Google Drive.');
            return;
          }
          try {
            await signInWithRedirect(auth, googleProvider);
            return;
          } catch (redirErr: any) {
            onError?.(redirErr?.message || 'Google redirect sign-in failed.');
          }
        } else {
          onError?.(err?.message || 'Google Sign-In failed.');
        }
      } finally {
        setIsGoogleLoading(false);
      }
      return;
    }

    if (!request) {
      onError?.('Google OAuth client is not configured. Verify EXPO_PUBLIC_GOOGLE_* env vars.');
      return;
    }
    await promptAsync();
  };

  return {
    signInWithGoogle,
    isGoogleLoading,
    isGoogleReady: Platform.OS === 'web' || Boolean(request)
  };
}
