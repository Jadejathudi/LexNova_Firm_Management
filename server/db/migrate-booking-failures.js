// Bookings that fail, which roles may check payments, and who is on call for Urgent Help.
// Run by migrate.js on every deploy.
const STATEMENTS = [
  // failed: no transaction number in time, or the payment was not found. fail_reason is what the client
  // is told; it stays empty when the client simply started another booking.
  'ALTER TABLE booking_orders DROP CONSTRAINT IF EXISTS booking_orders_status_check',
  "ALTER TABLE booking_orders ADD CONSTRAINT booking_orders_status_check CHECK (status IN ('awaiting_payment', 'checking', 'confirmed', 'failed'))",
  `ALTER TABLE booking_orders
    ADD COLUMN IF NOT EXISTS fail_reason TEXT,
    ADD COLUMN IF NOT EXISTS failed_at TIMESTAMPTZ`,
  // Bookings that ran out before this update are closed without writing to anyone about them
  "UPDATE booking_orders SET status = 'failed', failed_at = hold_until WHERE status = 'awaiting_payment' AND hold_until <= NOW()",

  `ALTER TABLE payment_settings
    ADD COLUMN IF NOT EXISTS review_roles TEXT[] NOT NULL DEFAULT ARRAY['billing'],
    ADD COLUMN IF NOT EXISTS urgent_message TEXT,
    ADD COLUMN IF NOT EXISTS booking_message TEXT,
    ADD COLUMN IF NOT EXISTS on_call_user_id TEXT REFERENCES users(user_id) ON DELETE SET NULL`,
  // UPI payments are on by default. The managing partner can turn them off again on their profile.
  'UPDATE payment_settings SET is_enabled = TRUE',
];

module.exports = { STATEMENTS };
