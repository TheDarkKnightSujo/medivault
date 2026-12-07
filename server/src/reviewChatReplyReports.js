const db = require('./db');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to the database containing the moderation queue.');
  const [action, id] = process.argv.slice(2);
  if (!action) {
    const result = await db.query('SELECT id, reason, created_at FROM chat_reply_reports ORDER BY created_at LIMIT 100');
    console.table(result.rows);
    return;
  }
  if (!['show', 'resolve'].includes(action) || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id || '')) {
    throw new Error('Use npm run chat:reports -- show <id> or npm run chat:reports -- resolve <id>.');
  }
  if (action === 'show') {
    const result = await db.query('SELECT reason, reply FROM chat_reply_reports WHERE id = $1', [id]);
    if (!result.rowCount) throw new Error('Report unavailable.');
    console.log(JSON.stringify(result.rows[0], null, 2));
  } else {
    const result = await db.query('DELETE FROM chat_reply_reports WHERE id = $1', [id]);
    console.log(result.rowCount ? 'Report removed from review queue.' : 'Report unavailable.');
  }
}

main().catch(error => {
  console.error(error.code ? 'Could not access the moderation queue (' + error.code + ').' : error.message);
  process.exitCode = 1;
}).finally(() => db.pool.end());
