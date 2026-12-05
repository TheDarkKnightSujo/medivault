const db = require('./index');
const { assertDatabaseReady, runMigrations } = require('./initDb');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to the database you intend to migrate or check.');

  if (process.argv.includes('--check')) {
    await assertDatabaseReady();
    console.log('Database migrations are current.');
  } else {
    const applied = await runMigrations();
    console.log(applied.length ? 'Applied migrations: ' + applied.join(', ') : 'Database migrations are current.');
  }
}

main().catch(error => {
  console.error('[MediVault DB]', error.message);
  process.exitCode = 1;
}).finally(() => db.pool.end());
