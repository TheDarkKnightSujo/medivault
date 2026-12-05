const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const db = require('./index');

const migrationsDirectory = path.join(__dirname, 'migrations');
const migrationLock = 0x4d564442;
const needsMigration = 'Run npm run db:migrate against this database before starting the API.';

function readMigrations(directory) {
  const filenames = fs.readdirSync(directory).filter(name => name.endsWith('.sql')).sort();
  if (!filenames.length || filenames.some(name => !/^\d{4}_[a-z0-9_]+\.sql$/.test(name))
    || new Set(filenames.map(name => name.slice(0, 4))).size !== filenames.length) {
    throw new Error('Expected uniquely numbered SQL migrations.');
  }

  return filenames.map(name => {
    // Windows checkouts and Linux runners must derive the same checksum.
    const sql = fs.readFileSync(path.join(directory, name), 'utf8').replace(/\r\n/g, '\n');
    return { name, sql, checksum: createHash('sha256').update(sql).digest('hex') };
  });
}

async function appliedMigrations(executor) {
  const { rows } = await executor.query('SELECT name, checksum FROM medivault_schema_migrations ORDER BY name');
  return new Map(rows.map(row => [row.name, row.checksum]));
}

function pendingMigrations(migrations, applied) {
  return migrations.filter(migration => {
    const checksum = applied.get(migration.name);
    if (checksum && checksum !== migration.checksum) {
      throw new Error('Migration ' + migration.name + ' has changed since it was applied. Restore the original file and add a new migration.');
    }
    return !checksum;
  });
}

async function runMigrations({ executor = db, directory = migrationsDirectory } = {}) {
  const migrations = readMigrations(directory);
  return executor.transaction(async client => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [migrationLock]);
    await client.query(`
      CREATE TABLE IF NOT EXISTS medivault_schema_migrations (
        name TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);
    const applied = await appliedMigrations(client);
    const known = new Set(migrations.map(migration => migration.name));
    const unknown = [...applied.keys()].find(name => !known.has(name));
    if (unknown) throw new Error('Database already has unknown migration ' + unknown + '. Run the migration command from the matching or newer release.');

    const pending = pendingMigrations(migrations, applied);
    const lastApplied = [...applied.keys()].at(-1);
    if (lastApplied && pending.some(migration => migration.name < lastApplied)) {
      throw new Error('A pending migration is older than ' + lastApplied + '. Add migrations in increasing order.');
    }

    for (const { name, sql, checksum } of pending) {
      try {
        await client.query(sql);
        await client.query('INSERT INTO medivault_schema_migrations (name, checksum) VALUES ($1, $2)', [name, checksum]);
      } catch (error) {
        throw new Error('Migration ' + name + ' failed: ' + error.message, { cause: error });
      }
    }
    return pending.map(migration => migration.name);
  });
}

async function assertDatabaseReady({ executor = db, directory = migrationsDirectory } = {}) {
  const migrations = readMigrations(directory);
  let applied;
  try {
    const result = await executor.query("SELECT to_regclass(format('%I.medivault_schema_migrations', current_schema())) AS ledger");
    if (!result.rows[0].ledger) throw new Error(needsMigration);
    applied = await appliedMigrations(executor);
  } catch (error) {
    if (error.code === '42P01') throw new Error(needsMigration, { cause: error });
    throw error;
  }

  const pending = pendingMigrations(migrations, applied);
  if (pending.length) throw new Error('Pending migrations: ' + pending.map(migration => migration.name).join(', ') + '. ' + needsMigration);
}

// The standalone database checks use a boolean readiness result.
async function initDb() {
  try {
    await assertDatabaseReady();
    return true;
  } catch (error) {
    console.error('[MediVault DB]', error.message);
    return false;
  }
}

module.exports = { runMigrations, assertDatabaseReady, initDb };
