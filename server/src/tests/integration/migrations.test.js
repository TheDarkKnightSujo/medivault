const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test, after } = require('node:test');

const testDatabase = process.env.MEDIVAULT_TEST_DATABASE_URL;
assert.ok(testDatabase, 'Set MEDIVAULT_TEST_DATABASE_URL to a disposable PostgreSQL database with pgvector.');
process.env.DATABASE_URL = testDatabase;
const db = require('../../db');
const { runMigrations, assertDatabaseReady } = require('../../db/initDb');

const migrationDirectory = path.join(__dirname, '../../db/migrations');

async function createSchema(t) {
  const schema = 'migration_test_' + randomBytes(8).toString('hex');
  await db.query('CREATE SCHEMA ' + schema);
  t.after(() => db.query('DROP SCHEMA ' + schema + ' CASCADE'));

  // Limit each fixture to its own schema and share the installed vector extension.
  const transaction = work => db.transaction(async client => {
    await client.query('SET LOCAL search_path TO ' + schema + ', public');
    return work(client);
  });
  return { transaction, query: (sql, params) => transaction(client => client.query(sql, params)) };
}

after(() => db.pool.end());

test('fresh schema requires the release migration step and reapplying does no writes', async t => {
  await db.query('CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public');
  const executor = await createSchema(t);
  await assert.rejects(assertDatabaseReady({ executor }), /Run npm run db:migrate/);
  assert.deepEqual(await runMigrations({ executor }), ['0001_baseline.sql', '0002_vector_index.sql', '0003_reviewed_measurements.sql', '0004_vault_access.sql', '0005_account_recovery.sql', '0006_follow_up_reminders.sql', '0007_notifications.sql', '0008_release_safety.sql']);
  await assertDatabaseReady({ executor });
  assert.deepEqual(await runMigrations({ executor }), []);
  const result = await executor.query("SELECT count(*)::int AS count FROM users WHERE id = 'primary_user'");
  assert.equal(result.rows[0].count, 1);
});

test('baseline adopts a pre-migration schema without rewriting existing reports or sessions', async t => {
  const executor = await createSchema(t);
  const baseline = await fs.readFile(path.join(migrationDirectory, '0001_baseline.sql'), 'utf8');
  await executor.query(baseline);
  await executor.query('ALTER TABLE users ALTER COLUMN name DROP DEFAULT, ALTER COLUMN name SET NOT NULL');
  await executor.query("UPDATE users SET name = 'Legacy profile' WHERE id = 'primary_user'");
  await executor.query("INSERT INTO users (id, name, email) VALUES ('legacy-user', 'Synthetic user', 'synthetic@example.invalid')");
  await executor.query("INSERT INTO reports (id, user_id, title, lab_name, date_collected_epoch_ms) VALUES ('legacy-report', 'legacy-user', 'Existing report', 'Test lab', 1000)");
  await executor.query("INSERT INTO measurements (id, report_id, biomarker_id, val) VALUES ('legacy-value', 'legacy-report', 'hdl', 50)");
  await executor.query("INSERT INTO sessions (jti, user_id, expires_at) VALUES ('legacy-session', 'legacy-user', 1000)");
  await assert.rejects(assertDatabaseReady({ executor }), /Run npm run db:migrate/);
  await runMigrations({ executor });
  await assertDatabaseReady({ executor });
  const report = await executor.query("SELECT title, val::real FROM reports r JOIN measurements m ON m.report_id = r.id WHERE r.id = 'legacy-report'");
  assert.deepEqual(report.rows, [{ title: 'Existing report', val: 50 }]);
  const session = await executor.query("SELECT user_id FROM sessions WHERE jti = 'legacy-session'");
  assert.deepEqual(session.rows, [{ user_id: 'legacy-user' }]);
  const legacyProfile = await executor.query("SELECT name FROM users WHERE id = 'primary_user'");
  assert.deepEqual(legacyProfile.rows, [{ name: 'Legacy profile' }]);
});

test('failed migrations roll back the batch and edited migrations fail readiness', async t => {
  const executor = await createSchema(t);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'medivault-migrations-'));
  const migration = path.join(directory, '0001_synthetic.sql');
  const badMigration = path.join(directory, '0002_failure.sql');
  t.after(async () => {
    await fs.unlink(migration);
    await fs.unlink(badMigration);
    await fs.rmdir(directory);
  });
  await fs.writeFile(migration, 'CREATE TABLE transient_example (id INT);\n');
  await fs.writeFile(badMigration, 'SELECT * FROM medivault_missing_fixture;\n');
  await assert.rejects(runMigrations({ executor, directory }), /Migration 0002_failure.sql failed/);
  const result = await executor.query("SELECT to_regclass(format('%I.transient_example', current_schema())) AS relation");
  assert.equal(result.rows[0].relation, null);
  await assert.rejects(assertDatabaseReady({ executor, directory }), /Run npm run db:migrate/);

  await fs.writeFile(badMigration, 'CREATE TABLE second_example (id INT);\n');
  await runMigrations({ executor, directory });
  await fs.writeFile(migration, 'CREATE TABLE transient_example (id INT);\r\n');
  await assertDatabaseReady({ executor, directory });
  await fs.appendFile(migration, '-- Unauthorized edit to an applied migration\n');
  await assert.rejects(assertDatabaseReady({ executor, directory }), /has changed since it was applied/);
  await assert.rejects(runMigrations({ executor, directory }), /has changed since it was applied/);
});
test('upgrade preserves pre-vault reports, draft files, and whole-vault clinician grants', async t => {
  const executor = await createSchema(t);
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'medivault-before-vaults-'));
  const versions = ['0001_baseline.sql', '0002_vector_index.sql', '0003_reviewed_measurements.sql'];
  t.after(async () => {
    for (const version of versions) await fs.unlink(path.join(directory, version));
    await fs.rmdir(directory);
  });
  for (const version of versions) await fs.copyFile(path.join(migrationDirectory, version), path.join(directory, version));
  await runMigrations({ executor, directory });
  await executor.query("INSERT INTO users (id, name) VALUES ('legacy-owner', 'Legacy Owner')");
  await executor.query("INSERT INTO reports (id, user_id, title, lab_name, date_collected_epoch_ms) VALUES ('historic-report', 'legacy-owner', 'Existing Report', 'Test Lab', 1000)");
  await executor.query("INSERT INTO report_sources (report_id, filename, original_file) VALUES ('historic-report','test.pdf', decode('25504446','hex'))");
  await executor.query("INSERT INTO report_drafts (id, user_id, report_data) VALUES ('00000000-0000-4000-8000-000000000004','legacy-owner','{}')");
  await executor.query("INSERT INTO clinician_grants (id, patient_id, clinician_email) VALUES ('00000000-0000-4000-8000-000000000005','legacy-owner','provider@example.invalid')");

  assert.deepEqual(await runMigrations({ executor }), ['0004_vault_access.sql', '0005_account_recovery.sql', '0006_follow_up_reminders.sql', '0007_notifications.sql', '0008_release_safety.sql']);
  const snapshot = await executor.query(`
    SELECT v.kind, r.id, d.vault_id AS draft_vault, g.scope, g.include_future, encode(s.original_file, 'hex') AS bytes
    FROM vaults v JOIN reports r ON r.vault_id = v.id JOIN report_sources s ON s.report_id = r.id
    JOIN report_drafts d ON d.vault_id = v.id JOIN clinician_grants g ON g.vault_id = v.id
    WHERE v.id = 'legacy-owner'
  `);
  assert.deepEqual(snapshot.rows, [{
    kind: 'personal', id: 'historic-report', draft_vault: 'legacy-owner',
    scope: 'all', include_future: true, bytes: '25504446'
  }]);
});
