export type AppThemeMode = 'LIGHT' | 'DARK' | 'SYSTEM';

export type MeasurementStatus = 'OPTIMAL' | 'LOW' | 'ELEVATED' | 'CRITICAL_LOW' | 'CRITICAL_HIGH';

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
}

export interface BiomarkerMeasurement {
  id: string;
  reportId: string;
  biomarkerId: string;
  biomarkerName: string;
  category: string;
  value: number;
  unit: string;
  status: MeasurementStatus;
  statusLabel: string;
  referenceRangeMin: number | null;
  referenceRangeMax: number | null;
}

export interface LabReport {
  id: string;
  title: string;
  labName: string;
  dateCollectedEpochMs: number;
  notes?: string;
  measurements: BiomarkerMeasurement[];
  rawMeasurements: Record<string, number>;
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
}
