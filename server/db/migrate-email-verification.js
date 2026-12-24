require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { neon } = require('@neondatabase/serverless');

// Adds two new tables: sign-up and password reset codes, and counts of repeated attempts.
// No existing table or row is changed, and it is safe to run twice.
const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS email_codes (
    code_id TEXT PRIMARY KEY,
    purpose TEXT NOT NULL CHECK (purpose IN ('register', 'reset')),
    email TEXT NOT NULL,
    payload JSONB NOT NULL,
    code_hash TEXT NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    send_count INTEGER NOT NULL DEFAULT 1,
    last_sent_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX IF NOT EXISTS idx_email_codes_email ON email_codes (email, purpose, last_sent_at)',
  `CREATE TABLE IF NOT EXISTS request_limits (
    bucket TEXT PRIMARY KEY,
    hits INTEGER NOT NULL DEFAULT 1,
    started_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
];

async function migrate() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Add it to server/.env');
  const sql = neon(process.env.DATABASE_URL);
  await sql.transaction(STATEMENTS.map(s => sql(s)));
  console.log('Email codes and attempt limit tables are ready.');
}

if (require.main === module) {
  migrate().catch(err => {
    console.error('Email verification migration failed:', err);
    process.exit(1);
  });
}

module.exports = { STATEMENTS };
