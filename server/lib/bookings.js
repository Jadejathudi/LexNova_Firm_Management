// Bookings clients pay for. A client's request waits in booking_orders. When the managing partner or
// billing confirms the payment, the booking, its matter and its paid invoice are created together.
const { v4: uuidv4 } = require('uuid');
const { generateMeetUrl } = require('../googleCalendar');
const { insertWithNumber } = require('./numbering');
const { notify, formatWhen } = require('./notify');
const { normalizeTimeString, takenSql, lockAdvocate } = require('./slots');
const { loadSettings, issuedBy, inr } = require('./paymentSettings');
const { invoiceAttachment } = require('./invoicePdf');

const DESK_ROLES = ['managing_partner', 'advisor', 'reception'];
const HOLD = '30 minutes';
const CALL_WITHIN = '10 to 25 minutes';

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
const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const startsAt = (date, time) => new Date(`${date}T${time}:00+05:30`);

// The date and time when they are real and still ahead, otherwise null
function futureSlot(date, time) {
  const time24 = normalizeTimeString(time);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '') || !time24) return null;
  const start = startsAt(date, time24);
  return start > new Date() ? { date, time: time24 } : null;
}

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
    if (!settings.is_enabled) throw problem(503, 'Online booking is not available right now. Please call us to book.');
    return settings;
  }

  // Lets go of this client's earlier times that they have not reported a payment for
  const releaseUnpaid = (userId, kind) => sql`
    UPDATE booking_orders b SET hold_until = NOW()
    WHERE b.user_id = ${userId} AND b.kind = ${kind} AND b.status = 'awaiting_payment' AND b.hold_until > NOW()
      AND NOT EXISTS (SELECT 1 FROM invoice_payments p WHERE p.order_id = b.order_id)`;

  // Holds the time while the client pays. Returns the order's id.
  async function orderConsultation(userId, advocateId, slot, details) {
    const { consultation_fee } = await openForPayment();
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
        VALUES (${id}, 'urgent', ${userId}, ${urgent_fee}, NOW() + INTERVAL '24 hours', ${JSON.stringify(details)}::jsonb)`,
    ]);
    return id;
  }

  // The client reports a payment. Accepted late as well, because the money may already have left their
  // account: the time is kept if it is still free, and otherwise staff agree a new one with the client.
  async function reportPayment(order, userId, utr) {
    const start = order.kind === 'consultation' ? startsAt(order.scheduled_date, order.scheduled_time).toISOString() : null;
    const [, , saved] = await sql.transaction([
      lockAdvocate(sql, order.advocate_id || order.order_id),
      start === null
        ? sql`UPDATE booking_orders SET status = 'checking' WHERE order_id = ${order.order_id} AND status = 'awaiting_payment'`
        : sql(`
          UPDATE booking_orders b SET status = 'checking',
            hold_until = CASE WHEN b.hold_until > NOW() OR NOT ${takenSql({ advocate: 'b.advocate_id', date: 'b.scheduled_date', time: 'b.scheduled_time', exceptOrder: 'b.order_id' })}
                              THEN $2::timestamptz ELSE b.hold_until END
          WHERE b.order_id = $1 AND b.status = 'awaiting_payment'`, [order.order_id, start]),
      sql`
        INSERT INTO invoice_payments (payment_id, order_id, submitted_by, amount, utr)
        SELECT ${uuidv4()}, order_id, ${userId}::text, amount, ${utr}::text FROM booking_orders WHERE order_id = ${order.order_id} AND status = 'checking'
        RETURNING payment_id`,
    ]);
    if (saved.length === 0) throw problem(409, 'This booking is already confirmed');
  }

  // Not received: the client has 24 hours to correct the number, or until the consultation if that is
  // sooner. A time that was already lost is not taken back.
  async function rejectPayment(paymentId, reviewerId, reason) {
    const [done] = await sql`
      WITH reviewed AS (
        UPDATE invoice_payments SET status = 'rejected', reject_reason = ${reason}, reviewed_by = ${reviewerId}, reviewed_at = NOW()
        WHERE payment_id = ${paymentId} AND status = 'submitted' RETURNING order_id
      )
      UPDATE booking_orders b
      SET status = 'awaiting_payment',
          hold_until = CASE WHEN b.kind = 'consultation' THEN LEAST(b.hold_until, NOW() + INTERVAL '24 hours') ELSE NOW() + INTERVAL '24 hours' END
      FROM reviewed WHERE b.order_id = reviewed.order_id
      RETURNING b.order_id, b.user_id, b.kind, b.hold_until`;
    if (!done) throw problem(409, 'This payment has already been checked');
    const held = new Date(done.hold_until) > new Date();
    const until = new Date(done.hold_until).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
    await notify(sql, done.user_id, {
      title: 'Payment not confirmed', type: 'invoice', path: `/pay/booking/${done.order_id}`, button: 'Check the number',
      message: `We could not confirm your payment for ${done.kind === 'urgent' ? 'urgent help' : 'your consultation'}: ${reason} ${held ? `If you have paid, enter the correct reference number before ${until} IST.` : 'Please contact us if you have paid.'}`,
    });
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
    }

    const clientId = order.client_id || uuidv4();
    const sessionId = consultation ? uuidv4() : null;
    const matterId = uuidv4(), invoiceId = uuidv4();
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
      const desk = await sql`SELECT user_id FROM users WHERE is_active = 1 AND role = ANY(${DESK_ROLES})`;
      const message = `Your payment is confirmed. An advocate will call you on ${d.phone} within ${CALL_WITHIN}.`;
      await Promise.all([
        notify(sql, order.user_id, { title: 'Urgent help confirmed', type: 'consultation', path: `/matters/${matterId}`, button: 'View details', message, lines: [message, paid], attachments }),
        notify(sql, desk.map(u => u.user_id), {
          title: 'Urgent Help Request', type: 'consultation', path: '/crm/consultations', button: 'Open bookings',
          message: `${order.full_name} (${d.phone}) has paid for an urgent call about a ${d.matter_type.replace('_', ' ')} matter. An advocate must call within ${CALL_WITHIN}. Matter ${matterRef}.`,
        }),
        tellInvoice,
      ]);
    }
  }

  return { orderConsultation, orderUrgentHelp, reportPayment, rejectPayment, confirmPayment };
};

Object.assign(module.exports, { DESK_ROLES, futureSlot, consultationStatements, bookedMessage });
