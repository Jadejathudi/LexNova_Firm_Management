// The firm's UPI details, fees and invoice name, set on the managing partner's profile
const DEFAULTS = {
  is_enabled: true, payee_name: null, upi_id: null, mobile: null, qr_image: null,
  consultation_fee: 1499, urgent_fee: 1999, invoice_name: null, invoice_address: null, updated_at: null,
};

// Clients can pay only when there is somewhere to pay to, even while UPI payments are switched on
const withCanPay = (s) => ({ ...s, can_pay: Boolean(s.is_enabled && s.payee_name && (s.upi_id || s.mobile || s.qr_image)) });

async function loadSettings(sql) {
  const [row] = await sql`
    SELECT is_enabled, payee_name, upi_id, mobile, qr_image, consultation_fee, urgent_fee, invoice_name, invoice_address, updated_at
    FROM payment_settings WHERE id = 'firm'`;
  if (!row) return withCanPay(DEFAULTS);
  return withCanPay({ ...row, consultation_fee: Number(row.consultation_fee), urgent_fee: Number(row.urgent_fee) });
}

// The name and address printed on an invoice. Saved with each invoice, so later changes don't alter old ones.
const issuedBy = (s) => [s.invoice_name || s.payee_name, s.invoice_address].filter(Boolean).join('\n') || null;

const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

module.exports = { loadSettings, issuedBy, inr };
