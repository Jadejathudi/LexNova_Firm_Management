// Shared by the two chats: matter chat (matters, matter_messages) and case chat (cases, messages).
const { notify } = require('./notify');

const MAX_LENGTH = 5000;

// The trimmed text, or an error to send back
function readContent(content) {
  const text = typeof content === 'string' ? content.trim() : '';
  if (!text) return { error: 'Please write a message' };
  if (text.length > MAX_LENGTH) return { error: `Message too long (max ${MAX_LENGTH} characters)` };
  return { text };
}

// Who is in a chat: the client, everyone assigned, and any partner or advisor who has written
// in it. With nobody assigned, all partners and advisors, so a client's message is never missed.
// Returns null when the matter or case doesn't exist.
async function findChat(sql, kind, id) {
  const [chat] = kind === 'case'
    ? await sql`SELECT m.matter_number AS ref, c.user_id AS client FROM cases m LEFT JOIN clients c ON c.client_id = m.client_id WHERE m.matter_id = ${id}`
    : await sql`SELECT matter_ref AS ref, user_id AS client FROM matters WHERE matter_id = ${id}`;
  if (!chat) return null;
  const [assigned, partners] = await Promise.all([
    kind === 'case'
      ? sql`SELECT advocate_id AS user_id FROM matter_assignments WHERE matter_id = ${id} AND is_active = 1`
      : sql`SELECT advocate_id AS user_id FROM matter_advocates WHERE matter_id = ${id}`,
    kind === 'case'
      ? sql`SELECT user_id, EXISTS (SELECT 1 FROM messages x WHERE x.matter_id = ${id} AND x.sender_id = u.user_id) AS wrote
            FROM users u WHERE role IN ('managing_partner', 'advisor') AND is_active = 1`
      : sql`SELECT user_id, EXISTS (SELECT 1 FROM matter_messages x WHERE x.matter_id = ${id} AND x.sender_id = u.user_id) AS wrote
            FROM users u WHERE role IN ('managing_partner', 'advisor') AND is_active = 1`,
  ]);
  const people = [chat.client, ...assigned.map(a => a.user_id), ...partners.filter(p => p.wrote || assigned.length === 0).map(p => p.user_id)];
  return { ref: chat.ref, path: `/chat?${kind}=${id}`, people: [...new Set(people.filter(Boolean))] };
}

// Tells everyone else in the chat. The text must end with the reference: unread counts
// and links are worked out from it.
async function notifyChat(sql, chat, sender) {
  await notify(sql, chat.people.filter(id => id !== sender.user_id), {
    title: 'New Message', message: `New message from ${sender.full_name} re: ${chat.ref}`, type: 'message', path: chat.path, button: 'Read message',
  });
}

// Opening a chat clears its message notifications for this person only. Call it before reading
// the messages: a message is saved before its notification, so nothing unseen is cleared.
async function clearChatNotifications(sql, kind, id, userId) {
  if (kind === 'case') {
    await sql`UPDATE notifications SET is_read = 1 WHERE user_id = ${userId} AND type = 'message' AND is_read = 0
      AND message LIKE '%' || (SELECT matter_number FROM cases WHERE matter_id = ${id})`;
  } else {
    await sql`UPDATE notifications SET is_read = 1 WHERE user_id = ${userId} AND type = 'message' AND is_read = 0
      AND message LIKE '%' || (SELECT matter_ref FROM matters WHERE matter_id = ${id})`;
  }
}

// The other people's messages to mark as read. Empty for a partner who only looks in:
// that must not show the sender a "read" tick.
async function newlyRead(sql, kind, id, userId, messages) {
  const unread = messages.filter(m => !m.is_read && m.sender_id !== userId).map(m => m.message_id);
  if (unread.length === 0) return [];
  const chat = await findChat(sql, kind, id);
  return chat?.people.includes(userId) ? unread : [];
}

// Unread messages for this person: { 'CC-2026-0004': 2, ... }
async function unreadByRef(sql, userId) {
  const rows = await sql`
    SELECT SUBSTRING(message FROM '(?:M|CC)-[0-9]{4}-[0-9]+$') AS ref, COUNT(*) AS c FROM notifications
    WHERE user_id = ${userId} AND type = 'message' AND is_read = 0 GROUP BY 1`;
  return Object.fromEntries(rows.filter(r => r.ref).map(r => [r.ref, Number(r.c)]));
}

module.exports = { readContent, findChat, notifyChat, clearChatNotifications, newlyRead, unreadByRef };
