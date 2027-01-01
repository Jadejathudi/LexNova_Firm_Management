const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { notify } = require('../lib/notify');
const { loadSettings, inr, REVIEWER_CHOICES, reviewRoles } = require('../lib/paymentSettings');
const createBookings = require('../lib/bookings');
const { REFUND_ROLES } = require('../lib/sessions');
const { upiQr } = require('../lib/upiQr');

// Direct UPI payments. Clients pay the firm's own UPI ID, number or QR code outside ClearCase and
// enter the reference number (UTR). UPI does not tell us that money arrived, so an invoice becomes
// paid, or a booking confirmed, only when someone has found the payment in the firm's account: the
// managing partner, or a role they chose on their profile (billing at first). What confirming a
// booking does is in lib/bookings.js.

const MAX_QR_BYTES = 1024 * 1024;
const MAX_FEE = 100000; // most banks allow this much a day by UPI

function isQrImage(value) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  return Boolean(m) && Buffer.byteLength(m[2], 'base64') <= MAX_QR_BYTES;
}

// The settings to save, or the message to show
function readSettings(body = {}) {
  const text = (key) => String(body[key] ?? '').trim() || null;
  const s = { is_enabled: body.is_enabled === true, payee_name: text('payee_name'), upi_id: text('upi_id'), mobile: text('mobile'), qr_image: text('qr_image'),
    consultation_fee: Number(body.consultation_fee), urgent_fee: Number(body.urgent_fee), invoice_name: text('invoice_name'), invoice_address: text('invoice_address'),
    urgent_message: text('urgent_message'), booking_message: text('booking_message'), on_call_user_id: text('on_call_user_id'), review_roles: body.review_roles };
  if (s.payee_name && s.payee_name.length > 100) return { error: 'Keep the account name under 100 characters' };
  if (s.upi_id && !/^[a-zA-Z0-9._-]{2,256}@[a-zA-Z][a-zA-Z0-9]{1,63}$/.test(s.upi_id)) return { error: 'Enter a valid UPI ID, such as name@bank' };
  if (s.mobile && !/^[6-9]\d{9}$/.test(s.mobile)) return { error: 'Enter a valid 10-digit mobile number' };
  if (s.qr_image && !isQrImage(s.qr_image)) return { error: 'The QR code must be a JPG, PNG or WebP image of 1 MB or less' };
  if (s.is_enabled && !s.payee_name) return { error: 'Enter the account name clients will see in their UPI app' };
  if (s.is_enabled && !s.upi_id && !s.mobile && !s.qr_image) return { error: 'Add a QR code, UPI ID or mobile number before turning on UPI payments' };
  for (const [key, label] of [['consultation_fee', 'consultation'], ['urgent_fee', 'Urgent Help']]) {
    if (!(s[key] >= 1 && s[key] <= MAX_FEE)) return { error: `Enter a ${label} fee between ₹1 and ₹1,00,000` };
    s[key] = Math.round(s[key] * 100) / 100;
  }
  if (s.invoice_name && s.invoice_name.length > 100) return { error: 'Keep the invoice name under 100 characters' };
  if (s.invoice_address && s.invoice_address.length > 300) return { error: 'Keep the invoice address under 300 characters' };
  if ((s.urgent_message?.length || 0) > 200 || (s.booking_message?.length || 0) > 200) return { error: 'Keep each message to clients under 200 characters' };
  if (!Array.isArray(s.review_roles) || s.review_roles.some(r => !REVIEWER_CHOICES.includes(r))) return { error: 'Choose who can check payments. Refresh the page if you do not see the choices.' };
  s.review_roles = [...new Set(s.review_roles)];
  return { settings: s };
}

module.exports = function (sql) {
  const router = express.Router();
  const bookings = createBookings(sql);

  // GET /fees — what a booking costs, for the public pages
  router.get('/fees', async (req, res, next) => {
    try {
      const { can_pay, consultation_fee, urgent_fee, urgent_message, booking_message } = await loadSettings(sql);
      res.json({ enabled: can_pay, consultation_fee, urgent_fee, urgent_message, booking_message });
    } catch (err) { next(err); }
  });

  router.use(authenticateToken);

  // GET /pay-to — the firm's UPI details for the Pay icon, which everyone signed in sees; null while UPI is off
  router.get('/pay-to', async (req, res, next) => {
    try {
      const { can_pay, payee_name, upi_id, mobile, qr_image } = await loadSettings(sql);
      res.json({ pay_to: can_pay ? { payee_name, upi_id, mobile, qr_image } : null });
    } catch (err) { next(err); }
  });

  const audit = (req, action, type, id) =>
    sql`INSERT INTO audit_logs (log_id, actor_id, action, resource_type, resource_id, ip_address) VALUES (${uuidv4()}, ${req.user.user_id}, ${action}, ${type}, ${id}, ${req.ip})`;

  const peopleWith = async (roles) =>
    (await sql`SELECT user_id FROM users WHERE is_active = 1 AND role = ANY(${roles})`).map(u => u.user_id);
  const reviewers = async () => peopleWith(reviewRoles(await loadSettings(sql)));

  // Read every time, so a change by the managing partner counts at once
  const canReview = async (user) => user.role === 'managing_partner'
    || (REVIEWER_CHOICES.includes(user.role) && reviewRoles(await loadSettings(sql)).includes(user.role));
  const requireReviewer = async (req, res, next) => {
    try {
      if (await canReview(req.user)) return next();
      res.status(403).json({ error: 'Your role cannot check payments. The managing partner can change this on their profile.' });
    } catch (err) { next(err); }
  };

  // GET /access — whether to show this person the payments page
  router.get('/access', async (req, res, next) => {
    try { res.json({ can_review: await canReview(req.user) }); } catch (err) { next(err); }
  });

  // The invoice when it belongs to this client and has been sent to them
  async function findOwnInvoice(user, invoiceId) {
    const [invoice] = await sql`
      SELECT i.*, COALESCE(k.matter_number, m.matter_ref) AS matter_number, COALESCE(k.title, m.title) AS matter_title
      FROM invoices i
      JOIN clients c ON i.client_id = c.client_id
      LEFT JOIN cases k ON i.matter_id = k.matter_id
      LEFT JOIN matters m ON i.light_matter_id = m.matter_id
      WHERE i.invoice_id = ${invoiceId} AND c.user_id = ${user.user_id} AND i.status <> 'draft'`;
    return invoice;
  }

  // is_held is for pages opened before seconds_left was added: without it they call every booking expired
  async function findOwnOrder(user, orderId) {
    const [order] = await sql`
      SELECT o.*, o.hold_until > NOW() AS is_held, GREATEST(0, EXTRACT(EPOCH FROM o.hold_until - NOW()))::int AS seconds_left, u.full_name AS advocate_name
      FROM booking_orders o
      LEFT JOIN advocates a ON a.advocate_id = o.advocate_id
      LEFT JOIN users u ON u.user_id = a.user_id
      WHERE o.order_id = ${orderId} AND o.user_id = ${user.user_id}`;
    return order;
  }

  // The UPI details a client pays to, or null while UPI payments are off or have no details yet
  // qr_made: the QR code was made here for this amount, not uploaded by the managing partner
  async function payTo(amount, note) {
    const { can_pay, payee_name, upi_id, mobile, qr_image } = await loadSettings(sql);
    if (!can_pay) return null;
    const made = !qr_image && upi_id ? upiQr({ payee_name, upi_id }, amount, note) : null;
    return { payee_name, upi_id, mobile, qr_image: qr_image || made, qr_made: Boolean(made) };
  }

  const readUtr = (body) => {
    const utr = String(body?.utr ?? '').replace(/\s/g, '');
    return /^\d{12}$/.test(utr) ? utr : null;
  };
  const BAD_UTR = 'Enter the 12-digit UPI transaction number (UTR) from your UPI app';

  // Turns the payment table's own rules into messages
  function sendPaymentError(err, res, next) {
    if (err.code === '23505' && String(err.constraint).startsWith('invoice_payments_')) {
      const waiting = err.constraint !== 'invoice_payments_utr_once';
      return res.status(409).json({ error: waiting ? 'We are already checking your payment' : 'That transaction number has already been used. Please check it and try again.' });
    }
    if (err.status) return res.status(err.status).json({ error: err.message, ...err.extra });
    next(err);
  }

  // GET /settings — the firm's UPI details, for the managing partner's profile
  router.get('/settings', requireRole('managing_partner'), async (req, res, next) => {
    try { res.json(await loadSettings(sql)); } catch (err) { next(err); }
  });

  // PUT /settings
  router.put('/settings', requireRole('managing_partner'), async (req, res, next) => {
    const { settings: s, error } = readSettings(req.body);
    if (error) return res.status(400).json({ error });
    try {
      if (s.on_call_user_id) {
        const [advocate] = await sql`SELECT 1 FROM users WHERE user_id = ${s.on_call_user_id} AND is_active = 1 AND role IN ('senior_advocate', 'junior_advocate')`;
        if (!advocate) return res.status(400).json({ error: 'The advocate on call is no longer on the team. Choose another one.' });
      }
      await sql.transaction([
        sql`
          INSERT INTO payment_settings (id, is_enabled, payee_name, upi_id, mobile, qr_image, consultation_fee, urgent_fee, invoice_name, invoice_address,
            review_roles, urgent_message, booking_message, on_call_user_id, updated_by)
          VALUES ('firm', ${s.is_enabled}, ${s.payee_name}, ${s.upi_id}, ${s.mobile}, ${s.qr_image}, ${s.consultation_fee}, ${s.urgent_fee}, ${s.invoice_name}, ${s.invoice_address},
            ${s.review_roles}, ${s.urgent_message}, ${s.booking_message}, ${s.on_call_user_id}, ${req.user.user_id})
          ON CONFLICT (id) DO UPDATE SET
            is_enabled = EXCLUDED.is_enabled, payee_name = EXCLUDED.payee_name, upi_id = EXCLUDED.upi_id,
            mobile = EXCLUDED.mobile, qr_image = EXCLUDED.qr_image,
            consultation_fee = EXCLUDED.consultation_fee, urgent_fee = EXCLUDED.urgent_fee,
            invoice_name = EXCLUDED.invoice_name, invoice_address = EXCLUDED.invoice_address,
            review_roles = EXCLUDED.review_roles, urgent_message = EXCLUDED.urgent_message, booking_message = EXCLUDED.booking_message,
            on_call_user_id = EXCLUDED.on_call_user_id, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
        audit(req, 'UPDATE_PAYMENT_SETTINGS', 'payment_settings', 'firm'),
      ]);
      // These details decide where clients' money goes, so a change nobody expected must be noticed
      await notify(sql, await peopleWith(['managing_partner']), {
        title: 'Payment details changed', type: 'account', path: '/profile', button: 'Check the details',
        message: `${req.user.full_name} changed the payment details, such as the UPI ID clients pay to, the fees, who can check payments or who is on call. If you did not expect this, check them now.`,
      });
      res.json(await loadSettings(sql));
    } catch (err) { next(err); }
  });

  // GET /mine — whether UPI is on, the latest payment for each of the client's invoices, and the
  // bookings that are waiting for a payment or being checked
  router.get('/mine', requireRole('client'), async (req, res, next) => {
    try {
      await bookings.failExpired();
      const [settings, payments, orders] = await Promise.all([
        loadSettings(sql),
        sql`
          SELECT DISTINCT ON (p.invoice_id) p.invoice_id, p.status
          FROM invoice_payments p
          JOIN invoices i ON p.invoice_id = i.invoice_id
          JOIN clients c ON i.client_id = c.client_id
          WHERE c.user_id = ${req.user.user_id}
          ORDER BY p.invoice_id, p.created_at DESC`,
        sql`
          SELECT o.order_id, o.kind, o.amount, o.status, o.scheduled_date, o.scheduled_time, o.fail_reason, u.full_name AS advocate_name
          FROM booking_orders o
          LEFT JOIN advocates a ON a.advocate_id = o.advocate_id
          LEFT JOIN users u ON u.user_id = a.user_id
          WHERE o.user_id = ${req.user.user_id} AND (o.status IN ('checking', 'awaiting_payment')
            OR (o.status = 'failed' AND o.fail_reason IS NOT NULL AND o.failed_at > NOW() - INTERVAL '3 days'))
          ORDER BY o.created_at DESC`,
      ]);
      res.json({ enabled: settings.can_pay, orders, payments: Object.fromEntries(payments.map(p => [p.invoice_id, p.status])) });
    } catch (err) { next(err); }
  });

  // GET /invoice/:id — everything the client's payment page shows
  router.get('/invoice/:id', requireRole('client'), async (req, res, next) => {
    try {
      const invoice = await findOwnInvoice(req.user, req.params.id);
      if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
      const [pay_to, [payment]] = await Promise.all([
        payTo(invoice.total_amount, invoice.invoice_number),
        sql`SELECT utr, status, reject_reason, created_at FROM invoice_payments WHERE invoice_id = ${invoice.invoice_id} ORDER BY created_at DESC LIMIT 1`,
      ]);
      res.json({ invoice, payment: payment || null, pay_to });
    } catch (err) { next(err); }
  });

  // POST /invoice/:id — the client has paid and enters the reference number
  router.post('/invoice/:id', requireRole('client'), async (req, res, next) => {
    const utr = readUtr(req.body);
    if (!utr) return res.status(400).json({ error: BAD_UTR });
    try {
      const invoice = await findOwnInvoice(req.user, req.params.id);
      if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
      if (!['sent', 'overdue'].includes(invoice.status)) return res.status(409).json({ error: `This invoice is already ${invoice.status}` });

      // Accepted even if UPI was turned off a moment ago: the client may already have paid
      await sql`
        INSERT INTO invoice_payments (payment_id, invoice_id, submitted_by, amount, utr)
        VALUES (${uuidv4()}, ${invoice.invoice_id}, ${req.user.user_id}, ${Number(invoice.total_amount).toFixed(2)}, ${utr})`;
      await notify(sql, await reviewers(), {
        title: 'UPI payment to check', type: 'invoice', path: '/crm/payments', button: 'Check the payment',
        message: `${req.user.full_name} says they paid ${inr(invoice.total_amount)} for ${invoice.invoice_number}. UTR ${utr}. Check that it reached your account.`,
      });
      res.status(201).json({ status: 'submitted' });
    } catch (err) { sendPaymentError(err, res, next); }
  });

  // GET /order/:id — everything the page for paying before a booking shows
  router.get('/order/:id', requireRole('client'), async (req, res, next) => {
    try {
      await bookings.failExpired(req.params.id);
      const order = await findOwnOrder(req.user, req.params.id);
      if (!order) return res.status(404).json({ error: 'Booking not found' });
      const [settings, pay_to, [payment]] = await Promise.all([
        loadSettings(sql),
        payTo(order.amount, order.kind === 'urgent' ? 'Urgent help' : 'Consultation'),
        sql`SELECT utr, status, reject_reason, created_at FROM invoice_payments WHERE order_id = ${order.order_id} ORDER BY created_at DESC LIMIT 1`,
      ]);
      res.json({ order, payment: payment || null, pay_to, reply_message: order.kind === 'urgent' ? settings.urgent_message : settings.booking_message });
    } catch (err) { next(err); }
  });

  // POST /order/:id — the client has paid for a booking and enters the reference number
  router.post('/order/:id', requireRole('client'), async (req, res, next) => {
    const utr = readUtr(req.body);
    if (!utr) return res.status(400).json({ error: BAD_UTR });
    try {
      const order = await findOwnOrder(req.user, req.params.id);
      if (!order) return res.status(404).json({ error: 'Booking not found' });
      await bookings.reportPayment(order, req.user.user_id, utr);
      const urgent = order.kind === 'urgent';
      await notify(sql, await reviewers(), {
        email: !urgent, // urgent help alerts the team in the app only
        title: urgent ? 'Urgent Help payment to check' : 'Consultation payment to check', type: 'invoice', path: '/crm/payments', button: 'Check the payment',
        message: `${req.user.full_name} says they paid ${inr(order.amount)} for ${urgent ? 'urgent help' : `a consultation with ${order.advocate_name || 'an advocate'}`}. UTR ${utr}. ${urgent ? 'They are waiting for our call, so please check it now.' : 'The time is held for 1 hour. Check the payment before then, or the booking fails.'}`,
      });
      res.status(201).json({ status: 'submitted' });
    } catch (err) { sendPaymentError(err, res, next); }
  });

  // POST /order/:id/failed — the payment failed, or the client's app shows no transaction number
  router.post('/order/:id/failed', requireRole('client'), async (req, res, next) => {
    try {
      await bookings.giveUp(req.params.id, req.user.user_id);
      res.json({ status: 'failed' });
    } catch (err) { sendPaymentError(err, res, next); }
  });

  // GET / — payments clients have reported, those waiting first
  router.get('/', requireReviewer, async (req, res, next) => {
    try {
      res.json(await sql`
        SELECT p.payment_id, p.invoice_id, p.amount, p.utr, p.status, p.reject_reason, p.reviewed_at, p.created_at,
               i.invoice_number, u.full_name AS client_name, r.full_name AS reviewed_by_name,
               o.order_id, o.kind, o.status AS order_status, o.review_until, o.scheduled_date, o.scheduled_time, o.details->>'phone' AS phone,
               jsonb_build_object('phone', o.details->>'phone') AS details, -- for pages opened before phone was added
               au.full_name AS advocate_name
        FROM invoice_payments p
        JOIN users u ON p.submitted_by = u.user_id
        LEFT JOIN invoices i ON p.invoice_id = i.invoice_id
        LEFT JOIN booking_orders o ON p.order_id = o.order_id
        LEFT JOIN advocates a ON o.advocate_id = a.advocate_id
        LEFT JOIN users au ON a.user_id = au.user_id
        LEFT JOIN users r ON p.reviewed_by = r.user_id
        ORDER BY (p.status = 'submitted') DESC, p.created_at DESC
        LIMIT 200`);
    } catch (err) { next(err); }
  });

  // GET /refunds — money to give back for cancelled bookings, those still to send first
  router.get('/refunds', requireRole(...REFUND_ROLES), async (req, res, next) => {
    try {
      res.json(await sql`
        SELECT f.*, o.scheduled_date, o.scheduled_time, u.full_name AS client_name, u.phone AS client_phone,
               i.invoice_number, p.utr, b.full_name AS refunded_by_name
        FROM refunds f
        JOIN booking_orders o ON o.order_id = f.order_id
        JOIN users u ON u.user_id = o.user_id
        LEFT JOIN invoices i ON i.invoice_id = o.invoice_id
        LEFT JOIN invoice_payments p ON p.order_id = o.order_id AND p.status = 'confirmed'
        LEFT JOIN users b ON b.user_id = f.refunded_by
        ORDER BY (f.status = 'due') DESC, f.created_at DESC
        LIMIT 200`);
    } catch (err) { next(err); }
  });

  // PATCH /refunds/:id — { reference }: the money has been sent to the client
  router.patch('/refunds/:id', requireRole(...REFUND_ROLES), async (req, res, next) => {
    const reference = String(req.body?.reference ?? '').trim();
    if (!reference) return res.status(400).json({ error: 'Enter the reference number of the refund' });
    if (reference.length > 100) return res.status(400).json({ error: 'Keep the reference under 100 characters' });
    try {
      const [refund] = await sql`
        UPDATE refunds f SET status = 'refunded', reference = ${reference}, refunded_by = ${req.user.user_id}, refunded_at = NOW()
        FROM booking_orders o
        WHERE f.refund_id = ${req.params.id} AND f.status = 'due' AND o.order_id = f.order_id
        RETURNING f.amount, o.user_id`;
      if (!refund) return res.status(409).json({ error: 'This refund has already been recorded' });
      await audit(req, 'RECORD_REFUND', 'refund', req.params.id);
      await notify(sql, refund.user_id, {
        title: 'Refund sent', type: 'invoice', path: '/dashboard', button: 'Open dashboard',
        message: `We have sent your refund of ${inr(refund.amount)}. Reference: ${reference}. Please contact us if it does not reach your account.`,
      });
      res.json({ message: 'Refund recorded' });
    } catch (err) { next(err); }
  });

  // PATCH /:id — { status: 'confirmed' } or { status: 'rejected', reason }.
  // For a consultation whose time was lost, confirm with { new_date, new_time } agreed with the client.
  router.patch('/:id', requireReviewer, async (req, res, next) => {
    const { status } = req.body || {};
    const reason = String(req.body?.reason ?? '').trim();
    if (!['confirmed', 'rejected'].includes(status)) return res.status(400).json({ error: 'Invalid status' });
    if (status === 'rejected' && !reason) return res.status(400).json({ error: 'Tell the client why the payment was not accepted' });
    if (reason.length > 300) return res.status(400).json({ error: 'Keep the reason under 300 characters' });
    try {
      const [payment] = await sql`SELECT * FROM invoice_payments WHERE payment_id = ${req.params.id}`;
      if (!payment) return res.status(404).json({ error: 'Payment not found' });
      if (payment.status !== 'submitted') return res.status(409).json({ error: 'This payment has already been checked' });
      if (payment.order_id) {
        const { new_date, new_time } = req.body;
        if (status === 'confirmed') await bookings.confirmPayment(payment, req.user.user_id, new_date || new_time ? { date: new_date, time: new_time } : null);
        else await bookings.rejectPayment(payment.payment_id, req.user.user_id, reason);
        await audit(req, status === 'confirmed' ? 'CONFIRM_PAYMENT' : 'REJECT_PAYMENT', 'invoice_payment', req.params.id);
        return res.json({ message: 'Payment updated' });
      }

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
    } catch (err) { sendPaymentError(err, res, next); }
  });

  return router;
};
