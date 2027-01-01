require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { neon } = require('@neondatabase/serverless');

// Brings the database up to date. Vercel runs this on every deploy ("vercel-build" in package.json),
// before the new version goes live, against the DATABASE_URL of that environment.
// Each step runs once per database and is remembered in applied_migrations.
// To change the database later, add a new file with STATEMENTS and list it here; don't edit an old one.
const MIGRATIONS = ['migrate-email-verification', 'migrate-upi-payments', 'migrate-production-fixes', 'migrate-booking-failures', 'migrate-review-time'];

async function migrate() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const sql = neon(process.env.DATABASE_URL);
  await sql`CREATE TABLE IF NOT EXISTS applied_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`;
  const applied = new Set((await sql`SELECT name FROM applied_migrations`).map(row => row.name));

  for (const name of MIGRATIONS.filter(m => !applied.has(m))) {
    // All of a step or none of it, and one deploy at a time
    await sql.transaction([
      sql`SELECT pg_advisory_xact_lock(hashtext('applied_migrations'))`,
      ...require(`./${name}`).STATEMENTS.map(s => sql(s)),
      sql`INSERT INTO applied_migrations (name) VALUES (${name}) ON CONFLICT (name) DO NOTHING`,
    ]);
    console.log(`Database updated: ${name}`);
  }
  console.log('The database is up to date.');
}

if (require.main === module) {
  // A failure stops the deploy, so the version already live keeps running
  migrate().catch(err => {
    console.error('Database update failed:', err);
    process.exit(1);
  });
}

module.exports = { migrate };
