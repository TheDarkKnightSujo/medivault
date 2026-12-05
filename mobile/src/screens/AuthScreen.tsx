import React, { useState, useEffect } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  ScrollView,
  Platform
} from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { recoveryApi } from '../services/api';
import { useAppTheme } from '../theme/useAppTheme';
import { useGoogleAuth } from '../hooks/useGoogleAuth';
import {
  auth,
  GoogleAuthProvider,
  getRedirectResult,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink
} from '../config/firebase';

export const AuthScreen: React.FC = () => {
  const {
    loginGoogle,
    loginWithEmail,
    signupWithEmail,
    passwordlessVerify,
    sendEmailVerification
  } = useMediVaultStore();
  const { theme } = useAppTheme();

  const [activeTab, setActiveTab] = useState<'google' | 'email'>('google');
  const [emailMode, setEmailMode] = useState<'signin' | 'signup' | 'passwordless' | 'reset'>('signin');
  const [resetCodeSent, setResetCodeSent] = useState(false);
  const [resetCode, setResetCode] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetStatus, setResetStatus] = useState('');
  const [resetError, setResetError] = useState('');

  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');

  const [isVerificationSent, setIsVerificationSent] = useState(false);
  const [emailCodeInput, setEmailCodeInput] = useState('');
  const [dispatchedCode, setDispatchedCode] = useState<string | null>(null);

  const [passwordlessCodeSent, setPasswordlessCodeSent] = useState(false);
  const [passwordlessDispatchedCode, setPasswordlessDispatchedCode] = useState<string | null>(null);
  const [passwordlessCodeInput, setPasswordlessCodeInput] = useState('');

  const [isLoading, setIsLoading] = useState(false);

  const { signInWithGoogle, isGoogleLoading, isGoogleReady } = useGoogleAuth(
    async (googleUser) => {
      const res = await loginGoogle(googleUser);
      if (!res.success) {
        Alert.alert('Google Authentication Failed', res.message || 'Could not sign in with Google.');
      }
    },
    (errMsg) => {
      Alert.alert('Google Sign-In Error', errMsg);
    }
  );

  // Handle Firebase Web Redirect Result and Email Link Sign-In completion
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    (async () => {
      try {
        if (typeof isSignInWithEmailLink === 'function' && isSignInWithEmailLink(auth, window.location.href)) {
          let storedEmail = window.localStorage?.getItem('emailForSignIn') || '';
          if (!storedEmail) {
            storedEmail = window.prompt('Please confirm your email for sign-in') || '';
          }
          if (storedEmail) {
            const cred = await signInWithEmailLink(auth, storedEmail, window.location.href);
            window.localStorage?.removeItem('emailForSignIn');
            await loginGoogle({
              idToken: await cred.user.getIdToken()
            });
            return;
          }
        }

        if (typeof getRedirectResult === 'function') {
          const result: any = await getRedirectResult(auth);
          if (result && result.user) {
            const credential = GoogleAuthProvider.credentialFromResult(result);
            await loginGoogle({
              idToken: await result.user.getIdToken(),
              googleAccessToken: credential?.accessToken || null
            });
          }
        }
      } catch {
        // Silent ignore when no redirect/email link result exists
      }
    })();
  }, []);

  const handleSendPasswordlessLink = async () => {
    if (!emailInput || !emailInput.includes('@')) {
      Alert.alert('Validation Error', 'Please enter a valid email address.');
      return;
    }

    setIsLoading(true);
    try {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          await sendSignInLinkToEmail(auth, emailInput, {
            url: window.location.href,
            handleCodeInApp: true
          });
          window.localStorage?.setItem('emailForSignIn', emailInput);
        } catch (fbErr: any) {
          console.warn('Firebase sendSignInLinkToEmail warning:', fbErr.message);
        }
      }

      const res = await sendEmailVerification(emailInput);
      if (res.success) {
        setPasswordlessCodeSent(true);
        if (res.devPreviewCode) {
          setPasswordlessDispatchedCode(res.devPreviewCode);
          setPasswordlessCodeInput(res.devPreviewCode);
        }
        Alert.alert(
          'Verification Code Sent',
          `A 6-digit passwordless sign-in code has been sent to ${emailInput}.`
        );
      } else {
        Alert.alert('Error', res.message || 'Failed to send passwordless login code.');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to dispatch passwordless email.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyPasswordless = async () => {
    if (!passwordlessCodeInput || passwordlessCodeInput.length < 6) {
      Alert.alert('Invalid Code', 'Please enter the 6-digit passwordless verification code.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await passwordlessVerify(emailInput, passwordlessCodeInput);
      if (res.user) {
        Alert.alert('Signed In', `Welcome back, ${res.user.email}!`);
      } else {
        Alert.alert('Verification Failed', res.message || 'Incorrect or expired passwordless login code.');
      }
    } catch (err: any) {
      Alert.alert('Sign-In Error', err.message || 'Failed to complete passwordless authentication.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendEmailVerification = async () => {
    if (!emailInput || !emailInput.includes('@')) {
      Alert.alert('Validation Error', 'Please enter a valid email address.');
      return;
    }
    if (!passwordInput || passwordInput.length < 6) {
      Alert.alert('Validation Error', 'Password must be at least 6 characters long.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await sendEmailVerification(emailInput);
      if (res.success) {
        setIsVerificationSent(true);
        if (res.devPreviewCode) {
          setDispatchedCode(res.devPreviewCode);
          setEmailCodeInput(res.devPreviewCode);
        }
        Alert.alert(
          'Verification Code Sent',
          `A 6-digit verification code has been dispatched to ${emailInput}.`
        );
      } else {
        Alert.alert('Error', res.message || 'Failed to send verification email code.');
      }
    } catch (err: any) {
      Alert.alert('Error', err.message || 'Failed to send verification code.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleVerifyCodeAndRegister = async () => {
    if (!emailCodeInput || emailCodeInput.length < 6) {
      Alert.alert('Invalid Code', 'Please enter the 6-digit verification code sent to your email.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await signupWithEmail({
        email: emailInput,
        password: passwordInput,
        code: emailCodeInput,
        name: nameInput.trim() || undefined
      });
      if (res.user) {
        Alert.alert('Account Created', 'Welcome to MediVault!');
      } else {
        Alert.alert('Registration Error', res.message || 'Failed to create account.');
      }
    } catch (err: any) {
      Alert.alert('Registration Error', err.message || 'Failed to complete registration.');
    } finally {
      setIsLoading(false);
    }
  };

  async function handlePasswordReset(confirm: boolean) {
    setIsLoading(true);
    setResetStatus('');
    setResetError('');
    try {
      if (confirm) {
        const result = await recoveryApi.resetPassword(emailInput, resetCode, resetPassword);
        setResetCode('');
        setResetPassword('');
        setPasswordInput('');
        setResetCodeSent(false);
        setResetStatus(result.message);
        setEmailMode('signin');
      } else {
        const result = await recoveryApi.requestReset(emailInput);
        setResetCode('');
        setResetCodeSent(true);
        setResetStatus(result.message);
      }
    } catch (error) {
      setResetError(error instanceof Error ? error.message : 'Password reset could not be completed.');
    } finally {
      setIsLoading(false);
    }
  }

  const handleEmailSignIn = async () => {
    if (!emailInput || !emailInput.includes('@')) {
      Alert.alert('Validation Error', 'Please enter a valid email address.');
      return;
    }
    if (!passwordInput || passwordInput.length < 6) {
      Alert.alert('Validation Error', 'Password must be at least 6 characters long.');
      return;
    }

    setIsLoading(true);
    try {
      const res = await loginWithEmail({
        email: emailInput,
        password: passwordInput
      });
      if (!res.user) {
        Alert.alert('Sign In Failed', res.message || 'Invalid email or password.');
      }
    } catch (err: any) {
      Alert.alert('Sign In Failed', err.message || 'Invalid email or password.');
    } finally {
      setIsLoading(false);
    }
  };

  const busy = isLoading || isGoogleLoading;

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <ScrollView
        style={{ flex: 1, width: '100%' }}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.logoContainer}>
          <View style={[styles.shieldBadge, { backgroundColor: theme.primary }]}>
            <Text style={styles.shieldSymbol}>🛡️</Text>
          </View>
          <Text style={[styles.appTitle, { color: theme.primaryDark }]}>MediVault</Text>
          <Text style={[styles.appTagline, { color: theme.primary }]}>Your health reports, secured anytime.</Text>
        </View>

        <View style={[styles.tabBar, { backgroundColor: theme.container, borderColor: theme.border, borderWidth: 1 }]}>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'google' && { backgroundColor: theme.primary }]}
            onPress={() => setActiveTab('google')}
          >
            <Text style={[styles.tabText, activeTab === 'google' ? { color: '#FFF' } : { color: theme.textSecondary }]}>
              Google Auth
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabButton, activeTab === 'email' && { backgroundColor: theme.primary }]}
            onPress={() => setActiveTab('email')}
          >
            <Text style={[styles.tabText, activeTab === 'email' ? { color: '#FFF' } : { color: theme.textSecondary }]}>
              Email Auth
            </Text>
          </TouchableOpacity>
        </View>

        {activeTab === 'google' ? (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Sign in with Google</Text>
            <Text style={{ color: theme.textSecondary, fontSize: 13, marginBottom: 20, lineHeight: 18 }}>
              Use your Google account to sign in to MediVault and connect Google Drive.
            </Text>

            <TouchableOpacity
              style={[styles.googleBtn, { backgroundColor: theme.primary, opacity: isGoogleReady ? 1 : 0.7 }]}
              onPress={signInWithGoogle}
              disabled={busy}
            >
              {isGoogleLoading ? (
                <ActivityIndicator color="#FFF" />
              ) : (
                <View style={styles.googleBtnRow}>
                  <Text style={styles.googleIconText}>G</Text>
                  <Text style={styles.actionButtonText}>Continue with Google</Text>
                </View>
              )}
            </TouchableOpacity>

          </View>
        ) : (
          <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
            <View style={styles.subModeContainer}>
              <TouchableOpacity
                style={[styles.subModeBtn, emailMode === 'signin' && { borderBottomColor: theme.primary, borderBottomWidth: 3 }]}
                onPress={() => { setEmailMode('signin'); setIsVerificationSent(false); setPasswordlessCodeSent(false); }}
              >
                <Text style={[styles.subModeText, { color: emailMode === 'signin' ? theme.primary : theme.textSecondary }]}>
                  Sign In
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.subModeBtn, emailMode === 'passwordless' && { borderBottomColor: theme.primary, borderBottomWidth: 3 }]}
                onPress={() => { setEmailMode('passwordless'); setPasswordlessCodeSent(false); }}
              >
                <Text style={[styles.subModeText, { color: emailMode === 'passwordless' ? theme.primary : theme.textSecondary }]}>
                  Passwordless OTP
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.subModeBtn, emailMode === 'signup' && { borderBottomColor: theme.primary, borderBottomWidth: 3 }]}
                onPress={() => { setEmailMode('signup'); setIsVerificationSent(false); }}
              >
                <Text style={[styles.subModeText, { color: emailMode === 'signup' ? theme.primary : theme.textSecondary }]}>
                  Sign Up
                </Text>
              </TouchableOpacity>
            </View>

            {!!resetStatus && (emailMode === 'reset' || emailMode === 'signin') &&
              <Text accessibilityLiveRegion="polite" style={{ color: theme.textPrimary, marginBottom: 8 }}>{resetStatus}</Text>}
            {emailMode === 'reset' ? (
              <>
                <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Reset your password</Text>
                <TextInput accessibilityLabel="Email address" style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                  value={emailInput} editable={!resetCodeSent && !busy} onChangeText={setEmailInput} placeholder="Email address"
                  placeholderTextColor={theme.textSecondary} keyboardType="email-address" autoCapitalize="none" />
                {resetCodeSent && <>
                  <TextInput accessibilityLabel="Reset code" style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                    value={resetCode} onChangeText={setResetCode} placeholder="Six-digit reset code"
                    placeholderTextColor={theme.textSecondary} keyboardType="number-pad" maxLength={6} />
                  <TextInput accessibilityLabel="New password" style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                    value={resetPassword} onChangeText={setResetPassword} placeholder="New password (at least 8 characters)"
                    placeholderTextColor={theme.textSecondary} secureTextEntry maxLength={128} />
                </>}
                {!!resetError && <Text accessibilityRole="alert" style={{ color: theme.criticalRed }}>{resetError}</Text>}
                <TouchableOpacity accessibilityRole="button" style={[styles.actionButton, { backgroundColor: theme.primary }]}
                  disabled={busy} onPress={() => { void handlePasswordReset(resetCodeSent); }}>
                  {isLoading ? <ActivityIndicator color="#FFF" /> :
                    <Text style={styles.actionButtonText}>{resetCodeSent ? 'Set new password' : 'Send reset code'}</Text>}
                </TouchableOpacity>
                {resetCodeSent && <TouchableOpacity accessibilityRole="button" style={styles.changeEmailBtn} disabled={busy}
                  onPress={() => { setResetCodeSent(false); setResetCode(''); setResetPassword(''); setResetStatus(''); setResetError(''); }}>
                  <Text style={{ color: theme.primary }}>Change email or request another code</Text>
                </TouchableOpacity>}
              </>
            ) : emailMode === 'signin' ? (
              <>
                <TextInput
                  style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                  placeholder="Email Address"
                  placeholderTextColor={theme.textSecondary}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  value={emailInput}
                  onChangeText={setEmailInput}
                />

                <TextInput
                  style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                  placeholder="Password"
                  placeholderTextColor={theme.textSecondary}
                  secureTextEntry
                  value={passwordInput}
                  onChangeText={setPasswordInput}
                />

                <TouchableOpacity
                  style={[styles.actionButton, { backgroundColor: theme.primary }]}
                  onPress={handleEmailSignIn}
                  disabled={busy}
                >
                  {isLoading ? <ActivityIndicator color="#FFF" /> : <Text style={styles.actionButtonText}>Sign In</Text>}
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" style={styles.changeEmailBtn} disabled={busy}
                  onPress={() => {
                    setPasswordInput('');
                    setResetPassword('');
                    setResetCode('');
                    setResetCodeSent(false);
                    setResetStatus('');
                    setResetError('');
                    setEmailMode('reset');
                  }}>
                  <Text style={{ color: theme.primary, fontWeight: '700' }}>Forgot password?</Text>
                </TouchableOpacity>
              </>
            ) : emailMode === 'passwordless' ? (
              <>
                {!passwordlessCodeSent ? (
                  <>
                    <Text style={{ color: theme.textSecondary, fontSize: 13, marginBottom: 12, lineHeight: 18 }}>
                      Sign in without a password. We will send a 6-digit verification code to your email.
                    </Text>

                    <TextInput
                      style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                      placeholder="Enter your Email Address"
                      placeholderTextColor={theme.textSecondary}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      value={emailInput}
                      onChangeText={setEmailInput}
                    />

                    <TouchableOpacity
                      style={[styles.actionButton, { backgroundColor: theme.primary }]}
                      onPress={handleSendPasswordlessLink}
                      disabled={busy}
                    >
                      {isLoading ? (
                        <ActivityIndicator color="#FFF" />
                      ) : (
                        <Text style={styles.actionButtonText}>Send Passwordless OTP</Text>
                      )}
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <View style={[styles.codeBanner, { backgroundColor: theme.container }]}>
                      <Text style={[styles.codeBannerText, { color: theme.primaryDark }]}>
                        Verification code sent to {emailInput}
                      </Text>
                      {__DEV__ && passwordlessDispatchedCode && (
                        <Text style={{ fontSize: 13, fontWeight: '800', color: theme.primary, marginTop: 4 }}>
                          Dev Preview OTP: {passwordlessDispatchedCode}
                        </Text>
                      )}
                    </View>

                    <TextInput
                      style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                      placeholder="Enter 6-Digit Code"
                      placeholderTextColor={theme.textSecondary}
                      keyboardType="number-pad"
                      value={passwordlessCodeInput}
                      onChangeText={setPasswordlessCodeInput}
                    />

                    <TouchableOpacity
                      style={[styles.actionButton, { backgroundColor: theme.primary }]}
                      onPress={handleVerifyPasswordless}
                      disabled={busy}
                    >
                      {isLoading ? (
                        <ActivityIndicator color="#FFF" />
                      ) : (
                        <Text style={styles.actionButtonText}>Verify & Sign In</Text>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity onPress={() => setPasswordlessCodeSent(false)} style={styles.changeEmailBtn}>
                      <Text style={{ color: theme.primary, fontWeight: '600' }}>← Change Email Address</Text>
                    </TouchableOpacity>
                  </>
                )}
              </>
            ) : (
              <>
                {!isVerificationSent ? (
                  <>
                    <TextInput
                      style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                      placeholder="Full Name"
                      placeholderTextColor={theme.textSecondary}
                      value={nameInput}
                      onChangeText={setNameInput}
                    />

                    <TextInput
                      style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                      placeholder="Email Address"
                      placeholderTextColor={theme.textSecondary}
                      keyboardType="email-address"
                      autoCapitalize="none"
                      value={emailInput}
                      onChangeText={setEmailInput}
                    />

                    <TextInput
                      style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                      placeholder="Password (min 6 chars)"
                      placeholderTextColor={theme.textSecondary}
                      secureTextEntry
                      value={passwordInput}
                      onChangeText={setPasswordInput}
                    />

                    <TouchableOpacity
                      style={[styles.actionButton, { backgroundColor: theme.primary }]}
                      onPress={handleSendEmailVerification}
                      disabled={busy}
                    >
                      {isLoading ? (
                        <ActivityIndicator color="#FFF" />
                      ) : (
                        <Text style={styles.actionButtonText}>Send Verification Code</Text>
                      )}
                    </TouchableOpacity>
                  </>
                ) : (
                  <>
                    <View style={[styles.codeBanner, { backgroundColor: theme.container }]}>
                      <Text style={[styles.codeBannerText, { color: theme.primaryDark }]}>
                        Email Code Sent to {emailInput}
                      </Text>
                      {__DEV__ && dispatchedCode && (
                        <Text style={{ fontSize: 13, fontWeight: '800', color: theme.primary, marginTop: 4 }}>
                          Dev Preview Code: {dispatchedCode}
                        </Text>
                      )}
                    </View>

                    <TextInput
                      style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                      placeholder="Enter 6-Digit Email Code"
                      placeholderTextColor={theme.textSecondary}
                      keyboardType="number-pad"
                      value={emailCodeInput}
                      onChangeText={setEmailCodeInput}
                    />

                    <TouchableOpacity
                      style={[styles.actionButton, { backgroundColor: theme.primary }]}
                      onPress={handleVerifyCodeAndRegister}
                      disabled={busy}
                    >
                      {isLoading ? (
                        <ActivityIndicator color="#FFF" />
                      ) : (
                        <Text style={styles.actionButtonText}>Verify & Create Account</Text>
                      )}
                    </TouchableOpacity>

                    <TouchableOpacity onPress={() => setIsVerificationSent(false)} style={styles.changeEmailBtn}>
                      <Text style={{ color: theme.primary, fontWeight: '600' }}>← Change Email Address</Text>
                    </TouchableOpacity>
                  </>
                )}
              </>
            )}
          </View>
        )}

        <Text style={[styles.footerText, { color: theme.textSecondary }]}>
          MediVault Health Vault
        </Text>
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%' },
  scrollContent: { flexGrow: 1, paddingHorizontal: 16, paddingVertical: 16, justifyContent: 'center', alignItems: 'stretch', width: '100%', maxWidth: 480, alignSelf: 'center' },
  logoContainer: { alignItems: 'center', marginBottom: 16 },
  shieldBadge: { width: 56, height: 56, borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginBottom: 8 },
  shieldSymbol: { fontSize: 28 },
  appTitle: { fontSize: 22, fontWeight: '800' },
  appTagline: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  tabBar: { flexDirection: 'row', borderRadius: 10, padding: 3, width: '100%', marginBottom: 14 },
  tabButton: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  tabText: { fontWeight: '700', fontSize: 13 },
  card: { width: '100%', padding: 16, borderRadius: 12, borderWidth: 1 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 6 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, marginBottom: 12 },
  googleBtn: { paddingVertical: 12, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  googleBtnRow: { flexDirection: 'row', alignItems: 'center' },
  googleIconText: { color: '#FFF', fontWeight: '900', fontSize: 16, marginRight: 8 },
  actionButton: { paddingVertical: 12, borderRadius: 8, alignItems: 'center', marginTop: 6 },
  actionButtonText: { color: '#FFF', fontWeight: '800', fontSize: 14 },
  subModeContainer: { flexDirection: 'row', marginBottom: 14 },
  subModeBtn: { flex: 1, paddingVertical: 6, alignItems: 'center' },
  subModeText: { fontWeight: '700', fontSize: 13 },
  codeBanner: { padding: 10, borderRadius: 8, marginBottom: 12, alignItems: 'center' },
  codeBannerText: { fontWeight: '700', fontSize: 13 },
  changeEmailBtn: { alignItems: 'center', marginTop: 10 },
  footerText: { fontSize: 12, marginTop: 18, textAlign: 'center' }
});
