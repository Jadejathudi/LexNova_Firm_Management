// Bookings clients pay for. A client's request waits in booking_orders:
//   awaiting_payment  the client has 5 minutes to pay and enter the transaction number
//   checking          staff have an hour (review_until) to find the payment
//   confirmed         found: the booking, its matter and its paid invoice are created together
//   failed            no transaction number in time, or the payment was not found or not checked in time.
// Until hold_until nobody else can book the time: while the client pays, and while staff check.
// A client who did pay can still enter the number on a failed booking, which goes back to checking.
const { v4: uuidv4 } = require('uuid');
const { generateMeetUrl } = require('../googleCalendar');
const { insertWithNumber } = require('./numbering');
const { notify, formatWhen } = require('./notify');
const { OFFERED_TIMES, todayInIndia, startsAt, futureSlot, whyClosed, takenSql, lockAdvocate } = require('./slots');
const { loadSettings, issuedBy, inr, reviewRoles } = require('./paymentSettings');
const { invoiceAttachment } = require('./invoicePdf');

const DESK_ROLES = ['managing_partner', 'advisor', 'reception'];
const NO_NUMBER = 'We did not receive a UPI transaction number in time.';
const CLIENT_FAILED = 'You told us that the payment failed or that you have no transaction number.';
const NOT_CHECKED = 'We did not receive confirmation of your payment within 1 hour.';
const HOLD = '5 minutes'; // to pay
const REVIEW = '1 hour'; // to check the payment

// Types the matters table accepts for a consultation ('bench' is reserved for Bench bookings)
const MATTER_TYPES = ['corporate', 'tax', 'immigration', 'criminal', 'civil', 'family', 'real_estate'];

// The booking form also offers "Other". File those (and anything unknown) as civil,
// and keep what the client chose at the top of the brief.
function matterFieldsFor(bookedType, brief) {
  const type = String(bookedType).trim().toLowerCase();
  if (MATTER_TYPES.includes(type)) return { type, brief: brief || null };
  return { type: 'civil', brief: `[Booked as: ${String(bookedType).trim()}]${brief ? ' ' + brief : ''}` };
}

const problem = (status, message, extra) => Object.assign(new Error(message), { status, extra });

// Statements that save an accepted consultation: request, session and, with matterRef, its matter
function consultationStatements(sql, { requestId, sessionId, matterId, matterRef, clientId, userId, advocateId, date, time, d }) {
  const link = d.mode === 'video' ? generateMeetUrl(sessionId) : null;
  const matter = matterFieldsFor(d.matter_type, d.brief);
  return [
    sql`
      INSERT INTO consultation_requests
        (request_id, user_id, advocate_id, client_name, client_phone, client_email, matter_type, brief, urgency, preferred_mode, preferred_date, preferred_time, status)
      VALUES (${requestId}, ${userId}, ${advocateId}, ${d.client_name}, ${d.client_phone}, ${d.client_email}, ${d.matter_type}, ${d.brief}, ${d.urgency}, ${d.mode}, ${date}, ${time}, 'accepted')`,
    sql`
      INSERT INTO consultation_sessions
        (session_id, request_id, advocate_id, client_name, client_phone, scheduled_date, scheduled_time, duration_minutes, session_mode, status, meeting_link, notes)
      VALUES (${sessionId}, ${requestId}, ${advocateId}, ${d.client_name}, ${d.client_phone}, ${date}, ${time}, 30, ${d.mode}, 'scheduled', ${link}, ${d.brief})`,
    ...(matterRef ? [
      sql`
        INSERT INTO matters (matter_id, matter_ref, client_id, user_id, matter_type, title, status, brief, consultation_id, created_by)
        VALUES (${matterId}, ${matterRef}, ${clientId}, ${userId}, ${matter.type}, ${'Consultation: ' + (d.brief?.slice(0, 80) || d.matter_type)}, 'open', ${matter.brief}, ${requestId}, ${userId})`,
      sql`
        INSERT INTO matter_advocates (id, matter_id, advocate_id)
        SELECT ${uuidv4()}, ${matterId}, user_id FROM advocates WHERE advocate_id = ${advocateId} AND user_id IS NOT NULL`,
    ] : []),
  ];
}

const MODE = { video: 'Video', phone: 'Phone', office: 'In-person' };

// What the client and the advocate each read about a new session
function bookedMessage(session, withWhom) {
  const video = session.session_mode === 'video';
  return {
    title: 'Consultation Booked', type: 'consultation',
    path: video ? `/call/${session.session_id}` : `/consultation/${session.session_id}`,
    button: video ? 'Join the call at that time' : 'View details',
    message: `${MODE[session.session_mode]} consultation with ${withWhom} on ${formatWhen(session.scheduled_date, session.scheduled_time)}.`,
  };
}

module.exports = function (sql) {
  const findAdvocate = async (advocateId) =>
    (await sql`SELECT a.advocate_id, a.city, u.user_id, u.full_name FROM advocates a JOIN users u ON a.user_id = u.user_id WHERE a.advocate_id = ${advocateId}`)[0];

  async function openForPayment() {
    const settings = await loadSettings(sql);
    if (!settings.can_pay) throw problem(503, 'Online booking is not available right now. Please call us to book.');
    return settings;
  }

  // A client who starts another booking gives up the one they have not paid for. They did that themselves,
  // so nobody writes to them and there is no fail_reason.
  const releaseUnpaid = (userId, kind) => sql`
    UPDATE booking_orders SET status = 'failed', failed_at = NOW(), hold_until = LEAST(hold_until, NOW())
    WHERE user_id = ${userId} AND kind = ${kind} AND status = 'awaiting_payment'`;

  // The email and in-app notification about a booking that failed
  const tellFailed = (orders) => Promise.all(orders.map((o) => notify(sql, o.user_id, {
    title: 'Booking failed', type: 'consultation', path: `/pay/booking/${o.order_id}`, button: 'View booking',
    message: `Your ${o.kind === 'urgent' ? 'urgent help request' : `consultation on ${formatWhen(o.scheduled_date, o.scheduled_time)}`} is not booked. ${o.fail_reason} ${o.utr
      ? `Please try booking again. If money has left your account, do not pay again: enter the same transaction number, ${o.utr}, on the new booking.`
      : 'If money has left your account, open the booking and enter the transaction number so we can check it. Otherwise, please book again.'}`,
  })));

  // Fails bookings whose time to pay, or for us to check the payment, has run out: one of them, or all. Each row changes once, so the
  // client is told once even when several requests do this at the same moment.
  async function failExpired(orderId = null) {
    const failed = await sql`
      UPDATE booking_orders SET status = 'failed', failed_at = NOW(), fail_reason = ${NO_NUMBER}
      WHERE status = 'awaiting_payment' AND hold_until <= NOW() AND (${orderId}::text IS NULL OR order_id = ${orderId}::text)
      RETURNING order_id, user_id, kind, scheduled_date, scheduled_time, fail_reason`;
    // The payment stays on the list, because the money may have arrived: staff can still confirm it
    const unchecked = await sql`
      UPDATE booking_orders b SET status = 'failed', failed_at = NOW(), hold_until = LEAST(b.hold_until, NOW()), fail_reason = ${NOT_CHECKED}
      FROM invoice_payments p
      WHERE b.status = 'checking' AND b.review_until <= NOW() AND (${orderId}::text IS NULL OR b.order_id = ${orderId}::text)
        AND p.order_id = b.order_id AND p.status = 'submitted'
      RETURNING b.order_id, b.user_id, b.kind, b.scheduled_date, b.scheduled_time, b.fail_reason, p.utr`;
    await tellFailed([...failed, ...unchecked]);
    if (unchecked.length > 0) {
      const roles = reviewRoles(await loadSettings(sql));
      const reviewers = (await sql`SELECT user_id FROM users WHERE is_active = 1 AND role = ANY(${roles})`).map((u) => u.user_id);
      await Promise.all(unchecked.map((o) => notify(sql, reviewers, {
        title: 'Out of time: payment to check', type: 'invoice', email: false,
        message: `Nobody checked UTR ${o.utr} within 1 hour, so the booking failed and the client was asked to book again. If the money did arrive, you can still confirm it.`,
      })));
    }
    return failed.length + unchecked.length;
  }

  // The client says the payment failed, or that their app shows no transaction number
  async function giveUp(orderId, userId) {
    const failed = await sql`
      UPDATE booking_orders SET status = 'failed', failed_at = NOW(), hold_until = LEAST(hold_until, NOW()), fail_reason = ${CLIENT_FAILED}
      WHERE order_id = ${orderId} AND user_id = ${userId} AND status = 'awaiting_payment'
      RETURNING order_id, user_id, kind, scheduled_date, scheduled_time, fail_reason`;
    if (failed.length === 0) throw problem(409, 'This booking is no longer waiting for a payment. Please refresh the page.');
    await tellFailed(failed);
  }

  // Holds the time while the client pays. Returns the order's id.
  async function orderConsultation(userId, advocateId, slot, details) {
    const { consultation_fee } = await openForPayment();
    const closed = OFFERED_TIMES.includes(slot.time) ? await whyClosed(sql, advocateId, slot) : 'Please choose one of the times shown.';
    if (closed) throw problem(400, closed);
    const id = uuidv4();
    const [, , saved] = await sql.transaction([
      lockAdvocate(sql, advocateId),
      releaseUnpaid(userId, 'consultation'),
      sql(`
        INSERT INTO booking_orders (order_id, kind, user_id, amount, hold_until, advocate_id, scheduled_date, scheduled_time, details)
        SELECT $4::text, 'consultation', $5::text, $6::numeric, LEAST(NOW() + INTERVAL '${HOLD}', $7::timestamptz), $1::text, $2::text, $3::text, $8::jsonb
        WHERE NOT ${takenSql({ advocate: '$1::text', date: '$2::text', time: '$3::text' })}
        RETURNING order_id`,
        [advocateId, slot.date, slot.time, id, userId, consultation_fee, startsAt(slot.date, slot.time).toISOString(), JSON.stringify(details)]),
    ]);
    if (saved.length === 0) throw problem(409, 'This time slot is no longer available. Please choose a different time.');
    return id;
  }

  async function orderUrgentHelp(userId, details) {
    const { urgent_fee } = await openForPayment();
    const checking = await sql`SELECT 1 FROM booking_orders WHERE user_id = ${userId} AND kind = 'urgent' AND status = 'checking' LIMIT 1`;
    if (checking.length > 0) throw problem(409, 'We already have your urgent request and are checking your payment. If you need to add something, please call us.');
    const id = uuidv4();
    await sql.transaction([
      releaseUnpaid(userId, 'urgent'),
      sql`
        INSERT INTO booking_orders (order_id, kind, user_id, amount, hold_until, details)
        VALUES (${id}, 'urgent', ${userId}, ${urgent_fee}, NOW() + ${HOLD}::interval, ${JSON.stringify(details)}::jsonb)`,
    ]);
    return id;
  }

  // The client reports a payment. Accepted late as well, because the money may already have left their
  // account: the time is kept if it is still free, and otherwise staff agree a new one with the client.
  async function reportPayment(order, userId, utr) {
    const start = order.kind === 'consultation' ? startsAt(order.scheduled_date, order.scheduled_time).toISOString() : null;
    const saved = (await sql.transaction([
      lockAdvocate(sql, order.advocate_id || order.order_id),
      start === null
        ? sql`UPDATE booking_orders SET status = 'checking', fail_reason = NULL, failed_at = NULL, review_until = NOW() + ${REVIEW}::interval WHERE order_id = ${order.order_id} AND status IN ('awaiting_payment', 'failed')`
        : sql(`
          UPDATE booking_orders b SET status = 'checking', fail_reason = NULL, failed_at = NULL, review_until = NOW() + INTERVAL '${REVIEW}',
            hold_until = CASE WHEN b.hold_until > NOW() OR NOT ${takenSql({ advocate: 'b.advocate_id', date: 'b.scheduled_date', time: 'b.scheduled_time', exceptOrder: 'b.order_id' })}
                              THEN LEAST(NOW() + INTERVAL '${REVIEW}', $2::timestamptz) ELSE b.hold_until END
          WHERE b.order_id = $1 AND b.status IN ('awaiting_payment', 'failed')`, [order.order_id, start]),
      // The same payment, for a booking that failed before we checked it, now counts for this one
      sql`
        UPDATE invoice_payments p SET status = 'rejected', reject_reason = 'The client used this number for a new booking', reviewed_at = NOW()
        FROM booking_orders b
        WHERE b.order_id = p.order_id AND b.status = 'failed' AND p.status = 'submitted' AND p.utr = ${utr} AND p.submitted_by = ${userId}
          AND EXISTS (SELECT 1 FROM booking_orders n WHERE n.order_id = ${order.order_id} AND n.status = 'checking')`,
      sql`
        INSERT INTO invoice_payments (payment_id, order_id, submitted_by, amount, utr)
        SELECT ${uuidv4()}, order_id, ${userId}::text, amount, ${utr}::text FROM booking_orders WHERE order_id = ${order.order_id} AND status = 'checking'
        RETURNING payment_id`,
    ])).at(-1);
    if (saved.length === 0) throw problem(409, 'This booking is already confirmed');

    const urgent = order.kind === 'urgent';
    const settings = await loadSettings(sql);
    await Promise.all([
      notify(sql, userId, {
        title: urgent ? 'Urgent Help: payment being checked' : 'Booking received: payment being checked', type: 'consultation',
        path: `/pay/booking/${order.order_id}`, button: 'View booking',
        message: `We have your transaction number ${utr} for ${urgent ? 'urgent help' : `your consultation on ${formatWhen(order.scheduled_date, order.scheduled_time)}`}, ${inr(order.amount)}. We are checking the payment. ${urgent ? settings.urgent_message : settings.booking_message} Please do not pay again.`,
      }),
      urgent && notify(sql, await onCall(settings), {
        title: 'Urgent Help: be ready to call', type: 'alert', email: false,
        message: 'A client has asked for urgent help and we are checking their payment. You are on call, so please be ready. You will get their number as soon as the payment is confirmed.',
      }),
    ]);
  }

  // The advocate the managing partner put on call, while they still work here
  async function onCall(settings) {
    const [user] = await sql`SELECT user_id FROM users WHERE user_id = ${settings.on_call_user_id} AND is_active = 1 AND role IN ('senior_advocate', 'junior_advocate')`;
    return user?.user_id || null;
  }

  // Not received: the booking fails and its time is free for others
  async function rejectPayment(paymentId, reviewerId, reason) {
    const [done] = await sql`
      WITH reviewed AS (
        UPDATE invoice_payments SET status = 'rejected', reject_reason = ${reason}, reviewed_by = ${reviewerId}, reviewed_at = NOW()
        WHERE payment_id = ${paymentId} AND status = 'submitted' RETURNING order_id
      )
      UPDATE booking_orders b
      SET status = 'failed', failed_at = NOW(), hold_until = LEAST(b.hold_until, NOW()), fail_reason = ${reason}::text
      FROM reviewed WHERE b.order_id = reviewed.order_id
      RETURNING b.order_id, b.user_id, b.kind, b.scheduled_date, b.scheduled_time, b.fail_reason`;
    if (!done) throw problem(409, 'This payment has already been checked');
    await tellFailed([done]);
  }

  // Received: creates the booking, matter and paid invoice in one step, or none of them.
  // newSlot: { date, time } agreed with the client when the first time was lost
  async function confirmPayment(payment, reviewerId, newSlot) {
    const [order] = await sql`
      SELECT o.*, u.full_name, u.email, u.phone, c.client_id FROM booking_orders o
      JOIN users u ON u.user_id = o.user_id LEFT JOIN clients c ON c.user_id = o.user_id
      WHERE o.order_id = ${payment.order_id} LIMIT 1`;
    const consultation = order.kind === 'consultation';
    const { details: d } = order;
    const settings = await loadSettings(sql);

    let slot, advocate;
    if (consultation) {
      advocate = order.advocate_id && await findAdvocate(order.advocate_id);
      if (!advocate) throw problem(409, 'This advocate is no longer on ClearCase. Contact the client to refund them or book another advocate.');
      slot = newSlot ? futureSlot(newSlot.date, newSlot.time) : futureSlot(order.scheduled_date, order.scheduled_time);
      if (!slot) throw problem(newSlot ? 400 : 409, newSlot ? 'Enter a date and time in the future' : 'The booked time has passed. Agree a new time with the client and enter it below.', { need_time: true });
      const closed = newSlot && await whyClosed(sql, order.advocate_id, slot, { newBooking: false });
      if (closed) throw problem(400, closed, { need_time: true });
    }

    const clientId = order.client_id || uuidv4();
    const sessionId = consultation ? uuidv4() : null;
    const matterId = uuidv4(), invoiceId = uuidv4();
    const onCallId = consultation ? null : await onCall(settings);
    const description = consultation
      ? `${MODE[d.mode]} consultation with ${advocate.full_name}, ${formatWhen(slot.date, slot.time)} (30 minutes)`
      : 'Urgent legal help: call from an advocate';

    // Dividing by zero undoes the whole transaction: when the payment was already checked, or the time was taken
    const save = (matterRef, invoiceNumber) => sql.transaction([
      lockAdvocate(sql, order.advocate_id || order.order_id),
      sql`
        WITH done AS (
          UPDATE invoice_payments SET status = 'confirmed', reviewed_by = ${reviewerId}, reviewed_at = NOW()
          WHERE payment_id = ${payment.payment_id} AND status = 'submitted' RETURNING 1
        ) SELECT 1 / COUNT(*) FROM done`,
      ...(consultation ? [
        sql(`SELECT 1 / (CASE WHEN ${takenSql({ advocate: '$1::text', date: '$2::text', time: '$3::text', exceptOrder: '$4::text' })} THEN 0 ELSE 1 END)`,
          [order.advocate_id, slot.date, slot.time, order.order_id]),
      ] : []),
      ...(order.client_id ? [] : [
        sql`INSERT INTO clients (client_id, user_id, full_name, email, phone, client_type) VALUES (${clientId}, ${order.user_id}, ${order.full_name}, ${order.email}, ${order.phone}, 'individual')`,
      ]),
      ...(consultation
        ? consultationStatements(sql, { requestId: order.order_id, sessionId, matterId, matterRef, clientId, userId: order.user_id, advocateId: order.advocate_id, date: slot.date, time: slot.time, d })
        : [
          sql`
            INSERT INTO consultations (consultation_id, guest_name, guest_phone, matter_type, description, urgency, consultation_mode, preferred_date, preferred_time)
            VALUES (${order.order_id}, ${order.full_name}, ${d.phone}, ${d.matter_type}, ${d.description}, 'high', 'phone', ${todayInIndia()}, 'ASAP')`,
          sql`
            INSERT INTO matters (matter_id, matter_ref, client_id, user_id, matter_type, title, status, brief, created_by)
            VALUES (${matterId}, ${matterRef}, ${clientId}, ${order.user_id}, ${matterFieldsFor(d.matter_type).type}, ${'Urgent help: ' + d.description.slice(0, 80)}, 'open', ${matterFieldsFor(d.matter_type, d.description).brief}, ${order.user_id})`,
          // So the advocate on call can open the matter
          ...(onCallId ? [sql`INSERT INTO matter_advocates (id, matter_id, advocate_id) VALUES (${uuidv4()}, ${matterId}, ${onCallId})`] : []),
        ]),
      sql`
        INSERT INTO invoices (invoice_id, light_matter_id, client_id, invoice_number, amount_base, gst_amount, total_amount, billing_type, status, due_date, paid_at, description, issued_by)
        VALUES (${invoiceId}, ${matterId}, ${clientId}, ${invoiceNumber}, ${order.amount}, 0, ${order.amount}, 'flat_fee', 'paid', ${todayInIndia()}, NOW(), ${description}, ${issuedBy(settings)})`,
      sql`UPDATE invoice_payments SET invoice_id = ${invoiceId} WHERE payment_id = ${payment.payment_id}`,
      sql`
        UPDATE booking_orders SET status = 'confirmed', session_id = ${sessionId}, invoice_id = ${invoiceId},
          scheduled_date = ${slot?.date || null}, scheduled_time = ${slot?.time || null}
        WHERE order_id = ${order.order_id}`,
    ]);

    let matterRef, invoiceNumber;
    try {
      matterRef = await insertWithNumber(sql, 'matter', async (ref) => {
        invoiceNumber = await insertWithNumber(sql, 'invoice', (number) => save(ref, number));
      });
    } catch (err) {
      if (err.code !== '22012') throw err;
      const [now] = await sql`SELECT status FROM invoice_payments WHERE payment_id = ${payment.payment_id}`;
      if (now.status !== 'submitted') throw problem(409, 'This payment has already been checked');
      throw problem(409, newSlot ? 'The advocate is busy at that time. Choose another one.' : 'The booked time has been taken since. Agree a new time with the client and enter it below.', { need_time: true });
    }

    // One email with everything, and the invoice on its own in the app
    const attachments = await invoiceAttachment(sql, invoiceId, issuedBy(settings));
    const paid = `We received your payment of ${inr(order.amount)} (UPI reference ${payment.utr}). Invoice ${invoiceNumber} is ${attachments.length ? 'attached' : 'in your ClearCase account'}, and your matter number is ${matterRef}.`;
    const tellInvoice = notify(sql, order.user_id, {
      title: 'Invoice ready', type: 'invoice', email: false, path: `/pay/${invoiceId}`,
      message: `Invoice ${invoiceNumber} for ${inr(order.amount)} is paid. You can download it here.`,
    });

    if (consultation) {
      const session = { session_id: sessionId, session_mode: d.mode, scheduled_date: slot.date, scheduled_time: slot.time };
      const forClient = bookedMessage(session, advocate.full_name);
      const how = {
        video: 'Use the button below to join the video call at that time. You can also open it from your dashboard.',
        phone: `The advocate will call you on ${d.client_phone}.`,
        office: `Please visit the advocate's chambers${advocate.city ? ` in ${advocate.city}` : ''}. Contact details are on your dashboard.`,
      }[d.mode];
      await Promise.all([
        notify(sql, order.user_id, { ...forClient, lines: [forClient.message, how, paid], attachments }),
        notify(sql, advocate.user_id, bookedMessage(session, d.client_name)),
        tellInvoice,
      ]);
    } else {
      const partners = await sql`SELECT user_id FROM users WHERE is_active = 1 AND role = 'managing_partner'`;
      const message = `Your payment is confirmed and an advocate will call you on ${d.phone}. ${settings.urgent_message}`;
      await Promise.all([
        notify(sql, order.user_id, { title: 'Urgent help confirmed', type: 'consultation', path: `/matters/${matterId}`, button: 'View details', message, lines: [message, paid], attachments }),
        notify(sql, [...partners.map(u => u.user_id), onCallId], {
          title: 'Urgent Help: call now', type: 'alert', email: false,
          message: `${order.full_name} (${d.phone}) has paid for an urgent call about a ${d.matter_type.replace('_', ' ')} matter. ${onCallId ? 'The advocate on call should phone them now.' : 'No advocate is on call, so please arrange the call now.'} They were told: "${settings.urgent_message}" Matter ${matterRef}.`,
        }),
        tellInvoice,
      ]);
    }
  }

  return { orderConsultation, orderUrgentHelp, reportPayment, rejectPayment, confirmPayment, failExpired, giveUp };
};

Object.assign(module.exports, { DESK_ROLES, problem, consultationStatements, bookedMessage });
