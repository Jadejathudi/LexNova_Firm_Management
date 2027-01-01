// Refunds, cancelled consultations, and records that outlive an advocate's account.
// No existing row is changed. Run by migrate.js on every deploy.
const STATEMENTS = [
  // UPI payments are on unless the managing partner turns them off
  'ALTER TABLE payment_settings ALTER COLUMN is_enabled SET DEFAULT TRUE',

  // When an advocate is deleted, clients keep their consultations. former_advocate keeps the name.
  `ALTER TABLE consultation_sessions
    ALTER COLUMN advocate_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS former_advocate TEXT,
    ADD COLUMN IF NOT EXISTS cancel_reason TEXT`,
  `ALTER TABLE consultation_requests
    ALTER COLUMN advocate_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS former_advocate TEXT`,
  'ALTER TABLE advocate_earnings ALTER COLUMN advocate_id DROP NOT NULL',

  // Money to give back for a paid booking. It is sent outside ClearCase and recorded here.
  `CREATE TABLE IF NOT EXISTS refunds (
    refund_id TEXT PRIMARY KEY,
    order_id TEXT NOT NULL UNIQUE REFERENCES booking_orders(order_id),
    amount NUMERIC(10,2) NOT NULL CHECK (amount > 0),
    reason TEXT,
    status TEXT NOT NULL DEFAULT 'due' CHECK (status IN ('due', 'refunded')),
    reference TEXT,
    created_by TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    refunded_by TEXT REFERENCES users(user_id) ON DELETE SET NULL,
    refunded_at TIMESTAMPTZ
  )`,
];

module.exports = { STATEMENTS };
