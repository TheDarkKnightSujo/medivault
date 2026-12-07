# MediVault implementation plan

This plan builds on the existing vault, OCR, charts, report chat, Google Drive export, physician PDF, and clinician invitations. The next release should make lab data trustworthy, give patients control over who sees it, and make the complete vault recoverable. Comparison, appointment preparation, reminders, and family vaults build on those foundations.

## Scope and sequencing

| Phase | Deliverable | Starts after | Completion check |
| --- | --- | --- | --- |
| 0 | Clean-checkout CI, staging, and migration tooling | Current working tree | The team can build, test, and migrate a disposable database from a clean checkout. |
| 1 | Lab units, lab reference ranges, and a scan review inbox | Phase 0 test harness | One reviewed result drives the report detail, chart, PDF, and AI citation. |
| 2 | Vault ownership, family and caregiver access, narrower clinician sharing, and access history | Phase 0 migration tooling | Two family members can share a device or caregiver while their data and permissions stay separate. |
| 3 | Full backup and restore, account export and deletion, and password reset | Phase 2 ownership model | A full vault can be restored with its original files and OCR text, and deleted from the service through a verified workflow. |
| 4 | Report comparison and appointment packets | Phase 1 measurement model | Patients can compare reviewed readings and export a packet for a specific appointment. |
| 5 | Follow-up reminders | Phase 2 permission model | A user can schedule, change, and cancel a reminder for the correct vault and device. |
| 6 | Signed builds, hosted integration checks, and pilot rollout | Phases 1–5 | Release gates pass on the target devices with the actual staging integrations. |

Phase 1 and Phase 2 can proceed in parallel after the initial CI and migration work. Phase 4 can begin on a personal vault as soon as Phase 1 stabilizes. Its API should use the same vault access checks as Phase 2 before it is exposed in a family or clinician context. Start release work in Phase 0 so signing and provider setup do not wait for feature completion.

## Phase 0 — Establish a reproducible baseline

- [ ] Review the existing working-tree changes and capture the implemented baseline, including schema, Android project files, tests, configuration examples, and lockfiles. Keep environment credentials and patient data out of Git.
- [x] Add CI for dependency installation from lockfiles, server tests, mobile typecheck, and Android and web builds. Run the clinician and report-storage integration suites against a disposable PostgreSQL database with pgvector.
- [ ] Establish a staging environment with its own database, Firebase project configuration, SMTP, Google Drive OAuth configuration, and AI credentials. Use synthetic fixtures throughout CI and staging.
- [x] Move schema changes into versioned, repeatable migrations. Start with a baseline that supports both a fresh database and the current schema. Run migrations as a release step and surface readiness failures before accepting traffic.
- [x] Update the setup guide and endpoint list as each phase lands. Write the staging smoke-test checklist and assign responsibility for release signing, database operations, and provider configuration.

The [staging runbook](docs/STAGING.md) includes a local setup and smoke-test
checklist. A clean-install snapshot of the working tree passed verification.
The reviewed Git baseline, first hosted CI run, and hosted staging remain open.

**Exit check.** CI can run from a clean checkout. Staging can migrate an empty database and a copy of the current schema with synthetic data. A failed migration blocks startup and produces an actionable error.

## Phase 1 — Preserve lab results and add scan review

### Measurement model

- [x] Extend measurements with an original value or qualifier, reported unit, lab reference range and its source, and optional normalized numeric value and unit. Keep the biomarker identifier and the relationship to the report. Allow qualitative and qualified results such as “negative” or “<5” to remain readable.
- [x] Use a versioned conversion map for known, compatible units. Preserve the original reported text and record which conversion was applied. Only comparable numeric results enter numeric charts and comparisons.
- [x] Store the source of the displayed range. Prefer the lab’s printed range when it was read and confirmed. Label any catalog range separately. Report status should be unknown when the unit or range is ambiguous.
- [x] Keep historical numeric reports readable through an additive migration. Label their existing display unit as catalog-derived where appropriate and keep the original lab unit unknown unless the source can be reviewed. Provide an edit or re-scan path for those records.

### Scan review inbox

- [x] Use a draft flow for camera, image, PDF, and pasted-text ingestion. Drafts hold extracted fields, source references, review status, and expiry. Saved reports continue to use the existing transaction for fields, measurements, and original attachments.
- [x] Show the source alongside the extracted values where screen size allows, with a toggle on smaller screens. Highlight missing or uncertain values, units, dates, and ranges. Allow correction, manual entry, and saving a draft for later.
- [x] Use the source file fingerprint for exact duplicate detection and report date, lab, and test names for likely matches within the same vault. Show a candidate before save and let the user keep both when appropriate. Use the existing idempotent save path for retries.
- [x] Update report details, trends, physician PDF, and the indexing pipeline to read the same reviewed measurement representation. In chat, use structured queries for numeric comparisons and retrieved excerpts for narrative context. Reindex when a reviewed field changes.

The slice includes private resumable drafts, original/report text review,
duplicate confirmation, historical-unit labeling, and structured comparisons
for explicit requests about supported biomarkers. The new migration has been
verified on a disposable database. Apply it to the configured database as a
release step before starting this version.

**Exit check.** Fixtures cover compatible and incompatible units, decimal separators, qualified and qualitative results, an absent reference range, duplicate scans, and an older report without source metadata. A corrected result appears consistently in the vault, trends, PDF, and chat citations.

## Phase 2 — Add vault ownership, family access, and sharing controls

### One authorization model

- [x] Introduce a vault as the record boundary. Backfill one personal vault per existing account and attach existing reports and clinician grants to it. Preserve report IDs, report links, source files, and account access.
- [x] Add family vaults for dependents and invited relatives. Distinguish the vault owner or manager from caregiver members and clinician guests. Use explicit permission checks for viewing, uploading, editing, sharing, exporting, deleting, and chat. Bind invitations to the accepting account after verified email sign-in.
- [x] Present the active vault clearly near the top of the dashboard, scan flow, analytics, export, and chat. Clear or reload report caches, drafts, and conversation state when the account or active vault changes.
- [x] Put the authorization check in a shared server path and use it across report lists, details, source downloads, analytics, chat, comparisons, exports, and reminders. Treat report IDs and client-selected vault IDs as inputs to validate against membership.
- [x] Define dependent ownership and transfer before rollout. Provide an explicit, accepted transfer flow for an eligible recipient and require confirmation before deleting a vault with dependent records.

### Narrow sharing and access history

- [x] Extend clinician grants to cover selected reports, a date range, or the vault, with an optional end date. Make whether new reports join a grant explicit in the consent screen. Keep permission to use report chat separate from permission to read reports.
- [x] Preserve and label existing grants with their current scope during migration. Let patients narrow or end them from Clinician Access. Expired and revoked access should stop on the server immediately.
- [x] Apply report and vault scope in the database before vector ranking. Filter structured queries and returned citations by the same grant. Recheck a grant before returning a long-running chat answer or export.
- [x] Add a patient-visible history of invitations, acceptances, scope changes, reads, downloads, exports, and chat access. Store actor, vault, action, target ID, outcome, and time. Keep report contents and chat prompts out of audit events.
- [x] Keep original-file access a separate permission decision. The initial clinician experience can continue with structured reports and permitted chat. Review what can be copied or exported before granting broader access.

The API applies the same permissions when a vault ID is supplied explicitly
or the account's personal vault is used by default. Hosted migration and
device verification remain release steps. Family Google Drive archive support
belongs to Phase 3.

**Exit check.** Integration tests cover two unrelated vaults, a caregiver with access to two vaults, accept and decline, date-bound and report-bound sharing, expiry, revocation during a chat request, account switching, and attempts to access known report IDs outside a grant.

## Phase 3 — Make the vault recoverable and give users account controls

### Backup, restore, and account export

- [x] Define a versioned archive with a manifest, stable record identifiers, checksums, reports, measurement provenance, original PDFs and images, and extracted text. Keep sessions, sharing grants, credentials, and vector indexes out of archives. Rebuild indexes from restored records.
- [x] Add encrypted Google Drive backups with authenticated encryption and an explicit recovery flow. Choose and document where recovery keys live, what happens when users lose access to them, and how a user restores on a new device. Update or remove the existing encryption claim until the feature is verified.
- [x] Show the restore destination, archive version, record count, and duplicate or conflict summary before writing. Preserve support for importing the existing JSON backup format. Stage validation before committing and allow retry without duplicate reports.
- [x] Provide a self-service account export that assembles the data each user is entitled to export. Use a time-limited download and recent reauthentication. Explain the distinction between a readable export and an encrypted backup.
- [x] Verify full restore into a clean vault, including checksums for original files, reused report identities, saved measurement metadata, and successful reindexing. Test a corrupted archive, incorrect recovery credentials, interrupted restore, repeated restore, and legacy JSON import.

### Account lifecycle

- [x] Add password reset for password-based accounts using verified email, a short-lived single-use credential, and session revocation after reset. Keep the existing passwordless entry point usable.
- [x] Add deletion with recent reauthentication, a clear view of affected personal and family vaults, and an explicit confirmation. Revoke sessions and sharing access, cancel pending jobs, and remove affected reports, originals, OCR text, chunks, and drafts. Define audit and backup retention and document when deletions propagate.
- [x] Specify how device caches, notification schedules, Google Drive backups, and previously shared downloads are handled. Explain which copies a user controls outside MediVault.

**Exit check.** A user can export, restore, reset credentials, and delete an account in staging. Tests confirm that deleting or restoring one vault leaves another vault intact. Recovery instructions work on a fresh device with a synthetic archive.

The local integration suite uses a disposable pgvector database with synthetic
Drive and SMTP responses. It verifies file checksums, stable archive identifiers,
reviewed metadata, reindexing, rollback and retry, legacy import, credential
reset, scoped export, and family-vault isolation during deletion. Live staging
with Google Drive OAuth and SMTP, plus a fresh-device recovery drill, remains the
release exit check.

## Phase 4 — Compare reports and prepare for appointments

- [x] Add entry points from report details and the vault timeline for selecting two reports. Match by the canonical biomarker ID and show the original result, unit, lab range, and date for each side.
- [x] Show changes only for comparable, reviewed measurements. Identify newly present tests, missing tests, changed lab ranges, and results that require manual review. Link back to the report that supplied each value.
- [x] Extend the existing physician PDF export into an appointment packet. Let patients pick a date range or specific reports, include selected comparisons, and add their own questions or notes. Preview the included data and give patients a way to remove individual sections.
- [x] Require the same vault access checks for comparison data and export inputs. Build the PDF from the selected records at generation time. Keep separate vaults out of the same packet unless explicitly supported by a future design.

**Exit check.** Compare two reports with mixed units, a changed reference range, and a missing test. Verify that the PDF shows only selected reports, reference ranges and units match the source, notes are escaped, and long packets remain readable on devices and on paper.

Local verification covers a phone-width web comparison-to-print flow and an
eight-page synthetic packet. The tests cover mixed units, changed ranges,
missing tests, inclusive date selection, escaped notes, and vault isolation.
The printed packet repeats the source report and table headings across page breaks.

## Phase 5 — Add follow-up reminders

- [x] Let users set their own reminders to repeat a test, upload a result, or prepare for an appointment. Start with one-time reminders and a list where users can edit, complete, or cancel them. Add recurring reminders once the one-time flow works across time zones and devices.
- [x] Persist the reminder record per account and vault. Store the intended time and time zone and link to a report only when requested. Use device notifications where supported, with generic text on the lock screen by default.
- [x] Check vault access when opening notification links. Cancel or reconcile local schedules after logout, account switching, revoked access, account deletion, and device time-zone changes. Keep reminders visible in the app if notifications are disabled.
- [x] Define multi-device behavior before adding remote notifications. Use stable IDs and deduplication so the same schedule does not generate repeated alerts unexpectedly.

**Exit check.** Verify create, reschedule, cancel, and completion on supported devices. Cover denied notification permission, app restart, a time-zone change, and a caregiver losing access before a reminder opens.

The local suite covers calendar recurrence, daylight saving transitions, stale
notification links, permission denial, restart deduplication, and caregiver
revocation. The browser workflow verifies create, edit, complete, and cancel
against a disposable database. An Android emulator verified that denying alerts
leaves reminders usable, granting alerts queues one operating-system alarm, and
cancelling the reminder removes that alarm. iOS device delivery remains a
release check. Deploy the updated API after migration 0006.

## Phase 6 — Verify and roll out

- [ ] Create signed release builds for supported mobile targets and verify installation, upgrades, and authentication redirects. Verify the web build where supported.
- [ ] Run end-to-end staging checks using the actual hosted PostgreSQL and pgvector database, Google sign-in, SMTP, Drive backup and restore, and AI providers. Keep live test data synthetic. Verify clinician acceptance and revocation on separate devices or browser profiles.
- [x] Build a fixed evaluation set of digital PDFs, image scans, poor scans, mixed units, duplicate uploads, known historical answers, questions with missing evidence, and cross-vault access attempts. Check measurement extraction, incorrect unit conversions, citation correctness, and the assistant's response when records cannot answer a question.
- [ ] Monitor failed imports, delayed indexing jobs, backup failures, and permissions errors. Keep operational logs free of uploaded documents, credentials, and clinical conversation content. Add alerts and runbooks for regressions and restore drills.
- [ ] Release in stages. Land additive migrations and compatibility code first, backfill and verify scope mappings, then enable the new screens for an internal pilot. Keep feature flags available for backup, family access, and reminders until each path is stable.
- [x] Document rollback for each migration and feature. During rollback, stop affected writes or disable the feature first. Preserve current records and backups, and delay removal of compatibility fields until all supported clients are upgraded.

The repository has release signing checks, a synthetic OCR and evidence suite,
public privacy and deletion endpoints, a container recipe, aggregate operational
metrics, and pilot pause switches. Follow the [Play release runbook](docs/PLAY_RELEASE.md).
Local verification passed for a synthetic signed Android App Bundle targeting
API 36, with PAGE_ALIGNMENT_16K and all 34 64-bit libraries ELF-aligned.
The Android and web Expo exports, 22 server tests, 13 disposable pgvector
integration tests, and six mobile tests passed.

The hosted provider exercise, signed store install, deployed alerts, and owner
approvals remain release gates.

**Pilot gate.** Original uploads can be restored and opened. A reviewed result is consistent across reports, charts, PDF, and chat. Revoked access cannot return a report or a delayed chat answer. A signed mobile build passes the staging checklist. The release owner has completed a restore drill and can identify how to disable each new feature.

## First implementation tasks

1. Set up clean-checkout CI and a disposable pgvector integration database.
2. Add the first versioned migration and synthetic legacy-report fixtures.
3. Add optional measurement provenance fields and define the normalized-measurement contract for existing consumers.
4. Build one vertical slice for scanning, reviewing, saving, charting, and citing a lab value with a unit conversion.
5. Introduce the vault ID and authorization interface behind the existing personal-vault flow, then backfill and test record ownership.
6. Decide the backup recovery-key experience and the family-vault ownership transfer flow before implementing their screens or storage changes.

## Code starting points

- Report ingestion and backup routes in [the Express server](server/src/server.js)
- Vault, report, and measurement persistence in [the schema](server/src/db/migrations/0001_baseline.sql) and [database queries](server/src/db/queries.js)
- OCR and lab interpretation in [the LLM parser](server/src/services/llmReportParser.js) and [biomarker evaluator](server/src/services/biomarkerEvaluator.js)
- Scope, retrieval, and patient consent in [the care routes](server/src/routes/careAccess.js), [RAG service](server/src/services/ragChatService.js), and [clinician access screen](mobile/src/screens/CareAccessScreen.tsx)
- User flows in [report entry](mobile/src/screens/AddReportScreen.tsx), [analytics](mobile/src/screens/AnalyticsDashboard.tsx), and [physician export](mobile/src/screens/DoctorExportScreen.tsx)
