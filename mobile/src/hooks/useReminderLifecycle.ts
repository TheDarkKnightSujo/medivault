import { useEffect, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { remindersApi } from '../services/api';
import { clearReminderNotifications, subscribeReminderTaps, syncReminderNotifications } from '../services/reminderNotifications';
import { useMediVaultStore } from '../store/useMediVaultStore';
import type { ReminderNotificationTarget } from '../types';

export function useReminderLifecycle(sessionLoaded: boolean) {
  const profile = useMediVaultStore(state => state.profile);
  const activeVaultId = useMediVaultStore(state => state.activeVaultId);
  const vaultMembership = useMediVaultStore(state => state.vaults.map(vault => vault.id + ':' + vault.role).sort().join('|'));
  const token = profile.isLoggedIn ? profile.sessionToken : undefined;
  const [notification, setNotification] = useState<ReminderNotificationTarget | null>(null);

  useEffect(() => subscribeReminderTaps(setNotification), []);

  useEffect(() => {
    if (!sessionLoaded) return;
    if (!token) {
      void clearReminderNotifications();
      return;
    }
    const refresh = () => { void syncReminderNotifications(profile.id, token); };
    refresh();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') refresh();
    });
    const poll = setInterval(() => { if (AppState.currentState === 'active') refresh(); }, 60_000);
    return () => { clearInterval(poll); listener.remove(); };
  }, [sessionLoaded, profile.id, token, activeVaultId, vaultMembership]);

  useEffect(() => {
    if (!sessionLoaded || !token || !notification) return;
    let active = true;
    const sameSession = () => active && useMediVaultStore.getState().profile.sessionToken === token;
    void (async () => {
      try {
        const target = await remindersApi.openNotification(token, notification);
        if (!sameSession()) return;
        const store = useMediVaultStore.getState();
        const destination = target.vaultId === store.profile.id ? null : target.vaultId;
        if (store.activeVaultId !== destination) {
          if (destination) await store.refreshVaults();
          if (!sameSession()) return;
          await store.switchVault(destination);
        }
        if (!sameSession()) return;
        if (useMediVaultStore.getState().activeVaultId !== destination) throw new Error('Vault unavailable');
        useMediVaultStore.getState().openReminders(undefined, target.id);
      } catch {
        if (sameSession()) Alert.alert('Reminder unavailable', 'This reminder may have changed, or access could not be verified.');
      } finally {
        if (sameSession()) setNotification(current => current === notification ? null : current);
      }
    })();
    return () => { active = false; };
  }, [sessionLoaded, token, notification]);
}
