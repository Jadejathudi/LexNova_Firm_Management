// A payment is checked within an hour, and the time is locked for other clients until then.
// Run by migrate.js on every deploy.
const STATEMENTS = [
  'ALTER TABLE booking_orders ADD COLUMN IF NOT EXISTS review_until TIMESTAMPTZ',
  // Payments already waiting get a full hour from now
  `UPDATE booking_orders SET review_until = NOW() + INTERVAL '1 hour', hold_until = LEAST(hold_until, NOW() + INTERVAL '1 hour')
    WHERE status = 'checking'`,
  // The first default, saved with the form, promised longer than a payment now waits
  "UPDATE payment_settings SET booking_message = NULL WHERE booking_message = 'Our team will get back to you within 12 hours of your booking.'",
];

module.exports = { STATEMENTS };
