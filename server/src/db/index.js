const { Pool: NeonPool, neonConfig } = require('@neondatabase/serverless');
neonConfig.webSocketConstructor = require('ws');
const { Pool: PgPool } = require('pg');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../../.env') });
require('dotenv').config({ path: path.join(__dirname, '../.env') });
require('dotenv').config();

let connectionString = process.env.DATABASE_URL || '';

const isLocalhost = connectionString && (connectionString.includes('localhost') || connectionString.includes('127.0.0.1'));

const pool = connectionString && !isLocalhost
  ? new NeonPool({ connectionString, connectionTimeoutMillis: 5000 })
  : new PgPool({
      connectionTimeoutMillis: 5000,
      connectionString: connectionString || 'postgresql://postgres:postgres@localhost:5432/medivault',
      ssl: isLocalhost ? false : { rejectUnauthorized: false }
    });

pool.on('error', (err) => {
  console.error('Unexpected error on idle database client', err.code || err.name);
});

async function transaction(work) {
  const client = await pool.connect();
  let releaseError;
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      releaseError = rollbackError;
    }
    throw error;
  } finally {
    client.release(releaseError);
  }
}

module.exports = {
  query: (text, params) => pool.query(text, params),
  transaction,
  pool
};
