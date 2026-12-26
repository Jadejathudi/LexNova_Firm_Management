require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') });

const { neon } = require('@neondatabase/serverless');

// Adds the firm's UPI details, bookings waiting for payment, and the payments clients report.
// Invoices can then belong to a matter as well as a case. No existing row is changed, and it is
// safe to run again: a database that ran an earlier version only gets what is missing.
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

  // Fees clients pay before a booking is confirmed, and who the invoice is from
  `ALTER TABLE payment_settings
    ADD COLUMN IF NOT EXISTS consultation_fee NUMERIC(10,2) NOT NULL DEFAULT 1499 CHECK (consultation_fee > 0),
    ADD COLUMN IF NOT EXISTS urgent_fee NUMERIC(10,2) NOT NULL DEFAULT 1999 CHECK (urgent_fee > 0),
    ADD COLUMN IF NOT EXISTS invoice_name TEXT,
    ADD COLUMN IF NOT EXISTS invoice_address TEXT`,

  // A consultation or urgent call the client has asked for. The booking itself, with its matter and
  // invoice, is created when the payment is confirmed. Until hold_until nobody else can take the time.
  `CREATE TABLE IF NOT EXISTS booking_orders (
    order_id TEXT PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('consultation', 'urgent')),
    user_id TEXT NOT NULL REFERENCES users(user_id),
    amount NUMERIC(10,2) NOT NULL,
    status TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment', 'checking', 'confirmed')),
    hold_until TIMESTAMPTZ NOT NULL,
    advocate_id TEXT REFERENCES advocates(advocate_id) ON DELETE SET NULL,
    scheduled_date TEXT,
    scheduled_time TEXT,
    details JSONB NOT NULL,
    session_id TEXT,
    invoice_id TEXT REFERENCES invoices(invoice_id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  'CREATE INDEX IF NOT EXISTS booking_orders_slot ON booking_orders (advocate_id, scheduled_date)',
  'CREATE INDEX IF NOT EXISTS booking_orders_user ON booking_orders (user_id)',

  // A payment is for an invoice or for a booking
  'ALTER TABLE invoice_payments ALTER COLUMN invoice_id DROP NOT NULL',
  'ALTER TABLE invoice_payments ADD COLUMN IF NOT EXISTS order_id TEXT REFERENCES booking_orders(order_id)',
  'ALTER TABLE invoice_payments DROP CONSTRAINT IF EXISTS invoice_payments_for',
  'ALTER TABLE invoice_payments ADD CONSTRAINT invoice_payments_for CHECK (invoice_id IS NOT NULL OR order_id IS NOT NULL)',
  "CREATE UNIQUE INDEX IF NOT EXISTS invoice_payments_one_waiting_order ON invoice_payments (order_id) WHERE status = 'submitted'",

  // invoices.matter_id is the filed case. light_matter_id is the matter, kept after it becomes a case.
  'ALTER TABLE invoices ALTER COLUMN matter_id DROP NOT NULL',
  `ALTER TABLE invoices
    ADD COLUMN IF NOT EXISTS light_matter_id TEXT REFERENCES matters(matter_id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS description TEXT,
    ADD COLUMN IF NOT EXISTS issued_by TEXT`,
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
