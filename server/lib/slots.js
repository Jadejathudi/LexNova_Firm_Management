// When an advocate can be booked: their working hours, the sessions already booked, and the times held
// for a client who is paying. Dates and times are India time.

const OFFERED_TIMES = ['10:00', '11:00', '12:00', '14:00', '15:00', '16:00', '17:00']; // what clients can choose
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const todayInIndia = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const startsAt = (date, time) => new Date(`${date}T${time}:00+05:30`);
const isRealDate = (date) => {
  const day = new Date(`${date}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(date || '') && !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
};

// '10:00 AM' or '14:30' -> '10:00', '14:30'; null when it is not a time
function normalizeTimeString(time) {
  if (!time) return null;
  const cleaned = String(time).trim().toLowerCase().replace('.', '');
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

// The date and time when they are real and still ahead, otherwise null
function futureSlot(date, time) {
  const time24 = normalizeTimeString(time);
  if (!isRealDate(date) || !time24) return null;
  return startsAt(date, time24) > new Date() ? { date, time: time24 } : null;
}

const toMinutes = (time24) => {
  const [h, m] = time24.split(':').map(Number);
  return h * 60 + m;
};

// { day, start, end } for a working day, with start and end null on a day off.
// An advocate who has not set a schedule works 9 to 6 every day except Sunday.
async function workingHours(sql, advocateId, date) {
  const day = DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()];
  const [set] = await sql`
    SELECT is_available, start_time, end_time FROM advocate_availability
    WHERE advocate_id = ${advocateId} AND day_of_week = ${day}`;
  const works = set ? Boolean(set.is_available) : day !== 'Sun';
  return { day, start: works ? set?.start_time || '09:00' : null, end: works ? set?.end_time || '18:00' : null };
}

const fits = (hours, time24, length = 30) =>
  hours.start !== null && toMinutes(time24) >= toMinutes(hours.start) && toMinutes(time24) + length <= toMinutes(hours.end);

// Why the advocate does not work at this time, or null when they do.
// newBooking: also refuses an advocate who is not taking bookings
async function whyClosed(sql, advocateId, { date, time }, { length = 30, newBooking = true } = {}) {
  if (newBooking) {
    const [advocate] = await sql`SELECT is_available FROM advocates WHERE advocate_id = ${advocateId}`;
    if (!advocate?.is_available) return 'This advocate is not taking bookings right now. Please choose another advocate.';
  }
  const hours = await workingHours(sql, advocateId, date);
  if (hours.start === null) return 'The advocate does not work on that day. Please choose another date.';
  return fits(hours, time, length) ? null : `The advocate works from ${hours.start} to ${hours.end} on that day. Please choose a time in those hours.`;
}

const minutes = (time) => `(CAST(SUBSTR(${time}, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(${time}, 4, 2) AS INTEGER))`;

// SQL condition: is this time taken? Each argument is a placeholder or column holding text.
// exceptOrder and exceptSession are a booking whose own time does not count.
const takenSql = ({ advocate, date, time, length = '30', exceptOrder = "''", exceptSession = "''" }) => `(
  EXISTS (
    SELECT 1 FROM consultation_sessions s
    WHERE s.advocate_id = ${advocate} AND s.scheduled_date::text = ${date} AND s.status NOT IN ('cancelled', 'completed') AND s.session_id <> ${exceptSession}
      AND ABS(${minutes('s.scheduled_time')} - ${minutes(time)}) < ${length})
  OR EXISTS (
    SELECT 1 FROM booking_orders o
    WHERE o.advocate_id = ${advocate} AND o.scheduled_date = ${date} AND o.order_id <> ${exceptOrder}
      AND o.status <> 'confirmed' AND o.hold_until > NOW()
      AND ABS(${minutes('o.scheduled_time')} - ${minutes(time)}) < ${length}))`;

async function isSlotAvailable(sql, advocateId, date, time, length) {
  const normalized = normalizeTimeString(time);
  if (!normalized) return true;
  const [row] = await sql(
    `SELECT ${takenSql({ advocate: '$1::text', date: '$2::text', time: '$3::text', length: '$4::int' })} AS taken`,
    [advocateId, date, normalized, length || 30]);
  return !row.taken;
}

// Makes requests for the same advocate (or judge) wait for each other until the transaction ends
const lockAdvocate = (sql, advocateId) => sql('SELECT pg_advisory_xact_lock(hashtext($1::text))', [advocateId]);

module.exports = {
  OFFERED_TIMES, todayInIndia, startsAt, isRealDate, futureSlot, normalizeTimeString,
  workingHours, fits, whyClosed, toMinutes, takenSql, isSlotAvailable, lockAdvocate,
};
