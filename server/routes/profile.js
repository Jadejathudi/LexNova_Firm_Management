const express = require('express');
const bcrypt = require('bcryptjs');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken, generateToken } = require('../middleware/auth');
const { notifyPasswordChanged } = require('../lib/notify');

// Self-service profile for every role: GET/PATCH /api/profile, POST /api/profile/password

function toList(value) {
  if (Array.isArray(value)) return value.map(v => String(v).trim()).filter(Boolean);
  return String(value || '').split(',').map(v => v.trim()).filter(Boolean);
}

function safeParse(value) {
  try { const v = JSON.parse(value || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

function isValidPhoto(photo) {
  if (photo == null || photo === '') return true;
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(photo);
  if (!m) return false;
  const pad = m[2].endsWith('==') ? 2 : m[2].endsWith('=') ? 1 : 0;
  return Math.floor(m[2].length * 3 / 4) - pad <= 500 * 1024;
}

const ADVOCATE_ROLES = ['senior_advocate', 'junior_advocate'];

module.exports = function (sql) {
  const router = express.Router();
  router.use(authenticateToken);

  async function loadProfile(userId) {
    const users = await sql`
      SELECT user_id, full_name, email, phone, role, mfa_enabled, is_active, last_login, created_at, updated_at
      FROM users WHERE user_id = ${userId}
    `;
    const user = users[0];
    if (!user) return null;
    const result = { user, details: null, stats: {} };

    if (user.role === 'client') {
      const rows = await sql`SELECT client_id, address, client_type, kyc_verified, referral_source, created_at FROM clients WHERE user_id = ${userId}`;
      result.details = rows[0] || null;
      if (rows[0]) {
        const [m, c, s] = await Promise.all([
          sql`SELECT COUNT(*)::int AS n FROM matters WHERE user_id = ${userId} AND status <> 'closed'`,
          sql`SELECT COUNT(*)::int AS n FROM cases WHERE client_id = ${rows[0].client_id} AND status <> 'closed'`,
          sql`SELECT COUNT(*)::int AS n FROM consultation_requests WHERE user_id = ${userId}`,
        ]);
        result.stats = { open_matters: m[0].n, active_cases: c[0].n, consultations: s[0].n };
      }
    } else if (ADVOCATE_ROLES.includes(user.role)) {
      const rows = await sql`
        SELECT advocate_id, bar_number, experience_years, specializations, state, city, bio, languages,
               rating, review_count, success_rate, cases_handled, is_verified, is_available, profile_photo
        FROM advocates WHERE user_id = ${userId}
      `;
      if (rows[0]) {
        result.details = { ...rows[0], specializations: safeParse(rows[0].specializations), languages: safeParse(rows[0].languages) };
      }
      const [cases, matters] = await Promise.all([
        sql`SELECT COUNT(*)::int AS n FROM matter_assignments ma JOIN cases c ON c.matter_id = ma.matter_id WHERE ma.advocate_id = ${userId} AND ma.is_active = 1 AND c.status <> 'closed'`,
        sql`SELECT COUNT(*)::int AS n FROM matter_advocates WHERE advocate_id = ${userId}`,
      ]);
      result.stats = { active_cases: cases[0].n, matters: matters[0].n, rating: rows[0]?.review_count > 0 ? rows[0].rating : null };
    } else if (user.role === 'judge') {
      const rows = await sql`
        SELECT judge_id, initials, tier, retired_year, years_on_bench, city, state, areas, bio, education,
               notable_areas, languages, profile_photo, total_slots
        FROM bench_judges WHERE user_id = ${userId}
      `;
      if (rows[0]) {
        result.details = { ...rows[0], areas: safeParse(rows[0].areas), languages: safeParse(rows[0].languages) };
        const s = await sql`SELECT COUNT(*)::int AS n FROM bench_bookings WHERE judge_id = ${rows[0].judge_id} AND status <> 'cancelled'`;
        result.stats = { sessions: s[0].n, monthly_slots: rows[0].total_slots };
      }
    }
    return result;
  }

  // GET /api/profile — the caller's own account and role details
  router.get('/', async (req, res, next) => {
    try {
      const profile = await loadProfile(req.user.user_id);
      if (!profile) return res.status(404).json({ error: 'User not found' });
      res.json(profile);
    } catch (err) { next(err); }
  });

  // PATCH /api/profile — update the caller's own details (never role, bar number or verification)
  router.patch('/', async (req, res, next) => {
    const { full_name, phone, details = {} } = req.body || {};
    const { user_id, role } = req.user;

    if (full_name !== undefined && !String(full_name).trim()) return res.status(400).json({ error: 'Name cannot be empty' });
    if (phone !== undefined && !/^\d{10}$/.test(String(phone).trim())) return res.status(400).json({ error: 'Phone must be 10 digits' });
    if (typeof details !== 'object' || Array.isArray(details)) return res.status(400).json({ error: 'Invalid details' });

    try {
      if (phone !== undefined) {
        const dup = await sql`SELECT user_id FROM users WHERE phone = ${String(phone).trim()} AND user_id <> ${user_id}`;
        if (dup.length) return res.status(409).json({ error: 'That phone number is already in use' });
      }

      const name = full_name !== undefined ? String(full_name).trim() : null;
      const ph = phone !== undefined ? String(phone).trim() : null;
      const queries = [
        sql`UPDATE users SET full_name = COALESCE(${name}, full_name), phone = COALESCE(${ph}, phone), updated_at = NOW() WHERE user_id = ${user_id}`,
      ];

      if (role === 'client') {
        const hasAddress = details.address !== undefined;
        const address = hasAddress ? (String(details.address).trim() || null) : null;
        queries.push(sql`
          UPDATE clients SET
            full_name = COALESCE(${name}, full_name),
            phone = COALESCE(${ph}, phone),
            address = CASE WHEN ${hasAddress} THEN ${address} ELSE address END
          WHERE user_id = ${user_id}
        `);
      } else if (ADVOCATE_ROLES.includes(role) && Object.keys(details).length) {
        const exp = details.experience_years !== undefined ? Number(details.experience_years) : null;
        if (exp !== null && (!Number.isInteger(exp) || exp < 0 || exp > 70)) return res.status(400).json({ error: 'Experience must be a whole number of years' });
        if (!isValidPhoto(details.profile_photo)) return res.status(400).json({ error: 'Photo must be a JPG, PNG or WebP image of 500 KB or less' });
        const specs = details.specializations !== undefined ? toList(details.specializations) : null;
        if (specs && specs.length === 0) return res.status(400).json({ error: 'Add at least one specialisation' });
        queries.push(sql`
          UPDATE advocates SET
            bio = COALESCE(${details.bio !== undefined ? String(details.bio).trim() : null}, bio),
            city = COALESCE(${details.city ? String(details.city).trim() : null}, city),
            state = COALESCE(${details.state ? String(details.state).trim() : null}, state),
            experience_years = COALESCE(${exp}::int, experience_years),
            specializations = COALESCE(${specs ? JSON.stringify(specs) : null}, specializations),
            languages = COALESCE(${details.languages !== undefined ? JSON.stringify(toList(details.languages)) : null}, languages),
            is_available = COALESCE(${details.is_available !== undefined ? (details.is_available ? 1 : 0) : null}::smallint, is_available),
            profile_photo = CASE WHEN ${details.profile_photo !== undefined} THEN ${details.profile_photo || null} ELSE profile_photo END
          WHERE user_id = ${user_id}
        `);
      } else if (role === 'judge') {
        if (!isValidPhoto(details.profile_photo)) return res.status(400).json({ error: 'Photo must be a JPG, PNG or WebP image of 500 KB or less' });
        queries.push(sql`
          UPDATE bench_judges SET
            name = COALESCE(${name}, name),
            bio = COALESCE(${details.bio !== undefined ? String(details.bio).trim() : null}, bio),
            education = COALESCE(${details.education !== undefined ? String(details.education).trim() : null}, education),
            languages = COALESCE(${details.languages !== undefined ? JSON.stringify(toList(details.languages)) : null}, languages),
            profile_photo = CASE WHEN ${details.profile_photo !== undefined} THEN ${details.profile_photo || null} ELSE profile_photo END
          WHERE user_id = ${user_id}
        `);
      }

      queries.push(sql`INSERT INTO audit_logs (log_id, actor_id, action, resource_type, resource_id, ip_address) VALUES (${uuidv4()}, ${user_id}, 'UPDATE_PROFILE', 'user', ${user_id}, ${req.ip})`);
      await sql.transaction(queries);
      res.json(await loadProfile(user_id));
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'That value is already in use' });
      next(err);
    }
  });

  // POST /api/profile/password — change own password
  router.post('/password', async (req, res, next) => {
    const current_password = String(req.body?.current_password || '');
    const new_password = String(req.body?.new_password || '');
    if (!current_password || !new_password) return res.status(400).json({ error: 'Current and new password are required' });
    if (new_password.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
    if (current_password === new_password) return res.status(400).json({ error: 'New password must be different' });
    try {
      const rows = await sql`SELECT email, password_hash FROM users WHERE user_id = ${req.user.user_id}`;
      if (!rows[0] || !bcrypt.compareSync(current_password, rows[0].password_hash)) {
        return res.status(400).json({ error: 'Current password is incorrect' });
      }
      const hash = bcrypt.hashSync(new_password, 10);
      await sql.transaction([
        sql`UPDATE users SET password_hash = ${hash}, updated_at = NOW() WHERE user_id = ${req.user.user_id}`,
        sql`INSERT INTO audit_logs (log_id, actor_id, action, resource_type, resource_id, ip_address) VALUES (${uuidv4()}, ${req.user.user_id}, 'CHANGE_PASSWORD', 'user', ${req.user.user_id}, ${req.ip})`,
      ]);
      await notifyPasswordChanged(sql, req.user.user_id);
      // Other devices are signed out; this one carries on with a new token
      res.json({ message: 'Password updated', token: generateToken({ ...req.user, password_hash: hash }) });
    } catch (err) { next(err); }
  });

  return router;
};
