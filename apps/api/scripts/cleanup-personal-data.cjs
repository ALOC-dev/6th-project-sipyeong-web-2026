// Default is read-only. Scheduling and --apply require an approved deployment.
const targets = [
  ['oauth_attempts', 'state_hash', 'expires_at <= now()'],
  ['auth_sessions', 'token_hash', 'expires_at <= now()'],
  ['academic_imports', 'import_id', `created_at < now() - interval '30 days'
    AND NOT EXISTS (SELECT 1 FROM student_course_records r WHERE r.source_import_id = academic_imports.import_id)`],
];
async function cleanup(database, apply = false) {
  const result = {};
  for (const [table, key, condition] of targets) {
    // All SQL identifiers and conditions above are fixed source constants.
    if (apply) {
      const deleted = await database.query(`DELETE FROM ${table} WHERE ${key} IN
        (SELECT ${key} FROM ${table} WHERE ${condition} ORDER BY ${key} LIMIT 1000)`);
      result[table] = deleted.rowCount ?? deleted.affectedRows;
    } else {
      result[table] = (await database.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${condition}`)).rows[0].n;
    }
  }
  return result;
}
module.exports = { cleanup };
if (require.main === module) {
  const { createDatabasePool } = require('../dist/common/database');
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = createDatabasePool();
  cleanup(pool, process.argv.includes('--apply'))
    .then(result => console.log(JSON.stringify({ mode: process.argv.includes('--apply') ? 'apply' : 'dry-run', counts: result })))
    .catch(() => { console.error('Privacy cleanup failed'); process.exitCode = 1; })
    .finally(() => pool.end());
}
