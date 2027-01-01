// Emails everyone who has something booked tomorrow (India time). Runs once a day.
const { notify, formatWhen } = require('./notify');

const PAUSE_MS = 500; // the email service limits how many can be sent per second
const pause = () => new Promise(resolve => setTimeout(resolve, PAUSE_MS));

module.exports = function (sql) {
  async function consultations() {
    const rows = await sql`
      SELECT cs.session_id, cs.scheduled_date, cs.scheduled_time, cs.session_mode, cs.client_name,
             cr.user_id AS client_id, u.user_id AS advocate_id, u.full_name AS advocate_name
      FROM consultation_sessions cs
      LEFT JOIN consultation_requests cr ON cr.request_id = cs.request_id
      LEFT JOIN advocates a ON a.advocate_id = cs.advocate_id
      LEFT JOIN users u ON u.user_id = a.user_id
      WHERE cs.status = 'scheduled' AND cs.scheduled_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date + 1`;
    return rows.flatMap(s => {
      const video = s.session_mode === 'video';
      const mode = { video: 'video', phone: 'phone', office: 'in-person' }[s.session_mode] || '';
      const common = {
        item: s.session_id, date: s.scheduled_date, title: 'Consultation Tomorrow', type: 'consultation',
        path: video ? `/call/${s.session_id}` : `/consultation/${s.session_id}`,
        button: video ? 'Join the call at that time' : 'View details',
      };
      const text = (name) => `Reminder: your ${mode} consultation with ${name} is on ${formatWhen(s.scheduled_date, s.scheduled_time)}.`;
      return [
        { ...common, user_id: s.client_id, message: text(s.advocate_name || 'your advocate') },
        { ...common, user_id: s.advocate_id, message: text(s.client_name) },
      ];
    });
  }

  async function benchSessions() {
    const rows = await sql`
      SELECT b.booking_id, b.booking_ref, b.session_format, b.user_id AS client_id, j.user_id AS judge_id, j.name AS judge_name,
             COALESCE(b.confirmed_date, b.preferred_date) AS date, COALESCE(b.confirmed_slot, b.preferred_slot) AS slot
      FROM bench_bookings b JOIN bench_judges j ON j.judge_id = b.judge_id
      WHERE b.status = 'session_scheduled'
        AND COALESCE(b.confirmed_date, b.preferred_date) = (NOW() AT TIME ZONE 'Asia/Kolkata')::date + 1`;
    return rows.flatMap(b => {
      const video = b.session_format === 'video';
      const common = { item: b.booking_id, date: b.date, title: 'Bench Session Tomorrow', type: 'bench', button: video ? 'Join the call at that time' : 'View session' };
      const when = `${video ? 'by video' : 'by phone'} on ${formatWhen(b.date, b.slot)}`;
      return [
        { ...common, user_id: b.client_id, path: video ? `/call/bench/${b.booking_id}` : '/bench/my-sessions', message: `Reminder: your session ${b.booking_ref} with ${b.judge_name} is ${when}.` },
        { ...common, user_id: b.judge_id, path: video ? `/call/bench/${b.booking_id}` : `/judge/session/${b.booking_id}`, message: `Reminder: session ${b.booking_ref} is ${when}.` },
      ];
    });
  }

  async function hearings() {
    const rows = await sql`
      SELECT h.hearing_id, h.matter_id, h.hearing_date, h.hearing_time, h.court_name, h.courtroom_number, m.matter_number, p.user_id
      FROM hearings h
      JOIN cases m ON m.matter_id = h.matter_id
      JOIN (
        SELECT c.client_id, NULL AS matter_id, c.user_id FROM clients c
        UNION ALL
        SELECT NULL, ma.matter_id, ma.advocate_id FROM matter_assignments ma WHERE ma.is_active = 1
      ) p ON p.client_id = m.client_id OR p.matter_id = m.matter_id
      WHERE h.outcome IS NULL AND h.hearing_date = (NOW() AT TIME ZONE 'Asia/Kolkata')::date + 1`;
    return rows.map(h => ({
      item: h.hearing_id, date: h.hearing_date, user_id: h.user_id, title: 'Hearing Tomorrow', type: 'hearing', path: `/cases/${h.matter_id}`, button: 'View case',
      message: `Reminder: the hearing for ${h.matter_number} is on ${formatWhen(h.hearing_date, h.hearing_time)}, ${h.court_name}${h.courtroom_number ? `, courtroom ${h.courtroom_number}` : ''}.`,
    }));
  }

  // Returns how many people were reminded. Safe to run again: the fixed notification id
  // lets each person be told once per item and date.
  return async function sendReminders() {
    const all = (await Promise.all([consultations(), benchSessions(), hearings()])).flat().filter(r => r.user_id);
    let sent = 0;
    for (const { item, date, user_id, ...content } of all) {
      if (await notify(sql, user_id, { ...content, wait: true, once: `reminder:${item}:${date}:${user_id}` })) {
        sent += 1;
        await pause();
      }
    }
    return sent;
  };
};
