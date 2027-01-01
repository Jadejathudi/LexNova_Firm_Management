const { PDFDocument, StandardFonts, rgb } = require('pdf-lib');

const INK = rgb(0.11, 0.165, 0.251), MUTED = rgb(0.37, 0.396, 0.467), LINE = rgb(0.85, 0.87, 0.9);
const LEFT = 50, RIGHT = 545;

// The built-in PDF fonts have no rupee sign and only Western letters
const money = (n) => `Rs. ${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
const plain = (value) => String(value ?? '').replace(/₹/g, 'Rs. ').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

// Everything printed on one invoice
async function findInvoice(sql, invoiceId) {
  const [invoice] = await sql`
    SELECT i.*, i.due_date::text AS due_day, COALESCE(k.matter_number, m.matter_ref) AS matter_number, COALESCE(k.title, m.title) AS matter_title,
           c.user_id AS client_user_id, c.full_name AS client_name, c.email AS client_email, c.phone AS client_phone,
           (SELECT utr FROM invoice_payments p WHERE p.invoice_id = i.invoice_id AND p.status = 'confirmed' LIMIT 1) AS utr
    FROM invoices i
    JOIN clients c ON c.client_id = i.client_id
    LEFT JOIN cases k ON k.matter_id = i.matter_id
    LEFT JOIN matters m ON m.matter_id = i.light_matter_id
    WHERE i.invoice_id = ${invoiceId}`;
  return invoice;
}

// Returns the PDF as a Buffer. seller: name and address, one per line
async function invoicePdf(invoice, seller) {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Invoice ${invoice.invoice_number}`);
  const page = pdf.addPage([595, 842]);
  const [regular, bold] = await Promise.all([pdf.embedFont(StandardFonts.Helvetica), pdf.embedFont(StandardFonts.HelveticaBold)]);
  let y = 780;

  const write = (value, { x = LEFT, size = 10, font = regular, color = INK, right = false } = {}) => {
    const text = plain(value);
    page.drawText(text, { x: right ? RIGHT - font.widthOfTextAtSize(text, size) : x, y, size, font, color });
  };
  // Long text over several lines, at most `max` of them
  const wrap = (value, width, options = {}, max = 6) => {
    const { size = 10, font = regular } = options;
    const lines = [];
    for (const paragraph of String(value ?? '').split(/\r?\n/)) {
      let line = '';
      for (const char of plain(paragraph).trim()) {
        if (font.widthOfTextAtSize(line + char, size) > width) {
          const cut = line.lastIndexOf(' ');
          lines.push(cut > 0 ? line.slice(0, cut) : line);
          line = cut > 0 ? line.slice(cut + 1) : '';
        }
        line += char;
      }
      lines.push(line);
    }
    for (const line of lines.slice(0, max)) { write(line, options); y -= size + 4; }
  };
  const rule = () => page.drawLine({ start: { x: LEFT, y }, end: { x: RIGHT, y }, thickness: 1, color: LINE });

  const [name, ...address] = String(seller || 'ClearCase').split('\n');
  write('INVOICE', { size: 20, font: bold, right: true });
  wrap(name, 330, { size: 14, font: bold }, 2);
  if (address.length) wrap(address.join('\n'), 300, { color: MUTED });
  y = Math.min(y, 740) - 16; rule(); y -= 26;

  const top = y;
  write('Billed to', { color: MUTED }); y -= 16;
  wrap(invoice.client_name, 250, { size: 11, font: bold }, 2);
  for (const line of [invoice.client_email, invoice.client_phone].filter(Boolean)) wrap(line, 250, {}, 2);
  const afterClient = y;

  y = top;
  const facts = [
    ['Invoice number', invoice.invoice_number],
    ['Invoice date', day(invoice.created_at)],
    ['Reference', invoice.matter_number],
    invoice.status === 'paid' ? ['Paid on', day(invoice.paid_at)] : ['Due date', day(`${String(invoice.due_day).slice(0, 10)}T12:00:00+05:30`)],
    ['UPI reference', invoice.utr],
  ].filter(([, value]) => value);
  for (const [label, value] of facts) { write(label, { x: 330, color: MUTED }); write(value, { right: true }); y -= 16; }

  y = Math.min(y, afterClient) - 20; rule(); y -= 18;
  write('Description', { font: bold }); write('Amount', { font: bold, right: true });
  y -= 10; rule(); y -= 20;
  write(money(invoice.amount_base), { right: true });
  wrap(invoice.description || `Legal services: ${invoice.matter_title || ''}`, 360);
  y -= 6; rule(); y -= 20;

  if (Number(invoice.gst_amount) > 0) { write('GST', { x: 330 }); write(money(invoice.gst_amount), { right: true }); y -= 18; }
  write('Total', { x: 330, size: 12, font: bold }); write(money(invoice.total_amount), { size: 12, font: bold, right: true });
  y -= 24;
  if (invoice.status === 'paid') write('PAID', { size: 12, font: bold, color: rgb(0.18, 0.557, 0.525), right: true });

  return Buffer.from(await pdf.save());
}

// The email attachment for an invoice. If the PDF can't be made, the email still goes without it.
async function invoiceAttachment(sql, invoiceId, seller) {
  try {
    const invoice = await findInvoice(sql, invoiceId);
    return [{ filename: `${invoice.invoice_number}.pdf`, content: await invoicePdf(invoice, invoice.issued_by || seller) }];
  } catch (err) {
    console.error('[INVOICE PDF]', err);
    return [];
  }
}

module.exports = { findInvoice, invoicePdf, invoiceAttachment };
