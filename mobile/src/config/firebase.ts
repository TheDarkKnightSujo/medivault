import { initializeApp, getApps, getApp } from 'firebase/app';
import { 
  getAuth, 
  GoogleAuthProvider, 
  signInWithPopup, 
  signInWithRedirect,
  getRedirectResult,
  signInWithCredential,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  signOut as firebaseSignOut
} from 'firebase/auth';
// @ts-ignore - provided by React Native bundle of Firebase Auth
import { initializeAuth, getReactNativePersistence } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Standard Firebase Configuration (can be overridden by process.env or EXPO_PUBLIC_ variables)
const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY || "AIzaSyBvkkzk8xIH0rVKui2gfnd_UtT037N-1Cs",
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN || "medivault-app-d5349.firebaseapp.com",
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID || "medivault-app-d5349",
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET || "medivault-app-d5349.firebasestorage.app",
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID || "81622765674",
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID || "1:81622765674:web:3f0203a85eface5487ba13",
  measurementId: process.env.EXPO_PUBLIC_FIREBASE_MEASUREMENT_ID || "G-QXGYM97WKM"
};

// Initialize Firebase
const app = !getApps().length ? initializeApp(firebaseConfig) : getApp();

// Initialize Auth for React Native with AsyncStorage persistence
let auth: ReturnType<typeof getAuth>;
try {
  if (typeof initializeAuth === 'function' && typeof getReactNativePersistence === 'function') {
    auth = initializeAuth(app, {
      persistence: getReactNativePersistence(AsyncStorage),
    });
  } else {
    auth = getAuth(app);
  }
} catch {
  auth = getAuth(app);
}

const googleProvider = new GoogleAuthProvider();

// Safe fallbacks for web-only methods when running on native platforms
const safeSignInWithPopup = typeof signInWithPopup === 'function' ? signInWithPopup : async () => {
  throw new Error('Popup auth is not supported on mobile native platforms.');
};
const safeSignInWithRedirect = typeof signInWithRedirect === 'function' ? signInWithRedirect : async () => {
  throw new Error('Redirect auth is not supported on mobile native platforms.');
};
const safeGetRedirectResult = typeof getRedirectResult === 'function' ? getRedirectResult : async () => null;

export { 
  app, 
  auth, 
  googleProvider, 
  GoogleAuthProvider,
  safeSignInWithPopup as signInWithPopup, 
  safeSignInWithRedirect as signInWithRedirect, 
  safeGetRedirectResult as getRedirectResult, 
  signInWithCredential,
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  firebaseSignOut 
};
