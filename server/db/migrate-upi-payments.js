require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { neon } = require('@neondatabase/serverless');

// Adds two new tables: the firm's UPI details, and the payments clients report against invoices.
// No existing table or row is changed, and it is safe to run twice.
const STATEMENTS = [
  // One row only, with id 'firm'
  `CREATE TABLE IF NOT EXISTS payment_settings (
    id TEXT PRIMARY KEY CHECK (id = 'firm'),
    is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    payee_name TEXT,
    upi_id TEXT,
    mobile TEXT,
    qr_image TEXT,
    updated_by TEXT REFERENCES users(user_id),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS invoice_payments (
    payment_id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES invoices(invoice_id),
    submitted_by TEXT NOT NULL REFERENCES users(user_id),
    amount NUMERIC(12,2) NOT NULL,
    utr TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'confirmed', 'rejected')),
    reject_reason TEXT,
    reviewed_by TEXT REFERENCES users(user_id),
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  // A reference number counts once, and an invoice has one payment waiting at a time
  "CREATE UNIQUE INDEX IF NOT EXISTS invoice_payments_utr_once ON invoice_payments (utr) WHERE status <> 'rejected'",
  "CREATE UNIQUE INDEX IF NOT EXISTS invoice_payments_one_waiting ON invoice_payments (invoice_id) WHERE status = 'submitted'",
];

async function migrate() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set. Add it to server/.env');
  const sql = neon(process.env.DATABASE_URL);
  await sql.transaction(STATEMENTS.map(s => sql(s)));
  console.log('UPI payment tables are ready.');
}

if (require.main === module) {
  migrate().catch(err => {
    console.error('UPI payments migration failed:', err);
    process.exit(1);
  });
}

module.exports = { STATEMENTS };
