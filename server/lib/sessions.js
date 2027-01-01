// What staff do with a booked consultation: complete it, move it or cancel it.
// Refunds are sent by hand outside ClearCase. Cancelling a paid booking records the refund as due.
const { v4: uuidv4 } = require('uuid');
const { notify, formatWhen } = require('./notify');
const { inr } = require('./paymentSettings');
const { todayInIndia, futureSlot, whyClosed, takenSql, lockAdvocate } = require('./slots');
const { problem, bookedMessage } = require('./bookings');

const OPEN = ['scheduled', 'active'];
const REFUND_ROLES = ['managing_partner', 'billing'];

module.exports = function (sql) {
  // The session with its client, advocate and, when it was paid for, its order
  async function load(sessionId) {
    const [session] = await sql`
      SELECT s.*, r.user_id AS client_user_id, a.user_id AS advocate_user_id,
             COALESCE(u.full_name, s.former_advocate, 'your advocate') AS advocate_name, o.order_id, o.amount AS paid_amount
      FROM consultation_sessions s
      LEFT JOIN consultation_requests r ON r.request_id = s.request_id
      LEFT JOIN advocates a ON a.advocate_id = s.advocate_id
      LEFT JOIN users u ON u.user_id = a.user_id
      LEFT JOIN booking_orders o ON o.session_id = s.session_id
      WHERE s.session_id = ${sessionId}`;
    if (!session) throw problem(404, 'Session not found');
    return session;
  }

  const mustBeOpen = (session) => {
    if (!OPEN.includes(session.status)) throw problem(409, `This consultation is already ${session.status}`);
  };
  const changedMeanwhile = () => problem(409, 'This consultation was changed a moment ago. Please refresh the page.');

  // The advocate is not told about what they did themselves
  const tellAdvocate = (session, actor, content) =>
    session.advocate_user_id === actor.user_id ? null : notify(sql, session.advocate_user_id, content);

  // The fee the client paid is saved as the advocate's earning, waiting to be paid out
  async function complete(sessionId, actor) {
    const session = await load(sessionId);
    mustBeOpen(session);
    if (session.scheduled_date > todayInIndia()) throw problem(409, 'This consultation is on a later day. Move it first if it took place earlier.');
    const done = await sql`
      WITH done AS (
        UPDATE consultation_sessions SET status = 'completed', ended_at = NOW()
        WHERE session_id = ${sessionId} AND status = ANY(${OPEN}) RETURNING session_id, request_id, advocate_id
      ), request AS (
        UPDATE consultation_requests SET status = 'completed', updated_at = NOW() WHERE request_id IN (SELECT request_id FROM done)
      ), earned AS (
        INSERT INTO advocate_earnings (earning_id, advocate_id, session_id, amount, fee_type, description, status)
        SELECT ${uuidv4()}, d.advocate_id, d.session_id, o.amount, 'consultation', ${`Consultation with ${session.client_name}`}, 'pending'
        FROM done d JOIN booking_orders o ON o.session_id = d.session_id
      )
      SELECT session_id FROM done`;
    if (done.length === 0) throw changedMeanwhile();
    await notify(sql, session.client_user_id, {
      title: 'Consultation Complete', type: 'consultation', path: `/consultation/${sessionId}`, button: 'View details',
      message: `Your consultation with ${session.advocate_name} on ${formatWhen(session.scheduled_date, session.scheduled_time)} is complete. Thank you for using ClearCase.`,
    });
  }

  async function move(sessionId, actor, { date, time }) {
    const session = await load(sessionId);
    mustBeOpen(session);
    const slot = futureSlot(date, time);
    if (!slot) throw problem(400, 'Choose a date and time in the future');
    if (slot.date === session.scheduled_date && slot.time === session.scheduled_time) throw problem(400, 'The consultation is already at that time');
    const length = session.duration_minutes || 30;
    const closed = await whyClosed(sql, session.advocate_id, slot, { length, newBooking: false });
    if (closed) throw problem(400, closed);

    const [, moved] = await sql.transaction([
      lockAdvocate(sql, session.advocate_id),
      sql(`
        WITH moved AS (
          UPDATE consultation_sessions SET scheduled_date = $2::text::date, scheduled_time = $3::text, status = 'scheduled'
          WHERE session_id = $4::text AND status = ANY($5::text[])
            AND NOT ${takenSql({ advocate: '$1::text', date: '$2::text', time: '$3::text', length: '$6::int', exceptSession: '$4::text' })}
          RETURNING session_id, request_id
        ), ordered AS (
          UPDATE booking_orders SET scheduled_date = $2::text, scheduled_time = $3::text WHERE session_id IN (SELECT session_id FROM moved)
        ), request AS (
          UPDATE consultation_requests SET preferred_date = $2::text, preferred_time = $3::text, updated_at = NOW() WHERE request_id IN (SELECT request_id FROM moved)
        )
        SELECT session_id FROM moved`, [session.advocate_id, slot.date, slot.time, sessionId, OPEN, length]),
    ]);
    if (moved.length === 0) throw problem(409, 'The advocate is busy at that time. Please choose another one.');

    const after = { ...session, scheduled_date: slot.date, scheduled_time: slot.time };
    const was = `It was on ${formatWhen(session.scheduled_date, session.scheduled_time)}.`;
    const content = (withWhom) => {
      const booked = bookedMessage(after, withWhom);
      return { ...booked, title: 'Consultation Moved', message: `Your consultation has a new time. ${booked.message} ${was}` };
    };
    await Promise.all([
      notify(sql, session.client_user_id, content(session.advocate_name)),
      tellAdvocate(session, actor, content(session.client_name)),
    ]);
  }

  // refund: how much of the payment goes back, all of it unless given.
  // declined: the request was turned down, rather than an agreed booking called off
  async function cancel(sessionId, actor, { reason, refund, declined = false }) {
    const session = await load(sessionId);
    mustBeOpen(session);
    const paid = Number(session.paid_amount || 0);
    const amount = refund === undefined || refund === null || refund === '' ? paid : Math.round(Number(refund) * 100) / 100;
    if (!(amount >= 0 && amount <= paid)) throw problem(400, paid ? `Enter a refund between ₹0 and ${inr(paid)}` : 'This consultation was not paid for, so there is nothing to refund');

    const done = await sql`
      WITH done AS (
        UPDATE consultation_sessions SET status = 'cancelled', cancel_reason = ${reason || null}
        WHERE session_id = ${sessionId} AND status = ANY(${OPEN}) RETURNING session_id, request_id
      ), request AS (
        UPDATE consultation_requests SET status = 'declined', updated_at = NOW() WHERE request_id IN (SELECT request_id FROM done)
      ), refund AS (
        INSERT INTO refunds (refund_id, order_id, amount, reason, created_by)
        SELECT ${uuidv4()}, o.order_id, ${amount}::numeric, ${reason || null}::text, ${actor.user_id}::text
        FROM done d JOIN booking_orders o ON o.session_id = d.session_id WHERE ${amount}::numeric > 0
      )
      SELECT session_id FROM done`;
    if (done.length === 0) throw changedMeanwhile();

    const when = formatWhen(session.scheduled_date, session.scheduled_time);
    const why = reason ? ` Reason: ${reason}${/[.!?]$/.test(reason) ? '' : '.'}` : '';
    await Promise.all([
      notify(sql, session.client_user_id, {
        title: declined ? 'Consultation Request Declined' : 'Consultation Cancelled', type: 'consultation', path: '/advocates', button: 'Find an advocate',
        message: `Your consultation with ${session.advocate_name} on ${when} ${declined ? 'could not be taken up' : 'has been cancelled'}.${why}${amount > 0 ? ` We will refund ${inr(amount)} to you and write to you when it is sent.` : ''}`,
      }),
      tellAdvocate(session, actor, {
        title: 'Consultation Cancelled', type: 'consultation', path: '/advocate-dashboard', button: 'Open dashboard',
        message: `Your consultation with ${session.client_name} on ${when} has been cancelled.${why}`,
      }),
      amount > 0 && sql`SELECT user_id FROM users WHERE is_active = 1 AND role = ANY(${REFUND_ROLES})`.then(rows =>
        notify(sql, rows.map(u => u.user_id), {
          title: 'Refund to send', type: 'invoice', path: '/crm/finance', button: 'Open refunds',
          message: `${session.client_name}'s consultation on ${when} was cancelled. Send them ${inr(amount)}, then record the refund in Finance.`,
        })),
    ]);
    return { refund_due: amount };
  }

  return { complete, move, cancel };
};

Object.assign(module.exports, { OPEN, REFUND_ROLES });
