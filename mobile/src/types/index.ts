export type AppThemeMode = 'LIGHT' | 'DARK' | 'SYSTEM';

export type MeasurementStatus = 'OPTIMAL' | 'LOW' | 'ELEVATED' | 'CRITICAL_LOW' | 'CRITICAL_HIGH' | 'UNKNOWN';

export interface UserProfile {
  id: string;
  name: string;
  age: number;
  isMale: boolean;
  bloodGroup: string;
  heightCm: number;
  weightKg: number;
  medicalNotes: string;
  photoUri: string | null;
  emergencyContact: string;
  email: string;
  phone: string;
  themeMode: AppThemeMode;
  isLoggedIn: boolean;
  lastDriveSyncEpochMs: number;
  sessionToken?: string;
  sessionExpiresEpochMs?: number;
}

export interface BiomarkerMeasurement {
  id: string;
  reportId: string;
  biomarkerId: string;
  biomarkerName: string;
  category: string;
  value: number | null;
  unit: string;
  reportedValue?: string | null;
  reportedUnit?: string | null;
  normalizedUnit?: string | null;
  referenceRangeText?: string | null;
  referenceRangeSource?: 'lab' | 'catalog' | null;
  valueSource?: 'reviewed' | 'legacy';
  status: MeasurementStatus;
  statusLabel: string;
  referenceRangeMin: number | null;
  referenceRangeMax: number | null;
}

export interface ReportSourceInput {
  filename?: string;
  fileBase64?: string;
  text?: string;
}

export interface ReviewedMeasurementInput {
  biomarkerId: string;
  reportedValue: string;
  reportedUnit?: string;
  referenceRangeText?: string;
}

export interface ReviewDraftInput {
  title: string;
  labName: string;
  notes: string;
  dateCollectedEpochMs: number | null;
  dateNeedsReview: boolean;
  measurementRecords: ReviewedMeasurementInput[];
}

export interface ReviewDraftSummary {
  id: string;
  title: string;
  labName: string;
  dateCollectedEpochMs: number | null;
  sourceFilename?: string | null;
  updatedAt: string | number;
  expiresAt: string | number;
}

export interface ReviewDraft extends ReviewDraftSummary {
  report: ReviewDraftInput;
  source: ReportSourceInput;
  mimeType?: string | null;
}

export interface ReportDuplicate {
  id: string;
  title: string;
  exact: boolean;
}

export interface OriginalReportFile {
  filename: string;
  fileBase64: string;
  mimeType: string;
}

export interface LabReport {
  id: string;
  title: string;
  labName: string;
  dateCollectedEpochMs: number;
  notes?: string;
  measurements: BiomarkerMeasurement[];
  rawMeasurements: Record<string, number>;
  sourceFilename?: string | null;
  measurementRecords?: ReviewedMeasurementInput[];
}

export interface BiomarkerTrendPoint {
  reportId: string;
  reportTitle: string;
  dateEpochMs: number;
  value: number;
  unit: string;
  status: MeasurementStatus;
  statusLabel: string;
  minNormal: number | null;
  maxNormal: number | null;
  referenceRangeText?: string | null;
  referenceRangeSource?: 'lab' | 'catalog' | null;
  valueSource?: 'reviewed' | 'legacy';
}

export type TimeframeFilter = '6M' | '1Y' | '2Y' | 'ALL';

export interface ChatCitation {
  reportId: string;
  reportTitle: string;
  labName: string;
  dateCollectedEpochMs: number;
  similarityScore: number;
  excerpt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestampEpochMs: number;
  citations?: ChatCitation[];
  suggestedQuestions?: string[];
  model?: string;
  replyReceipt?: string;
}

export type ChatReplyReportReason = 'incorrect' | 'unsafe' | 'offensive' | 'other';

export interface ChatAskResponse {
  success: boolean;
  answer: string;
  citations: ChatCitation[];
  suggestedQuestions: string[];
  retrievedChunksCount: number;
  model: string;
  replyReceipt?: string;
  message?: string;
}

export interface ChatStatusResponse {
  success: boolean;
  isDbAvailable: boolean;
  vectorEngine: string;
  chunksIndexed: number;
  pendingReports?: number;
  embeddingProvider?: string;
  llmModels?: {
    primary?: string | null;
    secondary?: string | null;
  };
}


export type VaultRole = 'owner' | 'manager' | 'caregiver';
export type VaultPermission = 'read' | 'source' | 'upload' | 'edit' | 'delete' | 'export' | 'chat' | 'share' | 'manage' | 'audit';

export interface Vault {
  id: string;
  name: string;
  kind: 'personal' | 'family';
  role: VaultRole;
  permissions: VaultPermission[];
}

export interface VaultMember {
  id: string;
  name: string;
  email: string;
  role: VaultRole;
}

export interface VaultInvitation {
  id: string;
  vaultId: string;
  vaultName: string;
  email: string;
  role: VaultRole;
  outgoing: boolean;
  expiresAt: string;
}

export interface VaultAuditEvent {
  id: string;
  actorId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  action: string;
  targetId?: string | null;
  outcome: 'success' | 'denied';
  createdAt: string;
}

export interface ClinicianScope {
  scope: 'all' | 'reports' | 'dates';
  reportIds?: string[];
  dateFrom?: string | null;
  dateTo?: string | null;
  includeFuture: boolean;
  accessEndsAt?: string | null;
}

export interface ClinicianGrant extends ClinicianScope {
  vaultId: string;
  revision: number;
  id: string;
  clinicianEmail: string;
  allowChat: boolean;
  status: 'pending' | 'active' | 'expired' | 'declined' | 'revoked';
  patientName?: string;
  patientEmail?: string;
  expiresAt: string;
}

export interface ClinicianGrants {
  outgoing: ClinicianGrant[];
  incoming: ClinicianGrant[];
}

export type ReportPair = [string, string];
export type ReportLabel = Pick<LabReport, 'id' | 'title' | 'labName' | 'dateCollectedEpochMs'>;
export type PacketReport = ReportLabel & Pick<LabReport, 'notes' | 'measurements'>;
export type PacketProfile = Pick<UserProfile, 'name' | 'email' | 'age' | 'isMale' | 'bloodGroup' |
  'heightCm' | 'weightKg' | 'emergencyContact' | 'medicalNotes'>;

export type PacketSelection =
  | { kind: 'reports'; reportIds: string[] }
  | { kind: 'dates'; fromEpochMs: number | null; beforeEpochMs: number | null };

export interface AppointmentPacketRequest {
  selection: PacketSelection;
  comparisons: ReportPair[];
  includeProfile: boolean;
}

export interface AppointmentPacketSnapshot {
  vaultId: string;
  vaultName: string;
  kind: Vault['kind'];
  reports: PacketReport[];
  comparisons: ReportPair[];
  profile: PacketProfile | null;
}

export type ReminderKind = 'repeat_test' | 'upload_result' | 'prepare_appointment';
export type ReminderRecurrence = 'once' | 'daily' | 'weekly' | 'monthly';

export interface ReminderInput {
  kind: ReminderKind;
  localDate: string;
  localTime: string;
  timeZone: string;
  recurrence: ReminderRecurrence;
  reportId: string | null;
}

export interface FollowUpReminder extends ReminderInput {
  id: string;
  vaultId: string;
  reportTitle?: string | null;
  status: 'active' | 'completed' | 'cancelled';
  revision: number;
  dueAt: number | null;
  occurrenceIndex: number | null;
  updatedAt: string;
  lastCompletedAt: string | null;
}

export interface ReminderNotificationTarget {
  id: string;
  revision: number;
}

export interface ReminderOccurrence extends ReminderNotificationTarget {
  fireAt: number;
}

export interface ReminderDeviceSchedule {
  notifications: ReminderOccurrence[];
  active: ReminderNotificationTarget[];
  limited: boolean;
}
