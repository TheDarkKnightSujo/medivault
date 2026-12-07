# MediVault Android release

The release owner controls publisher verification, policy text, signing
credentials, tester access, and publishing. Use synthetic data and separate
credentials for staging. [Play App Signing](https://support.google.com/googleplay/android-developer/answer/9842756)

## Configure and build

1. Configure hosted staging and production with HTTPS, Neon PostgreSQL with
   pgvector, Firebase, transactional email, and the intended AI providers. Use
   isolated environments. Follow the [Render deployment setup](#render-deployment).
   From the API release, run migrations through 0008 and run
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

## Render deployment

Use the root [Render Blueprint](../render.yaml) to create one Free Docker web
service named MediVault for the pilot. Connect the GitHub repository after the
release changes are pushed. The Blueprint uses the server directory and sets
/api/health as the deployment health check. It disables automatic code deploys
so a reviewed release can be deployed after its target database is ready.
[Render Blueprints](https://render.com/docs/blueprints)

Enter the intended environment's Neon DATABASE_URL in Render. Apply pending
migrations to that database before deploying, then verify with npm run db:check
from server/. The API checks migration readiness during startup.
Set FIREBASE_PROJECT_ID, the stable MEDIVAULT_BACKUP_KEY, the approved policy
text, the monitored deletion mailbox, and the selected AI provider keys.
Render generates the JWT secret and metrics token. Put the actual Render HTTPS
origin plus /api in the mobile build's EXPO_PUBLIC_API_BASE_URL.

Configure Gmail API delivery over HTTPS because Render Free blocks standard
SMTP ports. In an appropriate Google Cloud project, enable the Gmail API and
create a dedicated web OAuth client for MediVault's sending mailbox. Add
https://developers.google.com/oauthplayground as an authorized redirect URI.
In Google's OAuth Playground, select Use your own OAuth credentials, authorize
only https://www.googleapis.com/auth/gmail.send while signed in as the sender,
and exchange the code for a refresh token. Store GMAIL_CLIENT_ID,
GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN and GMAIL_SENDER_EMAIL in Render.
Use the account you authorized as the sender. Tokens issued while the OAuth
app is in Testing expire after seven days. Complete Google OAuth publishing
and any required verification before relying on the setup for a public release.
Test login, account export, browser deletion, and invitations with synthetic
users and mailboxes.
[Render Free limitations](https://render.com/docs/free) ·
[Gmail send scopes](https://developers.google.com/workspace/gmail/api/auth/scopes) ·
[OAuth refresh-token reference](https://developers.google.com/identity/protocols/oauth2#expiration)

For the requested lightweight uptime job, schedule a GET to the public
onrender.com /api/health URL every 10 minutes from an external scheduler
such as cron-job.org. This endpoint needs no headers or credentials. Run one
manual check after deploy and review the scheduled results. Render's native
cron jobs have a monthly charge. Render Free has a 15-minute idle threshold,
can restart, and shares its 750 monthly instance hours across the workspace.
A periodic probe reduces cold starts while it runs within these limits.
[Render free plan](https://render.com/docs/free) ·
[Render cron pricing](https://render.com/docs/cronjobs#billing) ·
[External scheduler](https://cron-job.org/en/)

## Publish public pages and declarations

Review the [privacy policy draft](PRIVACY_POLICY_DRAFT.txt) against the actual
production providers, retention, and publisher identity. Set the approved
multiline copy in MEDIVAULT_PRIVACY_POLICY_TEXT on Render. On a host that
mounts policy files, put the approved UTF-8 file path in
MEDIVAULT_PRIVACY_POLICY_FILE. The API serves the copy as HTML at /privacy. Point
EXPO_PUBLIC_PRIVACY_URL at that public HTTPS URL. The owner supplies the legal
publisher name, contact details, data categories, sharing purposes, configured
service providers, and retention rules. Check the text against the actual data
flow, including OCR, AI, email, cloud backups, and clinician access.

Set MEDIVAULT_DELETION_EMAIL to a monitored support mailbox. The public
/delete-account page has an email verification form and a permanent deletion
confirmation. It completes eligible requests in the browser. If family ownership
blocks deletion, help the requester transfer ownership through account recovery
and track the request through completion using the support mailbox. Keep reminder, backup, shared-vault, and snapshot retention
consistent with the approved disclosures. Test the link, mailbox, and process
using a synthetic account before submitting the URL to Play.
[Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111)

Complete Health apps, Data safety, App access and other declarations against
the deployed service. Use synthetic reviewer credentials and synthetic reports.
Include the medical-use disclaimer from the app on the Play listing if the
publisher confirms the non-medical-device classification. Verify the assembled
manifest contains only permissions used by the release and test camera capture,
image selection, and notifications on a Play-installed build. Record the Play release and
approval separately from local build results.
[Play health policy](https://support.google.com/googleplay/android-developer/answer/16679511)

## AI reply moderation

Designate an operator with authorized database access. Use npm run chat:reports
from server to list report IDs and reasons. Use npm run chat:reports -- show <id>
to review a selected reply in a private terminal. Use npm run chat:reports --
resolve <id> after review. The queue expires reports after 30 days and is scoped
to the submitting account for deletion. Keep flagged content out of team chats
and incident logs. Verify Report this reply in both vault chat and clinician chat.

## Notifications

Set MEDIVAULT_NOTIFICATION_EMAIL_ENABLED=true with the configured email transport
to send invitation and access-change emails. Email includes a generic event and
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
