const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { insertWithNumber } = require('../lib/numbering');
const { notify } = require('../lib/notify');
const { loadSettings, issuedBy } = require('../lib/paymentSettings');
const { findInvoice, invoicePdf, invoiceAttachment } = require('../lib/invoicePdf');
const markOverdue = require('../lib/overdue');
const { isRealDate, todayInIndia } = require('../lib/slots');
const { fail } = require('../lib/errors');

// An invoice belongs to a filed case (matter_id), a matter (light_matter_id), or both once the matter is a case

// What an invoice can become. A paid one stays paid: money sent back is recorded as a refund.
const NEXT_STATUS = {
  draft: ['sent', 'paid', 'waived'],
  sent: ['draft', 'paid', 'waived'],
  overdue: ['paid', 'waived'],
  waived: ['draft'],
  paid: [],
};

module.exports = function (sql) {
  const router = express.Router();

  // GET /api/invoices
  router.get('/', authenticateToken, async (req, res) => {
    try {
      await markOverdue(sql);
      let invoices;
      if (req.user.role === 'managing_partner' || req.user.role === 'billing') {
        invoices = await sql`
          SELECT i.*, COALESCE(k.matter_number, m.matter_ref) as matter_number, COALESCE(k.title, m.title) as matter_title, c.full_name as client_name,
                 rf.status as refund_status, rf.amount as refund_amount
          FROM invoices i
          LEFT JOIN cases k ON i.matter_id = k.matter_id
          LEFT JOIN matters m ON i.light_matter_id = m.matter_id
          JOIN clients c ON i.client_id = c.client_id
          LEFT JOIN booking_orders o ON o.invoice_id = i.invoice_id
          LEFT JOIN refunds rf ON rf.order_id = o.order_id
          ORDER BY i.created_at DESC
        `;
      } else if (req.user.role === 'senior_advocate') {
        invoices = await sql`
          SELECT i.*, m.matter_number, m.title as matter_title
          FROM invoices i
          JOIN cases m ON i.matter_id = m.matter_id
          JOIN matter_assignments ma ON m.matter_id = ma.matter_id
          WHERE ma.advocate_id = ${req.user.user_id} AND ma.is_active = 1
          ORDER BY i.created_at DESC
        `;
      } else if (req.user.role === 'client') {
        invoices = await sql`
          SELECT i.*, COALESCE(k.matter_number, m.matter_ref) as matter_number, COALESCE(k.title, m.title) as matter_title
          FROM invoices i
          LEFT JOIN cases k ON i.matter_id = k.matter_id
          LEFT JOIN matters m ON i.light_matter_id = m.matter_id
          JOIN clients c ON i.client_id = c.client_id
          WHERE c.user_id = ${req.user.user_id} AND i.status <> 'draft'
          ORDER BY i.created_at DESC
        `;
      } else {
        return res.status(403).json({ error: 'Forbidden' });
      }
      res.json(invoices);
    } catch (err) {
      fail(res, err);
    }
  });

  // GET /api/invoices/targets — the matters and cases an invoice can be raised for
  router.get('/targets', authenticateToken, requireRole('managing_partner', 'billing'), async (req, res, next) => {
    try {
      res.json(await sql`
        SELECT 'case' AS kind, k.matter_id AS id, k.matter_number AS number, k.title, c.full_name AS client_name, k.created_at
        FROM cases k JOIN clients c ON c.client_id = k.client_id
        UNION ALL
        SELECT 'matter', m.matter_id, m.matter_ref, m.title, c.full_name, m.created_at
        FROM matters m JOIN clients c ON c.client_id = m.client_id WHERE m.case_id IS NULL
        ORDER BY created_at DESC`);
    } catch (err) { next(err); }
  });

  // GET /api/invoices/:id/pdf
  router.get('/:id/pdf', authenticateToken, async (req, res, next) => {
    try {
      const invoice = await findInvoice(sql, req.params.id);
      const { role, user_id } = req.user;
      let allowed = ['managing_partner', 'billing'].includes(role);
      if (role === 'client') allowed = invoice?.client_user_id === user_id && invoice.status !== 'draft';
      if (role === 'senior_advocate' && invoice?.matter_id) {
        allowed = (await sql`SELECT 1 FROM matter_assignments WHERE matter_id = ${invoice.matter_id} AND advocate_id = ${user_id} AND is_active = 1`).length > 0;
      }
      if (!invoice || !allowed) return res.status(404).json({ error: 'Invoice not found' });
      const pdf = await invoicePdf(invoice, invoice.issued_by || issuedBy(await loadSettings(sql)));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${invoice.invoice_number}.pdf"`);
      res.send(pdf);
    } catch (err) { next(err); }
  });

  // POST /api/invoices — for a case (matter_id) or a matter (light_matter_id)
  router.post('/', authenticateToken, requireRole('managing_partner', 'billing'), async (req, res) => {
    const { matter_id, light_matter_id, amount_base, billing_type, due_date } = req.body;
    const description = String(req.body.description ?? '').trim() || null;

    if ((!matter_id && !light_matter_id) || !amount_base || !due_date) {
      return res.status(400).json({ error: 'A matter or case, amount_base, and due_date are required' });
    }

    if (description && description.length > 300) return res.status(400).json({ error: 'Keep the description under 300 characters' });

    // JSON may carry the amount as a string; "1000" + 180 would become "1000180"
    const base = Number(amount_base);
    if (!Number.isFinite(base) || base <= 0) return res.status(400).json({ error: 'amount_base must be a positive number' });
    const validBillingTypes = ['per_case', 'milestone', 'retainer', 'flat_fee'];
    if (billing_type && !validBillingTypes.includes(billing_type)) return res.status(400).json({ error: 'Invalid billing_type' });
    if (!isRealDate(due_date)) return res.status(400).json({ error: 'Choose a real due date' });
    if (due_date < todayInIndia()) return res.status(400).json({ error: 'The due date cannot be in the past' });

    // No GST for now. Older invoices keep the GST they were raised with.
    const gst_amount = 0;
    const total_amount = Math.round(base * 100) / 100;
    const invoice_id = uuidv4();

    try {
      // A matter that is already a case gets its invoice on both
      const [target] = matter_id
        ? await sql`SELECT client_id, matter_id AS case_id, NULL AS light_id FROM cases WHERE matter_id = ${matter_id}`
        : await sql`SELECT client_id, case_id, matter_id AS light_id FROM matters WHERE matter_id = ${light_matter_id}`;
      if (!target) return res.status(404).json({ error: matter_id ? 'Case not found' : 'Matter not found' });
      const { client_id, case_id, light_id } = target;
      if (!client_id) return res.status(400).json({ error: 'This matter has no client to invoice' });
      const seller = issuedBy(await loadSettings(sql));
      if (req.body.client_id && req.body.client_id !== client_id) return res.status(400).json({ error: 'client_id does not match' });

      const invoice_number = await insertWithNumber(sql, 'invoice', (number) => sql`
        INSERT INTO invoices (invoice_id, matter_id, light_matter_id, client_id, invoice_number, amount_base, gst_amount, total_amount, billing_type, status, due_date, description, issued_by)
        VALUES (${invoice_id}, ${case_id}, ${light_id}, ${client_id}, ${number}, ${total_amount}, ${gst_amount}, ${total_amount}, ${billing_type || 'per_case'}, 'draft', ${due_date}, ${description}, ${seller})
      `);
      res.status(201).json({ invoice_id, invoice_number, total_amount });
    } catch (err) {
      fail(res, err);
    }
  });

  // PATCH /api/invoices/:id/status
  router.patch('/:id/status', authenticateToken, requireRole('managing_partner', 'billing'), async (req, res) => {
    const { status } = req.body;
    const from = Object.keys(NEXT_STATUS).filter(s => NEXT_STATUS[s].includes(status));
    if (from.length === 0) return res.status(400).json({ error: 'Invalid status' });

    try {
      const rows = await sql`
        UPDATE invoices SET status = ${status}, paid_at = CASE WHEN ${status === 'paid'} THEN NOW() ELSE paid_at END
        WHERE invoice_id = ${req.params.id} AND status = ANY(${from}) RETURNING *`;
      if (rows.length === 0) {
        const [invoice] = await sql`SELECT status FROM invoices WHERE invoice_id = ${req.params.id}`;
        if (!invoice) return res.status(404).json({ error: 'Invoice not found' });
        return res.status(409).json({ error: `This invoice is ${invoice.status}, so it can't be changed to ${status}` });
      }

      if (status === 'sent') {
        const invoice = rows[0];
        const clientRows = await sql`SELECT * FROM clients WHERE client_id = ${invoice.client_id}`;
        const client = clientRows[0];
        await notify(sql, client?.user_id, { title: 'Invoice Generated', message: `Invoice ${invoice.invoice_number} for ₹${invoice.total_amount} is ready.`, type: 'invoice', path: `/pay/${invoice.invoice_id}`, button: 'View invoice', attachments: await invoiceAttachment(sql, invoice.invoice_id, issuedBy(await loadSettings(sql))) });
      }

      res.json({ message: 'Invoice status updated' });
    } catch (err) {
      fail(res, err);
    }
  });

  return router;
};
