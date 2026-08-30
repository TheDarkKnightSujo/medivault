import { create } from 'zustand';
import { UserProfile, LabReport, AppThemeMode } from '../types';

interface MediVaultState {
  profile: UserProfile;
  reports: LabReport[];
  currentScreen: 'dashboard' | 'profile' | 'add_report' | 'trends' | 'doctor_export' | 'login';
  selectedBiomarkerId: string;
  selectedReportId: string | null;
  
  // Actions
  setScreen: (screen: 'dashboard' | 'profile' | 'add_report' | 'trends' | 'doctor_export' | 'login') => void;
  updateProfile: (updated: Partial<UserProfile>) => void;
  setThemeMode: (mode: AppThemeMode) => void;
  addReport: (report: LabReport) => void;
  updateReport: (id: string, updated: Partial<LabReport>) => void;
  deleteReport: (id: string) => void;
  selectBiomarkerForTrend: (id: string) => void;
  loginPhone: (phone: string) => void;
  loginGoogle: (email: string) => void;
  logout: () => void;
  syncGoogleDrive: () => void;
}

export const useMediVaultStore = create<MediVaultState>((set) => ({
  profile: {
    id: "primary_user",
    name: "Prashanth N",
    age: 32,
    isMale: true,
    bloodGroup: "O+",
    heightCm: 175.0,
    weightKg: 72.0,
    medicalNotes: "No known chronic conditions. Routine health tracking.",
    photoUri: null,
    emergencyContact: "9833283993",
    email: "prashanth.health@gmail.com",
    phone: "+91 98765 43210",
    themeMode: "LIGHT",
    isLoggedIn: true,
    lastDriveSyncEpochMs: 0
  },
  
  reports: [
    {
      id: "rep_sample_001",
      title: "Comprehensive Blood Profile",
      labName: "Apollo Diagnostics",
      dateCollectedEpochMs: Date.now() - 7 * 24 * 60 * 60 * 1000,
      notes: "Quarterly blood checkup.",
      measurements: [
        { id: "m1", reportId: "rep_sample_001", biomarkerId: "chol_total", biomarkerName: "Total Cholesterol", category: "Lipid Profile", value: 210.0, unit: "mg/dL", status: "ELEVATED", statusLabel: "Elevated", referenceRangeMin: 125.0, referenceRangeMax: 200.0 },
        { id: "m2", reportId: "rep_sample_001", biomarkerId: "hdl", biomarkerName: "HDL (Good Cholesterol)", category: "Lipid Profile", value: 52.0, unit: "mg/dL", status: "OPTIMAL", statusLabel: "Optimal", referenceRangeMin: 40.0, referenceRangeMax: 60.0 },
        { id: "m3", reportId: "rep_sample_001", biomarkerId: "vitamin_d", biomarkerName: "Vitamin D (25-OH)", category: "Vitamins & Minerals", value: 22.4, unit: "ng/mL", status: "LOW", statusLabel: "Low", referenceRangeMin: 30.0, referenceRangeMax: 100.0 }
      ],
      rawMeasurements: {
        "chol_total": 210.0,
        "hdl": 52.0,
        "vitamin_d": 22.4
      }
    }
  ],

  currentScreen: 'dashboard',
  selectedBiomarkerId: 'chol_total',
  selectedReportId: null,

  setScreen: (screen) => set({ currentScreen: screen }),
  
  updateProfile: (updated) => set((state) => ({
    profile: { ...state.profile, ...updated }
  })),

  setThemeMode: (mode) => set((state) => ({
    profile: { ...state.profile, themeMode: mode }
  })),

  addReport: (newReport) => set((state) => ({
    reports: [newReport, ...state.reports]
  })),

  updateReport: (id, updated) => set((state) => ({
    reports: state.reports.map((r) => r.id === id ? { ...r, ...updated } : r)
  })),

  deleteReport: (id) => set((state) => ({
    reports: state.reports.filter((r) => r.id !== id)
  })),

  selectBiomarkerForTrend: (id) => set({ selectedBiomarkerId: id }),

  loginPhone: (phone) => set((state) => ({
    profile: { ...state.profile, phone, isLoggedIn: true },
    currentScreen: 'dashboard'
  })),

  loginGoogle: (email) => set((state) => ({
    profile: { ...state.profile, email, isLoggedIn: true },
    currentScreen: 'dashboard'
  })),

  logout: () => set((state) => ({
    profile: { ...state.profile, isLoggedIn: false },
    currentScreen: 'login'
  })),

  syncGoogleDrive: () => set((state) => ({
    profile: { ...state.profile, lastDriveSyncEpochMs: Date.now() }
  }))
}));
