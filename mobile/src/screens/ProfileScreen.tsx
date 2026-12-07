import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Alert,
  Image,
  Linking
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import { AppThemeMode } from '../types';

export const ProfileScreen: React.FC = () => {
  const {
    profile,
    updateProfile,
    setThemeMode,
    setScreen,
    logout
  } = useMediVaultStore();
  const { theme } = useAppTheme();

  const [name, setName] = useState(profile.name);
  const [age, setAge] = useState(profile.age ? profile.age.toString() : '');
  const [isMale, setIsMale] = useState<boolean>(profile.isMale);
  const [bloodGroup, setBloodGroup] = useState(profile.bloodGroup);
  const [heightCm, setHeightCm] = useState(profile.heightCm ? profile.heightCm.toString() : '');
  const [weightKg, setWeightKg] = useState(profile.weightKg ? profile.weightKg.toString() : '');
  const [medicalNotes, setMedicalNotes] = useState(profile.medicalNotes);
  const [emergencyContact, setEmergencyContact] = useState(profile.emergencyContact);

  const handleSave = async () => {
    const parsedAge = parseInt(age, 10);
    const parsedHeight = parseFloat(heightCm);
    const parsedWeight = parseFloat(weightKg);

    await updateProfile({
      name: name.trim(),
      age: isNaN(parsedAge) ? 0 : parsedAge,
      isMale,
      bloodGroup: bloodGroup.trim(),
      heightCm: isNaN(parsedHeight) ? 0 : parsedHeight,
      weightKg: isNaN(parsedWeight) ? 0 : parsedWeight,
      medicalNotes: medicalNotes.trim(),
      emergencyContact: emergencyContact.trim()
    });
    Alert.alert('Profile Saved', 'Health profile & details saved successfully!');
    setScreen('dashboard');
  };

  const handleUploadPhoto = async () => {
    try {
      const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!perm.granted) {
        Alert.alert('Permission Needed', 'Photo library access is required to choose a profile picture.');
        return;
      }
      const res = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.5,
        base64: true
      });
      if (!res.canceled && res.assets && res.assets.length > 0) {
        const asset = res.assets[0];
        const uriToSave = asset.base64
          ? `data:${asset.mimeType || 'image/jpeg'};base64,${asset.base64}`
          : asset.uri;
        await updateProfile({ photoUri: uriToSave });
        Alert.alert('Photo Updated', 'Profile picture updated successfully!');
      }
    } catch (err: any) {
      Alert.alert('Photo Error', err?.message || 'Could not select profile photo.');
    }
  };

  const handleTestSos = async () => {
    const contact = emergencyContact.trim();
    if (!contact) {
      Alert.alert('SOS Contact Missing', 'Enter an emergency phone number first.');
      return;
    }
    const telUrl = `tel:${contact.replace(/\s+/g, '')}`;
    try {
      const supported = await Linking.canOpenURL(telUrl);
      if (supported) {
        await Linking.openURL(telUrl);
      } else {
        Alert.alert('SOS Dialer', `Call emergency helpline: ${contact}`);
      }
    } catch {
      Alert.alert('SOS Dialer', `Unable to launch dialer for ${contact}`);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 16, color: theme.primary, fontWeight: '700' }}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>Edit Health Profile</Text>
        <TouchableOpacity style={[styles.saveBtn, { backgroundColor: theme.primary }]} onPress={handleSave}>
          <Text style={styles.saveBtnText}>Save</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={[styles.avatarCard, { backgroundColor: theme.container, borderColor: theme.border, borderWidth: 1 }]}>
          <View style={[styles.avatarCircle, { backgroundColor: theme.primary }]}>
            {profile.photoUri ? (
              <Image source={{ uri: profile.photoUri }} style={styles.avatarImage} />
            ) : (
              <Text style={{ fontSize: 32, color: '#FFF', fontWeight: '700' }}>{(profile.name || 'M').charAt(0).toUpperCase()}</Text>
            )}
          </View>
          <TouchableOpacity style={[styles.uploadBtn, { borderColor: theme.primary }]} onPress={handleUploadPhoto}>
            <Text style={[styles.uploadBtnText, { color: theme.primary }]}>Choose Profile Photo</Text>
          </TouchableOpacity>
          <Text style={[styles.patientName, { color: theme.primaryDark }]}>{profile.name || 'MediVault User'}</Text>
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>App Appearance & Theme</Text>
          <View style={styles.themeRow}>
            {(['LIGHT', 'DARK', 'SYSTEM'] as AppThemeMode[]).map((mode) => (
              <TouchableOpacity
                key={mode}
                style={[
                  styles.themeChip,
                  { borderColor: theme.border },
                  profile.themeMode === mode && { backgroundColor: theme.primary, borderColor: theme.primary }
                ]}
                onPress={() => setThemeMode(mode)}
              >
                <Text
                  style={[
                    styles.themeChipText,
                    profile.themeMode === mode ? { color: '#FFF' } : { color: theme.textPrimary }
                  ]}
                >
                  {mode === 'LIGHT' ? 'Light' : mode === 'DARK' ? 'Dark' : 'System'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Personal Demographics</Text>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Full Name</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={name}
            onChangeText={setName}
            placeholder="Your full name"
            placeholderTextColor={theme.textSecondary}
          />

          <Text style={[styles.label, { color: theme.textSecondary }]}>Biological Sex (used for clinical reference ranges)</Text>
          <View style={styles.themeRow}>
            <TouchableOpacity
              style={[
                styles.themeChip,
                { borderColor: theme.border },
                isMale && { backgroundColor: theme.primary, borderColor: theme.primary }
              ]}
              onPress={() => setIsMale(true)}
            >
              <Text style={[styles.themeChipText, isMale ? { color: '#FFF' } : { color: theme.textPrimary }]}>
                Male
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[
                styles.themeChip,
                { borderColor: theme.border },
                !isMale && { backgroundColor: theme.primary, borderColor: theme.primary }
              ]}
              onPress={() => setIsMale(false)}
            >
              <Text style={[styles.themeChipText, !isMale ? { color: '#FFF' } : { color: theme.textPrimary }]}>
                Female
              </Text>
            </TouchableOpacity>
          </View>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Email Address</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={profile.email}
            editable={false}
          />

          <View style={styles.row}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Age (Years)</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                value={age}
                onChangeText={setAge}
                keyboardType="number-pad"
                placeholder="e.g. 32"
                placeholderTextColor={theme.textSecondary}
              />
            </View>

            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Blood Group</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                value={bloodGroup}
                onChangeText={setBloodGroup}
                placeholder="e.g. O+"
                placeholderTextColor={theme.textSecondary}
              />
            </View>
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Emergency SOS Contact</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={emergencyContact}
            onChangeText={setEmergencyContact}
            keyboardType="phone-pad"
            placeholder="Emergency Phone Number"
            placeholderTextColor={theme.textSecondary}
          />
          <TouchableOpacity style={[styles.sosTestBtn, { backgroundColor: theme.criticalRed }]} onPress={handleTestSos}>
            <Text style={{ color: '#FFF', fontWeight: '800' }}>Call Emergency Contact</Text>
          </TouchableOpacity>
        </View>

        <TouchableOpacity accessibilityRole="button"
          style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}
          onPress={() => setScreen('recovery')}>
          <Text style={[styles.cardTitle, { color: theme.primary }]}>Backup and account</Text>
          <Text style={{ color: theme.textSecondary }}>Back up or restore a vault, export your data, or delete your account.</Text>
        </TouchableOpacity>

        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Body Metrics & Notes</Text>
          <View style={styles.row}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Height (cm)</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                value={heightCm}
                onChangeText={setHeightCm}
                keyboardType="decimal-pad"
                placeholder="cm"
                placeholderTextColor={theme.textSecondary}
              />
            </View>
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Weight (kg)</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                value={weightKg}
                onChangeText={setWeightKg}
                keyboardType="decimal-pad"
                placeholder="kg"
                placeholderTextColor={theme.textSecondary}
              />
            </View>
          </View>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Medical Notes</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary, height: 70, textAlignVertical: 'top' }]}
            value={medicalNotes}
            onChangeText={setMedicalNotes}
            multiline
            placeholder="Allergies, ongoing medications, or conditions..."
            placeholderTextColor={theme.textSecondary}
          />
        </View>

        <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
          <Text style={{ color: theme.criticalRed, fontWeight: '800', fontSize: 15 }}>Log Out of Account</Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1 },
  topBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 14, paddingTop: 20, paddingBottom: 12, borderBottomWidth: 1 },
  screenTitle: { fontSize: 16, fontWeight: '800' },
  saveBtn: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 12 },
  saveBtnText: { color: '#FFF', fontWeight: '800', fontSize: 13 },
  scrollContent: { padding: 12 },
  avatarCard: { alignItems: 'center', padding: 14, borderRadius: 12, marginBottom: 12 },
  avatarCircle: { width: 68, height: 68, borderRadius: 14, justifyContent: 'center', alignItems: 'center', marginBottom: 8, overflow: 'hidden' },
  avatarImage: { width: 68, height: 68 },
  uploadBtn: { borderWidth: 1.2, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, marginBottom: 8 },
  uploadBtnText: { fontWeight: '700', fontSize: 12 },
  patientName: { fontSize: 18, fontWeight: '800' },
  card: { padding: 14, borderRadius: 12, borderWidth: 1, marginBottom: 12 },
  cardTitle: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  themeRow: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  themeChip: { flex: 1, marginHorizontal: 3, paddingVertical: 8, borderRadius: 10, borderWidth: 1, alignItems: 'center' },
  themeChipText: { fontSize: 12, fontWeight: '700' },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 4, marginTop: 8 },
  input: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 13 },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  sosTestBtn: { paddingVertical: 10, borderRadius: 10, alignItems: 'center', marginTop: 8 },
  logoutBtn: { borderWidth: 1.2, borderColor: '#D32F2F', paddingVertical: 12, borderRadius: 10, alignItems: 'center', marginTop: 8 }
});
