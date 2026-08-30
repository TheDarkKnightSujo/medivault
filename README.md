# MediVault 🛡️ — Your Health Reports, Anytime

![MediVault Banner](https://img.shields.io/badge/MediVault-v1.0-blue?style=for-the-badge&logo=shield)
![React Native](https://img.shields.io/badge/React_Native-0.74-61DAFB?style=for-the-badge&logo=react)
![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=for-the-badge&logo=nodedotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-3178C6?style=for-the-badge&logo=typescript)
![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)

> **MediVault** is a secure cross-platform mobile application and Node.js REST API engine designed to store, analyze, track, and share blood test reports and biomarkers date-wise.

---

## 🌟 Key Features

* 🔑 **Dual-Option Authentication**: Mobile SMS OTP verification (with on-screen OTP code display) & **Login with Google**.
* 📱 **PhonePe-Style Profile Menu**: Quick access dropdown for Profile editing, Gmail account, Emergency SOS contact, Google Drive sync, Theme switcher, and Logout.
* 🚨 **Compact TopBar Emergency SOS Button**: 1-tap emergency dialer for user-configured SOS helpline contacts.
* ☁️ **Google Drive Private Cloud Backup**: Backup & restore all blood test reports and measurements directly to Google Drive storage.
* 📈 **Biomarker Trajectory Analytics**: Dynamic line graphs plotting historical biomarker values against clinical reference range bands (CBC, Lipids, LFT, KFT, Thyroid, Vitamins).
* 📄 **Physician PDF Export & System Sharing**: Generate printable 1-page clinical summary reports for attending doctors and share via WhatsApp or Email.
* 🎨 **Light ☀️ & Dark 🌙 Theme Modes**: Custom appearance settings with high-contrast text and bright white cards.

---

## 🏗️ Architecture

```
                               ┌────────────────────────────────────────┐
                               │     MediVault Mobile App               │
                               │   React Native + TypeScript            │
                               └──────────────────┬─────────────────────┘
                                                  │
                                       REST API / HTTPS / JWT
                                                  │
                               ┌──────────────────▼─────────────────────┐
                               │      Node.js + Express Backend         │
                               │   Authentication, Drive & Vault APIs   │
                               └─────────┬────────────────────┬─────────┘
                                         │                    │
                        ┌────────────────▼─────────┐  ┌───────▼─────────────────┐
                        │   PostgreSQL / MongoDB   │  │   Google Drive API /    │
                        │   Prisma ORM Database    │  │   AWS S3 Cloud Storage  │
                        └──────────────────────────┘  └─────────────────────────┘
```

---

## 📁 Repository Structure

```
medivault/
├── mobile/                   # React Native (TypeScript) Mobile Frontend
│   ├── App.tsx               # Root App Navigation & Theme Provider
│   ├── package.json          # Mobile Dependencies (Expo, React Native, Zustand)
│   └── src/
│       ├── components/       # Reusable Header & UI Components
│       ├── screens/          # AuthScreen, DashboardScreen, ProfileScreen, etc.
│       ├── store/            # Zustand State Store (useMediVaultStore.ts)
│       ├── theme/            # Light & Dark Theme Palettes (colors.ts)
│       └── types/            # TypeScript Interfaces (index.ts)
│
├── server/                   # Node.js + Express REST API Backend
│   ├── package.json          # Server Dependencies (Express, CORS, UUID)
│   └── src/
│       ├── server.js         # Main Express REST API Server
│       └── services/         # Biomarker Evaluator Engine (biomarkerEvaluator.js)
│
├── .gitignore                # Git Exclusions File
└── README.md                 # Documentation
```

---

## 🚀 Getting Started

### Prerequisites
* **Node.js** (v18.0 or higher)
* **npm** or **yarn**
* **Expo CLI** (for mobile app testing)

---

### 1️⃣ Setting Up the Node.js REST API Backend

```bash
cd server
npm install
npm start
```
* The API server will run on `http://localhost:5000`.

---

### 2️⃣ Setting Up the React Native Mobile App

```bash
cd mobile
npm install
npx expo start
```
* Press `a` for Android emulator, `i` for iOS simulator, or `w` for Web preview.

---

## 🔌 API Endpoints Summary

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/send-otp` | Generate SMS OTP verification code |
| `POST` | `/api/auth/verify-otp` | Verify mobile OTP code & authenticate |
| `POST` | `/api/auth/google-login` | Authenticate with Google / Gmail address |
| `GET` | `/api/profile` | Retrieve patient health profile |
| `PUT` | `/api/profile` | Update profile, email, emergency SOS number, theme mode |
| `GET` | `/api/reports` | List all saved blood test reports date-wise |
| `POST` | `/api/reports` | Save new blood test report & measurements |
| `DELETE` | `/api/reports/:id` | Delete report from vault |
| `GET` | `/api/trends/:biomarkerId` | Retrieve biomarker trajectory data points |
| `POST` | `/api/drive/sync` | Backup vault data to Google Drive |

---

## 📄 License
Distributed under the **MIT License**. See `LICENSE` for details.
