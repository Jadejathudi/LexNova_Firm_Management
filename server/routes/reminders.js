const express = require('express');
const crypto = require('crypto');
const createReminders = require('../lib/reminders');
const createBookings = require('../lib/bookings');

const digest = (value) => crypto.createHash('sha256').update(value).digest();

module.exports = function (sql) {
  const router = express.Router();
  const sendReminders = createReminders(sql);
  const { failExpired } = createBookings(sql);

  // GET /api/reminders/run — called once a day by Vercel Cron (see vercel.json), which
  // sends CRON_SECRET as a bearer token. Any other scheduler can call it the same way.
  router.get('/run', async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'CRON_SECRET is not set' });
    if (!crypto.timingSafeEqual(digest(req.get('authorization') || ''), digest(`Bearer ${secret}`))) {
      return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
      const failed = await failExpired(); // in case nobody has visited the site since
      res.json({ sent: await sendReminders(), failed });
    } catch (err) {
      console.error('[REMINDERS]', err);
      res.status(500).json({ error: 'Failed to send reminders' });
    }
  });

  return router;
};
