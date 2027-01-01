// The only file that knows which email service is used. The settings choose it:
// Resend when its two settings are there, otherwise Gmail, otherwise the terminal (local only).
const dns = require('dns').promises;
const nodemailer = require('nodemailer');

const SEND_TIMEOUT_MS = 10000;
const DELIVERY_WAIT_MS = 15000; // a wrong address is normally reported within 3 seconds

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

// Can this address exist? Checks how it is written, Gmail's own rules, and that the domain takes mail.
async function looksValid(email) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return false;
  const [name, domain] = email.toLowerCase().split('@');
  if (NO_MAILBOX.test(email)) return true; // demo accounts
  if (domain === 'gmail.com' || domain === 'googlemail.com') {
    const [user] = name.split('+');
    const length = user.replace(/\./g, '').length;
    return /^[a-z0-9]+(\.[a-z0-9]+)*$/.test(user) && length >= 6 && length <= 30;
  }
  const missing = (err) => err.code === 'ENOTFOUND' || err.code === 'ENODATA';
  try {
    const servers = await dns.resolveMx(domain);
    return servers.some(server => server.exchange && server.exchange !== '.');
  } catch (err) {
    if (!missing(err)) return true; // the lookup itself failed, so don't blame the address
    // Without a mail server record, mail goes to the domain's own address
    return dns.resolve4(domain).then(() => true, e => !missing(e));
  }
}

const resendHeaders = () => ({
  Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
  'Content-Type': 'application/json',
  'User-Agent': 'app-server/1.0', // Resend rejects requests without one
});

// Waits for the mail server's answer about an email just sent:
// 'delivered'; 'refused': there is no such mailbox; 'no_answer': nothing in time, or sending failed;
// 'unchecked': the answer can't be read (Gmail sending, or a Resend key without full access).
// https://resend.com/docs/api-reference/emails/retrieve-email
async function deliveryResult(id) {
  if (!id) return 'unchecked';
  const until = Date.now() + DELIVERY_WAIT_MS;
  while (Date.now() < until) {
    await new Promise(resolve => setTimeout(resolve, 800));
    try {
      const res = await fetch(`https://api.resend.com/emails/${id}`, { headers: resendHeaders(), signal: AbortSignal.timeout(3000) });
      if (res.status === 401 || res.status === 403) {
        console.error('[EMAIL] Cannot check addresses: RESEND_API_KEY needs "Full access"');
        return 'unchecked';
      }
      if (!res.ok) continue;
      const { last_event } = await res.json();
      if (last_event === 'bounced' || last_event === 'suppressed') return 'refused';
      if (['delivered', 'opened', 'clicked'].includes(last_event)) return 'delivered';
      if (last_event === 'failed') return 'no_answer';
    } catch { /* try again until the time is up */ }
  }
  return 'no_answer';
}

// Resend: https://resend.com/docs/api-reference/emails/send-email
async function sendWithResend({ to, subject, text, html, attachments }) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: resendHeaders(),
    body: JSON.stringify({ from: process.env.EMAIL_FROM, to: [to], reply_to: process.env.EMAIL_REPLY_TO || undefined, subject, text, html, attachments: attachments?.map(a => ({ filename: a.filename, content: a.content.toString('base64') })) }),
    signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Email service answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return (await res.json()).id;
}

// Gmail, signed in with an app password: https://support.google.com/accounts/answer/185833
// Gmail always sends from the account itself, so EMAIL_FROM is not used here.
async function sendWithGmail({ to, subject, text, html, attachments }) {
  const user = process.env.GMAIL_USER.trim();
  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass: process.env.GMAIL_APP_PASSWORD.replace(/\s/g, '') }, // may be copied with spaces
    connectionTimeout: SEND_TIMEOUT_MS,
    greetingTimeout: SEND_TIMEOUT_MS,
    socketTimeout: SEND_TIMEOUT_MS,
  });
  await transport.sendMail({ from: { name: 'ClearCase', address: user }, to, replyTo: process.env.EMAIL_REPLY_TO || undefined, subject, text, html, attachments });
}

// sendEmail({ to, subject, title, lines, code, path, button, attachments: [{ filename, content: Buffer }] })
// Returns Resend's id for the email, for deliveryResult(); nothing with Gmail or without email settings.
async function sendEmail({ to, subject, attachments, ...content }) {
  const mode = deliveryMode();
  const { text, html } = render(content);
  if (mode === 'console') {
    console.log(`\n[EMAIL not sent: no email settings] To: ${to}\nSubject: ${subject}\n${text}\n${attachments?.length ? `Attached: ${attachments.map(a => a.filename).join(', ')}\n` : ''}`);
    return undefined;
  }
  if (NO_MAILBOX.test(to)) return undefined;
  return chooseSender()({ to, subject, text, html, attachments: attachments?.length ? attachments : undefined });
}

module.exports = { sendEmail, deliveryMode, looksValid, deliveryResult };
