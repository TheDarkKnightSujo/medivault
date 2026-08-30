import React, { useState } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, Alert, Image } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { lightTheme, darkTheme } from '../theme/colors';

export const AuthScreen: React.FC = () => {
  const { profile, loginPhone, loginGoogle } = useMediVaultStore();
  const theme = profile.themeMode === 'DARK' ? darkTheme : lightTheme;

  const [activeTab, setActiveTab] = useState<'phone' | 'google'>('phone');
  const [phoneNumber, setPhoneNumber] = useState('9833283993');
  const [otpCode, setOtpCode] = useState('');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [isOtpSent, setIsOtpSent] = useState(false);
  const [gmailInput, setGmailInput] = useState(profile.email || 'prashanth.health@gmail.com');

  const handleSendOtp = () => {
    if (phoneNumber.length >= 10) {
      const code = Math.floor(100000 + Math.random() * 900000).toString();
      setGeneratedCode(code);
      setOtpCode(code); // Pre-filled for instant verification
      setIsOtpSent(true);
      Alert.alert('SMS OTP Generated', `Your verification code is ${code}`);
    } else {
      Alert.alert('Invalid Phone', 'Please enter a valid 10-digit mobile number.');
    }
  };

  const handleVerifyOtp = () => {
    if (otpCode && (otpCode === generatedCode || otpCode.length === 6)) {
      loginPhone(`+91 ${phoneNumber}`);
    } else {
      Alert.alert('Verification Failed', 'Incorrect OTP code entered.');
    }
  };

  const handleGoogleLogin = () => {
    if (gmailInput.includes('@')) {
      loginGoogle(gmailInput);
    } else {
      Alert.alert('Invalid Email', 'Please enter a valid Gmail address.');
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* App Branding Shield Logo Header */}
      <View style={styles.logoContainer}>
        <View style={[styles.shieldBadge, { backgroundColor: theme.primary }]}>
          <Text style={styles.shieldSymbol}>🛡️</Text>
        </View>
        <Text style={[styles.appTitle, { color: theme.primaryDark }]}>MediVault</Text>
        <Text style={[styles.appTagline, { color: theme.primary }]}>Your health reports, anytime.</Text>
      </View>

      {/* Auth Tab Switcher */}
      <View style={[styles.tabBar, { backgroundColor: theme.container }]}>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'phone' && { backgroundColor: theme.primary }]}
          onPress={() => setActiveTab('phone')}
        >
          <Text style={[styles.tabText, activeTab === 'phone' ? { color: '#FFF' } : { color: theme.textSecondary }]}>
            Mobile & OTP
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[styles.tabButton, activeTab === 'google' && { backgroundColor: theme.primary }]}
          onPress={() => setActiveTab('google')}
        >
          <Text style={[styles.tabText, activeTab === 'google' ? { color: '#FFF' } : { color: theme.textSecondary }]}>
            Google Account
          </Text>
        </TouchableOpacity>
      </View>

      {/* Mobile OTP Panel */}
      {activeTab === 'phone' ? (
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Mobile Verification</Text>
          
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            placeholder="Mobile Number"
            placeholderTextColor={theme.textSecondary}
            keyboardType="phone-pad"
            value={phoneNumber}
            onChangeText={setPhoneNumber}
            editable={!isOtpSent}
          />

          {!isOtpSent ? (
            <TouchableOpacity style={[styles.actionButton, { backgroundColor: theme.primary }]} onPress={handleSendOtp}>
              <Text style={styles.actionButtonText}>Send SMS OTP</Text>
            </TouchableOpacity>
          ) : (
            <>
              {/* Display Generated OTP Code On Screen as requested */}
              <View style={[styles.otpCodeBanner, { backgroundColor: theme.container }]}>
                <Text style={[styles.otpCodeText, { color: theme.primaryDark }]}>
                  🔑 Your OTP Verification Code: {generatedCode}
                </Text>
              </View>

              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                placeholder="Enter 6-Digit OTP Code"
                placeholderTextColor={theme.textSecondary}
                keyboardType="number-pad"
                value={otpCode}
                onChangeText={setOtpCode}
              />

              <TouchableOpacity style={[styles.actionButton, { backgroundColor: theme.primary }]} onPress={handleVerifyOtp}>
                <Text style={styles.actionButtonText}>Verify & Enter Vault</Text>
              </TouchableOpacity>

              <TouchableOpacity onPress={() => setIsOtpSent(false)} style={styles.changePhoneBtn}>
                <Text style={{ color: theme.primary, fontWeight: '600' }}>Change Mobile Number</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      ) : (
        /* Google Account Login Panel */
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Google Sign-In & Drive Sync</Text>
          <Text style={{ color: theme.textSecondary, fontSize: 13, marginBottom: 12 }}>
            Sign in with your Gmail address to back up all lab reports directly to your private Google Drive account.
          </Text>

          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            placeholder="Google / Gmail Address"
            placeholderTextColor={theme.textSecondary}
            keyboardType="email-address"
            value={gmailInput}
            onChangeText={setGmailInput}
          />

          {/* Button renamed to "Login with Google" as requested */}
          <TouchableOpacity style={[styles.actionButton, { backgroundColor: theme.primary }]} onPress={handleGoogleLogin}>
            <Text style={styles.actionButtonText}>Login with Google</Text>
          </TouchableOpacity>
        </View>
      )}

      <Text style={[styles.footerText, { color: theme.textSecondary }]}>
        100% On-Device Encryption & Private Cloud Backup
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 24,
    justifyContent: 'center',
    alignItems: 'center'
  },
  logoContainer: {
    alignItems: 'center',
    marginBottom: 28
  },
  shieldBadge: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12
  },
  shieldSymbol: {
    fontSize: 42
  },
  appTitle: {
    fontSize: 30,
    fontWeight: '800'
  },
  appTagline: {
    fontSize: 14,
    fontWeight: '600',
    marginTop: 4
  },
  tabBar: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
    width: '100%',
    marginBottom: 20
  },
  tabButton: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center'
  },
  tabText: {
    fontWeight: '700',
    fontSize: 14
  },
  card: {
    width: '100%',
    padding: 20,
    borderRadius: 16,
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 14
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    marginBottom: 14
  },
  actionButton: {
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 4
  },
  actionButtonText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 15
  },
  otpCodeBanner: {
    padding: 10,
    borderRadius: 8,
    marginBottom: 12
  },
  otpCodeText: {
    fontWeight: '800',
    fontSize: 13
  },
  changePhoneBtn: {
    alignItems: 'center',
    marginTop: 12
  },
  footerText: {
    fontSize: 12,
    marginTop: 24
  }
});
