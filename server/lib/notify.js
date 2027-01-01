// Tells users about something: saves an in-app notification, then sends an email in the background.
// Never throws, so a mail problem can't undo a booking or a message. Await it: the in-app
// notification is saved by then, and the email is on its way.
const { v4: uuidv4 } = require('uuid');
const { sendEmail } = require('./email');
const { inBackground } = require('./background');

// users: user ids (empty and repeated ones are ignored)
// { title, message, type, path, button }; path is the page the email button opens
// lines, attachments: what the email says instead of message, and files to send with it
// once: an id for messages that must not repeat; a second call with the same id does nothing
// email: false saves the in-app notification only
// wait: true waits for the email too, for sending many one after another
// Returns how many people were notified
async function notify(sql, users, { title, message, type, path, button, lines = [message], attachments, once, email = true, wait = false }) {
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
      if (!email || recent.length > 0) return;
      const sending = sendEmail({ to: user.email, subject: title, title, lines, path, button, attachments });
      await (wait ? sending : inBackground(sending, `[NOTIFY] ${type} email`));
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

// First message in a new account
function notifyWelcome(sql, user_id, full_name) {
  return notify(sql, user_id, {
    title: 'Welcome to ClearCase', type: 'account', path: '/advocates', button: 'Find an advocate',
    message: `Hi ${full_name}, your email is confirmed and your account is ready. We'll write to you here about bookings, messages and hearing dates.`,
  });
}

function notifyPasswordChanged(sql, user_id) {
  return notify(sql, user_id, {
    title: 'Your ClearCase password was changed', type: 'account', path: '/forgot-password', button: 'Reset password',
    message: "If this was you, there's nothing to do. If it wasn't, reset your password now and contact us.",
  });
}

module.exports = { notify, formatWhen, notifyWelcome, notifyPasswordChanged };
