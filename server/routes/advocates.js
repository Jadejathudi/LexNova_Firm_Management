const express = require('express');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const { del } = require('@vercel/blob');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { OFFERED_TIMES, todayInIndia, startsAt, isRealDate, workingHours, fits, toMinutes, lockAdvocate } = require('../lib/slots');
const { photoLink, sendPhoto } = require('../lib/photos');
const { fail } = require('../lib/errors');
const { shareable } = require('../lib/cors');

// What anyone may see. Never the login email, phone or user id.
const PUBLIC_PROFILE = `a.advocate_id, u.full_name, a.bar_number, a.experience_years, a.specializations, a.state, a.city, a.bio,
  a.languages, a.rating, a.review_count, a.is_verified, a.is_available, ${photoLink('/api/advocates', 'a.advocate_id', 'a.profile_photo')} AS profile_photo`;

const toProfile = (row) => ({ ...row, specializations: JSON.parse(row.specializations || '[]'), languages: JSON.parse(row.languages || '[]') });

function fmt12h(time24) {
  const [h, m] = time24.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${period}`;
}

module.exports = function (sql) {
  const router = express.Router();

  // GET / — List verified advocates (with optional filters)
  router.get('/', async (req, res) => {
    const { state, spec, available } = req.query;
    try {
      let query = `SELECT ${PUBLIC_PROFILE} FROM advocates a JOIN users u ON a.user_id = u.user_id WHERE a.is_verified = 1`;
      const params = [];
      let paramIdx = 1;

      if (state && state !== 'all') { query += ` AND a.state = $${paramIdx++}`; params.push(state); }
      if (spec && spec !== 'all')   { query += ` AND LOWER(a.specializations) LIKE LOWER($${paramIdx++})`; params.push(`%${spec}%`); }
      if (available === 'true')     { query += ' AND a.is_available = 1'; }
      query += ' ORDER BY a.rating DESC, a.review_count DESC';

      const advocates = await sql(query, params);
      shareable(req, res);
      res.json(advocates.map(toProfile));
    } catch (err) {
      console.error('Error fetching advocates:', err);
      res.status(500).json({ error: 'Failed to fetch advocates' });
    }
  });

  // GET /on-call
  router.get('/on-call', async (req, res) => {
    try {
      const rows = await sql(`
        SELECT ${PUBLIC_PROFILE} FROM advocates a
        JOIN users u ON a.user_id = u.user_id
        WHERE a.is_verified = 1 AND a.is_available = 1
        ORDER BY RANDOM() LIMIT 1`);
      if (rows.length === 0) return res.status(404).json({ error: 'No on-call advocate available' });
      res.json(toProfile(rows[0]));
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch on-call advocate' });
    }
  });

  // GET /:id/available-slots?date=YYYY-MM-DD
  router.get('/:id/available-slots', async (req, res) => {
    const { id } = req.params;
    const { date } = req.query;

    if (!isRealDate(date)) {
      return res.status(400).json({ error: 'Valid date required (YYYY-MM-DD)' });
    }

    if (date < todayInIndia()) {
      return res.json({ date, is_available: false, reason: 'past', slots: [] });
    }

    try {
      const [[advocate], hours] = await Promise.all([
        sql`SELECT is_available FROM advocates WHERE advocate_id = ${id}`,
        workingHours(sql, id, date),
      ]);
      const { day: dayOfWeek, start: startTime, end: endTime } = hours;
      if (!advocate?.is_available || startTime === null) {
        return res.json({ date, day_of_week: dayOfWeek, is_available: false, reason: advocate?.is_available ? 'day_off' : 'unavailable', working_hours: null, slots: [] });
      }

      const slotsInWindow = OFFERED_TIMES.filter(slot => fits(hours, slot) && startsAt(date, slot) > new Date());

      const booked = await sql`
        SELECT scheduled_time, COALESCE(duration_minutes, 30) AS length FROM consultation_sessions
        WHERE advocate_id = ${id} AND scheduled_date = ${date}
          AND status NOT IN ('cancelled', 'completed')
        UNION ALL
        SELECT scheduled_time, 30 FROM booking_orders -- held for a client who is paying
        WHERE advocate_id = ${id} AND scheduled_date = ${date}::text AND status <> 'confirmed' AND hold_until > NOW()
      `;
      const isBooked = (t24) => booked.some(b => Math.abs(toMinutes(b.scheduled_time) - toMinutes(t24)) < 30);

      const slots = slotsInWindow.map(t24 => ({
        time_24: t24,
        time_display: fmt12h(t24),
        is_booked: isBooked(t24),
        is_available: !isBooked(t24),
      }));

      res.json({
        date,
        day_of_week: dayOfWeek,
        is_available: true,
        working_hours: { start: startTime, end: endTime, start_display: fmt12h(startTime), end_display: fmt12h(endTime) },
        total_slots: slots.length,
        available_count: slots.filter(s => s.is_available).length,
        slots,
      });
    } catch (err) {
      fail(res, err);
    }
  });

  // GET /:id/photo
  router.get('/:id/photo', async (req, res, next) => {
    try {
      const [row] = await sql`SELECT profile_photo FROM advocates WHERE advocate_id = ${req.params.id}`;
      sendPhoto(res, row?.profile_photo);
    } catch (err) { next(err); }
  });

  // GET /:id — Single advocate detail
  router.get('/:id', async (req, res) => {
    try {
      const rows = await sql(`
        SELECT ${PUBLIC_PROFILE}
        FROM advocates a JOIN users u ON a.user_id = u.user_id
        WHERE a.advocate_id = $1`, [req.params.id]);
      if (rows.length === 0) return res.status(404).json({ error: 'Advocate not found' });
      const advocate = toProfile(rows[0]);
      advocate.reviews = await sql`SELECT * FROM advocate_reviews WHERE advocate_id = ${req.params.id} ORDER BY created_at DESC LIMIT 10`;
      res.json(advocate);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch advocate' });
    }
  });

  // GET /:id/availability
  router.get('/:id/availability', async (req, res) => {
    try {
      const rows = await sql`
        SELECT day_of_week, is_available, start_time, end_time
        FROM advocate_availability
        WHERE advocate_id = ${req.params.id}
        ORDER BY CASE day_of_week
          WHEN 'Mon' THEN 1 WHEN 'Tue' THEN 2 WHEN 'Wed' THEN 3
          WHEN 'Thu' THEN 4 WHEN 'Fri' THEN 5 WHEN 'Sat' THEN 6
          WHEN 'Sun' THEN 7 END
      `;
      res.json(rows);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch availability' });
    }
  });

  // PUT /:id/availability
  router.put('/:id/availability', authenticateToken, async (req, res) => {
    const { id } = req.params;
    const { availability } = req.body;

    if (!Array.isArray(availability) || availability.length === 0) {
      return res.status(400).json({ error: 'availability array required' });
    }

    const advocateRows = await sql`SELECT advocate_id FROM advocates WHERE advocate_id = ${id} AND user_id = ${req.user.user_id}`;
    const isPartner = ['managing_partner', 'advisor'].includes(req.user.role);
    if (advocateRows.length === 0 && !isPartner) {
      return res.status(403).json({ error: 'Forbidden' });
    }

    try {
      await sql`DELETE FROM advocate_availability WHERE advocate_id = ${id}`;
      for (const day of availability) {
        await sql`
          INSERT INTO advocate_availability (availability_id, advocate_id, day_of_week, is_available, start_time, end_time)
          VALUES (${uuidv4()}, ${id}, ${day.day_of_week}, ${day.is_available ? 1 : 0}, ${day.start_time || '09:00'}, ${day.end_time || '18:00'})
        `;
      }
      res.json({ message: 'Schedule updated successfully' });
    } catch (err) {
      console.error('Error updating availability:', err);
      res.status(500).json({ error: 'Failed to update schedule' });
    }
  });

  // GET /:id/earnings
  router.get('/:id/earnings', authenticateToken, async (req, res) => {
    const { period = 'month' } = req.query;
    try {
      if (!['managing_partner', 'advisor'].includes(req.user.role)) {
        const own = await sql`SELECT advocate_id FROM advocates WHERE advocate_id = ${req.params.id} AND user_id = ${req.user.user_id}`;
        if (own.length === 0) return res.status(403).json({ error: 'Forbidden' });
      }
      let rows;
      if (period === 'month') {
        rows = await sql`
          SELECT COALESCE(SUM(ae.amount), 0) as total_earnings,
                 COUNT(cs.session_id) as total_sessions,
                 COALESCE(AVG(cs.duration_minutes), 0) as avg_session_length
          FROM consultation_sessions cs
          LEFT JOIN advocate_earnings ae ON ae.session_id = cs.session_id
          WHERE cs.advocate_id = ${req.params.id} AND cs.status = 'completed'
            AND cs.scheduled_date >= CURRENT_DATE - INTERVAL '30 days'
        `;
      } else if (period === 'year') {
        rows = await sql`
          SELECT COALESCE(SUM(ae.amount), 0) as total_earnings,
                 COUNT(cs.session_id) as total_sessions,
                 COALESCE(AVG(cs.duration_minutes), 0) as avg_session_length
          FROM consultation_sessions cs
          LEFT JOIN advocate_earnings ae ON ae.session_id = cs.session_id
          WHERE cs.advocate_id = ${req.params.id} AND cs.status = 'completed'
            AND cs.scheduled_date >= CURRENT_DATE - INTERVAL '1 year'
        `;
      } else {
        rows = await sql`
          SELECT COALESCE(SUM(ae.amount), 0) as total_earnings,
                 COUNT(cs.session_id) as total_sessions,
                 COALESCE(AVG(cs.duration_minutes), 0) as avg_session_length
          FROM consultation_sessions cs
          LEFT JOIN advocate_earnings ae ON ae.session_id = cs.session_id
          WHERE cs.advocate_id = ${req.params.id} AND cs.status = 'completed'
        `;
      }
      const e = rows[0];
      res.json({
        total_earnings:    parseFloat(e.total_earnings)    || 0,
        total_sessions:    Number(e.total_sessions)        || 0,
        avg_session_length: parseFloat(e.avg_session_length) || 0,
      });
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch earnings' });
    }
  });

  // POST /admin/create — managing partner creates a new advocate account + profile
  router.post('/admin/create', authenticateToken, requireRole('managing_partner'), async (req, res) => {
    const {
      full_name, email, phone, password, role,
      bar_number, experience_years, specializations,
      state, city, bio, languages, profile_photo, is_verified,
    } = req.body;

    if (!full_name || !email || !phone || !password || !bar_number || !experience_years || !state || !city) {
      return res.status(400).json({ error: 'Missing required fields' });
    }
    if (String(password).length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });

    try {
      const dupUser = await sql`SELECT user_id FROM users WHERE email = ${email} OR phone = ${phone}`;
      if (dupUser.length) return res.status(409).json({ error: 'Email or phone already in use' });

      const dupBar = await sql`SELECT advocate_id FROM advocates WHERE bar_number = ${bar_number}`;
      if (dupBar.length) return res.status(409).json({ error: 'Bar number already registered' });

      const user_id = uuidv4();
      const advocate_id = uuidv4();
      const password_hash = bcrypt.hashSync(String(password), 10);
      const advocateRole = role || 'senior_advocate';

      await sql`
        INSERT INTO users (user_id, full_name, email, phone, role, password_hash, is_active)
        VALUES (${user_id}, ${full_name}, ${email}, ${phone}, ${advocateRole}, ${password_hash}, 1)
      `;

      await sql`
        INSERT INTO advocates (
          advocate_id, user_id, bar_number, experience_years, specializations,
          state, city, bio, languages, profile_photo, is_verified, is_available
        ) VALUES (
          ${advocate_id}, ${user_id}, ${bar_number}, ${parseInt(experience_years)},
          ${JSON.stringify(specializations || [])}, ${state}, ${city},
          ${bio || ''}, ${JSON.stringify(languages || [])},
          ${profile_photo || null}, ${is_verified ? 1 : 0}, 1
        )
      `;

      const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
      for (const day of days) {
        await sql`
          INSERT INTO advocate_availability (availability_id, advocate_id, day_of_week, is_available, start_time, end_time)
          VALUES (${uuidv4()}, ${advocate_id}, ${day}, 1, '09:00', '18:00')
        `;
      }

      res.status(201).json({ user_id, advocate_id, full_name, message: 'Advocate created successfully' });
    } catch (err) {
      console.error('Create advocate error:', err);
      res.status(500).json({ error: 'Failed to create advocate' });
    }
  });

  // What stops an advocate from being deleted: open consultations, clients who are paying for one,
  // and requests nobody has answered. Checked again inside the transaction that deletes them.
  const OPEN_WORK = {
    sessions: "SELECT 1 FROM consultation_sessions WHERE advocate_id = $1 AND status IN ('scheduled', 'active')",
    orders: "SELECT 1 FROM booking_orders WHERE advocate_id = $1 AND (status = 'checking' OR (status = 'awaiting_payment' AND hold_until > NOW()))",
    requests: "SELECT 1 FROM consultation_requests WHERE advocate_id = $1 AND status = 'pending'",
  };
  async function openWork(advocateId) {
    const [n] = await sql(`SELECT ${Object.entries(OPEN_WORK).map(([key, query]) => `(SELECT COUNT(*)::int FROM (${query}) x) AS ${key}`).join(', ')}`, [advocateId]);
    const count = (number, one) => number > 0 && `${number} ${one}${number === 1 ? '' : 's'}`;
    return [count(n.sessions, 'open consultation'), count(n.orders, 'booking') && `${count(n.orders, 'booking')} being paid for`, count(n.requests, 'unanswered request')].filter(Boolean);
  }

  // DELETE /admin/:userId — remove an advocate's account. Clients keep their past consultations.
  router.delete('/admin/:userId', authenticateToken, requireRole('managing_partner'), async (req, res) => {
    const { userId } = req.params;

    try {
      const advocateRows = await sql`
        SELECT a.advocate_id, u.full_name
        FROM advocates a
        JOIN users u ON u.user_id = a.user_id
        WHERE u.user_id = ${userId}
          AND u.role IN ('senior_advocate', 'junior_advocate')
      `;
      if (advocateRows.length === 0) return res.status(404).json({ error: 'Advocate not found' });

      const { advocate_id: advocateId, full_name: advocateName } = advocateRows[0];
      const refuse = (open) => res.status(409).json({
        error: `${advocateName} still has ${open.join(', ') || 'open bookings'}. Complete, move or cancel these in Bookings, and check waiting payments in Finance, before deleting the advocate.`,
      });
      const open = await openWork(advocateId);
      if (open.length > 0) return refuse(open);

      const uploadedDocuments = await sql`
        SELECT stored_path FROM documents WHERE uploaded_by = ${userId} AND stored_path LIKE 'http%'
      `;
      const matterDocuments = await sql`
        SELECT blob_url FROM matter_documents WHERE uploader_id = ${userId} AND blob_url LIKE 'http%'
      `;
      const blobUrls = [...uploadedDocuments, ...matterDocuments]
        .map(document => document.stored_path || document.blob_url);
      const blobToken = process.env.BLOB_READ_WRITE_TOKEN;

      if (blobUrls.length > 0 && !blobToken) {
        return res.status(503).json({ error: "BLOB_READ_WRITE_TOKEN is required to remove this advocate's uploaded files." });
      }

      try {
      await sql.transaction([
        lockAdvocate(sql, advocateId),
        // Dividing by zero undoes everything when a booking came in since the check above
        sql(`SELECT 1 / (CASE WHEN ${Object.values(OPEN_WORK).map(query => `EXISTS (${query})`).join(' OR ')} THEN 0 ELSE 1 END)`, [advocateId]),
        sql`UPDATE clients SET user_id = NULL WHERE user_id = ${userId}`,
        sql`UPDATE clients SET onboarded_by = NULL WHERE onboarded_by = ${userId}`,
        sql`UPDATE cases SET conflict_checked_by = NULL WHERE conflict_checked_by = ${userId}`,
        sql`UPDATE matters SET user_id = NULL WHERE user_id = ${userId}`,
        sql`UPDATE matters SET created_by = NULL WHERE created_by = ${userId}`,
        sql`UPDATE consultation_requests SET user_id = NULL WHERE user_id = ${userId}`,
        sql`UPDATE bench_bookings SET user_id = NULL WHERE user_id = ${userId}`,
        sql`UPDATE matter_assignments SET assigned_by = NULL WHERE assigned_by = ${userId}`,
        sql`DELETE FROM matter_assignments WHERE advocate_id = ${userId}`,
        sql`DELETE FROM matter_advocates WHERE advocate_id = ${userId}`,
        sql`DELETE FROM matter_notes WHERE author_id = ${userId}`,
        sql`DELETE FROM matter_messages WHERE sender_id = ${userId}`,
        sql`UPDATE messages SET attachment_id = NULL WHERE attachment_id IN (
          SELECT document_id FROM documents WHERE uploaded_by = ${userId}
        )`,
        sql`DELETE FROM messages WHERE sender_id = ${userId}`,
        sql`DELETE FROM documents WHERE uploaded_by = ${userId}`,
        sql`DELETE FROM matter_documents WHERE uploader_id = ${userId}`,
        sql`DELETE FROM notifications WHERE user_id = ${userId}`,
        sql`DELETE FROM audit_logs WHERE actor_id = ${userId}`,
        // Consultations, and what was earned from them, stay on record under the advocate's name
        sql`DELETE FROM advocate_earnings WHERE retainer_id IN (SELECT retainer_id FROM retainer_clients WHERE advocate_id = ${advocateId})`,
        sql`UPDATE advocate_earnings SET advocate_id = NULL, description = CONCAT_WS(' · ', description, ${advocateName}::text) WHERE advocate_id = ${advocateId}`,
        sql`UPDATE consultation_sessions SET advocate_id = NULL, former_advocate = ${advocateName} WHERE advocate_id = ${advocateId}`,
        sql`UPDATE consultation_requests SET advocate_id = NULL, former_advocate = ${advocateName} WHERE advocate_id = ${advocateId}`,
        sql`DELETE FROM retainer_clients WHERE advocate_id = ${advocateId}`,
        sql`DELETE FROM advocate_reviews WHERE advocate_id = ${advocateId}`,
        sql`DELETE FROM advocate_availability WHERE advocate_id = ${advocateId}`,
        sql`DELETE FROM advocates WHERE advocate_id = ${advocateId}`,
        sql`DELETE FROM users WHERE user_id = ${userId}`,
      ]);
      } catch (err) {
        if (err.code !== '22012') throw err;
        return refuse(await openWork(advocateId));
      }

      let storageWarning = false;
      if (blobUrls.length > 0) {
        try {
          await Promise.all(blobUrls.map(url => del(url, { token: blobToken })));
        } catch (err) {
          storageWarning = true;
          console.error('Advocate document storage cleanup failed:', err);
        }
      }

      res.json({
        message: storageWarning
          ? 'Advocate deleted, but some stored files could not be removed.'
          : 'Advocate deleted. Their past consultations stay on record.',
        storage_warning: storageWarning,
      });
    } catch (err) {
      console.error('Delete advocate error:', err);
      res.status(500).json({ error: 'Failed to delete advocate and linked records' });
    }
  });

  return router;
};
