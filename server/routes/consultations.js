const express = require('express');
const { requireCurrentPage } = require('../lib/pageVersion');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken } = require('../middleware/auth');
const { requireRole } = require('../middleware/rbac');
const { insertWithNumber } = require('../lib/numbering');

const REQUEST_STATUSES = ['pending', 'accepted', 'declined', 'completed'];
const URGENT_TYPES = ['criminal', 'civil', 'corporate', 'family', 'real_estate', 'other']; // what the consultations table accepts
const { generateMeetUrl } = require('../googleCalendar');
const { notify } = require('../lib/notify');
const { futureSlot, whyClosed, isSlotAvailable } = require('../lib/slots');
const createBookings = require('../lib/bookings');
const createSessions = require('../lib/sessions');
const { joinCall } = require('../lib/video');
const { fail } = require('../lib/errors');

const { DESK_ROLES, consultationStatements, bookedMessage } = createBookings;
const MAX_TEXT = 2000;

module.exports = function (sql) {
  const router = express.Router();
  const bookings = createBookings(sql);
  const sessions = createSessions(sql);

  // Sends a problem the user can act on; anything else is logged and answered with `message`
  function sendProblem(res, err, message) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    console.error('[Consultations]', err);
    res.status(500).json({ error: message });
  }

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

  async function createSessionRecord({ request_id, advocate_id, client_name, client_phone, scheduled_date, scheduled_time, duration_minutes = 30, session_mode = 'video', notes }) {
    const sessionId = uuidv4();
    const meeting_link = session_mode === 'video' ? generateMeetUrl(sessionId) : null;

    await sql`
      INSERT INTO consultation_sessions
        (session_id, request_id, advocate_id, client_name, client_phone, scheduled_date, scheduled_time, duration_minutes, session_mode, status, meeting_link, notes)
      VALUES (${sessionId}, ${request_id || null}, ${advocate_id}, ${client_name}, ${client_phone}, ${scheduled_date}, ${scheduled_time}, ${duration_minutes}, ${session_mode}, 'scheduled', ${meeting_link}, ${notes || null})
    `;

    return { session_id: sessionId, advocate_id, client_name, client_phone, scheduled_date, scheduled_time, duration_minutes, session_mode, status: 'scheduled', meeting_link, notes: notes || null };
  }

  // Tells the client (when they have an account) and the advocate about a new session
  async function notifyBooked(session, clientUserId) {
    const [advocate] = await sql`SELECT u.user_id, u.full_name FROM advocates a JOIN users u ON a.user_id = u.user_id WHERE a.advocate_id = ${session.advocate_id}`;
    await Promise.all([
      notify(sql, clientUserId, bookedMessage(session, advocate?.full_name || 'your advocate')),
      notify(sql, advocate?.user_id, bookedMessage(session, session.client_name)),
    ]);
  }

  // The session when this user may open it, otherwise an error to send back
  async function findSession(user, sessionId) {
    const [session] = await sql`
      SELECT cs.*,
        COALESCE(u.full_name, cs.former_advocate) as advocate_name, u.email as advocate_email,
        o.amount AS paid_amount, rf.amount AS refund_amount, rf.status AS refund_status
      FROM consultation_sessions cs
      LEFT JOIN advocates a ON a.advocate_id = cs.advocate_id
      LEFT JOIN users u ON u.user_id = a.user_id
      LEFT JOIN booking_orders o ON o.session_id = cs.session_id
      LEFT JOIN refunds rf ON rf.order_id = o.order_id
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
          COALESCE((SELECT u.full_name FROM users u WHERE u.user_id = a.user_id), cr.former_advocate) as advocate_name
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
          COALESCE((SELECT u.full_name FROM users u WHERE u.user_id = a.user_id), cr.former_advocate) as advocate_name,
          s.session_id, s.status AS session_status
        FROM consultation_requests cr
        LEFT JOIN advocates a ON cr.advocate_id = a.advocate_id
        LEFT JOIN LATERAL (
          SELECT session_id, status FROM consultation_sessions WHERE request_id = cr.request_id ORDER BY created_at DESC LIMIT 1
        ) s ON TRUE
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

  // POST /requests — a client's request is held until they have paid; staff book directly
  router.post('/requests', authenticateToken, requireCurrentPage, async (req, res) => {
    const { advocate_id, client_name, client_phone, client_email, matter_type, brief, urgency, preferred_mode, preferred_date, preferred_time } = req.body;

    if (!advocate_id || !matter_type) return res.status(400).json({ error: 'Advocate and matter type are required' });
    if (!client_name || !client_phone) return res.status(400).json({ error: 'Client name and phone are required' });
    if (!preferred_date || !preferred_time) return res.status(400).json({ error: 'Preferred date and time are required' });
    if (String(brief || '').length > MAX_TEXT) return res.status(400).json({ error: `Please keep the description under ${MAX_TEXT} characters` });
    const slot = futureSlot(preferred_date, preferred_time);
    if (!slot) return res.status(400).json({ error: 'Please choose a date and time in the future' });

    const details = {
      client_name: String(client_name).trim(), client_phone: String(client_phone).trim(), client_email: client_email || null,
      matter_type: String(matter_type), brief: brief ? String(brief) : null,
      urgency: urgency === 'urgent' ? 'high' : urgency === 'standard' ? 'normal' : urgency || 'normal',
      mode: ['video', 'phone', 'office'].includes(preferred_mode) ? preferred_mode : 'video',
    };

    try {
      const advocateRows = await sql`SELECT advocate_id FROM advocates WHERE advocate_id = ${advocate_id}`;
      if (advocateRows.length === 0) return res.status(404).json({ error: 'Advocate not found' });

      if (req.user.role === 'client') {
        return res.status(201).json({ order_id: await bookings.orderConsultation(req.user.user_id, advocate_id, slot, details) });
      }

      const closed = await whyClosed(sql, advocate_id, slot);
      if (closed) return res.status(400).json({ error: closed });
      if (!(await isSlotAvailable(sql, advocate_id, slot.date, slot.time))) {
        return res.status(409).json({ error: 'This time slot is no longer available. Please choose a different time.' });
      }
      const [client] = await sql`SELECT client_id FROM clients WHERE user_id = ${req.user.user_id}`;
      const requestId = uuidv4(), sessionId = uuidv4();
      const save = (matterRef) => sql.transaction(consultationStatements(sql, {
        requestId, sessionId, matterId: uuidv4(), matterRef, clientId: client?.client_id, userId: req.user.user_id, advocateId: advocate_id, date: slot.date, time: slot.time, d: details,
      }));
      await (client ? insertWithNumber(sql, 'matter', save) : save(null));

      const [session] = await sql`SELECT * FROM consultation_sessions WHERE session_id = ${sessionId}`;
      await notifyBooked({ ...session, scheduled_date: slot.date }, req.user.user_id);
      res.status(201).json({ request_id: requestId, session_id: sessionId, meeting_link: session.meeting_link, scheduled_date: slot.date, scheduled_time: slot.time, session_mode: details.mode, message: 'Consultation scheduled successfully.' });
    } catch (err) { sendProblem(res, err, 'Failed to create consultation request'); }
  });

  // POST /urgent — a client asks for an urgent call. The desk is told once the payment is confirmed.
  router.post('/urgent', authenticateToken, requireRole('client'), async (req, res) => {
    const matter_type = String(req.body?.matter_type || '').trim().toLowerCase();
    const description = String(req.body?.description || '').trim();
    if (!URGENT_TYPES.includes(matter_type)) return res.status(400).json({ error: 'Please choose the type of matter' });
    if (!description) return res.status(400).json({ error: 'Please tell us briefly what happened' });
    if (description.length > MAX_TEXT) return res.status(400).json({ error: `Please keep the description under ${MAX_TEXT} characters` });

    try {
      // The caller's own account details, never what the page sent
      const [caller] = await sql`SELECT phone FROM users WHERE user_id = ${req.user.user_id}`;
      if (!caller?.phone) return res.status(400).json({ error: 'Add a phone number to your profile so we can call you' });
      res.status(201).json({ order_id: await bookings.orderUrgentHelp(req.user.user_id, { matter_type, description, phone: caller.phone }) });
    } catch (err) { sendProblem(res, err, "We couldn't send your request. Please try again or call us."); }
  });

  // PUT /requests/:requestId — declining or completing a request does the same to its session
  router.put('/requests/:requestId', authenticateToken, async (req, res) => {
    const { status } = req.body;
    if (!REQUEST_STATUSES.includes(status)) return res.status(400).json({ error: 'Invalid status' });
    try {
      const existing = await sql`SELECT advocate_id, user_id, status FROM consultation_requests WHERE request_id = ${req.params.requestId}`;
      if (existing.length === 0) return res.status(404).json({ error: 'Consultation request not found' });
      if (!(await canManageAdvocate(req.user, existing[0].advocate_id))) return res.status(403).json({ error: 'Forbidden' });
      const reason = String(req.body.reason ?? '').trim().slice(0, 300) || null;
      if (['declined', 'completed'].includes(status)) {
        const [session] = await sql`
          SELECT session_id FROM consultation_sessions WHERE request_id = ${req.params.requestId} AND status <> 'cancelled' ORDER BY created_at DESC LIMIT 1`;
        if (session && status === 'completed') await sessions.complete(session.session_id, req.user);
        if (session && status === 'declined') await sessions.cancel(session.session_id, req.user, { reason, declined: true });
        if (session) return res.json({ message: 'Updated successfully' });
      }
      const rows = await sql`UPDATE consultation_requests SET status = ${status}, updated_at = NOW() WHERE request_id = ${req.params.requestId} RETURNING request_id`;
      if (rows.length === 0) return res.status(404).json({ error: 'Consultation request not found' });
      if (status === 'declined' && existing[0].status !== 'declined') {
        await notify(sql, existing[0].user_id, { title: 'Consultation Request Declined', message: `The advocate could not take your consultation request.${reason ? ` Reason: ${reason}` : ''} You can choose another advocate or time.`, type: 'consultation', path: '/advocates', button: 'Find an advocate' });
      }
      res.json({ message: 'Updated successfully' });
    } catch (err) { sendProblem(res, err, 'Failed to update consultation request'); }
  });

  // PATCH /sessions/:sessionId — { action: 'complete' }, { action: 'move', date, time } or
  // { action: 'cancel', reason, refund }. For the front desk and the session's own advocate.
  router.patch('/sessions/:sessionId', authenticateToken, async (req, res) => {
    const { action, date, time, refund } = req.body || {};
    const reason = String(req.body?.reason ?? '').trim();
    if (!['complete', 'move', 'cancel'].includes(action)) return res.status(400).json({ error: 'Invalid action' });
    if (action === 'cancel' && !reason) return res.status(400).json({ error: 'Tell the client why the consultation is cancelled' });
    if (reason.length > 300) return res.status(400).json({ error: 'Keep the reason under 300 characters' });
    try {
      const [session] = await sql`SELECT advocate_id FROM consultation_sessions WHERE session_id = ${req.params.sessionId}`;
      if (!session) return res.status(404).json({ error: 'Session not found' });
      if (!(await canManageAdvocate(req.user, session.advocate_id))) return res.status(403).json({ error: 'Forbidden' });
      let result = {};
      if (action === 'complete') await sessions.complete(req.params.sessionId, req.user);
      if (action === 'move') await sessions.move(req.params.sessionId, req.user, { date, time });
      // Only the front desk may keep part of the client's money
      if (action === 'cancel') result = await sessions.cancel(req.params.sessionId, req.user, { reason, refund: DESK_ROLES.includes(req.user.role) ? refund : undefined });
      await sql`
        INSERT INTO audit_logs (log_id, actor_id, action, resource_type, resource_id, ip_address)
        VALUES (${uuidv4()}, ${req.user.user_id}, ${`${action.toUpperCase()}_CONSULTATION`}, 'consultation_session', ${req.params.sessionId}, ${req.ip})`;
      res.json({ message: 'Consultation updated', ...result });
    } catch (err) { sendProblem(res, err, 'Failed to update the consultation'); }
  });

  // GET /sessions
  router.get('/sessions', authenticateToken, requireRole(...DESK_ROLES), async (req, res) => {
    try {
      const sessions = await sql`
        SELECT cs.*, COALESCE(u.full_name, cs.former_advocate) as advocate_name,
          o.amount AS paid_amount, rf.amount AS refund_amount, rf.status AS refund_status
        FROM consultation_sessions cs
        LEFT JOIN advocates a ON cs.advocate_id = a.advocate_id
        LEFT JOIN users u ON a.user_id = u.user_id
        LEFT JOIN booking_orders o ON o.session_id = cs.session_id
        LEFT JOIN refunds rf ON rf.order_id = o.order_id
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
    const slot = futureSlot(scheduled_date, scheduled_time);
    if (!slot) return res.status(400).json({ error: 'Please choose a date and time in the future' });
    const length = duration_minutes === undefined ? 30 : Number(duration_minutes);
    if (!Number.isInteger(length) || length < 15 || length > 240) return res.status(400).json({ error: 'duration_minutes must be between 15 and 240' });
    if (session_mode && !['video', 'phone', 'office'].includes(session_mode)) return res.status(400).json({ error: 'Invalid session_mode' });
    try {
      if (!(await canManageAdvocate(req.user, advocate_id))) return res.status(403).json({ error: 'Forbidden' });
      const closed = await whyClosed(sql, advocate_id, slot, { length });
      if (closed) return res.status(400).json({ error: closed });
      if (!(await isSlotAvailable(sql, advocate_id, slot.date, slot.time, length))) {
        return res.status(409).json({ error: 'This time slot is already booked for the advocate.' });
      }
      const session = await createSessionRecord({ request_id, advocate_id, client_name, client_phone, client_email, scheduled_date: slot.date, scheduled_time: slot.time, duration_minutes: length, session_mode, notes });
      const [request] = request_id ? await sql`SELECT user_id FROM consultation_requests WHERE request_id = ${request_id} AND advocate_id = ${advocate_id}` : [];
      await notifyBooked(session, request?.user_id);
      res.status(201).json({ ...session, message: 'Session created successfully' });
    } catch (err) {
      fail(res, err);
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

      if (['declined', 'completed'].includes(request.status)) return res.status(409).json({ error: `This request is already ${request.status}` });

      const slot = futureSlot(request.preferred_date, request.preferred_time);
      if (!slot) return res.status(400).json({ error: 'The requested date and time have passed or are not valid' });
      const closed = await whyClosed(sql, request.advocate_id, slot);
      if (closed) return res.status(400).json({ error: closed });
      if (!(await isSlotAvailable(sql, request.advocate_id, slot.date, slot.time))) {
        return res.status(409).json({ error: 'The requested time is no longer free for this advocate' });
      }

      const session = await createSessionRecord({
        request_id: request.request_id,
        advocate_id: request.advocate_id,
        client_name: request.client_name,
        client_phone: request.client_phone,
        scheduled_date: slot.date,
        scheduled_time: slot.time,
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
