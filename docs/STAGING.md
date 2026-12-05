# MediVault staging runbook

Use synthetic users and reports in staging. Hosted staging should use an
isolated PostgreSQL database, Firebase project, OAuth clients, mail identity,
and model provider credentials. The repository includes a local counterpart
and configuration templates. Hosted resources and signing credentials are
managed separately.

## Local staging

From the repository root, start the loopback-only PostgreSQL and Mailpit
services.

```sh
docker compose -f compose.staging.yaml up -d --wait
```

Copy `server/.env.staging.example` to `server/.env.staging` and replace the
JWT secret with a random value. From `server/`:

```sh
npm ci
node --env-file=.env.staging src/db/migrate.js
node --env-file=.env.staging src/db/migrate.js --check
node --env-file=.env.staging src/server.js
```

The API listens on port 5050. Open the Mailpit inbox at
`http://127.0.0.1:58025` for synthetic verification messages. The SMTP
settings in the example are for the loopback-only mail catcher. Hosted
staging uses its own authenticated SMTP service. [Mailpit SMTP configuration](https://mailpit.axllent.org/docs/configuration/smtp-authentication/)

Copy `mobile/.env.staging.example` to `mobile/.env.staging` and fill in the
staging Firebase project and platform-specific Google OAuth clients. Use
`http://10.0.2.2:5050/api` for the Android emulator. For a physical device,
use a staging API URL it can reach. From `mobile/`:

```sh
npm ci
node --env-file=.env.staging node_modules/expo/bin/cli start --host lan
```

Configure Google Drive access for the staging OAuth clients and use a
dedicated test Google account. Fill in staging AI keys for live provider
checks. Empty keys are suitable for offline tests and deterministic
embedding checks.

## Database release procedure

1. Verify the target environment, current application version, and a recent restorable backup. Use a migration role with schema permissions and access to pgvector.
2. Rehearse on a new database and on a disposable database initialized from the previous schema with synthetic data.
3. Run `npm run db:migrate` against the target database using the incoming release. Run `npm run db:check` before starting or replacing API instances.
4. Verify startup and `GET /api/health`. For rolling deployments, apply additive changes that remain compatible with the previous API until traffic has moved.
5. If a migration fails, leave traffic on the previous compatible version and investigate the named file. The pending batch rolls back as one transaction. Add schema changes in new migration files. Use a reviewed forward fix or the tested restore procedure for incompatible changes.

The API checks migration history before listening. The release command writes
to `medivault_schema_migrations`, validates checksums, and uses an advisory
lock to serialize simultaneous release attempts. The runtime role needs read
access to migration history.

## Automated checks

- In `server/`, run `npm test` for offline tests and `npm run test:integration` for migrations, report storage, retrieval, and clinician access. Set `MEDIVAULT_TEST_DATABASE_URL` to a disposable pgvector database for the integration suite.
- In `mobile/`, run `npm run typecheck` and `npx --no-install expo export --platform web`.
- Android CI uses Java 17, API 36, build tools 36.0.0, NDK 27.1.12297006, and CMake 3.22.1. From `mobile/android/`, run `./gradlew :app:assembleDebug -PreactNativeArchitectures=x86_64` on Linux or macOS, or use `gradlew.bat` on Windows. [Expo build infrastructure](https://docs.expo.dev/build-reference/infrastructure/)

## Staging smoke tests

| Check | Passing result | Responsible role |
| --- | --- | --- |
| Startup and migrations | The API starts with a current schema and refuses to listen on an uninitialized database. | Database operator |
| Email and Google sign-in | A synthetic user can receive and enter a verification code and use staging Google sign-in from the target platforms. | Identity configuration owner |
| Report retention | Upload a synthetic PDF and photo, confirm the readings, restart the API, and download the matching originals. | Backend and mobile maintainers |
| Analytics and export | A saved reading appears in its timeline and in the physician PDF. | Mobile maintainer |
| Google Drive round trip | Back up a staging test vault, restore it to an empty test vault, and confirm reports and measurements. | OAuth configuration owner |
| Indexed chat | Staging indexing completes and the answer cites the matching synthetic report. | AI configuration owner |
| Clinician sharing | A separate account accepts an invitation, sees only shared records, and loses access on revocation. | Backend and mobile maintainers |
| Signed release | Install a staging-signed Android build and confirm its package identity and Google redirects. Keep signing material in the credential store. | Mobile release owner |

The [CI workflow](../.github/workflows/ci.yml) runs clean-install checks. For
hosted staging, record the environment, build, date, and smoke-test result
before inviting pilot users.
