const express = require('express');
const { v4: uuidv4 } = require('uuid');
const { authenticateToken } = require('../middleware/auth');
const { canAccessMatter } = require('../middleware/rbac');
const { readContent, findChat, notifyChat, clearChatNotifications, newlyRead, unreadByRef } = require('../lib/chat');

module.exports = function (sql) {
  const router = express.Router();

  // GET /api/messages/unread-count  (must be before /matter/:matterId)
  router.get('/unread-count', authenticateToken, async (req, res) => {
    try {
      // Per person, for matter and case chats together
      const by_ref = await unreadByRef(sql, req.user.user_id);
      res.json({ unread: Object.values(by_ref).reduce((sum, n) => sum + n, 0), by_ref });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // GET /api/messages/matter/:matterId
  router.get('/matter/:matterId', authenticateToken, async (req, res) => {
    const matterId = req.params.matterId;

    if (['billing', 'reception'].includes(req.user.role)) {
      return res.status(403).json({ error: 'Message access not permitted for your role' });
    }

    try {
      if (!(await canAccessMatter(sql, req.user, matterId))) return res.status(403).json({ error: 'Forbidden' });

      await clearChatNotifications(sql, 'case', matterId, req.user.user_id);
      const messages = await sql`
        SELECT msg.*, u.full_name as sender_name, u.role as sender_role
        FROM messages msg
        JOIN users u ON msg.sender_id = u.user_id
        WHERE msg.matter_id = ${matterId}
        ORDER BY msg.sent_at ASC
      `;

      const read = await newlyRead(sql, 'case', matterId, req.user.user_id, messages);
      if (read.length > 0) await sql`UPDATE messages SET is_read = 1 WHERE message_id = ANY(${read})`;

      res.json(messages);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  // POST /api/messages
  router.post('/', authenticateToken, async (req, res) => {
    const { matter_id } = req.body;
    const { text, error } = readContent(req.body.content);

    if (!matter_id) return res.status(400).json({ error: 'matter_id is required' });
    if (error) return res.status(400).json({ error });
    if (['billing', 'reception'].includes(req.user.role)) return res.status(403).json({ error: 'Messaging not permitted for your role' });

    try {
      if (!(await canAccessMatter(sql, req.user, matter_id))) return res.status(403).json({ error: 'Forbidden' });

      const chat = await findChat(sql, 'case', matter_id);
      if (!chat) return res.status(404).json({ error: 'Case not found' });

      const message_id = uuidv4();
      await sql`INSERT INTO messages (message_id, matter_id, sender_id, content) VALUES (${message_id}, ${matter_id}, ${req.user.user_id}, ${text})`;
      await notifyChat(sql, chat, req.user);

      res.status(201).json({ message_id, sent_at: new Date().toISOString() });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  return router;
};
