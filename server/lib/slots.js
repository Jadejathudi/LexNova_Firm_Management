// Which times an advocate is busy: sessions already booked, and times held for a client who is paying.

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

const minutes = (time) => `(CAST(SUBSTR(${time}, 1, 2) AS INTEGER) * 60 + CAST(SUBSTR(${time}, 4, 2) AS INTEGER))`;

// SQL condition: is this time taken? Each argument is a placeholder or column holding text.
// exceptOrder is a booking whose own hold does not count.
const takenSql = ({ advocate, date, time, length = '30', exceptOrder = "''" }) => `(
  EXISTS (
    SELECT 1 FROM consultation_sessions s
    WHERE s.advocate_id = ${advocate} AND s.scheduled_date::text = ${date} AND s.status NOT IN ('cancelled', 'completed')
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

// Makes requests for the same advocate wait for each other until the transaction ends
const lockAdvocate = (sql, advocateId) => sql('SELECT pg_advisory_xact_lock(hashtext($1::text))', [advocateId]);

module.exports = { normalizeTimeString, takenSql, isSlotAvailable, lockAdvocate };
