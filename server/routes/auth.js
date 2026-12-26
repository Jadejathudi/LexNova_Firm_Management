const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken, generateToken } = require('../middleware/auth');
const createCodes = require('../lib/codes');
const createLimits = require('../lib/limits');
const { looksValid } = require('../lib/email');
const { notifyWelcome, notifyPasswordChanged } = require('../lib/notify');

// Types the consultations table accepts
const GUEST_MATTER_TYPES = ['criminal', 'civil', 'corporate', 'family', 'real_estate', 'other'];

module.exports = function (sql) {
  const router = express.Router();
  const codes = createCodes(sql);
  const limits = createLimits(sql);

  function sendCodeError(res, err) {
    if (err instanceof createCodes.CodeError || err instanceof createLimits.LimitError) return res.status(err.status).json({ error: err.message });
    if (err.code === '23505') return res.status(409).json({ error: 'Email or phone already registered' });
    console.error('[AUTH]', err);
    res.status(500).json({ error: 'Something went wrong. Please try again.' });
  }

  // POST /api/auth/guest-book — signed-in users only; the booker is always the account holder
  router.post('/guest-book', authenticateToken, async (req, res) => {
    const { matter_type, description, urgency, consultation_mode, preferred_date, preferred_time } = req.body;

    if (!matter_type || !preferred_date || !preferred_time) {
      return res.status(400).json({ error: 'Matter type, preferred date and time are required' });
    }
    const normalizedType = String(matter_type).trim().toLowerCase();
    if (!GUEST_MATTER_TYPES.includes(normalizedType)) {
      return res.status(400).json({ error: `Matter type must be one of: ${GUEST_MATTER_TYPES.join(', ')}` });
    }

    const consultation_id = uuidv4();
    const normalizedUrgency = urgency === 'urgent' ? 'high' : urgency === 'standard' ? 'normal' : urgency || 'normal';
    const normalizedMode = ['video', 'phone', 'office'].includes(consultation_mode) ? consultation_mode : 'video';

    try {
      const bookers = await sql`SELECT full_name, phone FROM users WHERE user_id = ${req.user.user_id} AND is_active = 1`;
      if (bookers.length === 0) return res.status(401).json({ error: 'Please sign in to book' });

      await sql`
        INSERT INTO consultations (consultation_id, guest_name, guest_phone, matter_type, description, urgency, consultation_mode, preferred_date, preferred_time)
        VALUES (${consultation_id}, ${bookers[0].full_name}, ${bookers[0].phone}, ${normalizedType}, ${description || null}, ${normalizedUrgency}, ${normalizedMode}, ${preferred_date}, ${preferred_time})
      `;
      res.status(201).json({
        booking_id: consultation_id,
        confirmation: `Consultation booked for ${preferred_date} at ${preferred_time}`,
        message: 'Your free 30-minute consultation is confirmed. An advocate will be assigned within 2 hours.',
      });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/auth/register — emails a code; the account is created by /register/verify
  router.post('/register', async (req, res) => {
    const body = req.body || {};
    const full_name = String(body.full_name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').trim();
    const password = String(body.password || '');

    if (!full_name || !email || !phone || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: 'Password must be at least 6 characters' });
    }
    if (!(await looksValid(email))) {
      return res.status(400).json({ error: createCodes.INVALID_EMAIL });
    }

    try {
      await limits.beforeCode(req.ip);
      const existing = await sql`SELECT user_id FROM users WHERE LOWER(email) = ${email} OR phone = ${phone}`;
      if (existing.length > 0) {
        return res.status(409).json({ error: 'Email or phone already registered' });
      }
      res.status(202).json(await codes.start('register', email, { full_name, phone, password_hash: bcrypt.hashSync(password, 10) }));
    } catch (err) { sendCodeError(res, err); }
  });

  // POST /api/auth/code/resend — emails a new sign-up or reset code; the old one stops working
  router.post('/code/resend', async (req, res) => {
    try {
      await limits.beforeCode(req.ip);
      res.json(await codes.resend(String(req.body?.code_id || '')));
    } catch (err) { sendCodeError(res, err); }
  });

  // POST /api/auth/register/verify — right code: create the account and sign in
  router.post('/register/verify', async (req, res) => {
    const code_id = String(req.body?.code_id || '');
    try {
      const { email, payload } = await codes.check('register', code_id, String(req.body?.code || '').trim());
      const { full_name, phone, password_hash } = payload;
      const user_id = uuidv4();
      await sql.transaction([
        sql`INSERT INTO users (user_id, full_name, email, phone, role, password_hash) VALUES (${user_id}, ${full_name}, ${email}, ${phone}, 'client', ${password_hash})`,
        sql`INSERT INTO clients (client_id, user_id, full_name, email, phone, client_type) VALUES (${uuidv4()}, ${user_id}, ${full_name}, ${email}, ${phone}, 'individual')`,
        sql`DELETE FROM email_codes WHERE code_id = ${code_id}`,
      ]);
      await notifyWelcome(sql, user_id, full_name);
      const token = generateToken({ user_id, email, role: 'client', full_name, password_hash });
      res.status(201).json({ user_id, token, role: 'client', full_name, email });
    } catch (err) { sendCodeError(res, err); }
  });

  // POST /api/auth/password/forgot — emails a reset code. The answer is the same
  // whether or not the email has an account.
  router.post('/password/forgot', async (req, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!(await looksValid(email))) return res.status(400).json({ error: createCodes.INVALID_EMAIL });
    try {
      await limits.beforeCode(req.ip);
      const [user] = await sql`SELECT user_id FROM users WHERE LOWER(email) = ${email} AND is_active = 1 LIMIT 1`;
      res.status(202).json(await codes.start('reset', email, user ? { user_id: user.user_id } : { skip_email: true }));
    } catch (err) { sendCodeError(res, err); }
  });

  // POST /api/auth/password/reset — right code: save the new password and sign out every device
  router.post('/password/reset', async (req, res) => {
    const code_id = String(req.body?.code_id || '');
    const password = String(req.body?.new_password || '');
    if (password.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
    try {
      const { email, payload } = await codes.check('reset', code_id, String(req.body?.code || '').trim());
      const { user_id } = payload;
      await sql.transaction([
        sql`UPDATE users SET password_hash = ${bcrypt.hashSync(password, 10)}, updated_at = NOW() WHERE user_id = ${user_id}`,
        sql`DELETE FROM email_codes WHERE purpose = 'reset' AND email = ${email}`,
        sql`INSERT INTO audit_logs (log_id, actor_id, action, resource_type, resource_id, ip_address) VALUES (${uuidv4()}, ${user_id}, 'RESET_PASSWORD', 'user', ${user_id}, ${req.ip})`,
      ]);
      await limits.afterLogin(email, req.ip); // someone locked out can get back in this way
      await notifyPasswordChanged(sql, user_id);
      res.json({ message: 'Password updated' });
    } catch (err) { sendCodeError(res, err); }
  });

  // POST /api/auth/login
  router.post('/login', async (req, res) => {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required' });
    }

    try {
      // Capital letters don't matter; an exact match wins if two old accounts differ only by case
      const typed = String(email).trim();
      await limits.beforeLogin(typed.toLowerCase(), req.ip);
      const rows = await sql`SELECT * FROM users WHERE LOWER(email) = LOWER(${typed}) AND is_active = 1 ORDER BY (email = ${typed}) DESC LIMIT 1`;
      const user = rows[0];
      if (!user) {
        console.log('[LOGIN] User not found or inactive:', email);
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      if (!bcrypt.compareSync(password, user.password_hash)) {
        console.log('[LOGIN] Password mismatch for user:', email);
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      await limits.afterLogin(typed.toLowerCase(), req.ip);
      await sql`UPDATE users SET last_login = NOW() WHERE user_id = ${user.user_id}`;
      await sql`INSERT INTO audit_logs (log_id, actor_id, action, resource_type, ip_address) VALUES (${uuidv4()}, ${user.user_id}, 'LOGIN', 'user', ${req.ip})`;

      const token = generateToken(user);
      console.log('[LOGIN] Login successful for user:', email);
      res.json({ token, user_id: user.user_id, role: user.role, full_name: user.full_name });
    } catch (err) {
      if (err instanceof createLimits.LimitError) return res.status(err.status).json({ error: `${err.message} You can also reset your password.` });
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/auth/logout
  router.post('/logout', authenticateToken, async (req, res) => {
    try {
      await sql`INSERT INTO audit_logs (log_id, actor_id, action, resource_type, ip_address) VALUES (${uuidv4()}, ${req.user.user_id}, 'LOGOUT', 'user', ${req.ip})`;
      res.json({ message: 'Logged out successfully' });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // GET /api/auth/me
  router.get('/me', authenticateToken, async (req, res) => {
    try {
      const rows = await sql`SELECT user_id, full_name, email, phone, role, mfa_enabled, is_active, last_login, created_at FROM users WHERE user_id = ${req.user.user_id}`;
      if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
      res.json(rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
