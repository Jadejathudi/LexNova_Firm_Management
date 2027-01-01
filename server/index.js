require('dotenv').config();
const express = require('express');
const { sql } = require('./db/client');
const { inputError } = require('./lib/errors');
const { inBackground } = require('./lib/background');

const app = express();
app.disable('x-powered-by');
// Vercel puts the visitor's address in X-Forwarded-For and overwrites any value they send,
// so req.ip can trust it there. Locally there is no proxy, so the header is ignored.
if (process.env.VERCEL || process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
const PORT = process.env.PORT || 5001;

// Give auth middleware access to sql so it can validate tokens against live users
require('./middleware/auth').setDb(sql);

app.use(require('./lib/cors'));

app.use(express.json({ limit: '5mb' }));
app.use(express.urlencoded({ extended: true, limit: '5mb' }));

// Bookings nobody paid for in time fail within about a minute of any visit to the site, because Vercel's
// own schedule runs only once a day. The visitor does not wait for it.
const { failExpired } = require('./lib/bookings')(sql);
let lastSweep = 0;
app.use('/api', (req, res, next) => {
  if (Date.now() - lastSweep > 60000) {
    lastSweep = Date.now();
    inBackground(failExpired(), '[BOOKINGS] Failing unpaid bookings');
  }
  next();
});

// API Routes
app.use('/api/auth',          require('./routes/auth')(sql));
app.use('/api/cases',         require('./routes/cases')(sql));
app.use('/api/matters',       require('./routes/client-matters')(sql));
app.use('/api/documents',     require('./routes/documents')(sql));
app.use('/api/messages',      require('./routes/messages')(sql));
app.use('/api/hearings',      require('./routes/hearings')(sql));
app.use('/api/invoices',      require('./routes/invoices')(sql));
app.use('/api/payments',      require('./routes/payments')(sql));
app.use('/api/clients',       require('./routes/clients')(sql));
app.use('/api/users',         require('./routes/users')(sql));
app.use('/api/dashboard',     require('./routes/dashboard')(sql));
app.use('/api/ai-guide',      require('./routes/aiGuide')(sql));
app.use('/api/consultations', require('./routes/consultations')(sql));
app.use('/api/advocates',     require('./routes/advocates')(sql));
app.use('/api/bench',         require('./routes/bench')(sql));
app.use('/api/profile',       require('./routes/profile')(sql));
app.use('/api/reminders',     require('./routes/reminders')(sql));

// Health check
app.get('/api/health', async (req, res) => {
  try {
    await sql`SELECT 1`;
    res.json({ status: 'ok', db: 'neon', timestamp: new Date().toISOString() });
  } catch (err) {
    console.error('[HEALTH]', err);
    res.status(500).json({ status: 'error' });
  }
});


// Unknown API routes: JSON 404 instead of Express's HTML page
app.use('/api', (req, res) => {
  res.status(404).json({ error: `Not found: ${req.method} ${req.originalUrl}` });
});

// Final error handler: always JSON, never a stack trace in the response
// (covers malformed JSON bodies, multer upload errors and anything thrown in a route)
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  let status = err.status || err.statusCode || 500;
  let message = 'Something went wrong. Please try again.';
  const badInput = inputError(err);
  if (badInput) ({ status, message } = badInput);
  else if (err.type === 'entity.parse.failed') { status = 400; message = 'Request body is not valid JSON'; }
  else if (err.type === 'entity.too.large') { status = 413; message = 'Request body is too large'; }
  else if (err.name === 'MulterError') { status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400; message = err.code === 'LIMIT_FILE_SIZE' ? 'File is too large' : err.message; }
  else if (err.message && err.message.startsWith('File type not allowed')) { status = 400; message = err.message; }
  else if (status < 500 && err.expose !== false && err.message) { message = err.message; }
  if (status >= 500) console.error(`[${req.method} ${req.originalUrl}]`, err);
  res.status(status).json({ error: message });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Clear Case API server running on http://localhost:${PORT}`);
  });
}

module.exports = app;
