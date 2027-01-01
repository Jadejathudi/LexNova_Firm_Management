// The firm's UPI details, fees and invoice name, set on the managing partner's profile
// The firm's own UPI details, so clients can pay before anyone has saved anything. Every client who pays
// sees them. What the managing partner saves replaces them.
const FIRM = { payee_name: 'Clear Case Advisory Private Limited', upi_id: '9701833676@mbkns', mobile: '9701833676', qr_image: null };

// What clients are told once they have entered their transaction number
const MESSAGES = {
  urgent_message: 'Our team will get back to you within 10 minutes.',
  booking_message: 'Our team will get back to you within 12 hours of your booking.',
};

// Roles the managing partner can let check payments. The managing partner always can.
const REVIEWER_CHOICES = ['advisor', 'billing', 'reception', 'senior_advocate', 'junior_advocate'];
const reviewRoles = (s) => ['managing_partner', ...s.review_roles];

const DEFAULTS = {
  is_enabled: true, ...FIRM, ...MESSAGES, review_roles: ['billing'], on_call_user_id: null,
  consultation_fee: 1499, urgent_fee: 1999, invoice_name: null, invoice_address: null, updated_at: null,
};

// Clients can pay only when there is somewhere to pay to, even while UPI payments are switched on
const withCanPay = (s) => ({ ...s, can_pay: Boolean(s.is_enabled && s.payee_name && (s.upi_id || s.mobile || s.qr_image)) });

async function loadSettings(sql) {
  const [row] = await sql`
    SELECT is_enabled, payee_name, upi_id, mobile, qr_image, consultation_fee, urgent_fee, invoice_name, invoice_address,
           review_roles, urgent_message, booking_message, on_call_user_id, updated_at
    FROM payment_settings WHERE id = 'firm'`;
  if (!row) return withCanPay(DEFAULTS);
  const nothingSaved = !row.payee_name && !row.upi_id && !row.mobile && !row.qr_image;
  return withCanPay({
    ...row, ...(nothingSaved ? FIRM : {}),
    urgent_message: row.urgent_message || MESSAGES.urgent_message, booking_message: row.booking_message || MESSAGES.booking_message,
    consultation_fee: Number(row.consultation_fee), urgent_fee: Number(row.urgent_fee),
  });
}

// The name and address printed on an invoice. Saved with each invoice, so later changes don't alter old ones.
const issuedBy = (s) => [s.invoice_name || s.payee_name, s.invoice_address].filter(Boolean).join('\n') || null;

const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

module.exports = { loadSettings, issuedBy, inr, REVIEWER_CHOICES, reviewRoles };
