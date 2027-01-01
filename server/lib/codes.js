// Six-digit codes sent by email, for confirming a sign-up and resetting a password.
// Each request is one row in email_codes; its payload is handed back once the code is right.
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const { JWT_SECRET } = require('../middleware/auth');
const { sendEmail, deliveryMode, deliveryResult } = require('./email');

const CODE_MINUTES = 10;
const MAX_ATTEMPTS = 5;       // wrong codes allowed per code sent
const RESEND_SECONDS = 60;    // wait between codes to one email
const MAX_SENDS_PER_HOUR = 5; // codes per email, for each purpose

const INVALID_EMAIL = 'Entered email address is not valid.';

const EMAILS = {
  register: { title: 'Your ClearCase verification code', ignore: "If you didn't try to create an account, you can ignore this email." },
  reset: { title: 'Your ClearCase password reset code', ignore: "If you didn't ask to reset your password, you can ignore this email. Your password has not changed." },
};

class CodeError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const newCode = () => String(crypto.randomInt(0, 1000000)).padStart(6, '0');
const hashCode = (codeId, code) => crypto.createHmac('sha256', JWT_SECRET).update(`${codeId}:${code}`).digest('hex');
const sameHash = (a, b) => crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));

// payload.skip_email: nobody has this email, so nothing is sent and the answer looks the same
// Returns the delivery mode, and the email's id when Resend sent it
async function deliver(purpose, email, code, payload) {
  let id;
  try {
    const mode = deliveryMode();
    if (!payload.skip_email) {
      const { title, ignore } = EMAILS[purpose];
      id = await sendEmail({
        to: email, subject: `${code} is your ClearCase code`,
        title, code, lines: [`It expires in ${CODE_MINUTES} minutes.`, ignore],
      });
    }
    return { mode, id };
  } catch (err) {
    console.error('[EMAIL] Code not sent:', err.message);
    throw new CodeError(502, "We couldn't send the email. Please try again in a minute.");
  }
}

module.exports = function (sql) {
  async function checkSendLimits(purpose, email) {
    const [recent] = await sql`
      SELECT COALESCE(SUM(send_count), 0)::int AS sends,
             CEIL(${RESEND_SECONDS}::int - EXTRACT(EPOCH FROM NOW() - MAX(last_sent_at)))::int AS wait
      FROM email_codes
      WHERE purpose = ${purpose} AND email = ${email} AND last_sent_at > NOW() - INTERVAL '1 hour'`;
    if (recent.wait > 0) throw new CodeError(429, `Please wait ${recent.wait} seconds before asking for another code.`);
    if (recent.sends >= MAX_SENDS_PER_HOUR) throw new CodeError(429, 'Too many codes requested for this email. Please try again in an hour.');
  }

  // Sends the first code. At sign-up it also waits to hear whether the mailbox exists. Not for a
  // password reset: there, a different answer would tell a stranger who has an account.
  async function sendFirst(code_id, purpose, email, code, payload) {
    const { mode, id } = await deliver(purpose, email, code, payload);
    const result = purpose === 'register' ? await deliveryResult(id) : 'unchecked';
    if (result === 'refused') {
      // Remembered for a day, so trying the same address again sends nothing
      await sql`UPDATE email_codes SET payload = payload || '{"no_mailbox": true}'::jsonb WHERE code_id = ${code_id}`;
      throw new CodeError(400, INVALID_EMAIL);
    }
    // "In a minute" matches RESEND_SECONDS, which applies to the next try
    if (result === 'no_answer') throw new CodeError(504, "We couldn't confirm this email address in time. Please try again in a minute.");
    return { code_id, email, delivery: mode };
  }

  async function start(purpose, email, payload) {
    await sql`DELETE FROM email_codes WHERE last_sent_at < NOW() - INTERVAL '1 day'`;
    const [refused] = await sql`SELECT 1 FROM email_codes WHERE purpose = 'register' AND purpose = ${purpose} AND email = ${email} AND payload ? 'no_mailbox' LIMIT 1`;
    if (refused) throw new CodeError(400, INVALID_EMAIL);
    await checkSendLimits(purpose, email);
    // The random id goes only to the browser that asked. A code works only with its
    // own id, so nobody can swap their details into someone else's request.
    const code_id = uuidv4();
    const code = newCode();
    await sql`
      INSERT INTO email_codes (code_id, purpose, email, payload, code_hash, expires_at)
      VALUES (${code_id}, ${purpose}, ${email}, ${JSON.stringify(payload)}::jsonb, ${hashCode(code_id, code)},
              NOW() + make_interval(mins => ${CODE_MINUTES}::int))`;
    return sendFirst(code_id, purpose, email, code, payload);
  }

  // A new code for the same request; the old one stops working
  async function resend(code_id) {
    const [row] = await sql`SELECT purpose, email, payload FROM email_codes WHERE code_id = ${code_id}`;
    if (!row) throw new CodeError(404, 'This request has expired. Please start again.');
    await checkSendLimits(row.purpose, row.email);
    const code = newCode();
    await sql`
      UPDATE email_codes
      SET code_hash = ${hashCode(code_id, code)}, expires_at = NOW() + make_interval(mins => ${CODE_MINUTES}::int),
          attempts = 0, send_count = send_count + 1, last_sent_at = NOW()
      WHERE code_id = ${code_id}`;
    const { mode } = await deliver(row.purpose, row.email, code, row.payload);
    return { code_id, email: row.email, delivery: mode };
  }

  // Returns { email, payload } when the code is right
  async function check(purpose, code_id, code) {
    if (!/^\d{6}$/.test(code)) throw new CodeError(400, 'Enter the 6-digit code from the email');
    // Count the attempt before comparing, so parallel guesses can't pass the limit
    const [row] = await sql`
      UPDATE email_codes SET attempts = attempts + 1
      WHERE code_id = ${code_id} AND purpose = ${purpose}
      RETURNING email, payload, code_hash, attempts, expires_at < NOW() AS expired`;
    if (!row) throw new CodeError(404, 'This request has expired. Please start again.');
    if (row.expired) throw new CodeError(400, 'That code has expired. Ask for a new one.');
    if (row.attempts > MAX_ATTEMPTS) throw new CodeError(429, 'Too many wrong codes. Ask for a new one.');
    if (!sameHash(row.code_hash, hashCode(code_id, code))) throw new CodeError(400, "That code isn't right. Check the email and try again.");
    return { email: row.email, payload: row.payload };
  }

  return { start, resend, check };
};

module.exports.CodeError = CodeError;
module.exports.INVALID_EMAIL = INVALID_EMAIL;
