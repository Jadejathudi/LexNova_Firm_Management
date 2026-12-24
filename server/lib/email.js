// The only file that knows which email service is used. The settings choose it:
// Resend when its two settings are there, otherwise Gmail, otherwise the terminal (local only).
const nodemailer = require('nodemailer');

const SEND_TIMEOUT_MS = 10000;

// Reserved names that never have a real mailbox (the demo accounts use them).
// Sending to them only produces bounces, which hurts delivery to real users.
const NO_MAILBOX = /[@.](example\.(com|org|net)|test|invalid|localhost)$/i;

function chooseSender() {
  const { RESEND_API_KEY, EMAIL_FROM, GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;
  if (RESEND_API_KEY && EMAIL_FROM) return sendWithResend;
  if (GMAIL_USER && GMAIL_APP_PASSWORD) return sendWithGmail;
  return null;
}

// Without email settings, a local server prints emails to its terminal instead.
// Never on a deployed server: Vercel sets NODE_ENV=production on Preview too.
function deliveryMode() {
  if (chooseSender()) return 'email';
  if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) return 'console';
  throw new Error('No email settings: set GMAIL_USER and GMAIL_APP_PASSWORD, or RESEND_API_KEY and EMAIL_FROM');
}

const escapeHtml = (value) => String(value)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// Full address of a page in the app, or null when CLIENT_URL is not set
function appLink(path) {
  const base = (process.env.CLIENT_URL || '').trim().replace(/\/+$/, '');
  return base && path ? base + path : null;
}

// One look for every email. lines: paragraphs; code: large digits; path: page the button opens
function render({ title, lines, code, path, button = 'Open ClearCase' }) {
  const link = appLink(path);
  const text = [title, ...(code ? [code] : []), ...lines, ...(link ? [`${button}: ${link}`] : []), 'ClearCase'].join('\n\n');
  const html = `<div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;color:#1C2A40">
<h2 style="margin:0 0 16px">${escapeHtml(title)}</h2>
${code ? `<p style="font-size:30px;font-weight:700;letter-spacing:6px;margin:0 0 16px">${escapeHtml(code)}</p>` : ''}
${lines.map(line => `<p style="line-height:1.5;margin:0 0 12px">${escapeHtml(line)}</p>`).join('\n')}
${link ? `<p style="margin:20px 0"><a href="${escapeHtml(link)}" style="background:#3D6FB0;color:#ffffff;padding:12px 20px;border-radius:8px;text-decoration:none">${escapeHtml(button)}</a></p>` : ''}
<p style="font-size:12px;color:#5E6577;margin-top:24px">ClearCase</p>
</div>`;
  return { text, html };
}

// Resend: https://resend.com/docs/api-reference/emails/send-email
async function sendWithResend({ to, subject, text, html }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'User-Agent': 'app-server/1.0', // Resend rejects requests without one
    },
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], reply_to: process.env.EMAIL_REPLY_TO || undefined, subject, text, html }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Email service answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

// Gmail, signed in with an app password: https://support.google.com/accounts/answer/185833
// Gmail always sends from the account itself, so EMAIL_FROM is not used here.
async function sendWithGmail({ to, subject, text, html }) {
  const user = process.env.GMAIL_USER.trim();
  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '') }, // may be copied with spaces
    connectionTimeout: SEND_TIMEOUT_MS,
    greetingTimeout: SEND_TIMEOUT_MS,
    socketTimeout: SEND_TIMEOUT_MS,
  });
  await transport.sendMail({ from: { name: 'ClearCase', address: user }, to, replyTo: process.env.EMAIL_REPLY_TO || undefined, subject, text, html });
}

// sendEmail({ to, subject, title, lines, code, path, button })
async function sendEmail({ to, subject, ...content }) {
  const mode = deliveryMode();
  const { text, html } = render(content);
  if (mode === 'console') {
    console.log(`\n[EMAIL not sent: no email settings] To: ${to}\nSubject: ${subject}\n${text}\n`);
    return;
  }
  if (NO_MAILBOX.test(to)) return;
  await chooseSender()({ to, subject, text, html });
}

module.exports = { sendEmail, deliveryMode };
