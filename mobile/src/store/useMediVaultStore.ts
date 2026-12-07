import { disconnectGoogleIdentity } from '../hooks/useGoogleAuth';
import { create } from 'zustand';
import type { ReportPair, ReportSourceInput, ReviewedMeasurementInput, Vault } from '../types';
import {
  UserProfile,
  LabReport,
  AppThemeMode,
  BiomarkerTrendPoint,
  TimeframeFilter,
  ChatMessage
} from '../types';
import { apiService, CareRequestError, setRequestVault, vaultApi } from '../services/api';
import { getStoredItem, setStoredItem, removeStoredItem } from '../utils/tokenStorage';
import { clearReminderNotifications } from '../services/reminderNotifications';
import { cleanupAccountExportCache } from '../utils/shareAccountExport';
import { auth, firebaseSignOut } from '../config/firebase';
import { normalizeFrontendBiomarkerId } from '../constants/biomarkers';

export type ScreenName =
  | 'dashboard'
  | 'profile'
  | 'recovery'
  | 'add_report'
  | 'scan_review'
  | 'report_detail'
  | 'report_comparison'
  | 'reminders'
  | 'trends'
  | 'doctor_export'
  | 'care_access'
  | 'vault_access'
  | 'login'
  | 'chat'
  | 'notifications'
  | 'reports'
  | 'sharing'
  | 'more';

interface MediVaultState {
  profile: UserProfile;
  reports: LabReport[];
  vaults: Vault[];
  activeVaultId: string | null;
  refreshVaults: () => Promise<Vault[]>;
  switchVault: (id: string | null) => Promise<void>;
  currentScreen: ScreenName;
  selectedBiomarkerId: string;
  selectedReportId: string | null;
  comparisonStartId: string | null;
  appointmentPair: ReportPair | null;
  reminderReportId: string | null;
  focusedReminderId: string | null;
  editingReportId: string | null;
  googleAccessToken: string | null;
  isLoadingBackend: boolean;
  trendData: Record<string, BiomarkerTrendPoint[]>;
  isLoadingTrends: boolean;
  selectedTimeframe: TimeframeFilter;
  chatMessages: ChatMessage[];
  isAskingChat: boolean;

  fetchInitialData: () => Promise<void>;
  setScreen: (screen: ScreenName) => void;
  openIncomingCare: boolean;
  openClinicianInvitations: () => void;
  openReminders: (reportId?: string, focusId?: string) => void;
  openReportComparison: (startId?: string) => void;
  openAppointmentPacket: (pair?: ReportPair) => void;
  selectReport: (id: string | null) => void;
  setEditingReportId: (id: string | null) => void;
  setGoogleAccessToken: (token: string | null) => Promise<void>;
  updateProfile: (updated: Partial<UserProfile>) => Promise<void>;
  setThemeMode: (mode: AppThemeMode) => Promise<void>;
  addReport: (reportData: {
    title: string;
    labName: string;
    dateCollectedEpochMs: number;
    notes?: string;
    measurements: Record<string, number>;
    source?: ReportSourceInput;
    requestId?: string;
    measurementRecords?: ReviewedMeasurementInput[];
    allowDuplicate?: boolean;
    fallbackReport?: LabReport;
  }) => Promise<LabReport | null>;
  updateReport: (
    id: string,
    updated: {
      title?: string;
      labName?: string;
      dateCollectedEpochMs?: number;
      notes?: string;
      measurements?: Record<string, number>;
      measurementRecords?: ReviewedMeasurementInput[];
      source?: ReportSourceInput;
    }
  ) => Promise<LabReport | null>;
  deleteReport: (id: string) => Promise<boolean>;
  refreshReports: () => Promise<void>;
  selectBiomarkerForTrend: (id: string) => void;
  setTimeframe: (timeframe: TimeframeFilter) => void;
  fetchTrends: (biomarkerId: string, timeframe?: TimeframeFilter) => Promise<BiomarkerTrendPoint[]>;
  sendChatMessage: (query: string) => Promise<void>;
  clearChatHistory: () => void;
  syncChatEmbeddings: () => Promise<boolean>;
  sendEmailVerification: (email: string) => Promise<{ success: boolean; devPreviewCode?: string; deliveredVia?: string; message?: string }>;
  loginGoogle: (payload: { idToken: string; googleAccessToken?: string | null }) => Promise<{ success: boolean; message?: string }>;
  signupWithEmail: (payload: { email: string; password: string; code: string; name?: string }) => Promise<{ user: UserProfile | null; message?: string }>;
  loginWithEmail: (payload: { email: string; password: string }) => Promise<{ user: UserProfile | null; message?: string }>;
  passwordlessVerify: (email: string, code: string) => Promise<{ user: UserProfile | null; message?: string }>;
  logout: () => Promise<void>;
  clearSession: () => Promise<void>;
  saveReportToDrive: (reportId: string, overrideToken?: string | null) => Promise<{ success: boolean; requiresGoogleDriveAuth?: boolean; message?: string }>;
}

export const useMediVaultStore = create<MediVaultState>((set, get) => {
  let sessionTimeout: ReturnType<typeof setTimeout> | null = null;
  let vaultGeneration = 0;

  function resetVault(vaultId: string | null) {
    const generation = ++vaultGeneration;
    setRequestVault(vaultId);
    set({
      activeVaultId: vaultId, reports: [], trendData: {}, selectedBiomarkerId: '',
      selectedReportId: null, comparisonStartId: null, appointmentPair: null, reminderReportId: null, focusedReminderId: null,
      editingReportId: null, chatMessages: [],
      isLoadingTrends: false, isAskingChat: false, isLoadingBackend: false
    });
    return generation;
  }


  function scheduleAutoLogout(expiresAt?: number) {
    if (sessionTimeout) {
      clearTimeout(sessionTimeout);
      sessionTimeout = null;
    }
    if (!expiresAt) return;
    const delay = Math.max(0, expiresAt - Date.now());
    sessionTimeout = setTimeout(() => { void get().clearSession(); }, delay);
  }

  async function persistAuthSession(token?: string, expiresAt?: number, googleAccessToken?: string | null) {
    void clearReminderNotifications();
    resetVault(null);
    set({ vaults: [] });
    if (token) await setStoredItem('medivault_token', token);
    if (expiresAt) await setStoredItem('medivault_token_expires', String(expiresAt));
    if (googleAccessToken) {
      await setStoredItem('medivault_google_access_token', googleAccessToken);
    } else {
      await removeStoredItem('medivault_google_access_token');
    }
    set({ googleAccessToken: googleAccessToken || null });
  }

  const initialProfile: UserProfile = {
    id: '',
    name: '',
    age: 0,
    isMale: true,
    bloodGroup: '',
    heightCm: 0,
    weightKg: 0,
    medicalNotes: '',
    photoUri: null,
    emergencyContact: '',
    email: '',
    phone: '',
    themeMode: 'LIGHT',
    isLoggedIn: false,
    lastDriveSyncEpochMs: 0
  };

  return {
    profile: initialProfile,
    reports: [],
    vaults: [],
    activeVaultId: null,
    currentScreen: 'login',
    selectedBiomarkerId: '',
    selectedReportId: null,
    comparisonStartId: null,
    appointmentPair: null,
    reminderReportId: null,
    focusedReminderId: null,
    editingReportId: null,
    googleAccessToken: null,
    isLoadingBackend: false,
    trendData: {},
    isLoadingTrends: false,
    selectedTimeframe: 'ALL',
    chatMessages: [],
    isAskingChat: false,

    fetchInitialData: async () => {
      set({ isLoadingBackend: true });
      try {
        const storedToken = await getStoredItem('medivault_token');
        const storedExpiry = await getStoredItem('medivault_token_expires');
        const storedGoogleToken = await getStoredItem('medivault_google_access_token');
        const expiresAt = storedExpiry ? parseInt(storedExpiry, 10) : undefined;

        if (storedToken && expiresAt && expiresAt > Date.now()) {
          const [remoteProfile, remoteReports] = await Promise.all([
            apiService.getProfile(),
            apiService.getReports()
          ]);
          if (remoteProfile) {
            set({
              profile: {
                ...remoteProfile,
                isLoggedIn: true,
                sessionToken: storedToken,
                sessionExpiresEpochMs: expiresAt
              },
              reports: remoteReports || [],
              googleAccessToken: storedGoogleToken,
              currentScreen: 'dashboard'
            });
            scheduleAutoLogout(expiresAt);
          } else {
            await get().clearSession();
          }
        } else {
          if (storedToken || storedExpiry || storedGoogleToken) await get().clearSession();
          else set({ currentScreen: 'login' });
        }
      } catch (err) {
        console.warn('Error fetching initial backend data:', err);
        set({ currentScreen: 'login' });
      } finally {
        set({ isLoadingBackend: false });
      }
    },

    refreshVaults: async () => {
      const account = get().profile.id;
      const token = get().profile.sessionToken;
      const vaults = await vaultApi.list().catch(async error => {
        if (error instanceof CareRequestError && error.status === 401 && get().profile.sessionToken === token) {
          await get().clearSession();
          return [];
        }
        throw error;
      });
      if (get().profile.id !== account || get().profile.sessionToken !== token || !get().profile.isLoggedIn) return [];
      set({ vaults });
      const current = get().activeVaultId;
      if (current && !vaults.some(item => item.id === current)) await get().switchVault(null);
      return vaults;
    },

    switchVault: async (id) => {
      if (id && !get().vaults.some(item => item.id === id)) return;
      const generation = resetVault(id);
      set({ currentScreen: 'dashboard', isLoadingBackend: true });
      const reports = await apiService.getReports();
      if (generation === vaultGeneration) set({ reports: reports || [], isLoadingBackend: false });
    },

    openIncomingCare: false,
    openClinicianInvitations: () => set({ currentScreen: 'care_access', openIncomingCare: true }),
    setScreen: (screen) => set({ currentScreen: screen, openIncomingCare: false }),

    openReminders: (reportId, focusId) => set({
      reminderReportId: reportId ?? null, focusedReminderId: focusId ?? null, currentScreen: 'reminders'
    }),

    openReportComparison: (startId) => set({ comparisonStartId: startId ?? null, currentScreen: 'report_comparison' }),
    openAppointmentPacket: (pair) => set({ appointmentPair: pair ?? null, currentScreen: 'doctor_export' }),

    selectReport: (id) => set({ selectedReportId: id }),

    setEditingReportId: (id) => set({ editingReportId: id }),

    setGoogleAccessToken: async (token) => {
      set({ googleAccessToken: token });
      if (token) {
        await setStoredItem('medivault_google_access_token', token);
      } else {
        await removeStoredItem('medivault_google_access_token');
      }
    },

    updateProfile: async (updated) => {
      set((state) => ({ profile: { ...state.profile, ...updated } }));
      const remote = await apiService.updateProfile(updated);
      if (remote) {
        set((state) => ({
          profile: {
            ...remote,
            isLoggedIn: state.profile.isLoggedIn,
            sessionToken: state.profile.sessionToken,
            sessionExpiresEpochMs: state.profile.sessionExpiresEpochMs
          }
        }));
      }
    },

    setThemeMode: async (mode) => {
      set((state) => ({ profile: { ...state.profile, themeMode: mode } }));
      await apiService.updateProfile({ themeMode: mode });
    },

    addReport: async ({ title, labName, dateCollectedEpochMs, notes, measurements, source, requestId, measurementRecords, allowDuplicate, fallbackReport }) => {
      const generation = vaultGeneration;
      const created = await apiService.createReport({
        title,
        labName,
        dateCollectedEpochMs,
        notes,
        measurements,
        source,
        requestId,
        measurementRecords,
        allowDuplicate
      });

      if (generation !== vaultGeneration) return null;
      if (created) {
        set((state) => ({
          reports: [created, ...state.reports.filter(report => report.id !== created.id)],
          trendData: {}
        }));
        return created;
      }

      if (fallbackReport) {
        set((state) => ({
          reports: [fallbackReport, ...state.reports],
          trendData: {}
        }));
        return fallbackReport;
      }
      return null;
    },

    updateReport: async (id, updated) => {
      const generation = vaultGeneration;
      const remoteUpdated = await apiService.updateReport(id, updated);
      if (generation !== vaultGeneration) return null;
      if (remoteUpdated) {
        set((state) => ({
          reports: state.reports.map((r) => (r.id === id ? remoteUpdated : r)),
          trendData: {}
        }));
        return remoteUpdated;
      }
      return null;
    },

    deleteReport: async (id) => {
      const generation = vaultGeneration;
      const ok = await apiService.deleteReport(id);
      if (generation !== vaultGeneration) return false;
      if (ok) {
        set((state) => ({
          reports: state.reports.filter((r) => r.id !== id),
          selectedReportId: state.selectedReportId === id ? null : state.selectedReportId,
          trendData: {}
        }));
      }
      return ok;
    },

    refreshReports: async () => {
      const generation = vaultGeneration;
      const remoteReports = await apiService.getReports();
      if (remoteReports && generation === vaultGeneration) {
        set({ reports: remoteReports, trendData: {} });
      }
    },

    selectBiomarkerForTrend: (id: string) => {
      const canonical = normalizeFrontendBiomarkerId(id);
      set({ selectedBiomarkerId: canonical });
      get().fetchTrends(canonical, get().selectedTimeframe);
    },

    setTimeframe: (timeframe: TimeframeFilter) => {
      set({ selectedTimeframe: timeframe });
      const bioId = get().selectedBiomarkerId;
      if (bioId) {
        get().fetchTrends(bioId, timeframe);
      }
    },

    fetchTrends: async (biomarkerId: string, timeframe?: TimeframeFilter) => {
      const generation = vaultGeneration;
      const canonicalId = normalizeFrontendBiomarkerId(biomarkerId);
      const activeTf = timeframe || get().selectedTimeframe || 'ALL';
      set({ isLoadingTrends: true });
      try {
        const remotePoints = await apiService.getTrends(canonicalId, activeTf.toLowerCase());
        if (generation !== vaultGeneration) return [];
        if (remotePoints && Array.isArray(remotePoints)) {
          set((state) => ({
            trendData: { ...state.trendData, [canonicalId]: remotePoints },
            isLoadingTrends: false
          }));
          return remotePoints;
        }
      } catch (err) {
        console.warn('Backend fetchTrends failed, falling back to local computation:', err);
      }

      if (generation !== vaultGeneration) return [];
      const now = Date.now();
      let cutoffEpoch = 0;
      if (activeTf === '6M') cutoffEpoch = now - 180 * 24 * 60 * 60 * 1000;
      else if (activeTf === '1Y') cutoffEpoch = now - 365 * 24 * 60 * 60 * 1000;
      else if (activeTf === '2Y') cutoffEpoch = now - 2 * 365 * 24 * 60 * 60 * 1000;

      const sortedReports = [...get().reports].sort((a, b) => a.dateCollectedEpochMs - b.dateCollectedEpochMs);
      const computedPoints: BiomarkerTrendPoint[] = [];

      sortedReports.forEach((r) => {
        if (cutoffEpoch > 0 && r.dateCollectedEpochMs < cutoffEpoch) return;
        const meas = r.measurements?.find(
          (m) => normalizeFrontendBiomarkerId(m.biomarkerId) === canonicalId
        );
        const rawVal =
          r.rawMeasurements?.[canonicalId] ??
          (canonicalId === 'vitamin_b12' ? r.rawMeasurements?.['b12'] : undefined);
        const val = meas ? meas.value : rawVal;

        if (val !== undefined && val !== null) {
          computedPoints.push({
            reportId: r.id,
            reportTitle: r.title,
            dateEpochMs: r.dateCollectedEpochMs,
            value: Number(val),
            unit: meas?.unit || '',
            status: meas?.status || 'UNKNOWN',
            statusLabel: meas?.statusLabel || 'Original unit unconfirmed',
            valueSource: meas?.valueSource || 'legacy',
            referenceRangeSource: meas?.referenceRangeSource,
            referenceRangeText: meas?.referenceRangeText,
            minNormal: meas?.referenceRangeMin ?? null,
            maxNormal: meas?.referenceRangeMax ?? null
          });
        }
      });

      const hasReviewed = computedPoints.some(point => point.valueSource === 'reviewed');
      const comparable = computedPoints.filter(point => (point.valueSource === 'reviewed') === hasReviewed);
      set((state) => ({
        trendData: { ...state.trendData, [canonicalId]: comparable },
        isLoadingTrends: false
      }));
      return comparable;
    },

    sendEmailVerification: async (email) => apiService.sendEmailVerification(email),

    loginGoogle: async (payload) => {
      const res = await apiService.loginGoogle(payload.idToken);
      if (res && res.user) {
        const profileWithSession: UserProfile = {
          ...res.user,
          isLoggedIn: true,
          sessionToken: res.token,
          sessionExpiresEpochMs: res.expiresAt
        };
        await persistAuthSession(res.token, res.expiresAt, payload.googleAccessToken);
        scheduleAutoLogout(res.expiresAt);
        const reports = (await apiService.getReports()) || [];
        set({ profile: profileWithSession, reports, currentScreen: 'dashboard', trendData: {}, chatMessages: [] });
        return { success: true };
      }
      return { success: false, message: res?.message || 'Unable to sign in with Google.' };
    },

    signupWithEmail: async (payload) => {
      const res = await apiService.signupEmail(payload);
      if (res && res.user) {
        const profileWithSession: UserProfile = {
          ...res.user,
          isLoggedIn: true,
          sessionToken: res.token,
          sessionExpiresEpochMs: res.expiresAt
        };
        await persistAuthSession(res.token, res.expiresAt);
        scheduleAutoLogout(res.expiresAt);
        set({ profile: profileWithSession, reports: [], currentScreen: 'dashboard', trendData: {}, chatMessages: [] });
        return { user: profileWithSession };
      }
      return { user: null, message: res?.message || 'Sign-up failed. Please verify your details.' };
    },

    loginWithEmail: async (payload) => {
      const res = await apiService.loginEmail(payload);
      if (res && res.user) {
        const profileWithSession: UserProfile = {
          ...res.user,
          isLoggedIn: true,
          sessionToken: res.token,
          sessionExpiresEpochMs: res.expiresAt
        };
        await persistAuthSession(res.token, res.expiresAt);
        scheduleAutoLogout(res.expiresAt);
        const reports = (await apiService.getReports()) || [];
        set({ profile: profileWithSession, reports, currentScreen: 'dashboard', trendData: {}, chatMessages: [] });
        return { user: profileWithSession };
      }
      return { user: null, message: res?.message || 'Invalid email or password.' };
    },

    passwordlessVerify: async (email, code) => {
      const res = await apiService.passwordlessVerify(email, code);
      if (res && res.user) {
        const profileWithSession: UserProfile = {
          ...res.user,
          isLoggedIn: true,
          sessionToken: res.token,
          sessionExpiresEpochMs: res.expiresAt
        };
        await persistAuthSession(res.token, res.expiresAt);
        scheduleAutoLogout(res.expiresAt);
        const reports = (await apiService.getReports()) || [];
        set({ profile: profileWithSession, reports, currentScreen: 'dashboard', trendData: {}, chatMessages: [] });
        return { user: profileWithSession };
      }
      return { user: null, message: res?.message || 'Invalid or expired passwordless code.' };
    },

    logout: async () => {
      // Capture authentication before clearing local credentials.
      const revoke = apiService.logout(get().profile.sessionToken);
      await get().clearSession();
      await revoke;
    },

    clearSession: async () => {
      resetVault(null);
      if (sessionTimeout) {
        clearTimeout(sessionTimeout);
        sessionTimeout = null;
      }
      set({ profile: initialProfile, vaults: [], googleAccessToken: null, currentScreen: 'login' });
      cleanupAccountExportCache();
      await Promise.all([
        removeStoredItem('medivault_token'),
        removeStoredItem('medivault_token_expires'),
        removeStoredItem('medivault_google_access_token'),
        clearReminderNotifications(),
        firebaseSignOut(auth).catch(() => {}),
        disconnectGoogleIdentity().catch(() => {})
      ]);
    },

    saveReportToDrive: async (reportId, overrideToken) => {
      const token = overrideToken ?? get().googleAccessToken;
      return apiService.saveReportToDrive(reportId, token);
    },

    sendChatMessage: async (query: string) => {
      const generation = vaultGeneration;
      const cleanQ = query.trim();
      if (!cleanQ) return;

      const userMsg: ChatMessage = {
        id: `msg_user_${Date.now()}`,
        role: 'user',
        content: cleanQ,
        timestampEpochMs: Date.now()
      };

      const history = get().chatMessages.map((m) => ({ role: m.role, content: m.content }));
      set((state) => ({
        chatMessages: [...state.chatMessages, userMsg],
        isAskingChat: true
      }));

      try {
        const res = await apiService.askMedicalChat(cleanQ, history);
        if (generation !== vaultGeneration) return;
        if (res && res.answer) {
          const asstMsg: ChatMessage = {
            id: `msg_asst_${Date.now()}`,
            role: 'assistant',
            content: res.answer,
            timestampEpochMs: Date.now(),
            citations: res.citations || [],
            replyReceipt: res.replyReceipt,
            suggestedQuestions: res.suggestedQuestions || [],
            model: res.model
          };
          set((state) => ({
            chatMessages: [...state.chatMessages, asstMsg],
            isAskingChat: false
          }));
        } else {
          const errorMsg: ChatMessage = {
            id: `msg_err_${Date.now()}`,
            role: 'assistant',
            content: 'Unable to process your query right now. Please verify server connectivity or try again in a moment.',
            timestampEpochMs: Date.now()
          };
          set((state) => ({
            chatMessages: [...state.chatMessages, errorMsg],
            isAskingChat: false
          }));
        }
      } catch (err: any) {
        if (generation !== vaultGeneration) return;
        const errorMsg: ChatMessage = {
          id: `msg_err_${Date.now()}`,
          role: 'assistant',
          content: `Failed to reach MediVault AI: ${err?.message || 'Network error'}.`,
          timestampEpochMs: Date.now()
        };
        set((state) => ({
          chatMessages: [...state.chatMessages, errorMsg],
          isAskingChat: false
        }));
      }
    },

    clearChatHistory: () => set({ chatMessages: [] }),

    syncChatEmbeddings: async () => {
      const result = await apiService.syncVectorEmbeddings();
      return Boolean(result?.success);
    }
  };
});


export function useCurrentVault() {
  return useMediVaultStore(state =>
    state.vaults.find(vault => vault.id === (state.activeVaultId ?? state.profile.id)));
}
