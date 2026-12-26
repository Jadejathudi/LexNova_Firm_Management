const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { notify } = require('../lib/notify');

// Direct UPI payments. Clients pay the firm's own UPI ID, number or QR code outside ClearCase and
// enter the reference number (UTR). UPI does not tell us that money arrived, so an invoice becomes
// paid only when the managing partner or billing has found the payment in the firm's account.

const REVIEW_ROLES = ['managing_partner', 'billing'];
const MAX_QR_BYTES = 1024 * 1024;

const inr = (n) => `₹${Number(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function isQrImage(value) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  return Boolean(m) && Buffer.byteLength(m[2], 'base64') <= MAX_QR_BYTES;
}

// The settings to save, or the message to show
function readSettings(body = {}) {
  const text = (key) => String(body[key] ?? '').trim() || null;
  const s = { is_enabled: body.is_enabled === true, payee_name: text('payee_name'), upi_id: text('upi_id'), mobile: text('mobile'), qr_image: text('qr_image') };
  if (s.payee_name && s.payee_name.length > 100) return { error: 'Keep the account name under 100 characters' };
  if (s.upi_id && !/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(s.upi_id)) return { error: 'Enter a valid UPI ID, such as name@bank' };
  if (s.mobile && !/^[6-9]\d{9}$/.test(s.mobile)) return { error: 'Enter a valid 10-digit mobile number' };
  if (s.qr_image && !isQrImage(s.qr_image)) return { error: 'The QR code must be a JPG, PNG or WebP image of 1 MB or less' };
  if (s.is_enabled && !s.payee_name) return { error: 'Enter the account name clients will see in their UPI app' };
  if (s.is_enabled && !s.upi_id && !s.mobile && !s.qr_image) return { error: 'Add a QR code, UPI ID or mobile number before turning on UPI payments' };
  return { settings: s };
}

module.exports = function (sql) {
  const router = express.Router();
  router.use(authenticateToken);

  const audit = (req, action, type, id) =>
    sql`INSERT INTO audit_logs (log_id, actor_id, action, resource_type, resource_id, ip_address) VALUES (${uuidv4()}, ${req.user.user_id}, ${action}, ${type}, ${id}, ${req.ip})`;

  async function loadSettings() {
    const [row] = await sql`SELECT is_enabled, payee_name, upi_id, mobile, qr_image, updated_at FROM payment_settings WHERE id = 'firm'`;
    return row || { is_enabled: false, payee_name: null, upi_id: null, mobile: null, qr_image: null, updated_at: null };
  }

  const peopleWith = async (roles) =>
    (await sql`SELECT user_id FROM users WHERE is_active = 1 AND role = ANY(${roles})`).map(u => u.user_id);

  // The invoice when it belongs to this client and has been sent to them
  async function findOwnInvoice(user, invoiceId) {
    const [invoice] = await sql`
      SELECT i.*, m.matter_number, m.title AS matter_title
      FROM invoices i
      JOIN clients c ON i.client_id = c.client_id
      JOIN cases m ON i.matter_id = m.matter_id
      WHERE i.invoice_id = ${invoiceId} AND c.user_id = ${user.user_id} AND i.status <> 'draft'`;
    return invoice;
  }

  // GET /settings — the firm's UPI details, for the managing partner's profile
  router.get('/settings', requireRole('managing_partner'), async (req, res, next) => {
    try { res.json(await loadSettings()); } catch (err) { next(err); }
  });

  // PUT /settings
  router.put('/settings', requireRole('managing_partner'), async (req, res, next) => {
    const { settings: s, error } = readSettings(req.body);
    if (error) return res.status(400).json({ error });
    try {
      await sql.transaction([
        sql`
          INSERT INTO payment_settings (id, is_enabled, payee_name, upi_id, mobile, qr_image, updated_by)
          VALUES ('firm', ${s.is_enabled}, ${s.payee_name}, ${s.upi_id}, ${s.mobile}, ${s.qr_image}, ${req.user.user_id})
          ON CONFLICT (id) DO UPDATE SET
            is_enabled = EXCLUDED.is_enabled, payee_name = EXCLUDED.payee_name, upi_id = EXCLUDED.upi_id,
            mobile = EXCLUDED.mobile, qr_image = EXCLUDED.qr_image, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        audit(req, 'UPDATE_PAYMENT_SETTINGS', 'payment_settings', 'firm'),
      ]);
      // These details decide where clients' money goes, so a change nobody expected must be noticed
      await notify(sql, await peopleWith(['managing_partner']), {
        title: 'UPI payment details changed', type: 'account', path: '/profile', button: 'Check the details',
        message: `${req.user.full_name} changed the UPI details clients pay to. If you did not expect this, check them now.`,
      });
      res.json(await loadSettings());
    } catch (err) { next(err); }
  });

  // GET /mine — whether UPI is on, and the latest payment for each of the client's invoices
  router.get('/mine', requireRole('client'), async (req, res, next) => {
    try {
      const [settings, payments] = await Promise.all([
        sql`SELECT is_enabled FROM payment_settings WHERE id = 'firm'`,
        sql`
          SELECT DISTINCT ON (p.invoice_id) p.invoice_id, p.status
          FROM invoice_payments p
          JOIN invoices i ON p.invoice_id = i.invoice_id
          JOIN clients c ON i.client_id = c.client_id
          WHERE c.user_id = ${req.user.user_id}
          ORDER BY p.invoice_id, p.created_at DESC`,
      ]);
      res.json({ enabled: Boolean(settings[0]?.is_enabled), payments: Object.fromEntries(payments.map(p => [p.invoice_id, p.status])) });
    } catch (err) { next(err); }
  });

  // GET /invoice/:id — everything the client's payment page shows
  router.get('/invoice/:id', requireRole('client'), async (req, res, next) => {
    try {
      const invoice = await findOwnInvoice(req.user, req.params.id);
      if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
      const [settings, [payment]] = await Promise.all([
        loadSettings(),
        sql`SELECT utr, status, reject_reason, created_at FROM invoice_payments WHERE invoice_id = ${invoice.invoice_id} ORDER BY created_at DESC LIMIT 1`,
      ]);
      const { is_enabled, updated_at, ...pay_to } = settings;
      res.json({ invoice, payment: payment || null, pay_to: is_enabled ? pay_to : null });
    } catch (err) { next(err); }
  });

  // POST /invoice/:id — the client has paid and enters the reference number
  router.post('/invoice/:id', requireRole('client'), async (req, res, next) => {
    const utr = String(req.body?.utr ?? '').replace(/\s/g, '');
    if (!/^\d{12}$/.test(utr)) return res.status(400).json({ error: 'Enter the 12-digit UPI reference number (UTR) from your UPI app' });
    try {
      const invoice = await findOwnInvoice(req.user, req.params.id);
      if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
      if (!['sent', 'overdue'].includes(invoice.status)) return res.status(409).json({ error: `This invoice is already ${invoice.status}` });

      // Accepted even if UPI was turned off a moment ago: the client may already have paid
      await sql`
        INSERT INTO invoice_payments (payment_id, invoice_id, submitted_by, amount, utr)
        VALUES (${uuidv4()}, ${invoice.invoice_id}, ${req.user.user_id}, ${Number(invoice.total_amount).toFixed(2)}, ${utr})`;
      await notify(sql, await peopleWith(REVIEW_ROLES), {
        title: 'UPI payment to check', type: 'invoice', path: '/crm/finance', button: 'Check the payment',
        message: `${req.user.full_name} says they paid ${inr(invoice.total_amount)} for ${invoice.invoice_number}. UTR ${utr}. Check that it reached your account.`,
      });
      res.status(201).json({ status: 'submitted' });
    } catch (err) {
      if (err.code === '23505') {
        const waiting = err.constraint === 'invoice_payments_one_waiting';
        return res.status(409).json({ error: waiting ? 'We are already checking a payment for this invoice' : 'That reference number has already been used. Please check it and try again.' });
      }
      next(err);
    }
  });

  // GET / — payments clients have reported, those waiting first
  router.get('/', requireRole(...REVIEW_ROLES), async (req, res, next) => {
    try {
      res.json(await sql`
        SELECT p.payment_id, p.invoice_id, p.amount, p.utr, p.status, p.reject_reason, p.reviewed_at, p.created_at,
               i.invoice_number, c.full_name AS client_name, r.full_name AS reviewed_by_name
        FROM invoice_payments p
        JOIN invoices i ON p.invoice_id = i.invoice_id
        JOIN clients c ON i.client_id = c.client_id
        LEFT JOIN users r ON p.reviewed_by = r.user_id
        ORDER BY (p.status = 'submitted') DESC, p.created_at DESC
        LIMIT 200`);
    } catch (err) { next(err); }
  });

  // PATCH /:id — { status: 'confirmed' } or { status: 'rejected', reason }
  router.patch('/:id', requireRole(...REVIEW_ROLES), async (req, res, next) => {
    const { status } = req.body || {};
    const reason = String(req.body?.reason ?? '').trim();
    if (!['confirmed', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    if (status === 'rejected' && !reason) return res.status(400).json({ error: 'Tell the client why the payment was not accepted' });
    if (reason.length > 300) return res.status(400).json({ error: 'Keep the reason under 300 characters' });
    try {
      // One statement, so a payment is never confirmed without its invoice being marked paid
      const [done] = await sql`
        WITH reviewed AS (
          UPDATE invoice_payments
          SET status = ${status}, reject_reason = ${status === 'rejected' ? reason : null}, reviewed_by = ${req.user.user_id}, reviewed_at = NOW()
          WHERE payment_id = ${req.params.id} AND status = 'submitted'
          RETURNING invoice_id, submitted_by, amount, status
        ), paid AS (
          UPDATE invoices SET status = 'paid', paid_at = COALESCE(paid_at, NOW())
          WHERE invoice_id IN (SELECT invoice_id FROM reviewed WHERE status = 'confirmed')
        )
        SELECT r.*, i.invoice_number FROM reviewed r JOIN invoices i ON r.invoice_id = i.invoice_id`;
      if (!done) return res.status(409).json({ error: 'This payment has already been checked' });

      await audit(req, status === 'confirmed' ? 'CONFIRM_PAYMENT' : 'REJECT_PAYMENT', 'invoice_payment', req.params.id);
      await notify(sql, done.submitted_by, {
        type: 'invoice', path: `/pay/${done.invoice_id}`, button: 'View invoice',
        ...(status === 'confirmed'
          ? { title: 'Payment received', message: `We received your payment of ${inr(done.amount)} for ${done.invoice_number}. Thank you.` }
          : { title: 'Payment not confirmed', message: `We could not confirm your payment for ${done.invoice_number}: ${reason}` }),
      });
      res.json({ message: 'Payment updated' });
    } catch (err) { next(err); }
  });

  return router;
};
