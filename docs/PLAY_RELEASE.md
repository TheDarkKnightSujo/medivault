# MediVault Android release

The release owner controls publisher verification, policy text, signing
credentials, tester access, and publishing. Use synthetic data and separate
credentials for staging. [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)

## Configure and build

1. Configure hosted staging and production with HTTPS, Neon PostgreSQL with
   pgvector, Firebase, SMTP, and the intended AI providers. Use isolated
   environments. From the API release, run migrations through 0007 and run
   the readiness check before routing traffic. Follow the [staging runbook](STAGING.md).
   Set a stable per-environment MEDIVAULT_BACKUP_KEY in the deployment secret
   store and protect a recovery copy of that key. New encrypted Drive archives
   depend on that key and the MediVault account that created them. Enable the
   Google Drive API in the project that owns the Google sign-in OAuth client.
2. Register the Android app with package com.medivault.app in Firebase/Google
   Cloud. Configure Android OAuth clients for the signing certificates used by
   the local test build and Google Play distribution. Add the Play **app
   signing** certificate SHA-1 before testing a Play-installed build. Set
   EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID to the Web OAuth client from the same
   project. The native Android flow uses Google Play Services and requests
   Drive scope when the user connects Drive. Verify the OAuth consent screen
   and Drive publishing status for the intended users.
   [Firebase signing checks](https://firebase.google.com/docs/android/troubleshooting-faq)
3. Supply EXPO_PUBLIC_API_BASE_URL (including /api), EXPO_PUBLIC_PRIVACY_URL,
   EXPO_PUBLIC_FIREBASE_PROJECT_ID, EXPO_PUBLIC_FIREBASE_API_KEY,
   EXPO_PUBLIC_FIREBASE_APP_ID, EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN and the Web
   client ID as build environment variables. Set EXPO_NO_DOTENV=1 when your
   build runner supplies those values. The release checks require HTTPS for
   the API and privacy links. Keep server secrets out of EXPO_PUBLIC variables.
4. Generate or select your dedicated upload keystore. Provide the absolute
   MEDIVAULT_UPLOAD_STORE_FILE, MEDIVAULT_UPLOAD_STORE_PASSWORD,
   MEDIVAULT_UPLOAD_KEY_ALIAS, and MEDIVAULT_UPLOAD_KEY_PASSWORD to Gradle
   through the release runner's secret store. Set MEDIVAULT_VERSION_CODE to
   a higher unused value for every subsequent upload. From mobile/android,
   run :app:bundleRelease with Gradle (gradlew.bat on Windows). Use the full
   architecture set for the Play build. The bundle is written under
   app/build/outputs/bundle/release. [Gradle release builds](https://developer.android.com/build/building-cmdline)
5. Verify the archive signature with jarsigner -verify, compare the public
   certificate fingerprint to the registered upload certificate, and run
   mobile/scripts/check-android-bundle.py with the .aab path. That script checks
   ELF load alignment. Also use bundletool dump config to verify
   PAGE_ALIGNMENT_16K and test Play-generated splits on a 16 KB device. Confirm
   API 36 or newer, arm64, version code, and the package ID in Play Console.
   [Android 16 KB compatibility](https://developer.android.com/guide/practices/page-sizes)
6. Install the release via the internal test track. Test upgrades, cold
   startup, Google sign-in, Drive consent, restore, reminders and print/share.
   Verify cancellation and back navigation. For iOS, generate and sign a build
   on macOS or a hosted macOS runner with the Apple developer account. The
   Android debug checks and synthetic certificates do not validate store signing.

## Publish public pages and declarations

Mount the publisher-approved UTF-8 text file on the API host and set
MEDIVAULT_PRIVACY_POLICY_FILE. The API serves it as HTML at /privacy. Point
EXPO_PUBLIC_PRIVACY_URL at that public HTTPS URL. The owner supplies the legal
publisher name, contact details, data categories, sharing purposes, configured
service providers, and retention rules. Check the text against the actual data
flow, including OCR, AI, email, cloud backups, and clinician access.

Set MEDIVAULT_DELETION_EMAIL to a monitored support mailbox. The public
/delete-account page provides a route to initiate a request without the app.
Support verifies ownership via the registered email and guides the requester
through verified in-app deletion. If access or family ownership blocks deletion,
resolve it using the account recovery or transfer process and track the request
through completion. Keep reminder, backup, shared-vault, and snapshot retention
consistent with the approved disclosures. Test the link, mailbox, and process
using a synthetic account before submitting the URL to Play.
[Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)

Complete Health apps, Data safety, App access and other declarations against
the deployed service. Use synthetic reviewer credentials and synthetic reports.
Review listing and app claims about interpretation or medical functionality
against Play's health policy before submission. Record the Play release and
approval separately from local build results.
[Play health policy](https://support.google.com/googleplay/android-developer/answer/16679511)

## Notifications

Set MEDIVAULT_NOTIFICATION_EMAIL_ENABLED=true with the configured SMTP sender to
send invitation and access-change emails. Email includes a generic event and
where to open MediVault. Chat replies are announced in the in-app inbox without
report or conversation content. Legacy pending invitations appear automatically
in the inbox. To verify delivery, use synthetic accounts with authorized test
mailboxes and confirm that accepted or revoked invitations leave the pending list.

## Pilot, monitoring, and rollback

Measure startup, import/restore failures, credential failures, vault denials,
and indexing lag during a synthetic pilot. Set a random MEDIVAULT_METRICS_TOKEN
for private scraping of GET /ops/metrics with a Bearer header over HTTPS.
Counters are per process and reset on restart. The index lag gauge measures the
age of the oldest pending report. Configure alerts on sustained 5xx rate,
increasing index backlog, and failed health checks. Load the [Prometheus alert
rules](../server/medivault-prometheus-rules.yml) with a scrape job named
medivault. Configure an external HTTPS probe for /api/health and confirm alert
delivery to the pilot operator. The checked-in thresholds are starting values
for the pilot. Use fixed status and
operation fields in incident logs. Keep request bodies, provider responses,
account keys, and clinical text out of the proxy and incident logs.

For an incident, pause the affected operation on all API instances and halt
Play rollout where applicable. Settings take effect after process restart.

| Setting set to false | Effect |
| --- | --- |
| MEDIVAULT_BACKUP_ENABLED | Pauses vault archive creation, listing, previews and restores |
| MEDIVAULT_FAMILY_ENROLLMENT_ENABLED | Pauses new family vaults and new non-owner invitations. Existing membership, revocation and ownership transfer remain available |
| MEDIVAULT_REMINDER_WRITES_ENABLED | Pauses reminder creation and editing. Existing reminders can still be completed or cancelled |

Reproduce the issue with synthetic data. Restore a vault archive into an empty
disposable vault and compare original bytes, OCR text, measurements and search.
For a failed migration, leave traffic on the prior compatible API. For a
successful additive migration, roll back API images only when readiness allows
the newer schema. These API versions reject unknown migration files, so use a
validated compatible build or a forward fix. Keep live rows and backups during
an incident. Restore the database to a disposable instance before considering
a live restore. Verify health, access scope and restore, then reenable the
affected operation and resume rollout.

## Record release evidence

Set MEDIVAULT_RELEASE_ORIGIN to the hosted HTTPS API origin and run
npm run release:check from server to check database readiness, public pages,
and metrics access. The optional metrics token also checks authenticated scraping.

Record the commit, signed artifact fingerprint, environment, migration list,
test date, device, public page URLs, OAuth callback, and result for each gate.
Use the synthetic PDF and image fixtures under server/src/tests/fixtures/release
for the baseline evaluation. Run tests on cross-vault access, revoked chat,
missing evidence, unsupported units, duplicates, and independent account
sessions. Hosted provider checks, physical-device checks, and Play approval
remain release gates.
