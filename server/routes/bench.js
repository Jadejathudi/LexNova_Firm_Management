const express = require('express');
const { shareable } = require('../lib/cors');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const bcrypt = require('bcryptjs');
const { del } = require('@vercel/blob');
const { authenticateToken, JWT_SECRET } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { insertWithNumber } = require('../lib/numbering');
const { notify, formatWhen } = require('../lib/notify');
const { joinCall } = require('../lib/video');
const { generateMeetUrl } = require('../googleCalendar');
const { todayInIndia, startsAt, isRealDate, normalizeTimeString, lockAdvocate: lockJudge } = require('../lib/slots');
const { photoLink, sendPhoto } = require('../lib/photos');

const DESK_ROLES = ['managing_partner', 'advisor', 'reception'];

function splitList(value) {
  return String(value || '').split(',').map(item => item.trim()).filter(Boolean);
}

// Corrects a stuck-shift typo in stored areas ("COnstitutional"); acronyms are left alone
function parseAreas(value) {
  const areas = JSON.parse(value || '[]').map(area =>
    area.replace(/\b([A-Z])([A-Z])(?=[a-z]{2,})/g, (_, first, second) => first + second.toLowerCase()));
  return [...new Set(areas)];
}

function isValidJudgePhoto(profilePhoto) {
  if (!profilePhoto) return true;
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(profilePhoto);
  if (!match) return false;
  const padding = match[2].endsWith('==') ? 2 : match[2].endsWith('=') ? 1 : 0;
  const sizeBytes = Math.floor(match[2].length * 3 / 4) - padding;
  return sizeBytes <= 500 * 1024;
}

const BENCH_SERVICES = [
  { id: 'review',  name: 'Case Review',          duration: '60 min call', icon: '📋',
    desc: 'The judge reviews the structured notes from your intake call and gives a frank judicial assessment of where your case stands.' },
  { id: 'second',  name: 'Second Opinion',        duration: '45 min call', icon: '🔍',
    desc: "Share your advocate's strategy. The judge gives an independent view on whether the approach is sound — and what they would do differently." },
  { id: 'prehear', name: 'Pre-Hearing Readiness', duration: '45 min call', icon: '⚖️',
    desc: 'Is your case actually ready to go before court? The judge does a structured readiness check — same rigour they applied from the bench.' },
  { id: 'settle',  name: 'Settlement Assessment', duration: '30 min call', icon: '🤝',
    desc: 'Has the other side made an offer? The judge tells you what courts actually award in comparable cases — so you can decide with full information.' },
];

const TIME_SLOTS = ['9:00 AM', '10:00 AM', '11:00 AM', '2:00 PM', '3:00 PM', '4:00 PM'];

// Photos go as links, see lib/photos.js
const JUDGE_PHOTO = `${photoLink('/api/bench/judges', 'j.judge_id', 'j.profile_photo')} AS profile_photo`;
// What anyone may see about a judge
const JUDGE_PROFILE = `j.judge_id, j.name, j.initials, j.tier, j.retired_year, j.years_on_bench, j.city, j.state, j.areas, j.bio,
  j.education, j.notable_areas, j.languages, j.total_slots, j.is_active, ${JUDGE_PHOTO}`;

// SQL condition: does another session already have this judge at this time? A time the desk confirmed
// replaces the one the client asked for. Each argument is a placeholder.
const slotTaken = ({ judge, date, slot, except = "''" }) => `(
  EXISTS (
    SELECT 1 FROM bench_bookings t
    WHERE t.judge_id = ${judge} AND t.status <> 'cancelled' AND t.booking_id <> ${except}
      AND COALESCE(t.confirmed_date, t.preferred_date) = ${date} AND COALESCE(t.confirmed_slot, t.preferred_slot) = ${slot})
  OR EXISTS (SELECT 1 FROM bench_blocked_slots x WHERE x.judge_id = ${judge} AND x.slot_date = ${date} AND x.time_slot = ${slot}))`;

// Gives the judge back the monthly place a booking used, in the month it was made
const RETURN_PLACE = `
  UPDATE bench_judge_slots p SET slots_booked = GREATEST(p.slots_booked - 1, 0)
  FROM done WHERE p.judge_id = done.judge_id AND p.month_year = TO_CHAR(done.created_at, 'YYYY-MM')`;

const STATUSES = ['pending', 'intake_scheduled', 'intake_done', 'session_scheduled', 'completed', 'cancelled'];
// What a judge can change each status to
const JUDGE_NEXT = { pending: ['intake_scheduled'], intake_scheduled: ['intake_done'], intake_done: ['session_scheduled'], session_scheduled: ['completed', 'cancelled'] };

function generateBookingRef() {
  const num = Math.floor(Math.random() * 90000) + 10000;
  return `BCH-${num}`;
}

function getAvailableDates() {
  const dates = [];
  const d = new Date(`${todayInIndia()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 2);
  while (dates.length < 14) {
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      dates.push(d.toISOString().split('T')[0]);
    }
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return dates;
}

function currentMonthYear() {
  return new Date().toISOString().slice(0, 7); // UTC, as in the database
}

function parseJudge(j, slotsBooked) {
  return {
    ...j,
    areas: parseAreas(j.areas),
    languages: JSON.parse(j.languages || '[]'),
    slots_booked: slotsBooked,
    slots_left: j.total_slots - slotsBooked,
    is_available: (j.total_slots - slotsBooked) > 0,
  };
}

// Jitsi rooms are open to anyone with the link, so the room name can't be worked out
// from the booking id without the server's secret.
function benchMeetUrl(bookingId) {
  return generateMeetUrl(crypto.createHmac('sha256', JWT_SECRET).update(`bench:${bookingId}`).digest('hex'));
}

// What the client is told when a booking reaches each status
const STATUS_MESSAGES = {
  intake_scheduled: 'Your intake call is being arranged.',
  intake_done: 'Your intake call is complete.',
  session_scheduled: 'Your session is confirmed.',
  completed: 'Your session is complete.',
  cancelled: 'Your session has been cancelled.',
};

module.exports = function (sql) {
  const router = express.Router();

  // Compares a booking before and after an update and tells the client what changed
  async function notifyBookingChange(before, after) {
    const moved = String(before.confirmed_date) !== String(after.confirmed_date) || before.confirmed_slot !== after.confirmed_slot;
    const statusChanged = before.status !== after.status;
    if (!statusChanged && !moved) return;
    const parts = [
      statusChanged ? STATUS_MESSAGES[after.status] : 'Your session time has changed.',
      after.confirmed_date && !['completed', 'cancelled'].includes(after.status) && `Date: ${formatWhen(after.confirmed_date, after.confirmed_slot)}.`,
    ].filter(Boolean);
    if (!parts.length) return;
    const joinable = after.status === 'session_scheduled' && after.session_format === 'video';
    await notify(sql, after.user_id, {
      title: `Bench Session ${after.booking_ref}`, message: parts.join(' '), type: 'bench',
      path: joinable ? `/call/bench/${after.booking_id}` : '/bench/my-sessions',
      button: joinable ? 'Join the call at that time' : 'View my sessions',
    });
  }

  // When the desk confirms, moves or cancels a session, the judge sees it in the app
  async function notifyJudge(before, after) {
    const changed = before.status !== after.status || String(before.confirmed_date) !== String(after.confirmed_date) || before.confirmed_slot !== after.confirmed_slot;
    if (!changed || !['session_scheduled', 'cancelled'].includes(after.status)) return;
    const [judge] = await sql`SELECT user_id FROM bench_judges WHERE judge_id = ${after.judge_id}`;
    const when = formatWhen(after.confirmed_date || after.preferred_date, after.confirmed_slot || after.preferred_slot);
    await notify(sql, judge?.user_id, {
      title: after.status === 'cancelled' ? 'Bench Session Cancelled' : 'Bench Session Confirmed',
      message: after.status === 'cancelled' ? `Session ${after.booking_ref} has been cancelled.` : `Session ${after.booking_ref} is confirmed for ${when}.`,
      type: 'bench', email: false,
    });
  }

  // ── GET /services ──────────────────────────────────────────────
  router.get('/services', (_req, res) => {
    res.json(BENCH_SERVICES);
  });

  // ── GET /judges ────────────────────────────────────────────────
  router.get('/judges', async (req, res) => {
    const { tier, area } = req.query;
    try {
      let query = `SELECT ${JUDGE_PROFILE} FROM bench_judges j WHERE is_active = 1`;
      const params = [];
      let idx = 1;
      if (tier && tier !== 'all') { query += ` AND tier = $${idx++}`; params.push(tier); }
      if (area && area !== 'all') { query += ` AND areas ILIKE $${idx++}`; params.push(`%${area}%`); }
      query += ` ORDER BY CASE tier WHEN 'hc' THEN 1 WHEN 'district' THEN 2 WHEN 'senior' THEN 3 WHEN 'junior' THEN 4 END, name`;

      const [judges, slotRows] = await Promise.all([
        sql(query, params),
        sql`SELECT judge_id, slots_booked FROM bench_judge_slots WHERE month_year = ${currentMonthYear()}`,
      ]);
      shareable(req, res);
      const slotMap = {};
      slotRows.forEach(r => { slotMap[r.judge_id] = r.slots_booked; });

      res.json(judges.map(j => parseJudge(j, slotMap[j.judge_id] || 0)));
    } catch (err) {
      console.error('GET /bench/judges:', err);
      res.status(500).json({ error: 'Failed to fetch judges' });
    }
  });

  // ── GET /judges/:id ────────────────────────────────────────────
  router.get('/judges/:id', async (req, res) => {
    try {
      const [rows, slotRows] = await Promise.all([
        sql(`SELECT ${JUDGE_PROFILE} FROM bench_judges j WHERE judge_id = $1 AND is_active = 1`, [req.params.id]),
        sql`SELECT slots_booked FROM bench_judge_slots WHERE judge_id = ${req.params.id} AND month_year = ${currentMonthYear()}`,
      ]);
      if (!rows.length) return res.status(404).json({ error: 'Judge not found' });
      const slotsBooked = slotRows[0]?.slots_booked || 0;

      res.json(parseJudge(rows[0], slotsBooked));
    } catch (err) {
      console.error('GET /bench/judges/:id:', err);
      res.status(500).json({ error: 'Failed to fetch judge' });
    }
  });

  // ── GET /judges/:id/photo ──────────────────────────────────────
  router.get('/judges/:id/photo', async (req, res, next) => {
    try {
      const [row] = await sql`SELECT profile_photo FROM bench_judges WHERE judge_id = ${req.params.id}`;
      sendPhoto(res, row?.profile_photo);
    } catch (err) { next(err); }
  });

  // ── GET /judges/:id/slots?date=YYYY-MM-DD ─────────────────────
  router.get('/judges/:id/slots', async (req, res) => {
    const { date } = req.query;
    try {
      let blockedSlots = [];
      if (isRealDate(date)) {
        const rows = await sql(`
          SELECT slot FROM unnest($3::text[]) AS slot
          WHERE ${slotTaken({ judge: '$1::text', date: '$2::date', slot: 'slot' })}`, [req.params.id, date, TIME_SLOTS]);
        blockedSlots = rows.map(r => r.slot);
      }
      res.json({
        available_dates: getAvailableDates(),
        time_slots: TIME_SLOTS,
        blocked_slots: blockedSlots,
      });
    } catch (err) {
      console.error('GET /bench/judges/:id/slots:', err);
      res.status(500).json({ error: 'Failed to fetch slots' });
    }
  });

  // ── POST /bookings ─────────────────────────────────────────────
  // Signed-in users only; the booker is always the account holder
  router.post('/bookings', authenticateToken, async (req, res) => {
    const userId = req.user.user_id;
    const { judge_id, service_type, preferred_date, preferred_slot, session_format } = req.body;

    if (!judge_id || !service_type || !preferred_date || !preferred_slot || !session_format) {
      return res.status(400).json({ error: 'judge_id, service_type, preferred_date, preferred_slot, session_format are required' });
    }
    const validServices = ['review', 'second', 'prehear', 'settle'];
    if (!validServices.includes(service_type)) {
      return res.status(400).json({ error: 'Invalid service_type' });
    }
    if (!['video', 'phone'].includes(session_format)) return res.status(400).json({ error: 'Choose a video or phone session' });
    if (!getAvailableDates().includes(preferred_date)) return res.status(400).json({ error: 'That date is not open for booking. Please choose one of the dates shown.' });
    if (!TIME_SLOTS.includes(preferred_slot)) return res.status(400).json({ error: 'Please choose one of the times shown.' });

    try {
      // Verify judge exists and has capacity
      const judgeRows = await sql`SELECT * FROM bench_judges WHERE judge_id = ${judge_id} AND is_active = 1`;
      if (!judgeRows.length) return res.status(404).json({ error: 'Judge not found' });
      const judge = judgeRows[0];

      const monthYear = currentMonthYear();
      const slotRows = await sql`SELECT slots_booked FROM bench_judge_slots WHERE judge_id = ${judge_id} AND month_year = ${monthYear}`;
      const slotsBooked = slotRows[0]?.slots_booked || 0;

      if (slotsBooked >= judge.total_slots) {
        return res.status(400).json({ error: 'This judge has no available slots this month' });
      }

      // Generate unique booking ref
      let bookingRef = generateBookingRef();
      const refCheck = await sql`SELECT booking_id FROM bench_bookings WHERE booking_ref = ${bookingRef}`;
      if (refCheck.length) bookingRef = `BCH-${Math.floor(Math.random() * 90000) + 10000}`;

      const bookingId = uuidv4();

      // Requests for the same judge wait for each other, so only the first gets the time and the monthly place
      const [, added] = await sql.transaction([
        lockJudge(sql, judge_id),
        sql(`
          WITH added AS (
            INSERT INTO bench_bookings
              (booking_id, booking_ref, judge_id, user_id, service_type, preferred_date, preferred_slot, session_format, status, created_at, updated_at)
            SELECT $4::text, $5::text, $1::text, $6::text, $7::text, $2::date, $3::text, $8::text, 'pending', NOW(), NOW()
            WHERE NOT ${slotTaken({ judge: '$1::text', date: '$2::date', slot: '$3::text' })}
              AND COALESCE((SELECT slots_booked FROM bench_judge_slots WHERE judge_id = $1::text AND month_year = $9::text), 0) < $10::int
            RETURNING booking_id
          ), counted AS (
            INSERT INTO bench_judge_slots (slot_id, judge_id, month_year, slots_booked)
            SELECT $11::text, $1::text, $9::text, 1 FROM added
            ON CONFLICT (judge_id, month_year) DO UPDATE SET slots_booked = bench_judge_slots.slots_booked + 1
          )
          SELECT booking_id FROM added`,
          [judge_id, preferred_date, preferred_slot, bookingId, bookingRef, userId, service_type, session_format, monthYear, judge.total_slots, uuidv4()]),
      ]);
      if (added.length === 0) return res.status(409).json({ error: 'This time slot is already booked. Please choose another.' });

      // Auto-create lightweight matter when the booker has a client record
      let matterId = null;
      try {
        const clientRows = await sql`SELECT client_id FROM clients WHERE user_id = ${userId}`;
        if (clientRows.length > 0) {
          const clientId = clientRows[0].client_id;
          const newMatterId = uuidv4();
          const serviceLabel = { review: 'Case Review', second: 'Second Opinion', prehear: 'Pre-Hearing Prep', settle: 'Settlement Assessment' }[service_type] || service_type;
          await insertWithNumber(sql, 'matter', (matterRef) => sql`
            INSERT INTO matters (matter_id, matter_ref, client_id, user_id, matter_type, title, status, brief, bench_booking_id, vertical_data, created_by)
            VALUES (${newMatterId}, ${matterRef}, ${clientId}, ${userId}, 'bench',
                    ${'Bench Session: ' + serviceLabel}, 'open', null, ${bookingId},
                    ${JSON.stringify({ service_type, session_format, judge_name: judge.name })}, ${userId})
          `);
          matterId = newMatterId; // reported only once the row exists
          await sql`INSERT INTO matter_advocates (id, matter_id, advocate_id) VALUES (${uuidv4()}, ${matterId}, ${judge.user_id})`;
        }
      } catch (mErr) {
        console.error('[Bench matter auto-create] skipped:', mErr.message);
      }

      const when = formatWhen(preferred_date, preferred_slot);
      const desk = await sql`SELECT user_id FROM users WHERE is_active = 1 AND role = ANY(${DESK_ROLES})`;
      await Promise.all([
        notify(sql, desk.map(u => u.user_id), { title: 'New Bench Request', message: `${req.user.full_name} asked for a session with ${judge.name}, ${bookingRef}, for ${when}.`, type: 'bench', email: false }),
        notify(sql, userId, { title: 'Bench Session Requested', message: `Your request ${bookingRef} with ${judge.name} for ${when} has been received.`, type: 'bench', path: '/bench/my-sessions', button: 'View my sessions' }),
        notify(sql, judge.user_id, { title: 'New Bench Request', message: `New session request ${bookingRef} for ${when}.`, type: 'bench', path: '/judge/dashboard', button: 'Open dashboard' }),
      ]);

      res.status(201).json({
        booking_id: bookingId,
        booking_ref: bookingRef,
        status: 'pending',
        judge_name: judge.name,
        preferred_date,
        preferred_slot,
        service_type,
        session_format,
        matter_id: matterId,
      });
    } catch (err) {
      console.error('POST /bench/bookings:', err);
      res.status(500).json({ error: 'Failed to create booking' });
    }
  });

  // ── GET /bookings/ref/:ref — for the client, the judge and the front desk ──
  // Booking refs are short enough to guess, so anyone else gets the same answer as for a wrong ref
  router.get('/bookings/ref/:ref', authenticateToken, async (req, res) => {
    try {
      const rows = await sql(`
        SELECT b.*, j.name AS judge_name, j.tier, j.city, j.initials, ${JUDGE_PHOTO}
        FROM bench_bookings b
        JOIN bench_judges j ON b.judge_id = j.judge_id
        WHERE b.booking_ref = $1 AND ($2::boolean OR b.user_id = $3 OR j.user_id = $3)`,
        [req.params.ref, DESK_ROLES.includes(req.user.role), req.user.user_id]);
      if (!rows.length) return res.status(404).json({ error: 'Booking not found' });
      res.json(rows[0]);
    } catch (err) {
      console.error('GET /bench/bookings/ref/:ref:', err);
      res.status(500).json({ error: 'Failed to fetch booking' });
    }
  });

  // ── GET /bookings/:id/join — how to enter the video call, for the client, the judge and the front desk ──
  router.get('/bookings/:id/join', authenticateToken, async (req, res) => {
    try {
      const [booking] = await sql`
        SELECT b.booking_id, b.user_id, b.session_format, b.status, j.user_id AS judge_user_id
        FROM bench_bookings b JOIN bench_judges j ON b.judge_id = j.judge_id
        WHERE b.booking_id = ${req.params.id}
      `;
      if (!booking) return res.status(404).json({ error: 'Session not found' });
      const isHost = booking.judge_user_id === req.user.user_id || DESK_ROLES.includes(req.user.role);
      if (!isHost && booking.user_id !== req.user.user_id) return res.status(403).json({ error: 'Forbidden' });
      if (booking.session_format !== 'video') return res.status(400).json({ error: 'This session is not a video call' });
      if (booking.status !== 'session_scheduled') {
        const closed = ['completed', 'cancelled'].includes(booking.status);
        return res.status(409).json({ error: closed ? `This session is ${booking.status}` : 'This session is not confirmed yet' });
      }
      res.json(await joinCall({ sessionId: booking.booking_id, fallbackUrl: benchMeetUrl(booking.booking_id), user: req.user, isHost }));
    } catch (err) {
      console.error('GET /bench/bookings/:id/join:', err.message);
      res.status(502).json({ error: "We couldn't open the video room. Please try again in a moment." });
    }
  });

  // ── GET /my-sessions (requires auth) ──────────────────────────
  router.get('/my-sessions', authenticateToken, async (req, res) => {
    try {
      const rows = await sql(`
        SELECT b.*, j.name AS judge_name, j.tier, j.city, j.initials, ${JUDGE_PHOTO}, j.years_on_bench,
               m.matter_id AS matter_id, m.matter_ref AS matter_ref, cd.case_summary
        FROM bench_bookings b
        JOIN bench_judges j ON b.judge_id = j.judge_id
        LEFT JOIN matters m ON m.bench_booking_id = b.booking_id
        LEFT JOIN bench_case_details cd ON cd.booking_id = b.booking_id
        WHERE b.user_id = $1
        ORDER BY b.created_at DESC`, [req.user.user_id]);
      res.json(rows);
    } catch (err) {
      console.error('GET /bench/my-sessions:', err);
      res.status(500).json({ error: 'Failed to fetch sessions' });
    }
  });

  // ── Admin: GET /admin/bookings ─────────────────────────────────
  router.get('/admin/bookings',
    authenticateToken,
    requireRole('managing_partner', 'advisor', 'reception'),
    async (req, res) => {
      const { status } = req.query;
      try {
        let query = `
          SELECT b.*, j.name AS judge_name, j.tier, j.city, u.full_name AS client_name
          FROM bench_bookings b
          JOIN bench_judges j ON b.judge_id = j.judge_id
          LEFT JOIN users u ON b.user_id = u.user_id
          WHERE 1=1
        `;
        const params = [];
        let idx = 1;
        if (status && status !== 'all') { query += ` AND b.status = $${idx++}`; params.push(status); }
        query += ` ORDER BY b.created_at DESC`;

        const rows = await sql(query, params);
        res.json(rows);
      } catch (err) {
        console.error('GET /bench/admin/bookings:', err);
        res.status(500).json({ error: 'Failed to fetch bookings' });
      }
    }
  );

  // ── Admin: PATCH /admin/bookings/:id ──────────────────────────
  router.patch('/admin/bookings/:id',
    authenticateToken,
    requireRole('managing_partner', 'advisor', 'reception'),
    async (req, res) => {
      const { intake_notes, session_notes } = req.body;
      try {
        const [before] = await sql`SELECT * FROM bench_bookings WHERE booking_id = ${req.params.id}`;
        if (!before) return res.status(404).json({ error: 'Booking not found' });
        const status = req.body.status || before.status;
        const date = req.body.confirmed_date || before.confirmed_date;
        const slot = req.body.confirmed_slot || before.confirmed_slot;
        if (!STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
        if (before.status === 'cancelled' && status !== 'cancelled') return res.status(409).json({ error: 'This session was cancelled and its time may be taken. Ask the client to book again.' });

        const moved = date !== before.confirmed_date || slot !== before.confirmed_slot;
        if (moved && ['completed', 'cancelled'].includes(before.status)) return res.status(409).json({ error: `This session is already ${before.status}` });
        if (moved && status !== 'cancelled') {
          if (date && !isRealDate(date)) return res.status(400).json({ error: 'Enter a valid date' });
          if (slot && slot !== before.confirmed_slot && !TIME_SLOTS.includes(slot)) return res.status(400).json({ error: `Choose one of these times: ${TIME_SLOTS.join(', ')}` });
          const time = normalizeTimeString(slot || before.preferred_slot);
          if (!time || !(startsAt(date || before.preferred_date, time) > new Date())) return res.status(400).json({ error: 'Choose a date and time in the future' });
        }

        const [, saved] = await sql.transaction([
          lockJudge(sql, before.judge_id),
          sql(`
            WITH done AS (
              UPDATE bench_bookings SET
                status = $4::text, confirmed_date = $5::date, confirmed_slot = $6::text,
                intake_notes = COALESCE($7::text, intake_notes), session_notes = COALESCE($8::text, session_notes), updated_at = NOW()
              WHERE booking_id = $9::text AND status = $10::text
                AND (NOT $11::boolean OR NOT ${slotTaken({ judge: '$1::text', date: '$2::date', slot: '$3::text', except: '$9::text' })})
              RETURNING *
            ), returned AS (${RETURN_PLACE} AND done.status = 'cancelled' AND $10::text <> 'cancelled')
            SELECT * FROM done`,
            [before.judge_id, date || before.preferred_date, slot || before.preferred_slot, status, date, slot,
              intake_notes || null, session_notes || null, before.booking_id, before.status, moved && status !== 'cancelled']),
        ]);
        const after = saved[0];
        if (!after) {
          const [now] = await sql`SELECT status FROM bench_bookings WHERE booking_id = ${before.booking_id}`;
          return res.status(409).json({ error: now?.status === before.status ? 'The judge already has a session at that time. Please choose another one.' : 'This session was changed a moment ago. Please refresh the page.' });
        }
        await Promise.all([notifyBookingChange(before, after), notifyJudge(before, after)]);
        res.json({ success: true });
      } catch (err) {
        console.error('PATCH /bench/admin/bookings/:id:', err);
        res.status(500).json({ error: 'Failed to update booking' });
      }
    }
  );

  // ── Admin: GET /admin/judges ───────────────────────────────────
  router.get('/admin/judges',
    authenticateToken,
    requireRole('managing_partner', 'advisor', 'reception'),
    async (req, res) => {
      try {
        const monthYear = currentMonthYear();
        const judges = await sql(`
          SELECT ${JUDGE_PROFILE} FROM bench_judges j
          ORDER BY CASE tier WHEN 'hc' THEN 1 WHEN 'district' THEN 2 WHEN 'senior' THEN 3 WHEN 'junior' THEN 4 END, name`);
        const slotRows = await sql`SELECT judge_id, slots_booked FROM bench_judge_slots WHERE month_year = ${monthYear}`;
        const slotMap = {};
        slotRows.forEach(r => { slotMap[r.judge_id] = r.slots_booked; });

        res.json(judges.map(j => parseJudge(j, slotMap[j.judge_id] || 0)));
      } catch (err) {
        console.error('GET /bench/admin/judges:', err);
        res.status(500).json({ error: 'Failed to fetch judges' });
      }
    }
  );

  // ── Admin: POST /admin/judges — create judge login and Bench profile ──
  router.post('/admin/judges', authenticateToken, requireRole('managing_partner'), async (req, res) => {
    const {
      name, initials, email, phone, password, tier, retired_year,
      years_on_bench, city, state, bio, education, notable_areas, profile_photo,
    } = req.body;
    const areas = splitList(req.body.areas);
    const languages = splitList(req.body.languages);
    const retiredYear = Number(retired_year);
    const yearsOnBench = Number(years_on_bench);
    const totalSlots = req.body.total_slots === '' || req.body.total_slots === undefined
      ? 8
      : Number(req.body.total_slots);

    if (!name?.trim() || !initials?.trim() || !email?.trim() || !phone?.trim() || !password ||
        !tier || !retired_year || !years_on_bench || !city?.trim() || !state?.trim() ||
        !bio?.trim() || areas.length === 0 || languages.length === 0) {
      return res.status(400).json({ error: 'Complete all required judge and account fields.' });
    }
    if (!['hc', 'district', 'senior', 'junior'].includes(tier)) {
      return res.status(400).json({ error: 'Invalid judge tier.' });
    }
    if (initials.trim().length > 4 || !Number.isInteger(retiredYear) || retiredYear < 1900 || retiredYear > new Date().getFullYear() ||
      !Number.isInteger(yearsOnBench) ||
        yearsOnBench < 0 || !Number.isInteger(totalSlots) || totalSlots < 1) {
      return res.status(400).json({ error: 'Check initials, judge experience, retirement year, and monthly slots.' });
    }
    if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters.' });
    if (!isValidJudgePhoto(profile_photo)) {
      return res.status(400).json({ error: 'Judge portrait must be a JPG, PNG, or WebP image no larger than 500 KB.' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const normalizedPhone = phone.trim();
    const profilePhoto = profile_photo || null;
    try {
      const duplicateRows = await sql`
        SELECT user_id FROM users WHERE LOWER(email) = ${normalizedEmail} OR phone = ${normalizedPhone}
      `;
      if (duplicateRows.length > 0) return res.status(409).json({ error: 'Email or phone already in use.' });

      const userId = uuidv4();
      const judgeId = uuidv4();
      const passwordHash = bcrypt.hashSync(password, 10);
      await sql.transaction([
        sql`INSERT INTO users (user_id, full_name, email, phone, role, password_hash, is_active)
          VALUES (${userId}, ${name.trim()}, ${normalizedEmail}, ${normalizedPhone}, 'judge', ${passwordHash}, 1)`,
        sql`INSERT INTO bench_judges (
          judge_id, user_id, name, initials, tier, retired_year, years_on_bench,
          city, state, areas, bio, education, notable_areas, languages, total_slots, profile_photo
        ) VALUES (
          ${judgeId}, ${userId}, ${name.trim()}, ${initials.trim().toUpperCase()}, ${tier},
          ${retiredYear}, ${yearsOnBench}, ${city.trim()}, ${state.trim()}, ${JSON.stringify(areas)},
          ${bio.trim()}, ${education?.trim() || null}, ${notable_areas?.trim() || null},
          ${JSON.stringify(languages)}, ${totalSlots}, ${profilePhoto}
        )`,
      ]);

      res.status(201).json({ judge_id: judgeId, user_id: userId, name: name.trim(), message: 'Judge created successfully.' });
    } catch (err) {
      if (err.code === '23505') return res.status(409).json({ error: 'Email or phone already in use.' });
      console.error('POST /bench/admin/judges:', err);
      res.status(500).json({ error: 'Failed to create judge.' });
    }
  });

  // ── Admin: DELETE /admin/judges/:id — remove judge and linked Bench data ──
  router.delete('/admin/judges/:id', authenticateToken, requireRole('managing_partner'), async (req, res) => {
    try {
      const judgeRows = await sql`
        SELECT judge_id, user_id, profile_photo, name
        FROM bench_judges WHERE judge_id = ${req.params.id}
      `;
      if (judgeRows.length === 0) return res.status(404).json({ error: 'Judge not found.' });

      const judge = judgeRows[0];
      const blobRows = await sql`
        SELECT stored_path AS url FROM documents WHERE uploaded_by = ${judge.user_id} AND stored_path LIKE 'http%'
        UNION
        SELECT blob_url AS url FROM matter_documents WHERE uploader_id = ${judge.user_id} AND blob_url LIKE 'http%'
        UNION
        SELECT md.blob_url AS url FROM matter_documents md
        WHERE md.blob_url LIKE 'http%' AND md.matter_id IN (
          SELECT matter_id FROM matters WHERE bench_booking_id IN (
            SELECT booking_id FROM bench_bookings WHERE judge_id = ${judge.judge_id}
          )
        )
      `;
      const blobUrls = [...new Set([
        judge.profile_photo,
        ...blobRows.map(row => row.url),
      ].filter(url => typeof url === 'string' && url.startsWith('http')) )];
      const blobToken = process.env.BLOB_READ_WRITE_TOKEN;
      if (blobUrls.length > 0 && !blobToken) {
        return res.status(503).json({ error: 'BLOB_READ_WRITE_TOKEN is required to remove this judge’s uploaded files.' });
      }

      await sql.transaction([
        sql`UPDATE clients SET user_id = NULL WHERE user_id = ${judge.user_id}`,
        sql`UPDATE clients SET onboarded_by = NULL WHERE onboarded_by = ${judge.user_id}`,
        sql`UPDATE cases SET conflict_checked_by = NULL WHERE conflict_checked_by = ${judge.user_id}`,
        sql`UPDATE matters SET user_id = NULL WHERE user_id = ${judge.user_id}`,
        sql`UPDATE matters SET created_by = NULL WHERE created_by = ${judge.user_id}`,
        sql`UPDATE consultation_requests SET user_id = NULL WHERE user_id = ${judge.user_id}`,
        sql`UPDATE bench_bookings SET user_id = NULL WHERE user_id = ${judge.user_id}`,
        sql`UPDATE matter_assignments SET assigned_by = NULL WHERE assigned_by = ${judge.user_id}`,
        sql`DELETE FROM matter_assignments WHERE advocate_id = ${judge.user_id}`,
        sql`DELETE FROM matter_advocates WHERE advocate_id = ${judge.user_id} OR matter_id IN (
          SELECT matter_id FROM matters WHERE bench_booking_id IN (
            SELECT booking_id FROM bench_bookings WHERE judge_id = ${judge.judge_id}
          )
        )`,
        sql`DELETE FROM matter_notes WHERE author_id = ${judge.user_id} OR matter_id IN (
          SELECT matter_id FROM matters WHERE bench_booking_id IN (
            SELECT booking_id FROM bench_bookings WHERE judge_id = ${judge.judge_id}
          )
        )`,
        sql`DELETE FROM matter_messages WHERE sender_id = ${judge.user_id} OR matter_id IN (
          SELECT matter_id FROM matters WHERE bench_booking_id IN (
            SELECT booking_id FROM bench_bookings WHERE judge_id = ${judge.judge_id}
          )
        )`,
        sql`UPDATE messages SET attachment_id = NULL WHERE attachment_id IN (
          SELECT document_id FROM documents WHERE uploaded_by = ${judge.user_id}
        )`,
        sql`DELETE FROM messages WHERE sender_id = ${judge.user_id}`,
        sql`DELETE FROM documents WHERE uploaded_by = ${judge.user_id}`,
        sql`DELETE FROM matter_documents WHERE uploader_id = ${judge.user_id} OR matter_id IN (
          SELECT matter_id FROM matters WHERE bench_booking_id IN (
            SELECT booking_id FROM bench_bookings WHERE judge_id = ${judge.judge_id}
          )
        )`,
        sql`DELETE FROM matters WHERE bench_booking_id IN (
          SELECT booking_id FROM bench_bookings WHERE judge_id = ${judge.judge_id}
        )`,
        sql`DELETE FROM notifications WHERE user_id = ${judge.user_id}`,
        sql`DELETE FROM audit_logs WHERE actor_id = ${judge.user_id}`,
        sql`DELETE FROM bench_case_details WHERE booking_id IN (
          SELECT booking_id FROM bench_bookings WHERE judge_id = ${judge.judge_id}
        )`,
        sql`DELETE FROM bench_judge_slots WHERE judge_id = ${judge.judge_id}`,
        sql`DELETE FROM bench_blocked_slots WHERE judge_id = ${judge.judge_id}`,
        sql`DELETE FROM bench_bookings WHERE judge_id = ${judge.judge_id}`,
        sql`DELETE FROM bench_judges WHERE judge_id = ${judge.judge_id}`,
        sql`DELETE FROM users WHERE user_id = ${judge.user_id}`,
      ]);

      let storageWarning = false;
      if (blobUrls.length > 0) {
        try {
          await Promise.all(blobUrls.map(url => del(url, { token: blobToken })));
        } catch (err) {
          storageWarning = true;
          console.error('Judge Blob cleanup failed:', err);
        }
      }

      res.json({
        message: storageWarning
          ? `${judge.name} and Bench records were deleted, but some stored images/files could not be removed.`
          : `${judge.name} and linked Bench records were deleted successfully.`,
        storage_warning: storageWarning,
      });
    } catch (err) {
      console.error('DELETE /bench/admin/judges/:id:', err);
      res.status(500).json({ error: 'Failed to delete judge and linked Bench records.' });
    }
  });

  // ── Admin: GET /admin/stats ────────────────────────────────────
  router.get('/admin/stats',
    authenticateToken,
    requireRole('managing_partner', 'advisor', 'reception'),
    async (req, res) => {
      try {
        const monthYear = currentMonthYear();
        const totalBookings = await sql`SELECT COUNT(*) AS count FROM bench_bookings`;
        const pendingBookings = await sql`SELECT COUNT(*) AS count FROM bench_bookings WHERE status = 'pending'`;
        const completedBookings = await sql`SELECT COUNT(*) AS count FROM bench_bookings WHERE status = 'completed'`;
        const thisMonth = await sql`
          SELECT COUNT(*) AS count FROM bench_bookings
          WHERE TO_CHAR(created_at, 'YYYY-MM') = ${monthYear}
        `;
        const judgeCount = await sql`SELECT COUNT(*) AS count FROM bench_judges WHERE is_active = 1`;

        res.json({
          total_bookings: Number(totalBookings[0].count),
          pending_bookings: Number(pendingBookings[0].count),
          completed_bookings: Number(completedBookings[0].count),
          bookings_this_month: Number(thisMonth[0].count),
          active_judges: Number(judgeCount[0].count),
        });
      } catch (err) {
        console.error('GET /bench/admin/stats:', err);
        res.status(500).json({ error: 'Failed to fetch stats' });
      }
    }
  );

  // ── JUDGE ENDPOINTS ────────────────────────────────────────────
  // Judges authenticate via POST /api/auth/login (unified endpoint)

  // ── GET /judge/me (requires auth & judge role) ─────────────────
  router.get('/judge/me', authenticateToken, async (req, res) => {
    if (req.user.role !== 'judge') {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    try {
      const judges = await sql(`SELECT ${JUDGE_PROFILE} FROM bench_judges j WHERE user_id = $1`, [req.user.user_id]);
      if (!judges.length) {
        return res.status(404).json({ error: 'Judge profile not found' });
      }

      const judge = judges[0];
      const monthYear = currentMonthYear();
      const slotRows = await sql`SELECT slots_booked FROM bench_judge_slots WHERE judge_id = ${judge.judge_id} AND month_year = ${monthYear}`;
      const slotsBooked = slotRows[0]?.slots_booked || 0;

      res.json({
        ...judge,
        areas: parseAreas(judge.areas),
        languages: JSON.parse(judge.languages || '[]'),
        slots_booked: slotsBooked,
        slots_left: judge.total_slots - slotsBooked,
      });
    } catch (err) {
      console.error('GET /bench/judge/me:', err);
      res.status(500).json({ error: 'Failed to fetch judge profile' });
    }
  });

  // ── GET /judge/sessions (requires auth & judge role) ──────────
  router.get('/judge/sessions', authenticateToken, async (req, res) => {
    if (req.user.role !== 'judge') {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const { status } = req.query;
    try {
      const judges = await sql`SELECT judge_id FROM bench_judges WHERE user_id = ${req.user.user_id}`;
      if (!judges.length) {
        return res.status(404).json({ error: 'Judge profile not found' });
      }

      const judgeId = judges[0].judge_id;
      let rows;
      if (status && status !== 'all') {
        rows = await sql`
          SELECT b.*, j.name AS judge_name, j.tier, j.city, j.initials, j.years_on_bench,
                 u.full_name AS client_name, u.email AS client_email, u.phone AS client_phone,
                 m.matter_id AS matter_id, m.matter_ref AS matter_ref
          FROM bench_bookings b
          JOIN bench_judges j ON b.judge_id = j.judge_id
          LEFT JOIN users u ON b.user_id = u.user_id
          LEFT JOIN matters m ON m.bench_booking_id = b.booking_id
          WHERE b.judge_id = ${judgeId} AND b.status = ${status}
          ORDER BY b.preferred_date ASC, b.preferred_slot ASC
        `;
      } else {
        rows = await sql`
          SELECT b.*, j.name AS judge_name, j.tier, j.city, j.initials, j.years_on_bench,
                 u.full_name AS client_name, u.email AS client_email, u.phone AS client_phone,
                 m.matter_id AS matter_id, m.matter_ref AS matter_ref
          FROM bench_bookings b
          JOIN bench_judges j ON b.judge_id = j.judge_id
          LEFT JOIN users u ON b.user_id = u.user_id
          LEFT JOIN matters m ON m.bench_booking_id = b.booking_id
          WHERE b.judge_id = ${judgeId}
          ORDER BY b.preferred_date ASC, b.preferred_slot ASC
        `;
      }

      res.json(rows);
    } catch (err) {
      console.error('GET /bench/judge/sessions:', err);
      res.status(500).json({ error: 'Failed to fetch sessions' });
    }
  });

  // ── PATCH /judge/sessions/:id (requires auth & judge role) ────
  router.patch('/judge/sessions/:id', authenticateToken, async (req, res) => {
    if (req.user.role !== 'judge') {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    const { status, judge_notes, session_notes } = req.body;
    try {
      // Verify judge owns this booking
      const judges = await sql`SELECT judge_id FROM bench_judges WHERE user_id = ${req.user.user_id}`;
      if (!judges.length) {
        return res.status(404).json({ error: 'Judge profile not found' });
      }

      const bookings = await sql`
        SELECT * FROM bench_bookings WHERE booking_id = ${req.params.id} AND judge_id = ${judges[0].judge_id}
      `;
      if (!bookings.length) {
        return res.status(404).json({ error: 'Booking not found or unauthorized' });
      }

      const now = bookings[0].status;
      const next = status || now;
      if (next !== now && !JUDGE_NEXT[now]?.includes(next)) return res.status(409).json({ error: `This session is ${now.replace('_', ' ')} and can't be changed to ${String(next).replace('_', ' ')}` });

      const [after] = await sql(`
        WITH done AS (
          UPDATE bench_bookings SET
            status         = $2::text,
            judge_notes    = COALESCE($3::text, judge_notes),
            session_notes  = COALESCE($4::text, session_notes),
            updated_at     = NOW()
          WHERE booking_id = $1::text AND status = $5::text
          RETURNING *
        ), returned AS (${RETURN_PLACE} AND done.status = 'cancelled' AND $5::text <> 'cancelled')
        SELECT * FROM done`, [req.params.id, next, judge_notes || null, session_notes || null, now]);
      if (!after) return res.status(409).json({ error: 'This session was changed a moment ago. Please refresh the page.' });
      await notifyBookingChange(bookings[0], after);

      res.json({ success: true });
    } catch (err) {
      console.error('PATCH /bench/judge/sessions/:id:', err);
      res.status(500).json({ error: 'Failed to update session' });
    }
  });

  // A session can only be linked to a case of the client who booked it. A link saved before that
  // was checked is left out here, so nobody sees someone else's case.
  async function caseDetails(bookingId) {
    const [details] = await sql`
      SELECT cd.*, k.matter_id AS linked_matter_id, k.matter_number AS linked_matter_ref,
             k.matter_number, k.title AS matter_title, k.status AS matter_status, k.matter_type
      FROM bench_case_details cd
      JOIN bench_bookings b ON b.booking_id = cd.booking_id
      LEFT JOIN clients c ON c.user_id = b.user_id
      LEFT JOIN cases k ON k.matter_id = cd.linked_matter_id AND k.client_id = c.client_id
      WHERE cd.booking_id = ${bookingId}
      ORDER BY k.matter_id NULLS LAST LIMIT 1`;
    return details || {};
  }

  // ── GET /judge/sessions/:id/case-details ──────────────────────────
  router.get('/judge/sessions/:id/case-details', authenticateToken, async (req, res) => {
    if (req.user.role !== 'judge') return res.status(403).json({ error: 'Forbidden' });
    try {
      const bookings = await sql`
        SELECT b.booking_id FROM bench_bookings b
        JOIN bench_judges j ON b.judge_id = j.judge_id
        WHERE b.booking_id = ${req.params.id} AND j.user_id = ${req.user.user_id}
      `;
      if (!bookings.length) return res.status(404).json({ error: 'Booking not found or unauthorized' });

      res.json(await caseDetails(req.params.id));
    } catch (err) {
      console.error('GET /bench/judge/sessions/:id/case-details:', err);
      res.status(500).json({ error: 'Failed to fetch case details' });
    }
  });

  // ── PATCH /judge/sessions/:id/case-details ────────────────────────
  router.patch('/judge/sessions/:id/case-details', authenticateToken, async (req, res) => {
    if (req.user.role !== 'judge') return res.status(403).json({ error: 'Forbidden' });
    const { case_summary } = req.body;
    const linked_matter_ref = String(req.body.linked_matter_ref ?? '').trim();
    try {
      const bookings = await sql`
        SELECT b.booking_id, b.user_id FROM bench_bookings b
        JOIN bench_judges j ON b.judge_id = j.judge_id
        WHERE b.booking_id = ${req.params.id} AND j.user_id = ${req.user.user_id}
      `;
      if (!bookings.length) return res.status(404).json({ error: 'Booking not found or unauthorized' });

      let matterId = null;
      if (linked_matter_ref) {
        const [found] = await sql`
          SELECT k.matter_id FROM cases k JOIN clients c ON c.client_id = k.client_id
          WHERE UPPER(k.matter_number) = UPPER(${linked_matter_ref}) AND c.user_id = ${bookings[0].user_id}`;
        // The same answer for a wrong number and for another client's case
        if (!found) return res.status(400).json({ error: 'This client has no case with that number. Check the number or leave it empty.' });
        matterId = found.matter_id;
      }

      const detailId = require('crypto').randomUUID();
      await sql`
        INSERT INTO bench_case_details (detail_id, booking_id, case_summary, linked_matter_id, linked_matter_ref, updated_at)
        VALUES (${detailId}, ${req.params.id}, ${case_summary || null}, ${matterId}, ${linked_matter_ref || null}, NOW())
        ON CONFLICT (booking_id) DO UPDATE SET
          case_summary      = EXCLUDED.case_summary,
          linked_matter_id  = EXCLUDED.linked_matter_id,
          linked_matter_ref = EXCLUDED.linked_matter_ref,
          updated_at        = NOW()
      `;

      res.json({ success: true });
    } catch (err) {
      console.error('PATCH /bench/judge/sessions/:id/case-details:', err);
      res.status(500).json({ error: 'Failed to save case details' });
    }
  });

  // ── GET /bookings/:ref/case-details (client read-only) ────────────
  router.get('/bookings/:ref/case-details', authenticateToken, async (req, res) => {
    try {
      const bookings = await sql`
        SELECT booking_id FROM bench_bookings
        WHERE booking_ref = ${req.params.ref} AND user_id = ${req.user.user_id}
      `;
      if (!bookings.length) return res.status(404).json({ error: 'Booking not found or unauthorized' });

      res.json(await caseDetails(bookings[0].booking_id));
    } catch (err) {
      console.error('GET /bench/bookings/:ref/case-details:', err);
      res.status(500).json({ error: 'Failed to fetch case details' });
    }
  });

  // ── PATCH /bookings/:id/client-notes (requires auth, client only) ──
  router.patch('/bookings/:id/client-notes', authenticateToken, async (req, res) => {
    const { client_notes } = req.body;
    try {
      // Verify user is the booking owner
      const bookings = await sql`
        SELECT * FROM bench_bookings WHERE booking_id = ${req.params.id} AND user_id = ${req.user.user_id}
      `;
      if (!bookings.length) {
        return res.status(404).json({ error: 'Booking not found or unauthorized' });
      }

      await sql`
        UPDATE bench_bookings SET
          client_notes = ${client_notes || null},
          updated_at = NOW()
        WHERE booking_id = ${req.params.id}
      `;

      res.json({ success: true });
    } catch (err) {
      console.error('PATCH /bench/bookings/:id/client-notes:', err);
      res.status(500).json({ error: 'Failed to update notes' });
    }
  });

  // ── PATCH /bookings/:id/cancel — client cancels their own pending booking ──
  router.patch('/bookings/:id/cancel', authenticateToken, async (req, res) => {
    try {
      const bookings = await sql`
        SELECT * FROM bench_bookings WHERE booking_id = ${req.params.id} AND user_id = ${req.user.user_id}
      `;
      if (!bookings.length) {
        return res.status(404).json({ error: 'Booking not found or unauthorized' });
      }
      const booking = bookings[0];
      if (!['pending', 'intake_scheduled'].includes(booking.status)) {
        return res.status(400).json({ error: 'This session can no longer be cancelled' });
      }

      const done = await sql(`
        WITH done AS (
          UPDATE bench_bookings SET status = 'cancelled', updated_at = NOW()
          WHERE booking_id = $1 AND status IN ('pending', 'intake_scheduled') RETURNING *
        ), returned AS (${RETURN_PLACE})
        SELECT booking_id FROM done`, [req.params.id]);
      if (done.length === 0) return res.status(409).json({ error: 'This session can no longer be cancelled' });

      const [judge] = await sql`SELECT user_id FROM bench_judges WHERE judge_id = ${booking.judge_id}`;
      await notify(sql, judge?.user_id, { title: 'Bench Session Cancelled', message: `The client cancelled ${booking.booking_ref} for ${formatWhen(booking.confirmed_date || booking.preferred_date, booking.confirmed_slot || booking.preferred_slot)}.`, type: 'bench', path: '/judge/dashboard', button: 'Open dashboard' });

      res.json({ success: true });
    } catch (err) {
      console.error('PATCH /bench/bookings/:id/cancel:', err);
      res.status(500).json({ error: 'Failed to cancel booking' });
    }
  });

  return router;
};
