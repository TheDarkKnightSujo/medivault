import { UserProfile, LabReport, BiomarkerTrendPoint, ChatAskResponse, ChatStatusResponse, ReportSourceInput, OriginalReportFile } from '../types';
import { Platform } from 'react-native';
import { getStoredItem } from '../utils/tokenStorage';
import type { FollowUpReminder, ReminderInput, ReminderDeviceSchedule, ReminderNotificationTarget } from '../types';
import type { AppointmentPacketRequest, AppointmentPacketSnapshot, PacketReport, ReportPair } from '../types';
import type { ChatReplyReportReason, Vault, VaultMember, VaultInvitation, VaultRole, VaultAuditEvent, ClinicianScope, ClinicianGrant, ClinicianGrants, ReportDuplicate, ReviewedMeasurementInput, ReviewDraft, ReviewDraftInput, ReviewDraftSummary } from '../types';

const CONFIGURED_API_URL = process.env.EXPO_PUBLIC_API_BASE_URL;
const PRIMARY_API_URL = CONFIGURED_API_URL || 'http://localhost:5000/api';

const CANDIDATE_BASE_URLS = Platform.OS === 'android'
  ? [PRIMARY_API_URL, 'http://10.0.2.2:5000/api', 'http://localhost:5000/api']
  : [PRIMARY_API_URL, 'http://localhost:5000/api'];

let cachedWorkingBaseUrl = PRIMARY_API_URL;
let requestVaultId: string | null = null;
let requestGeneration = 0;

export function setRequestVault(vaultId: string | null) {
  requestVaultId = vaultId;
  requestGeneration++;
}

async function safeFetch(
  endpointPath: string,
  options: RequestInit = {},
  timeoutMs = 8000
): Promise<Response> {
  const cleanPath = endpointPath.startsWith('/') ? endpointPath : '/' + endpointPath;
  const isReportRoute = cleanPath === '/reports' || cleanPath.startsWith('/reports/');
  const isAuthRoute = cleanPath.startsWith('/auth/');
  const isCareRoute = /^\/(account|care|notifications|report-drafts|reminders|vaults|chat|trends|drive)(?:\/|$)/.test(cleanPath);
  const candidateList = (isAuthRoute || isReportRoute || isCareRoute) && CONFIGURED_API_URL ? [CONFIGURED_API_URL] : [
    cachedWorkingBaseUrl,
    ...CANDIDATE_BASE_URLS.filter((u, i, self) => self.indexOf(u) === i && u !== cachedWorkingBaseUrl)
  ];
  let lastError: any = null;

  for (const baseUrl of candidateList) {
    try {
      const url = `${baseUrl}${cleanPath}`;

      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      const res = await fetch(url, {
        ...options,
        signal: controller.signal
      });
      clearTimeout(timeoutId);

      if (isAuthRoute || isCareRoute || (isReportRoute && options.method && options.method !== 'GET') || res.ok || (res.status >= 200 && res.status < 500)) {
        cachedWorkingBaseUrl = baseUrl;
        return res;
      }
    } catch (err: any) {
      lastError = err;
    }
  }

  throw lastError || new Error('No route to host across configured API base URLs');
}

async function getAuthHeaders(): Promise<Record<string, string>> {
  const vaultId = requestVaultId;
  const generation = requestGeneration;
  const token = await getStoredItem('medivault_token');
  if (generation !== requestGeneration) throw new Error('The active account or vault changed.');
  if (!token) return {};
  return vaultId ? { Authorization: 'Bearer ' + token, 'X-Vault-Id': vaultId } : { Authorization: 'Bearer ' + token };
}

export class CareRequestError extends Error {
  constructor(message: string, public status: number) {
    super(message);
  }
}

async function requestCare<T>(path = '', options: { method?: string; body?: object; timeout?: number } = {}): Promise<T> {
  const response = await safeFetch('/care' + path, {
    method: options.method,
    headers: { 'Content-Type': 'application/json', ...await getAuthHeaders() },
    body: options.body ? JSON.stringify(options.body) : undefined
  }, options.timeout);
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new CareRequestError(data?.message || 'Could not connect to clinician sharing.', response.status);
  }
  return data as T;
}

export const careApi = {
  list: () => requestCare<ClinicianGrants>(),
  invite: (email: string, allowChat: boolean, scope: ClinicianScope) =>
    requestCare<ClinicianGrant>('/outgoing', { method: 'POST', body: { email, allowChat, ...scope } }),
  setPermissions: (id: string, allowChat: boolean, scope: ClinicianScope) =>
    requestCare<ClinicianGrant>('/outgoing/' + id + '/permissions', { method: 'PUT', body: { allowChat, ...scope } }),
  revoke: (id: string) =>
    requestCare<{ success: boolean }>('/outgoing/' + id, { method: 'DELETE' }),
  respond: (id: string, accept: boolean) =>
    requestCare<ClinicianGrant>('/incoming/' + id, { method: 'PUT', body: { accept } }),
  getGrant: (id: string) =>
    requestCare<ClinicianGrant>('/incoming/' + id),
  getReports: (id: string) =>
    requestCare<{ reports: LabReport[] }>('/incoming/' + id + '/reports'),
  ask: (id: string, query: string) =>
    requestCare<ChatAskResponse>('/incoming/' + id + '/chat', { method: 'POST', body: { query }, timeout: 45000 })
};

async function requestVault<T>(path = '', method = 'GET', body?: object): Promise<T> {
  const response = await safeFetch('/vaults' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...await getAuthHeaders() },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new CareRequestError(data?.message || 'Could not access this vault.', response.status);
  return data as T;
}

export const vaultApi = {
  list: async () => (await requestVault<{ vaults: Vault[] }>()).vaults,
  create: async (name: string) => (await requestVault<{ vault: Vault }>('', 'POST', { name })).vault,
  invitations: async () => (await requestVault<{ invitations: VaultInvitation[] }>('/invitations')).invitations,
  respond: (id: string, accept: boolean) => requestVault('/invitations/' + id, 'PUT', { accept }),
  members: async (vaultId: string) => (await requestVault<{ members: VaultMember[] }>('/' + vaultId + '/members')).members,
  invite: (vaultId: string, email: string, role: VaultRole) => requestVault('/' + vaultId + '/invitations', 'POST', { email, role }),
  revokeMember: (vaultId: string, userId: string) => requestVault('/' + vaultId + '/members/' + userId, 'DELETE'),
  revokeInvite: (vaultId: string, id: string) => requestVault('/' + vaultId + '/invitations/' + id, 'DELETE'),
  deleteVault: (vaultId: string, confirmationName: string) => requestVault('/' + vaultId, 'DELETE', { confirmationName }),
  history: (vaultId: string, before?: string) =>
    requestVault<{ events: VaultAuditEvent[]; next: string | null }>('/' + vaultId + '/history' + (before ? '?before=' + encodeURIComponent(before) : ''))
};

async function requestReportSelection<T>(path: string, body: object): Promise<T> {
  const generation = requestGeneration;
  const response = await safeFetch('/reports/' + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...await getAuthHeaders() },
    body: JSON.stringify(body)
  }, 30000);
  const data = await response.json().catch(() => null);
  if (generation !== requestGeneration) throw new Error('The active account or vault changed.');
  if (!response.ok || !data) throw new Error(data?.message || 'Could not load the selected reports.');
  return data as T;
}

export const reportSelectionApi = {
  compare: async (reportIds: ReportPair) =>
    (await requestReportSelection<{ reports: [PacketReport, PacketReport] }>('compare', { reportIds })).reports,
  appointmentPacket: (options: AppointmentPacketRequest) =>
    requestReportSelection<AppointmentPacketSnapshot>('appointment-packet', options)
};

export class ReportDuplicateError extends Error {
  constructor(public matches: ReportDuplicate[]) {
    super('A similar report is already in your vault.');
  }
}

async function requestDraft(path = '', method = 'GET', body?: object) {
  const res = await safeFetch('/report-drafts' + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...await getAuthHeaders() },
    body: body ? JSON.stringify(body) : undefined
  }, 30000);
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.success) throw new Error(data.message || 'Could not access the scan review inbox.');
  return data;
}

export const reviewDraftApi = {
  list: async (): Promise<ReviewDraftSummary[]> => (await requestDraft()).drafts,
  load: async (id: string): Promise<ReviewDraft> => (await requestDraft('/' + id)).draft,
  save: async (id: string, report: ReviewDraftInput, source?: ReportSourceInput): Promise<void> => {
    await requestDraft('/' + id, 'PUT', { report, source });
  },
  remove: async (id: string): Promise<void> => { await requestDraft('/' + id, 'DELETE'); }
};

export const apiService = {
  async getProfile(): Promise<UserProfile | null> {
    try {
      const headers = { ...(await getAuthHeaders()) };
      const res = await safeFetch('/profile', { headers });
      if (!res.ok) return null;
      const data = await res.json();
      return data.success ? data.profile : null;
    } catch (err) {
      console.warn('API Service [getProfile] fetch failed:', err);
      return null;
    }
  },

  async updateProfile(updates: Partial<UserProfile>): Promise<UserProfile | null> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) };
      const res = await safeFetch('/profile', {
        method: 'PUT',
        headers,
        body: JSON.stringify(updates)
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.success ? data.profile : null;
    } catch (err) {
      console.warn('API Service [updateProfile] fetch failed:', err);
      return null;
    }
  },

  async getReports(): Promise<LabReport[] | null> {
    try {
      const headers = { ...(await getAuthHeaders()) };
      const res = await safeFetch('/reports', { headers });
      if (!res.ok) return null;
      const data = await res.json();
      return data.success ? data.reports : null;
    } catch (err) {
      console.warn('API Service [getReports] fetch failed:', err);
      return null;
    }
  },

  async createReport(reportData: {
    title: string;
    labName: string;
    dateCollectedEpochMs: number;
    notes?: string;
    measurements?: Record<string, number>;
    source?: ReportSourceInput;
    requestId?: string;
    measurementRecords?: ReviewedMeasurementInput[];
    allowDuplicate?: boolean;
  }): Promise<LabReport | null> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) };
      const res = await safeFetch('/reports', {
        method: 'POST',
        headers,
        body: JSON.stringify(reportData)
      }, 30000);
      if (res.status === 409) {
        const conflict = await res.json();
        if (Array.isArray(conflict.duplicates)) throw new ReportDuplicateError(conflict.duplicates);
        return null;
      }
      if (!res.ok) return null;
      const data = await res.json();
      return data.success ? data.report : null;
    } catch (err) {
      if (err instanceof ReportDuplicateError) throw err;
      console.warn('API Service [createReport] fetch failed:', err);
      return null;
    }
  },

  async updateReport(
    id: string,
    reportData: {
      title?: string;
      labName?: string;
      dateCollectedEpochMs?: number;
      notes?: string;
      measurements?: Record<string, number>;
      measurementRecords?: ReviewedMeasurementInput[];
      source?: ReportSourceInput;
    }
  ): Promise<LabReport | null> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) };
      const res = await safeFetch(`/reports/${id}`, {
        method: 'PUT',
        headers,
        body: JSON.stringify(reportData)
      }, 30000);
      if (!res.ok) return null;
      const data = await res.json();
      return data.success ? data.report : null;
    } catch (err) {
      console.warn('API Service [updateReport] fetch failed:', err);
      return null;
    }
  },

  async getReport(id: string): Promise<LabReport | null> {
    const response = await safeFetch('/reports/' + encodeURIComponent(id), { headers: await getAuthHeaders() });
    const data = await response.json().catch(() => ({}));
    return response.ok && data.success ? data.report : null;
  },

  async getReportOriginal(id: string): Promise<OriginalReportFile | null> {
    const headers = await getAuthHeaders();
    const res = await safeFetch('/reports/' + encodeURIComponent(id) + '/source', { headers }, 30000);
    if (!res.ok) return null;
    const data = await res.json();
    return data.success ? data : null;
  },

  async deleteReport(id: string): Promise<boolean> {
    try {
      const headers = { ...(await getAuthHeaders()) };
      const res = await safeFetch(`/reports/${id}`, {
        method: 'DELETE',
        headers
      });
      if (!res.ok) return false;
      const data = await res.json();
      return Boolean(data.success);
    } catch (err) {
      console.warn('API Service [deleteReport] fetch failed:', err);
      return false;
    }
  },

  async getTrends(biomarkerId: string, timeframe?: string): Promise<BiomarkerTrendPoint[] | null> {
    try {
      const headers = { ...(await getAuthHeaders()) };
      const query = timeframe ? `?timeframe=${encodeURIComponent(timeframe)}` : '';
      const res = await safeFetch(`/trends/${biomarkerId}${query}`, { headers });
      if (!res.ok) return null;
      const data = await res.json();
      return data.success ? data.trendPoints : null;
    } catch (err) {
      console.warn('API Service [getTrends] fetch failed:', err);
      return null;
    }
  },

  async saveReportToDrive(
    reportId: string,
    googleAccessToken?: string | null
  ): Promise<{ success: boolean; requiresGoogleDriveAuth?: boolean; message?: string }> {
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(await getAuthHeaders())
      };
      if (googleAccessToken) {
        headers['X-Google-Access-Token'] = googleAccessToken;
      }
      const res = await safeFetch(
        `/reports/${reportId}/save-to-drive`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({})
        },
        20000
      );
      const data = await res.json().catch(() => ({}));
      return {
        success: Boolean(res.ok && data.success),
        requiresGoogleDriveAuth: Boolean(data.requiresGoogleDriveAuth),
        message: data.message
      };
    } catch (err: any) {
      console.warn('API Service [saveReportToDrive] fetch failed:', err);
      return { success: false, message: err.message };
    }
  },

  async loginGoogle(idToken: string): Promise<{ user: UserProfile | null; token?: string; expiresAt?: number; message?: string } | null> {
    try {
      const res = await safeFetch('/auth/google-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return { user: null, message: data.message };
      return { user: data.user || null, token: data.token, expiresAt: data.expiresAt };
    } catch (err: any) {
      console.warn('API Service [loginGoogle] fetch failed:', err);
      return null;
    }
  },

  async signupEmail(payload: {
    email: string;
    password: string;
    code: string;
    name?: string;
  }): Promise<{ user: UserProfile | null; token?: string; expiresAt?: number; message?: string } | null> {
    try {
      const res = await safeFetch('/auth/email-signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return { user: null, message: data.message };
      return { user: data.user || null, token: data.token, expiresAt: data.expiresAt };
    } catch (err) {
      console.warn('API Service [signupEmail] fetch failed:', err);
      return null;
    }
  },

  async loginEmail(payload: {
    email: string;
    password: string;
  }): Promise<{ user: UserProfile | null; token?: string; expiresAt?: number; message?: string } | null> {
    try {
      const res = await safeFetch('/auth/email-login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return { user: null, message: data.message };
      return { user: data.user || null, token: data.token, expiresAt: data.expiresAt };
    } catch (err) {
      console.warn('API Service [loginEmail] fetch failed:', err);
      return null;
    }
  },

  async passwordlessVerify(
    email: string,
    code: string
  ): Promise<{ user: UserProfile | null; token?: string; expiresAt?: number; message?: string } | null> {
    try {
      const res = await safeFetch('/auth/passwordless-verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, code })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) return { user: null, message: data.message };
      return { user: data.user || null, token: data.token, expiresAt: data.expiresAt };
    } catch (err) {
      console.warn('API Service [passwordlessVerify] fetch failed:', err);
      return null;
    }
  },

  async sendEmailVerification(
    email: string
  ): Promise<{ success: boolean; devPreviewCode?: string; deliveredVia?: string; message?: string }> {
    try {
      const res = await safeFetch('/auth/send-email-verification', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email })
      });
      const data = await res.json();
      return {
        success: Boolean(data.success),
        devPreviewCode: data.devPreviewCode,
        deliveredVia: data.deliveredVia,
        message: data.message
      };
    } catch (err: any) {
      console.warn('API Service [sendEmailVerification] fetch failed:', err);
      return { success: false, message: err.message };
    }
  },

  async scanReportOCR(payload: { reportText?: string; sampleId?: string }): Promise<any | null> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) };
      const res = await safeFetch(
        '/reports/ocr-scan',
        {
          method: 'POST',
          headers,
          body: JSON.stringify(payload)
        },
        30000
      );
      if (!res.ok) return null;
      const data = await res.json();
      return data.success ? data.data : null;
    } catch (err) {
      console.warn('API Service [scanReportOCR] fetch failed:', err);
      return null;
    }
  },

  async scanReportFile(reportImageBase64: string, filename?: string, autoSave?: boolean): Promise<any | null> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) };
      const res = await safeFetch(
        '/reports/ocr-upload',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ reportImageBase64, filename, autoSave })
        },
        60000
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        return { error: true, sourceAccepted: data.sourceAccepted, sourceFilename: data.sourceFilename, duplicates: data.duplicates, message: data.message || 'Unable to process file on server.' };
      }
      return data.data;
    } catch (err: any) {
      console.warn('API Service [scanReportFile] fetch failed:', err);
      return { error: true, message: err.message };
    }
  },

  async logout(token?: string): Promise<boolean> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : await getAuthHeaders()) };
      const res = await safeFetch('/auth/logout', { method: 'POST', headers });
      if (!res.ok) return false;
      const data = await res.json();
      return Boolean(data.success);
    } catch (err) {
      console.warn('API Service [logout] failed:', err);
      return false;
    }
  },

  async askMedicalChat(
    query: string,
    history?: Array<{ role: 'user' | 'assistant'; content: string }>
  ): Promise<ChatAskResponse | null> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) };
      const res = await safeFetch(
        '/chat/ask',
        {
          method: 'POST',
          headers,
          body: JSON.stringify({ query, history })
        },
        45000
      );
      if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        return {
          success: false,
          answer: errorData.message || 'Unable to connect to clinical intelligence engine.',
          citations: [],
          suggestedQuestions: [],
          retrievedChunksCount: 0,
          model: 'Error'
        };
      }
      return await res.json();
    } catch (err: any) {
      console.warn('API Service [askMedicalChat] failed:', err);
      return null;
    }
  },

  async syncVectorEmbeddings(): Promise<{ success: boolean; stats?: any; message?: string } | null> {
    try {
      const headers = { 'Content-Type': 'application/json', ...(await getAuthHeaders()) };
      const res = await safeFetch(
        '/chat/sync-embeddings',
        {
          method: 'POST',
          headers
        },
        60000
      );
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.warn('API Service [syncVectorEmbeddings] failed:', err);
      return null;
    }
  },

  async getChatStatus(): Promise<ChatStatusResponse | null> {
    try {
      const headers = { ...(await getAuthHeaders()) };
      const res = await safeFetch('/chat/status', { headers });
      if (!res.ok) return null;
      return await res.json();
    } catch (err) {
      console.warn('API Service [getChatStatus] failed:', err);
      return null;
    }
  }
};

export interface DriveBackup {
  id: string;
  name: string;
  modifiedTime: string;
  legacy: boolean;
  requiresPassphrase: boolean;
}

export interface RestorePreview {
  archiveVersion: number | string;
  sourceName: string;
  destination: { id: string; name: string; kind: 'personal' | 'family' };
  total: number;
  toRestore: number;
  duplicates: number;
  conflicts: number;
  previewToken: string;
}

export interface DeletionImpact {
  personal?: { name: string; reports: number; shares: number };
  family: { id: string; name: string; role: VaultRole }[];
  drafts: number;
  reminders: number;
  clinicianAccess: number;
  familyShares: number;
  canDelete: boolean;
}

async function requestRecovery(path: string, body?: object, token?: string): Promise<Response> {
  const anonymous = path.startsWith('/auth/');
  const generation = requestGeneration;
  const response = await safeFetch(path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(anonymous ? {} : await getAuthHeaders()),
      ...(token ? { 'X-Google-Access-Token': token } : {})
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: 'no-store'
  }, 180000);
  if (!anonymous && generation !== requestGeneration) throw new Error('The active account or vault changed.');
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    throw new CareRequestError(data?.message || 'Could not complete this request.', response.status);
  }
  return response;
}

async function recoveryJson<T>(path: string, body?: object, driveToken?: string): Promise<T> {
  return (await requestRecovery(path, body, driveToken)).json();
}

export interface NotificationInbox {
  items: { id: string; kind: string; title: string; body: string; createdAt: string; unread: boolean }[];
  clinicianInvitations: number;
  familyInvitations: number;
}

export const notificationApi = {
  list: () => recoveryJson<NotificationInbox>('/notifications'),
  markRead: (id: string) => recoveryJson('/notifications/read', { id })
};

const archiveRoute = '/drive/archive';

export const chatReplyReportApi = {
  submit: (receipt: string, reply: string, reason: ChatReplyReportReason) =>
    recoveryJson<{ success: boolean }>('/chat/reports', { receipt, reply, reason })
};

export const recoveryApi = {
  requestReset: (email: string) => recoveryJson<{ message: string }>('/auth/password-reset/request', { email }),
  resetPassword: (email: string, code: string, password: string) =>
    recoveryJson<{ message: string }>('/auth/password-reset/confirm', { email, code, password }),
  listBackups: (token: string) => recoveryJson<{ backups: DriveBackup[] }>(archiveRoute, undefined, token),
  backup: (token: string) =>
    recoveryJson<{ reportCount: number }>(archiveRoute, {}, token),
  preview: (token: string, fileId: string, passphrase: string) =>
    recoveryJson<RestorePreview>(archiveRoute + '/preview', { fileId, passphrase }, token),
  restore: (token: string, fileId: string, passphrase: string, previewToken: string) =>
    recoveryJson<{ restoredCount: number; duplicates: number; conflicts: number }>(
      archiveRoute + '/restore', { fileId, passphrase, previewToken }, token),
  requestCode: (purpose: 'export' | 'delete') =>
    recoveryJson<{ deliveredVia?: 'smtp' | 'console' }>('/account/reauth/request', { purpose }),
  createExport: (code: string) => recoveryJson<{ ticket: string }>('/account/export', { code }),
  downloadExport: async (ticket: string) => (await requestRecovery('/account/export/download', { ticket })).arrayBuffer(),
  deletionImpact: () => recoveryJson<{ impact: DeletionImpact }>('/account/deletion-impact'),
  deleteAccount: (code: string, confirmation: string) =>
    recoveryJson('/account/delete', { code, confirmation })
};

async function requestReminder<T>(route: string, method = 'GET', body?: object, token?: string): Promise<T> {
  const generation = requestGeneration;
  const response = await safeFetch('/reminders' + route, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : await getAuthHeaders())
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await response.json().catch(() => null);
  if (!token && requestGeneration !== generation) throw new Error('The active account or vault changed.');
  if (!response.ok || !data) throw new CareRequestError(data?.message || 'Could not access these reminders.', response.status);
  return data as T;
}

export const remindersApi = {
  list: async () => (await requestReminder<{ reminders: FollowUpReminder[] }>('')).reminders,
  create: (id: string, input: ReminderInput) => requestReminder<{ reminder: FollowUpReminder }>('', 'POST', { ...input, id }),
  edit: (reminder: FollowUpReminder, input: ReminderInput) =>
    requestReminder<{ reminder: FollowUpReminder }>('/' + reminder.id, 'PUT', { ...input, revision: reminder.revision, action: 'edit' }),
  change: (reminder: FollowUpReminder, action: 'complete' | 'cancel') =>
    requestReminder<{ reminder: FollowUpReminder }>('/' + reminder.id, 'PUT',
      { action, revision: reminder.revision, occurrenceIndex: reminder.occurrenceIndex }),
  deviceSchedule: (token: string) => requestReminder<ReminderDeviceSchedule>('/device-schedule', 'GET', undefined, token),
  openNotification: (token: string, target: ReminderNotificationTarget) =>
    requestReminder<{ id: string; vaultId: string }>('/notification', 'POST', target, token)
};
