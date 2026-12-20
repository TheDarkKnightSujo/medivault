# MediVault 🛡️ — Your Health Reports, Anytime

![MediVault Banner](https://img.shields.io/badge/MediVault-v1.0-blue?style=for-the-badge&logo=shield)
![React Native](https://img.shields.io/badge/React_Native-0.74-61DAFB?style=for-the-badge&logo=react)
![Node.js](https://img.shields.io/badge/Node.js-Express-339933?style=for-the-badge&logo=nodedotjs)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-3178C6?style=for-the-badge&logo=typescript)
![License](https://img.shields.io/badge/License-MIT-green?style=for-the-badge)

> **MediVault** is a secure cross-platform mobile application and Node.js REST API engine designed to store, analyze, track, and share blood test reports and biomarkers date-wise.

[Open the MediVault file on Google Drive](https://drive.google.com/file/d/1OfO_Gsixe-pjMnuJCNsj0BlnvYcRLTFP/view?usp=sharing)

---

## 🌟 Key Features

* 🔑 **Authentication System**: **Firebase Google Authentication** (Sign in / Sign up with Google) & **Email & Password Authentication** (Sign in & Sign up).
* 📱 **PhonePe-Style Profile Menu**: Quick access dropdown for Profile editing, Gmail account, Emergency SOS contact, Google Drive sync, Theme switcher, and Logout.
* 🚨 **Compact TopBar Emergency SOS Button**: 1-tap emergency dialer for user-configured SOS helpline contacts.
* ☁️ **Google Drive Private Cloud Backup**: Save encrypted vault backups with original files, OCR text, and reviewed readings. Preview restores before saving.
* 📈 **Biomarker Trajectory Analytics**: Dynamic line graphs plotting historical biomarker values against clinical reference range bands (CBC, Lipids, LFT, KFT, Thyroid, Vitamins).
* 📄 **Report comparison and appointment packets**: Compare two reports and print or share a packet with selected readings, comparisons, and appointment notes.
* 🎨 **Light ☀️ & Dark 🌙 Theme Modes**: Custom appearance settings with high-contrast text and bright white cards.

---

## Architecture

The Expo app talks to a Node.js and Express API. The API stores accounts,
reports, originals, and clinician grants in PostgreSQL. pgvector stores the
report index used by chat. Vault owners can back up and restore through Google Drive.

| Directory | Purpose |
| --- | --- |
| `mobile/` | Expo and React Native app, including Android native sources |
| `server/` | API, ingestion, indexing, tests, and database migrations |
| `.github/workflows/` | Server, web, and Android checks |
| `docs/` | Staging setup, migration procedure, and smoke tests |

## Getting started

Use Node.js 22 and npm. Persistent storage requires PostgreSQL with pgvector.
Start the database before running the migration command.

1. Copy `server/.env.example` to `server/.env` and set `DATABASE_URL` and the service settings for your environment.
2. From `server/`, run:

   ```sh
   npm ci
   npm run db:migrate
   npm run db:check
   npm start
   ```

3. Copy `mobile/.env.example` to `mobile/.env` and fill in the API URL and Firebase configuration.
4. From `mobile/`, run:

   ```sh
   npm ci
   npm start
   ```

The API uses port 5000 by default. The mobile configuration example lists the
Android emulator address. See the [staging runbook](docs/STAGING.md) for the
disposable database and SMTP setup, native build prerequisites, and checks.

## 🔌 API Endpoints Summary

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `POST` | `/api/auth/send-email-verification` | Send a six-digit email code |
| `POST` | `/api/auth/email-signup` | Consume an email code and set a password |
| `POST` | `/api/auth/email-login` | Authenticate with a verified email password |
| `POST` | `/api/auth/passwordless-verify` | Consume an email code and sign in |
| `POST` | `/api/auth/google-login` | Exchange a verified Firebase ID token for a MediVault session |
| `GET` | `/api/profile` | Retrieve patient health profile |
| `PUT` | `/api/profile` | Update profile, emergency SOS number, and theme mode |
| `GET` | `/api/reports` | List all saved blood test reports date-wise |
| `POST` | `/api/reports` | Save new blood test report & measurements |
| `POST` | `/api/reports/compare` | Load two readable reports from the active vault for comparison |
| `POST` | `/api/reports/appointment-packet` | Load the selected packet records after checking vault export permission |
| GET, POST | /api/reminders | List or create private reminders in the active vault |
| PUT | /api/reminders/:id | Edit, complete, or cancel a reminder |
| GET, POST | /api/reminders/device-schedule, /api/reminders/notification | Reconcile local alerts or check access when opening one |
| `GET` | `/api/reports/:id/source` | Download the original report file |
| `DELETE` | `/api/reports/:id` | Delete report from vault |
| `GET` | `/api/trends/:biomarkerId` | Retrieve biomarker trajectory data points |
| `POST` | `/api/reports/ocr-upload` | Extract results and text from an uploaded report |
| `PUT` | `/api/reports/:id` | Edit a report and queue reindexing |
| GET, POST | /api/drive/archive | List Drive backups or save an encrypted backup for the selected vault |
| POST | /api/drive/archive/preview, /api/drive/archive/restore | Preview and confirm an encrypted or legacy restore |
| POST | /api/auth/password-reset/request, /api/auth/password-reset/confirm | Reset a verified password and revoke existing sessions |
| POST | /api/account/reauth/request, /api/account/export, /api/account/export/download | Verify an email code and download a readable account export |
| GET, POST | /api/account/deletion-impact, /api/account/delete | Review account deletion effects and confirm with a fresh email code |
| `POST` | `/api/chat/ask` | Ask about indexed vault reports |
| `GET` | `/api/chat/status` | Check index status |
| `POST` | `/api/chat/sync-embeddings` | Queue report reindexing |
| `GET` | `/api/care` | List clinician invitations and grants |
| `POST` | `/api/care/outgoing` | Create a clinician invitation |
| `PUT` | `/api/care/outgoing/:id/permissions` | Change a grant's chat permission |
| `DELETE` | `/api/care/outgoing/:id` | Revoke a grant |
| `PUT` | `/api/care/incoming/:id` | Accept or decline an invitation |
| `GET` | `/api/care/incoming/:id/reports` | List reports under an active grant |
| `POST` | `/api/care/incoming/:id/chat` | Ask about shared reports with chat permission |


### Authentication setup

Set server `FIREBASE_PROJECT_ID` to the same project as mobile
`EXPO_PUBLIC_FIREBASE_PROJECT_ID`. In production, set `NODE_ENV=production`,
a random `JWT_SECRET` of at least 32 characters, and `SMTP_HOST`, `SMTP_USER`,
and `SMTP_PASS`. If the server runs behind a trusted reverse proxy with a
fixed route, set `TRUST_PROXY_HOPS` to that hop count so request limits use
the client address. Rate-limit counters are local to each API instance.

The auth update expires sessions issued by earlier versions. Existing
password users can use **Sign Up** with their current email and complete the
verification step to set a password for their existing vault. Passwordless
sign-in remains available for that email.


### Report storage and indexing

Set `DATABASE_URL` to a PostgreSQL database with pgvector available. Run
`npm run db:migrate` before starting a new version. The API checks migration
readiness before listening. For disposable development,
omit the database URL and set `ALLOW_IN_MEMORY_STORAGE=true`. In-memory mode
cannot run report chat and loses data on restart.

The vault retains accepted PDF and image uploads up to 10 MiB. It stores up to
250,000 characters of extracted source text for chat indexing. The report
detail screen can download the original file. Report edits enqueue a new index
revision, and failed indexing attempts are retried in the background. Existing
reports are picked up automatically, using their saved measurements and notes.

Set the same embedding configuration on every API instance. With no embedding
credentials, indexing uses the local deterministic provider. Changing the
configured provider queues reports for reindexing so chat compares embeddings
from a single provider.


### Scan review and lab measurements

Open **Scan Review Inbox** from the dashboard menu to resume or discard a
draft. Drafts are private to the current account and expire after 14 days.
Review the source and confirm the collection date, reported readings, units,
and ranges before filing. Duplicate warnings let you keep both reports.

Reports retain their printed values, units, and lab reference ranges.
Numeric trends use comparable reviewed results when available and display
older catalog-unit readings separately. Results such as `<5` and
`Negative` remain readable without a chart point. The conversion table
covers supported units for fasting glucose and common lipids. [CDC laboratory conversion factors](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2011/DataFiles/BIOPRO_G.htm)

Deploy the Phase 1 API after applying `0003_reviewed_measurements.sql`.
Stop older API writers before enabling the review inbox so an older API can't
overwrite measurement provenance. The new worker refreshes older chat chunks,
and chat skips those chunks until they have been rebuilt.

### Family vaults and scoped clinician access

Use **Switch vault** to open the vault selector. Each account has a personal
vault. To manage a dependent's or relative's reports separately, create a
family vault and invite the recipient's verified MediVault email. Invitations
are accepted in the app.

| Role | Access within the vault |
| --- | --- |
| Owner | View and manage reports, open originals, export PDFs, use chat, manage clinician sharing, view access history, and manage family members. Only the owner can offer ownership or delete the family vault. |
| Manager | View and manage reports, open originals, export PDFs, use chat, manage clinician sharing, and view access history. |
| Caregiver | View structured reports and trends and upload new reports. Scan drafts stay private to their creator within that vault. |
| Clinician | View only reports covered by an accepted grant. Chat is a separate permission. Original files are reserved for vault members with original-file access. |

To transfer a family vault, the owner offers ownership to an active manager.
After the manager accepts, the previous owner becomes a manager. Deletion
requires typing the full family vault name and permanently removes its reports,
drafts, and access permissions.

Clinician grants support selected reports, a collection-date range, or the
whole vault. The person sharing can choose to include future matching uploads
and set an access end date. Date ranges and optional end dates use UTC. Existing
grants retain their prior whole-vault scope. **Access History** shows the actor,
action, outcome, and time without storing report text or chat prompts. Owners
can back up personal and family vaults. Family vaults support the authorized
physician PDF export.

Stop the earlier API instances before applying `0004_vault_access.sql`, then
start the new version. The migration assigns existing reports, drafts, and
clinician grants to their owners' personal vaults and preserves report IDs.

### Vault recovery and account controls

Open **Backup and account** from the dashboard menu or profile. The current
vault is the backup and restore destination. Its owner can connect Google Drive
and save an encrypted backup. On a new device, sign in to MediVault, select a
vault you own, connect the original Google Drive account, and choose **Find backups
to restore**. Use the same MediVault account that created the backup. Review the source,
destination, archive version, and report counts before confirming. Exact repeats
and conflicting versions of existing records are skipped. Restored reports keep
stable archive identifiers and get fresh internal IDs so expired report links
and old selected-report grants cannot reach recovered records. The index worker
rebuilds chat search from saved measurements, notes, and OCR text.

MediVault encrypts new backups using an account-specific key derived from a stable
server secret. Google Drive receives ciphertext. Set MEDIVAULT_BACKUP_KEY to a
random 32-byte hex secret and preserve it across deploys. Backups made with an
original passphrase still require it to restore. Saving a new backup replaces the
current server-key backup for that vault. Passphrase-protected backups are kept separately. Any older versions, trash, or
copies in Drive follow the user's Google Drive settings. Backups store manifests,
checksums, reports, reviewed readings, originals, and extracted text. Account
credentials, sharing, sessions, drafts, and vector indexes are excluded. Current
packages support up to 1,000 reports per vault and 48 MiB per archive or account
download. [Node.js cryptography API](https://nodejs.org/api/crypto.html)
[Google Drive upload guide](https://developers.google.com/workspace/drive/api/guides/manage-uploads)

The previous `medivault_backup.json` remains importable from Google Drive into
a personal vault through the same preview flow. It contains the structured
reports and readings captured by the older app. Legacy vault backups and
single-report JSON exports in Drive are readable files. The earlier full-vault
sync and direct restore endpoints have been retired. New readable report exports
use **Save PDF to Drive** from Report Details and are saved in the MediVault folder.

**Export account data** requires a verification code that expires in 10 minutes.
The API sends it via SMTP when configured. Local development without SMTP
prints it in the backend terminal and labels that delivery method in the app. The confirmed
download is bound to that session and can be used once within five minutes. It
contains the profile, owned vaults, membership information, and unexpired drafts
the account created in vaults it still has access to. Owned reports include
original files encoded as base64. The package is readable JSON and should be
stored as private health data. Use an encrypted vault backup for restore.

**Forgot password?** is available on the email sign-in screen. An account with a
verified MediVault password can request a single-use reset code, valid for 10
minutes. Completing the reset revokes its MediVault sessions. Passwordless
sign-in continues to work.

**Review account deletion** shows the effect on personal and family vaults.
Transfer ownership of each owned family vault before continuing. Deletion
requires a separate email code and the word **DELETE**. It immediately removes
the live MediVault profile, sessions, personal vault and clinician grants,
report files, OCR text, pending indexing work and stored chunks, and the
account's drafts and membership access. Other owners keep their family reports,
including reports contributed by the deleted account. Clinician invitations and
grants it created in shared family vaults are revoked. Personal audit entries
are removed with that vault. Shared vaults retain their audit trail until the
vault is deleted, with the deleted account's actor and direct user references
cleared. The app clears cached vault data and stored sign-in tokens when it
detects session revocation. This occurs on the next online session check on
other devices. Temporary account-export files are cleaned up after sharing
and at sign-out. Pending local reminder alerts are cleared while the app reconciles the revoked session.

Users manage the retention of Drive backups, downloaded or printed files, and
anything previously shared with recipients. Account deletion does not remove
the user's Google account or external copies. Database snapshots, if enabled by
the deployment, expire under the hosting retention policy. Record that policy
before rollout and reconcile deletions before returning a restored database to
service.

Deploy the updated API and client together after applying
`0005_account_recovery.sql`. Verify SMTP, Drive OAuth, and a fresh-device
restore with synthetic data before enabling the release in production.

### Report comparisons and appointment packets

Open **Compare reports** above the saved reports list, or **Compare with another
report** from a report detail screen. MediVault aligns readings by canonical
test ID. Each side shows the original result, unit, printed lab range, and
collection date. Tap a result to open the source report. Numerical changes are
calculated only when two reviewed values share a common normalized unit.
If collection times match, the packet shows the size of the difference without
implying which result came first. Legacy, qualitative, or incompatible values
require manual review. The
comparison also marks new and missing tests and differences in reported ranges.

Open **Appointment packet** from the dashboard or trends screen, or add a
comparison directly from its results. Select up to 100 reports by ID or by an
inclusive range of local collection dates. Include up to 10 comparisons drawn
from those reports. Profile information, report notes, lab readings, and
appointment questions are separate options. Only a personal packet can include
patient profile information.

Preview the packet to review the included sections before printing or sharing.
MediVault reloads the selected records and checks export permissions at
generation time. If any selected content has changed, the app shows an updated
preview for review. Web printing opens the browser's print dialog, which can
save a PDF. The native app can print or share a PDF. Long tables repeat the
source report and column headers on subsequent pages.
[Expo Print documentation](https://docs.expo.dev/versions/latest/sdk/print/)

### Follow-up reminders

Open **Follow-up reminders** in the vault timeline or **Set a reminder for
this report** from a report. Choose to repeat a test, upload a result, or prepare
for an appointment. Pick a date, time, and IANA time zone. A reminder can run
once, daily, weekly, or monthly. Linking a report is optional. Completing a
recurring occurrence advances the series. Cancelling stops it. Reminders are
private to their creator within the selected vault.

Recurring reminders stay anchored to their saved time zone. A time skipped by
daylight saving advances by the clock change, and a repeated time uses its first
occurrence. A monthly reminder on the 31st falls on the last day of a shorter
month and returns to the 31st in the next applicable month. Changing the
device time zone keeps reminders anchored to the chosen zone. [Temporal time zone rules](https://tc39.es/proposal-temporal/docs/timezone.html)

In the Android or iOS app, enable **Alerts on this device** when wanted. Each
device is opt-in. A second device plays alerts only if you enable them there
too. Alerts use generic lock-screen text. The app queues the next 48 occurrences
across accessible vaults, including up to 30 days of recurring occurrences
and the next future occurrence of each reminder. Opening the app refreshes the
queue. Device settings and Android battery management can affect delivery
timing. Reminders remain available in the app when notifications are denied or
when using the web app. [Expo Notifications](https://docs.expo.dev/versions/v57.0.0/sdk/notifications/)
[Android alarm timing](https://developer.android.com/develop/background-work/services/alarms)

On device logout, MediVault clears its pending and delivered reminder
notifications. Edits made on another device, access revocations, and account
deletion reconcile on the next successful sync. A device that stays offline or
has the app closed can still display a previously scheduled generic alert.
Every tap verifies current access before opening the reminder. Account
deletion removes stored reminders, and readable account exports include
reminders in vaults the account can still access. Drive backups contain
report data and restore reports.

Apply `0006_follow_up_reminders.sql` before starting the updated API. Install
a fresh mobile build to include the native notification module.

Set `MEDIVAULT_TEST_DATABASE_URL` to a disposable pgvector database and run
`npm run test:integration` from `server/` for database-backed verification.
The standard `npm test` suite uses synthetic in-memory fixtures.

---

## 📄 License
Distributed under the **MIT License**. See `LICENSE` for details.

## Release

See the [Play release runbook](docs/PLAY_RELEASE.md) for signing, hosted validation, public privacy and deletion pages, and pilot rollback.
