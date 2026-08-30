import React, { useState } from 'react';
import { StyleSheet, Text, View, ScrollView, TextInput, TouchableOpacity, Alert, Image } from 'react-native';
import { useMediVaultStore } from '../store/useMediVaultStore';
import { lightTheme, darkTheme } from '../theme/colors';
import { AppThemeMode } from '../types';

export const ProfileScreen: React.FC = () => {
  const { profile, updateProfile, setThemeMode, setScreen, logout, syncGoogleDrive } = useMediVaultStore();
  const theme = profile.themeMode === 'DARK' ? darkTheme : lightTheme;

  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [age, setAge] = useState(profile.age.toString());
  const [bloodGroup, setBloodGroup] = useState(profile.bloodGroup);
  const [heightCm, setHeightCm] = useState(profile.heightCm.toString());
  const [weightKg, setWeightKg] = useState(profile.weightKg.toString());
  const [medicalNotes, setMedicalNotes] = useState(profile.medicalNotes);
  const [emergencyContact, setEmergencyContact] = useState(profile.emergencyContact);

  const handleSave = () => {
    updateProfile({
      name,
      email,
      age: parseInt(age) || 32,
      bloodGroup,
      heightCm: parseFloat(heightCm) || 175,
      weightKg: parseFloat(weightKg) || 72,
      medicalNotes,
      emergencyContact
    });
    Alert.alert('Profile Saved', 'Health profile & details saved successfully!');
    setScreen('dashboard');
  };

  const handleUploadPhoto = () => {
    // Simulated gallery photo picker URL
    const mockPhotoUri = "https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=400&q=80";
    updateProfile({ photoUri: mockPhotoUri });
    Alert.alert('Photo Uploaded', 'Profile picture updated successfully!');
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* TopBar */}
      <View style={[styles.topBar, { backgroundColor: theme.card, borderBottomColor: theme.border }]}>
        <TouchableOpacity onPress={() => setScreen('dashboard')}>
          <Text style={{ fontSize: 18, color: theme.primary }}>← Back</Text>
        </TouchableOpacity>
        <Text style={[styles.screenTitle, { color: theme.textPrimary }]}>Edit Health Profile</Text>
        <TouchableOpacity style={[styles.saveBtn, { backgroundColor: theme.primary }]} onPress={handleSave}>
          <Text style={styles.saveBtnText}>Save</Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Avatar & Photo Upload Card */}
        <View style={[styles.avatarCard, { backgroundColor: theme.container }]}>
          <View style={[styles.avatarCircle, { backgroundColor: theme.primary }]}>
            {profile.photoUri ? (
              <Image source={{ uri: profile.photoUri }} style={styles.avatarImage} />
            ) : (
              <Text style={{ fontSize: 40, color: '#FFF' }}>👤</Text>
            )}
          </View>
          <TouchableOpacity style={[styles.uploadBtn, { borderColor: theme.primary }]} onPress={handleUploadPhoto}>
            <Text style={[styles.uploadBtnText, { color: theme.primary }]}>📷 Upload Profile Photo</Text>
          </TouchableOpacity>
          <Text style={[styles.patientName, { color: theme.primaryDark }]}>{profile.name}</Text>
        </View>

        {/* Theme Mode Selector Card */}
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
                  {mode === 'LIGHT' ? '☀️ Light' : mode === 'DARK' ? '🌙 Dark' : '📱 System'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Personal Demographics */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Personal Demographics</Text>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Full Name</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={name}
            onChangeText={setName}
          />

          {/* Editable Gmail Address */}
          <Text style={[styles.label, { color: theme.textSecondary }]}>Google / Gmail Address (Editable)</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
          />

          <View style={styles.row}>
            <View style={{ flex: 1, marginRight: 8 }}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Age (Years)</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                value={age}
                onChangeText={setAge}
                keyboardType="number-pad"
              />
            </View>

            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Blood Group</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                value={bloodGroup}
                onChangeText={setBloodGroup}
              />
            </View>
          </View>
        </View>

        {/* Emergency Contact Setting */}
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Emergency SOS Contact Setting</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
            value={emergencyContact}
            onChangeText={setEmergencyContact}
            keyboardType="phone-pad"
            placeholder="Emergency Phone Number"
            placeholderTextColor={theme.textSecondary}
          />
          <TouchableOpacity
            style={[styles.sosTestBtn, { backgroundColor: theme.criticalRed }]}
            onPress={() => Alert.alert('🚨 SOS Test', `Testing emergency call to ${emergencyContact}...`)}
          >
            <Text style={{ color: '#FFF', fontWeight: '800' }}>🚨 Test SOS Call</Text>
          </TouchableOpacity>
        </View>

        {/* Google Drive Backup Card */}
        <View style={[styles.card, { backgroundColor: theme.container, borderColor: theme.border }]}>
          <Text style={[styles.cardTitle, { color: theme.primaryDark }]}>Google Drive Cloud Backup</Text>
          <Text style={{ color: theme.primaryDark, fontSize: 13 }}>Account: {email}</Text>
          <Text style={{ color: theme.textSecondary, fontSize: 12, marginTop: 2, marginBottom: 12 }}>
            Last Drive Backup: {profile.lastDriveSyncEpochMs > 0 ? new Date(profile.lastDriveSyncEpochMs).toLocaleString() : 'Not synced yet'}
          </Text>

          <TouchableOpacity style={[styles.driveBtn, { backgroundColor: theme.primary }]} onPress={() => { syncGoogleDrive(); Alert.alert('Backup Complete', 'Vault synced to Google Drive!'); }}>
            <Text style={{ color: '#FFF', fontWeight: '800' }}>☁️ Backup Vault to Google Drive</Text>
          </TouchableOpacity>
        </View>

        {/* Body Metrics & Medical Notes */}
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
              />
            </View>
            <View style={{ flex: 1, marginLeft: 8 }}>
              <Text style={[styles.label, { color: theme.textSecondary }]}>Weight (kg)</Text>
              <TextInput
                style={[styles.input, { borderColor: theme.border, color: theme.textPrimary }]}
                value={weightKg}
                onChangeText={setWeightKg}
                keyboardType="decimal-pad"
              />
            </View>
          </View>

          <Text style={[styles.label, { color: theme.textSecondary }]}>Medical Notes</Text>
          <TextInput
            style={[styles.input, { borderColor: theme.border, color: theme.textPrimary, height: 70 }]}
            value={medicalNotes}
            onChangeText={setMedicalNotes}
            multiline
          />
        </View>

        {/* Logout Button */}
        <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
          <Text style={{ color: theme.criticalRed, fontWeight: '800', fontSize: 15 }}>🚪 Log Out of Account</Text>
        </TouchableOpacity>

        <View style={{ height: 40 }} />
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 44,
    paddingBottom: 14,
    borderBottomWidth: 1
  },
  screenTitle: {
    fontSize: 18,
    fontWeight: '800'
  },
  saveBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20
  },
  saveBtnText: {
    color: '#FFF',
    fontWeight: '800',
    fontSize: 13
  },
  scrollContent: {
    padding: 16
  },
  avatarCard: {
    alignItems: 'center',
    padding: 20,
    borderRadius: 16,
    marginBottom: 16
  },
  avatarCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10
  },
  avatarImage: {
    width: 80,
    height: 80,
    borderRadius: 40
  },
  uploadBtn: {
    borderWidth: 1.5,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 20,
    marginBottom: 8
  },
  uploadBtnText: {
    fontWeight: '700',
    fontSize: 12
  },
  patientName: {
    fontSize: 20,
    fontWeight: '800'
  },
  card: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 16
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 12
  },
  themeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  themeChip: {
    flex: 1,
    marginHorizontal: 3,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center'
  },
  themeChipText: {
    fontSize: 12,
    fontWeight: '700'
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 4,
    marginTop: 6
  },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between'
  },
  sosTestBtn: {
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center',
    marginTop: 10
  },
  driveBtn: {
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: 'center'
  },
  logoutBtn: {
    borderWidth: 1.5,
    borderColor: '#D32F2F',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 8
  }
});
