const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { insertWithNumber } = require('../lib/numbering');

const DESK_ROLES = ['managing_partner', 'advisor', 'reception'];
const REQUEST_STATUSES = ['pending', 'accepted', 'declined', 'completed'];
const URGENT_TYPES = ['criminal', 'civil', 'corporate', 'family', 'real_estate', 'other']; // what the consultations table accepts
const { generateMeetUrl } = require('../googleCalendar');
const { notify, formatWhen } = require('../lib/notify');
const { joinCall } = require('../lib/video');

// Types the matters table accepts for a consultation ('bench' is reserved for Bench bookings)
const MATTER_TYPES = ['corporate', 'tax', 'immigration', 'criminal', 'civil', 'family', 'real_estate'];

// The booking form also offers "Other". File those (and anything unknown) as civil,
// and keep what the client chose at the top of the brief.
function matterFieldsFor(bookedType, brief) {
  const type = String(bookedType).trim().toLowerCase();
  if (MATTER_TYPES.includes(type)) return { type, brief: brief || null };
  return { type: 'civil', brief: `[Booked as: ${String(bookedType).trim()}]${brief ? ' ' + brief : ''}` };
}

module.exports = function (sql) {
  const router = express.Router();

  // True when the caller is the advocate behind this advocate_id
  async function isOwnAdvocate(user, advocateId) {
    if (!advocateId) return false;
    const rows = await sql`SELECT advocate_id FROM advocates WHERE advocate_id = ${advocateId} AND user_id = ${user.user_id}`;
    return rows.length > 0;
  }

  // Front desk (partner/advisor/reception) or the advocate themself
  async function canManageAdvocate(user, advocateId) {
    return DESK_ROLES.includes(user.role) || isOwnAdvocate(user, advocateId);
  }

  function normalizeTimeString(time) {
    if (!time) return null;
    const cleaned = time.trim().toLowerCase().replace('.', '');
    const match = cleaned.match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (!match) return null;
    let hour = parseInt(match[1], 10);
    const minute = match[2];
    const meridiem = match[3];
    if (meridiem) {
      if (meridiem === 'pm' && hour < 12) hour += 12;
      if (meridiem === 'am' && hour === 12) hour = 0;
    }
    return `${hour.toString().padStart(2, '0')}:${minute}`;
  }

  async function isSlotAvailable(advocate_id, scheduled_date, scheduled_time, duration_minutes) {
    const normalizedTime = normalizeTimeString(scheduled_time);
    if (!normalizedTime) return true;
    const conflict = await sql`
      SELECT session_id FROM consultation_sessions
      WHERE advocate_id = ${advocate_id}
        AND scheduled_date = ${scheduled_date}
        AND status NOT IN ('cancelled', 'completed')
        AND ABS(
          (CAST(SUBSTR(scheduled_time, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(scheduled_time, 4, 2) AS INTEGER)) -
          (CAST(SUBSTR(${normalizedTime}, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(${normalizedTime}, 4, 2) AS INTEGER))
        ) < ${duration_minutes || 30}
      LIMIT 1
    `;
    return conflict.length === 0;
  }

  async function createSessionRecord({ request_id, advocate_id, client_name, client_phone, scheduled_date, scheduled_time, duration_minutes = 30, session_mode = 'video', notes }) {
    const sessionId = uuidv4();
    const normalizedTime = normalizeTimeString(scheduled_time) || scheduled_time;
    const meeting_link = session_mode === 'video' ? generateMeetUrl(sessionId) : null;

    await sql`
      INSERT INTO consultation_sessions
        (session_id, request_id, advocate_id, client_name, client_phone, scheduled_date, scheduled_time, duration_minutes, session_mode, status, meeting_link, notes)
      VALUES (${sessionId}, ${request_id || null}, ${advocate_id}, ${client_name}, ${client_phone}, ${scheduled_date}, ${normalizedTime}, ${duration_minutes}, ${session_mode}, 'scheduled', ${meeting_link}, ${notes || null})
    `;

    return { session_id: sessionId, advocate_id, client_name, client_phone, scheduled_date, scheduled_time: normalizedTime, duration_minutes, session_mode, status: 'scheduled', meeting_link, notes: notes || null };
  }

  // Tells the client (when they have an account) and the advocate about a new session
  async function notifyBooked(session, clientUserId) {
    const [advocate] = await sql`SELECT u.user_id, u.full_name FROM advocates a JOIN users u ON a.user_id = u.user_id WHERE a.advocate_id = ${session.advocate_id}`;
    const mode = { video: 'Video', phone: 'Phone', office: 'In-person' }[session.session_mode];
    const when = formatWhen(session.scheduled_date, session.scheduled_time);
    const video = session.session_mode === 'video';
    const common = {
      title: 'Consultation Booked', type: 'consultation',
      path: video ? `/call/${session.session_id}` : `/consultation/${session.session_id}`,
      button: video ? 'Join the call at that time' : 'View details',
    };
    await Promise.all([
      notify(sql, clientUserId, { ...common, message: `${mode} consultation with ${advocate?.full_name || 'your advocate'} on ${when}.` }),
      notify(sql, advocate?.user_id, { ...common, message: `${mode} consultation with ${session.client_name} on ${when}.` }),
    ]);
  }

  // The session when this user may open it, otherwise an error to send back
  async function findSession(user, sessionId) {
    const [session] = await sql`
      SELECT cs.*,
        (SELECT u.full_name FROM advocates adv JOIN users u ON adv.user_id = u.user_id WHERE adv.advocate_id = cs.advocate_id) as advocate_name,
        (SELECT u.email FROM advocates adv JOIN users u ON adv.user_id = u.user_id WHERE adv.advocate_id = cs.advocate_id) as advocate_email
      FROM consultation_sessions cs
      WHERE cs.session_id = ${sessionId}
    `;
    if (!session) return { status: 404, error: 'Session not found' };
    const isHost = await canManageAdvocate(user, session.advocate_id);
    if (!isHost) {
      const owner = session.request_id ? await sql`SELECT user_id FROM consultation_requests WHERE request_id = ${session.request_id}` : [];
      if (owner[0]?.user_id !== user.user_id) return { status: 403, error: 'Forbidden' };
    }
    return { session, isHost };
  }

  // GET /my-requests
  router.get('/my-requests', authenticateToken, async (req, res) => {
    try {
      const requests = await sql`
        SELECT cr.*, a.city, a.state,
          (SELECT u.full_name FROM advocates adv JOIN users u ON adv.user_id = u.user_id WHERE adv.advocate_id = cr.advocate_id) as advocate_name
        FROM consultation_requests cr
        LEFT JOIN advocates a ON cr.advocate_id = a.advocate_id
        WHERE cr.user_id = ${req.user.user_id}
        ORDER BY cr.submitted_at DESC
      `;
      res.json(requests);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch consultation requests' });
    }
  });

  // GET /requests
  router.get('/requests', authenticateToken, requireRole(...DESK_ROLES), async (req, res) => {
    try {
      const requests = await sql`
        SELECT cr.*, a.city, a.state,
          (SELECT u.full_name FROM advocates adv JOIN users u ON adv.user_id = u.user_id WHERE adv.advocate_id = cr.advocate_id) as advocate_name
        FROM consultation_requests cr
        LEFT JOIN advocates a ON cr.advocate_id = a.advocate_id
        ORDER BY cr.submitted_at DESC
      `;
      res.json(requests);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch consultation requests' });
    }
  });

  // GET /requests/:advocateId
  router.get('/requests/:advocateId', authenticateToken, async (req, res) => {
    try {
      if (!(await canManageAdvocate(req.user, req.params.advocateId))) return res.status(403).json({ error: 'Forbidden' });
      const requests = await sql`SELECT * FROM consultation_requests WHERE advocate_id = ${req.params.advocateId} ORDER BY submitted_at DESC`;
      res.json(requests);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch consultation requests' });
    }
  });

  // POST /requests
  router.post('/requests', authenticateToken, async (req, res) => {
    const { advocate_id, client_name, client_phone, client_email, matter_type, brief, urgency, preferred_mode, preferred_date, preferred_time } = req.body;

    if (!advocate_id || !matter_type) return res.status(400).json({ error: 'Advocate and matter type are required' });
    if (!client_name || !client_phone) return res.status(400).json({ error: 'Client name and phone are required' });
    if (!preferred_date || !preferred_time) return res.status(400).json({ error: 'Preferred date and time are required' });

    try {
      const advocateRows = await sql`SELECT advocate_id FROM advocates WHERE advocate_id = ${advocate_id}`;
      if (advocateRows.length === 0) return res.status(404).json({ error: 'Advocate not found' });

      const normalizedUrgency = urgency === 'urgent' ? 'high' : urgency === 'standard' ? 'normal' : urgency || 'normal';
      const session_mode = ['video', 'phone', 'office'].includes(preferred_mode) ? preferred_mode : 'video';

      if (!(await isSlotAvailable(advocate_id, preferred_date, preferred_time, 30))) {
        return res.status(409).json({ error: 'This time slot is no longer available. Please choose a different time.' });
      }

      const requestId = uuidv4();
      await sql`
        INSERT INTO consultation_requests
          (request_id, user_id, advocate_id, client_name, client_phone, client_email, matter_type, brief, urgency, preferred_mode, preferred_date, preferred_time, status)
        VALUES (${requestId}, ${req.user.user_id}, ${advocate_id}, ${client_name.trim()}, ${client_phone.trim()}, ${client_email || null}, ${matter_type}, ${brief || null}, ${normalizedUrgency}, ${session_mode}, ${preferred_date}, ${preferred_time}, 'accepted')
      `;

      const session = await createSessionRecord({
        request_id: requestId, advocate_id,
        client_name: client_name.trim(), client_phone: client_phone.trim(),
        scheduled_date: preferred_date, scheduled_time: preferred_time,
        duration_minutes: 30, session_mode, notes: brief || null,
      });

      // Auto-create a lightweight matter linked to this consultation
      try {
        const matterId = uuidv4();

        let clientId = null;
        if (req.user?.user_id) {
          const clientRows = await sql`SELECT client_id FROM clients WHERE user_id = ${req.user.user_id}`;
          if (clientRows.length > 0) clientId = clientRows[0].client_id;
        }

        if (clientId) {
          const { type: matterType, brief: matterBrief } = matterFieldsFor(matter_type, brief);
          await insertWithNumber(sql, 'matter', (matterRef) => sql`
            INSERT INTO matters (matter_id, matter_ref, client_id, user_id, matter_type, title, status, brief, consultation_id, created_by)
            VALUES (${matterId}, ${matterRef}, ${clientId}, ${req.user.user_id}, ${matterType}, ${'Consultation: ' + (brief?.slice(0, 80) || matter_type)}, 'open', ${matterBrief}, ${requestId}, ${req.user.user_id})
          `);

          const advUserRows = await sql`SELECT user_id FROM advocates WHERE advocate_id = ${advocate_id}`;
          if (advUserRows.length > 0) {
            await sql`INSERT INTO matter_advocates (id, matter_id, advocate_id) VALUES (${uuidv4()}, ${matterId}, ${advUserRows[0].user_id})`;
          }
        }
      } catch (mErr) {
        console.error('[Matter auto-create] skipped:', mErr.message);
      }

      await notifyBooked(session, req.user.user_id);

      res.status(201).json({ request_id: requestId, session_id: session.session_id, meeting_link: session.meeting_link, scheduled_date: session.scheduled_date, scheduled_time: session.scheduled_time, session_mode: session.session_mode, message: 'Consultation scheduled successfully.' });
    } catch (err) {
      console.error('Error creating consultation request:', err);
      res.status(500).json({ error: 'Failed to create consultation request' });
    }
  });

  // POST /urgent — a signed-in user asks the team to call them; no advocate, slot or payment.
  // Saved with the guest bookings, where the front desk already looks, and the desk is notified.
  router.post('/urgent', authenticateToken, async (req, res) => {
    const matter_type = String(req.body?.matter_type || '').trim().toLowerCase();
    const description = String(req.body?.description || '').trim();
    if (!URGENT_TYPES.includes(matter_type)) return res.status(400).json({ error: 'Please choose the type of matter' });
    if (!description) return res.status(400).json({ error: 'Please tell us briefly what happened' });
    if (description.length > 2000) return res.status(400).json({ error: 'Please keep the description under 2000 characters' });

    try {
      // The caller's own account details, never what the page sent
      const [caller] = await sql`SELECT full_name, phone FROM users WHERE user_id = ${req.user.user_id}`;
      if (!caller?.phone) return res.status(400).json({ error: 'Add a phone number to your profile so we can call you' });

      const recent = await sql`
        SELECT 1 FROM consultations
        WHERE guest_phone = ${caller.phone} AND preferred_time = 'ASAP' AND status = 'booked' AND created_at > NOW() - INTERVAL '10 minutes' LIMIT 1`;
      if (recent.length > 0) return res.status(409).json({ error: 'We already have your urgent request and will call you. If you need to add something, please call us.' });

      const id = uuidv4();
      const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      await sql`
        INSERT INTO consultations (consultation_id, guest_name, guest_phone, matter_type, description, urgency, consultation_mode, preferred_date, preferred_time)
        VALUES (${id}, ${caller.full_name}, ${caller.phone}, ${matter_type}, ${description}, 'high', 'phone', ${today}, 'ASAP')`;

      const desk = await sql`SELECT user_id FROM users WHERE is_active = 1 AND role = ANY(${DESK_ROLES})`;
      await notify(sql, desk.map(u => u.user_id), {
        title: 'Urgent Help Request', type: 'consultation', path: '/crm/consultations', button: 'Open bookings',
        message: `${caller.full_name} (${caller.phone}) needs an urgent call about a ${matter_type.replace('_', ' ')} matter.`,
      });
      res.status(201).json({ request_id: id, phone: caller.phone });
    } catch (err) {
      console.error('POST /consultations/urgent:', err);
      res.status(500).json({ error: "We couldn't send your request. Please try again or call us." });
    }
  });

  // PUT /requests/:requestId
  router.put('/requests/:requestId', authenticateToken, async (req, res) => {
    const { status } = req.body;
    if (!REQUEST_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
    try {
      const existing = await sql`SELECT advocate_id, user_id, status FROM consultation_requests WHERE request_id = ${req.params.requestId}`;
      if (existing.length === 0) return res.status(404).json({ error: 'Consultation request not found' });
      if (!(await canManageAdvocate(req.user, existing[0].advocate_id))) return res.status(403).json({ error: 'Forbidden' });
      const rows = await sql`UPDATE consultation_requests SET status = ${status}, updated_at = NOW() WHERE request_id = ${req.params.requestId} RETURNING request_id`;
      if (rows.length === 0) return res.status(404).json({ error: 'Consultation request not found' });
      if (status === 'declined' && existing[0].status !== 'declined') {
        await notify(sql, existing[0].user_id, { title: 'Consultation Request Declined', message: 'The advocate could not take your consultation request. You can choose another advocate or time.', type: 'consultation', path: '/advocates', button: 'Find an advocate' });
      }
      res.json({ message: 'Updated successfully' });
    } catch (err) {
      res.status(500).json({ error: 'Failed to update consultation request' });
    }
  });

  // GET /sessions
  router.get('/sessions', authenticateToken, requireRole(...DESK_ROLES), async (req, res) => {
    try {
      const sessions = await sql`
        SELECT cs.*, u.full_name as advocate_name
        FROM consultation_sessions cs
        LEFT JOIN advocates a ON cs.advocate_id = a.advocate_id
        LEFT JOIN users u ON a.user_id = u.user_id
        ORDER BY cs.scheduled_date DESC, cs.scheduled_time DESC
      `;
      res.json(sessions);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch consultation sessions' });
    }
  });

  // GET /sessions/:advocateId
  router.get('/sessions/:advocateId', authenticateToken, async (req, res) => {
    try {
      if (!(await canManageAdvocate(req.user, req.params.advocateId))) return res.status(403).json({ error: 'Forbidden' });
      const sessions = await sql`
        SELECT cs.*, u.full_name as advocate_name
        FROM consultation_sessions cs
        LEFT JOIN advocates a ON cs.advocate_id = a.advocate_id
        LEFT JOIN users u ON a.user_id = u.user_id
        WHERE cs.advocate_id = ${req.params.advocateId}
        ORDER BY cs.scheduled_date ASC, cs.scheduled_time ASC
      `;
      res.json(sessions);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch consultation sessions' });
    }
  });

  // POST /sessions
  router.post('/sessions', authenticateToken, async (req, res) => {
    const { advocate_id, client_name, client_phone, client_email, scheduled_date, scheduled_time, duration_minutes, session_mode, notes, request_id } = req.body;
    if (!advocate_id || !client_name || !client_phone) return res.status(400).json({ error: 'Advocate, client name, and phone are required' });
    if (!scheduled_date || !/^\d{4}-\d{2}-\d{2}$/.test(scheduled_date) || !normalizeTimeString(scheduled_time)) {
      return res.status(400).json({ error: 'Valid scheduled_date (YYYY-MM-DD) and scheduled_time are required' });
    }
    if (session_mode && !['video', 'phone', 'office'].includes(session_mode)) return res.status(400).json({ error: 'Invalid session_mode' });
    try {
      if (!(await canManageAdvocate(req.user, advocate_id))) return res.status(403).json({ error: 'Forbidden' });
      if (!(await isSlotAvailable(advocate_id, scheduled_date, scheduled_time, duration_minutes || 30))) {
        return res.status(409).json({ error: 'This time slot is already booked for the advocate.' });
      }
      const session = await createSessionRecord({ request_id, advocate_id, client_name, client_phone, client_email, scheduled_date, scheduled_time, duration_minutes, session_mode, notes });
      const [request] = request_id ? await sql`SELECT user_id FROM consultation_requests WHERE request_id = ${request_id} AND advocate_id = ${advocate_id}` : [];
      await notifyBooked(session, request?.user_id);
      res.status(201).json({ ...session, message: 'Session created successfully' });
    } catch (err) {
      res.status(500).json({ error: err.message || 'Failed to create session' });
    }
  });

  // POST /requests/:requestId/schedule — front desk creates the session for a request at its requested time
  router.post('/requests/:requestId/schedule', authenticateToken, async (req, res) => {
    try {
      const rows = await sql`SELECT * FROM consultation_requests WHERE request_id = ${req.params.requestId}`;
      if (rows.length === 0) return res.status(404).json({ error: 'Consultation request not found' });
      const request = rows[0];
      if (!(await canManageAdvocate(req.user, request.advocate_id))) return res.status(403).json({ error: 'Forbidden' });

      const existing = await sql`
        SELECT * FROM consultation_sessions
        WHERE request_id = ${request.request_id} AND status NOT IN ('cancelled')
        LIMIT 1
      `;
      if (existing.length > 0) return res.status(409).json({ error: 'A session already exists for this request', session: existing[0] });

      if (!request.preferred_date || !normalizeTimeString(request.preferred_time)) {
        return res.status(400).json({ error: 'The request has no valid preferred date and time' });
      }
      if (!(await isSlotAvailable(request.advocate_id, request.preferred_date, request.preferred_time, 30))) {
        return res.status(409).json({ error: 'The requested time is no longer free for this advocate' });
      }

      const session = await createSessionRecord({
        request_id: request.request_id,
        advocate_id: request.advocate_id,
        client_name: request.client_name,
        client_phone: request.client_phone,
        scheduled_date: request.preferred_date,
        scheduled_time: request.preferred_time,
        duration_minutes: 30,
        session_mode: request.preferred_mode || 'video',
        notes: request.brief,
      });
      await sql`UPDATE consultation_requests SET status = 'accepted', updated_at = NOW() WHERE request_id = ${request.request_id}`;
      await notifyBooked(session, request.user_id);
      res.status(201).json({ ...session, message: 'Session scheduled' });
    } catch (err) {
      console.error('POST /consultations/requests/:id/schedule:', err);
      res.status(500).json({ error: 'Failed to schedule session' });
    }
  });

  // GET /:sessionId/details
  router.get('/:sessionId/details', authenticateToken, async (req, res) => {
    try {
      const { session, status, error } = await findSession(req.user, req.params.sessionId);
      if (error) return res.status(status).json({ error });
      res.json(session);
    } catch (err) {
      res.status(500).json({ error: 'Failed to fetch session' });
    }
  });

  // GET /:sessionId/join — how to enter the video call, for the client, the advocate and the front desk
  router.get('/:sessionId/join', authenticateToken, async (req, res) => {
    try {
      const { session, isHost, status, error } = await findSession(req.user, req.params.sessionId);
      if (error) return res.status(status).json({ error });
      if (session.session_mode !== 'video') return res.status(400).json({ error: 'This consultation is not a video call' });
      if (['cancelled', 'completed'].includes(session.status)) return res.status(409).json({ error: `This consultation is ${session.status}` });
      res.json(await joinCall({ sessionId: session.session_id, fallbackUrl: session.meeting_link, user: req.user, isHost }));
    } catch (err) {
      console.error('GET /consultations/:id/join:', err.message);
      res.status(502).json({ error: "We couldn't open the video room. Please try again in a moment." });
    }
  });

  return router;
};
