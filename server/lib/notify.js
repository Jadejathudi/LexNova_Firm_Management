// Tells users about something: saves an in-app notification and sends an email.
// Never throws, so a mail problem can't undo a booking or a message. Await it anyway:
// on Vercel, work left running after the response may never finish.
const { v4: uuidv4 } = require('uuid');
const { sendEmail } = require('./email');

// users: user ids (empty and repeated ones are ignored)
// { title, message, type, path, button }; path is the page the email button opens
// once: an id for messages that must not repeat; a second call with the same id does nothing
// email: false saves the in-app notification only
// Returns how many people were notified
async function notify(sql, users, { title, message, type, path, button, once, email = true }) {
  const ids = [...new Set([].concat(users).filter(Boolean))];
  let count = 0;
  await Promise.all(ids.map(async (user_id) => {
    try {
      const [user] = await sql`SELECT email FROM users WHERE user_id = ${user_id} AND is_active = 1`;
      if (!user) return;
      // A busy chat sends one email an hour per person, not one per message
      const recent = type === 'message'
        ? await sql`SELECT 1 FROM notifications WHERE user_id = ${user_id} AND type = 'message' AND created_at > NOW() - INTERVAL '1 hour' LIMIT 1`
        : [];
      const added = await sql`
        INSERT INTO notifications (notification_id, user_id, title, message, type)
        VALUES (${once || uuidv4()}, ${user_id}, ${title}, ${message}, ${type})
        ON CONFLICT (notification_id) DO NOTHING RETURNING notification_id`;
      if (added.length === 0) return;
      count += 1;
      if (email && recent.length === 0) await sendEmail({ to: user.email, subject: title, title, lines: [message], path, button });
    } catch (err) {
      console.error(`[NOTIFY] ${type}:`, err.message);
    }
  }));
  return count;
}

// '2026-12-28', '14:30' -> 'Mon, 28 Dec 2026 at 2:30 pm IST'. Times are saved as India time.
function formatWhen(date, time) {
  const day = new Date(`${String(date).slice(0, 10)}T00:00:00Z`)
    .toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  if (!time) return day;
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time);
  const clock = match ? `${match[1] % 12 || 12}:${match[2]} ${match[1] >= 12 ? 'pm' : 'am'}` : time;
  return `${day} at ${clock} IST`;
}

// The password is already saved here, so a mail problem is only logged
async function sendPasswordChanged(email) {
  try {
    await sendEmail({
      to: email, subject: 'Your ClearCase password was changed', title: 'Your password was changed',
      lines: ["If this was you, there's nothing to do.", 'If it wasn\'t, reset your password now and contact us.'],
      path: '/forgot-password', button: 'Reset password',
    });
  } catch (err) {
    console.error('[EMAIL] Password notice not sent:', err.message);
  }
}

module.exports = { notify, formatWhen, sendPasswordChanged };
