import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import type { TextInputProps } from 'react-native';
import { useGoogleAuth } from '../hooks/useGoogleAuth';
import { removeReminderAlertPreference } from '../services/reminderNotifications';
import { CareRequestError, recoveryApi } from '../services/api';
import type { DeletionImpact, DriveBackup, RestorePreview } from '../services/api';
import { useCurrentVault, useMediVaultStore } from '../store/useMediVaultStore';
import { useAppTheme } from '../theme/useAppTheme';
import { shareAccountExport } from '../utils/shareAccountExport';

export function AccountRecoveryScreen() {
  const { theme } = useAppTheme();
  const vault = useCurrentVault();
  const { profile, googleAccessToken, setGoogleAccessToken, setScreen, refreshReports, clearSession } = useMediVaultStore();
  const vaultId = vault?.id || profile.id;
  const vaultName = vault?.name || 'Personal Vault';
  const isOwner = !vault || vault.role === 'owner';

  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [backups, setBackups] = useState<DriveBackup[] | null>(null);
  const [selected, setSelected] = useState<DriveBackup | null>(null);
  const [newPassphrase, setNewPassphrase] = useState('');
  const [repeatedPassphrase, setRepeatedPassphrase] = useState('');
  const [recoveryPassphrase, setRecoveryPassphrase] = useState('');
  const [preview, setPreview] = useState<RestorePreview | null>(null);
  const [action, setAction] = useState<'export' | 'delete' | null>(null);
  const [impact, setImpact] = useState<DeletionImpact | null>(null);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState('');
  const [confirmation, setConfirmation] = useState('');

  const { signInWithGoogle, isGoogleLoading, isGoogleReady } = useGoogleAuth(async user => {
    const current = useMediVaultStore.getState().profile;
    if (!current.isLoggedIn || current.sessionToken !== profile.sessionToken) return;
    if (!user.googleAccessToken) {
      setError('Google did not grant Drive access. Connect again and allow access to files created by MediVault.');
      return;
    }
    await setGoogleAccessToken(user.googleAccessToken);
    setNotice('Connected to Google Drive as ' + user.email + '.');
  }, setError, { allowRedirect: false });

  useEffect(() => {
    setBackups(null);
    setSelected(null);
    setPreview(null);
    setRecoveryPassphrase('');
  }, [googleAccessToken]);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await work();
    } catch (err) {
      if (err instanceof CareRequestError && err.status === 424) await setGoogleAccessToken(null);
      setError(err instanceof Error ? err.message : 'Could not complete this request.');
    } finally {
      setBusy(false);
    }
  }

  function chooseAction(next: typeof action) {
    setAction(next);
    setCode('');
    setCodeSent(false);
    setConfirmation('');
    setError('');
    setNotice('');
    setImpact(null);
    if (next === 'delete') void run(async () => { setImpact((await recoveryApi.deletionImpact()).impact); });
  }

  async function loadBackups() {
    if (!googleAccessToken) return;
    const { backups: files } = await recoveryApi.listBackups(googleAccessToken);
    setBackups(files.filter(file => !file.legacy || vault?.kind !== 'family'));
  }

  const canWrite = !busy && !isGoogleLoading;
  const detailStyle = [styles.detail, { color: theme.textSecondary }];
  const sectionStyle = [styles.section, { borderColor: theme.border, backgroundColor: theme.card }];
  const headingStyle = [styles.heading, { color: theme.textPrimary }];

  function input(label: string, props: TextInputProps) {
    return <TextInput accessibilityLabel={label} placeholder={label} placeholderTextColor={theme.textSecondary}
      style={[styles.input, { color: theme.textPrimary, borderColor: theme.border }]} editable={canWrite}
      autoCapitalize="none" autoCorrect={false} {...props} />;
  }

  function button(label: string, onPress: () => void, enabled = canWrite, danger = false) {
    return <TouchableOpacity accessibilityRole="button" disabled={!enabled} onPress={onPress}
      style={[styles.button, { backgroundColor: danger ? theme.criticalRed : theme.primary, opacity: enabled ? 1 : 0.5 }]}>
      <Text style={styles.buttonText}>{label}</Text>
    </TouchableOpacity>;
  }

  function chooseBackup(backup: DriveBackup) {
    setSelected(backup);
    setPreview(null);
    setRecoveryPassphrase('');
    setError('');
    setNotice('');
  }

  async function createBackup() {
    if (!googleAccessToken) return;
    const { reportCount } = await recoveryApi.backup(googleAccessToken, newPassphrase);
    setNewPassphrase('');
    setRepeatedPassphrase('');
    setNotice('Encrypted backup saved with ' + reportCount + ' report(s).');
    setBackups(null);
    setSelected(null);
    setPreview(null);
    setRecoveryPassphrase('');
  }

  async function previewRestore() {
    if (!googleAccessToken || !selected) return;
    setPreview(await recoveryApi.preview(googleAccessToken, selected.id, recoveryPassphrase));
  }

  async function confirmRestore() {
    if (!googleAccessToken || !selected || !preview || preview.destination.id !== vaultId) return;
    setPreview(null);
    const result = await recoveryApi.restore(googleAccessToken, selected.id, recoveryPassphrase, preview.previewToken);
    setRecoveryPassphrase('');
    setSelected(null);
    await refreshReports();
    setNotice('Restored ' + result.restoredCount + ' report(s). Skipped ' + result.duplicates +
      ' duplicate(s) and ' + result.conflicts + ' conflict(s).');
  }

  async function finishAccountAction() {
    if (action === 'export') {
      const { ticket } = await recoveryApi.createExport(code);
      setCode('');
      setCodeSent(false);
      const bytes = await recoveryApi.downloadExport(ticket);
      await shareAccountExport(bytes, () => {
        const current = useMediVaultStore.getState().profile;
        return current.isLoggedIn && current.sessionToken === profile.sessionToken;
      });
      chooseAction(null);
    } else {
      await recoveryApi.deleteAccount(code, confirmation);
      await clearSession();
      await removeReminderAlertPreference(profile.id);
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => setScreen('dashboard')}>
        <Text style={{ color: theme.primary, fontWeight: '700' }}>← Back to vault</Text>
      </TouchableOpacity>
      <Text style={[styles.title, { color: theme.textPrimary }]}>Backup and account</Text>
      <View accessibilityLiveRegion="polite">
        {busy && <ActivityIndicator accessibilityLabel="Working" color={theme.primary} />}
        {!!notice && <Text style={detailStyle}>{notice}</Text>}
        {!!error && <Text accessibilityRole="alert" style={[styles.detail, { color: theme.criticalRed }]}>{error}</Text>}
      </View>

      <View style={sectionStyle}>
        <Text style={headingStyle}>Encrypted Drive backup</Text>
        <Text style={detailStyle}>{vaultName}</Text>
        {!isOwner ? <Text style={detailStyle}>The vault owner can back up and restore this vault.</Text> : <>
          <Text style={detailStyle}>
            Keep your recovery passphrase somewhere safe. On a new device, sign in to MediVault, connect the same Google Drive,
            and unlock the backup with that passphrase. A lost passphrase cannot be recovered.
          </Text>
          {button(googleAccessToken ? 'Reconnect Google Drive' : 'Connect Google Drive', () => { void signInWithGoogle(); },
            canWrite && isGoogleReady)}
          {googleAccessToken && <>
            {input('Recovery passphrase for new backup', { value: newPassphrase, onChangeText: setNewPassphrase, secureTextEntry: true })}
            {input('Repeat recovery passphrase', { value: repeatedPassphrase, onChangeText: setRepeatedPassphrase, secureTextEntry: true })}
            <Text style={detailStyle}>
              Use at least 12 characters. Saving a backup replaces this vault’s previous encrypted backup in the connected Drive.
            </Text>
            {button('Save encrypted backup', () => { void run(createBackup); },
              canWrite && newPassphrase.trim().length >= 12 && newPassphrase === repeatedPassphrase)}
            {button('Find backups to restore', () => { void run(loadBackups); })}
          </>}
          {backups?.length === 0 && <Text style={detailStyle}>No MediVault backups were found in this Drive.</Text>}
          {backups?.map(file => (
            <TouchableOpacity key={file.id} accessibilityRole="button" disabled={!canWrite}
              accessibilityState={{ selected: selected?.id === file.id }}
              onPress={() => chooseBackup(file)}
              style={[styles.input, { borderColor: selected?.id === file.id ? theme.primary : theme.border }]}>
              <Text style={{ color: theme.textPrimary, fontWeight: '700' }}>
                {file.legacy ? 'Legacy JSON backup' : file.name === 'medivault-archive-' + vaultId + '.json'
                  ? 'Encrypted backup for this vault' : file.name}
              </Text>
              <Text style={detailStyle}>{new Date(file.modifiedTime).toLocaleString()}</Text>
            </TouchableOpacity>
          ))}
          {selected && <>
            {selected.legacy ? <Text style={detailStyle}>Legacy backups contain report details and readings. Original files and OCR text were excluded when those backups were created.</Text>
              : input('Backup recovery passphrase', { value: recoveryPassphrase, secureTextEntry: true, onChangeText: value => {
                setRecoveryPassphrase(value);
                setPreview(null);
              } })}
            {button('Preview restore', () => { void run(previewRestore); },
              canWrite && (selected.legacy || recoveryPassphrase.trim().length >= 12))}
          </>}
          {preview && <View style={[styles.preview, { borderColor: theme.border }]}>
            <Text style={headingStyle}>Restore to {preview.destination.name}</Text>
            <Text style={detailStyle}>{preview.sourceName} · Archive version {preview.archiveVersion}</Text>
            <Text style={detailStyle}>
              {preview.total} reports · {preview.toRestore} to add · {preview.duplicates} already present · {preview.conflicts} conflicts
            </Text>
            <Text style={detailStyle}>Existing reports stay as they are. Conflicts are skipped.</Text>
            {preview.destination.kind === 'family' &&
              <Text style={detailStyle}>Anyone with report access in this family vault can view the restored reports.</Text>}
            {button('Restore ' + preview.toRestore + ' report(s)', () => { void run(confirmRestore); },
              canWrite && preview.toRestore > 0)}
          </View>}
        </>}
      </View>

      <View style={sectionStyle}>
        <Text style={headingStyle}>Account data</Text>
        <Text style={detailStyle}>
          Download a readable JSON copy of your profile, vaults you own, and accessible drafts you created.
          The file contains private health information. The encrypted Drive backup is the restore format.
        </Text>
        {button('Export account data', () => chooseAction('export'))}
        {button('Review account deletion', () => chooseAction('delete'))}
        {action === 'delete' && impact && <>
          <Text style={headingStyle}>What account deletion affects</Text>
          <Text style={detailStyle}>
            Your profile, personal vault, {impact.personal?.reports ?? 0} personal report(s), their files and OCR text,
            {impact.drafts} draft(s), {impact.reminders} reminder(s), and {impact.personal?.shares ?? 0} personal sharing invitation(s) or grant(s) will be removed.
            MediVault will sign you out on all devices, end your clinician access to {impact.clinicianAccess} shared vault(s),
            and revoke {impact.familyShares} clinician grant(s) or invitation(s) you created in family vaults.
          </Text>
          {impact.family.map(item => <Text key={item.id} style={detailStyle}>
            {item.name} · {item.role === 'owner' ? 'Transfer ownership before deleting' : 'Your access ends. Saved reports stay in the family vault.'}
          </Text>)}
          <Text style={detailStyle}>
            Shared vaults retain their audit history with your account references removed. Drive backups and copies you saved
            or shared remain where you stored them. Manage those copies separately.
          </Text>
        </>}
        {(action === 'export' || (action === 'delete' && impact?.canDelete)) && <>
          <Text style={detailStyle}>Verify this action with a six-digit code sent to {profile.email}.</Text>
          {button(codeSent ? 'Resend code' : 'Send email code', () => { void run(async () => {
            await recoveryApi.requestCode(action);
            setCode('');
            setCodeSent(true);
            setNotice('Check your email for the verification code. It expires in 10 minutes.');
          }); })}
          {codeSent && <>
            {input('Six-digit email code', { value: code, onChangeText: setCode, keyboardType: 'number-pad', maxLength: 6 })}
            {action === 'delete' && input('Type DELETE to confirm', {
              value: confirmation, onChangeText: setConfirmation, autoCapitalize: 'characters'
            })}
            {button(action === 'delete' ? 'Permanently delete my account' : 'Download readable export',
              () => { void run(finishAccountAction); },
              canWrite && /^\d{6}$/.test(code) && (action !== 'delete' || confirmation === 'DELETE'), action === 'delete')}
          </>}
        </>}
        {action && <TouchableOpacity accessibilityRole="button" disabled={!canWrite} onPress={() => chooseAction(null)}>
          <Text style={{ color: theme.primary, fontWeight: '700' }}>Cancel</Text>
        </TouchableOpacity>}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: 18, gap: 12, width: '100%', maxWidth: 720, alignSelf: 'center' },
  title: { fontSize: 26, fontWeight: '800' },
  heading: { fontSize: 17, fontWeight: '700' },
  detail: { fontSize: 14, lineHeight: 21 },
  section: { borderWidth: 1, borderRadius: 12, padding: 14, gap: 10 },
  preview: { borderWidth: 1, borderRadius: 8, padding: 12, gap: 8 },
  input: { padding: 10, minHeight: 44, borderWidth: 1, borderRadius: 8 },
  button: { minHeight: 44, justifyContent: 'center', alignItems: 'center', borderRadius: 8, padding: 10 },
  buttonText: { color: '#FFFFFF', fontWeight: '700', textAlign: 'center' }
});
