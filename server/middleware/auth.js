const crypto = require('crypto');
const jwt = require('jsonwebtoken');

if (!process.env.JWT_SECRET) {
  throw new Error('JWT_SECRET environment variable is required and not set. Refusing to start.');
}

const JWT_SECRET = process.env.JWT_SECRET;
const JWT_EXPIRY = '24h';

// Changes whenever the password does. Kept in each token, so changing or resetting a
// password signs out every device that signed in with the old one.
function passwordVersion(passwordHash) {
  return crypto.createHmac('sha256', JWT_SECRET).update(passwordHash).digest('hex').slice(0, 16);
}

// Injected by index.js after the DB is ready
let _sql = null;
function setDb(sql) { _sql = sql; }

async function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  let decoded;
  try {
    decoded = jwt.verify(token, JWT_SECRET);
  } catch {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  // A 401 signs the person out, so a database error must not become one: it goes to the error handler
  try {
    if (_sql) {
      const rows = await _sql`SELECT password_hash FROM users WHERE user_id = ${decoded.user_id} AND is_active = 1`;
      // Tokens from before this check have no pv; they run out within 24 hours
      if (rows.length === 0 || (decoded.pv && decoded.pv !== passwordVersion(rows[0].password_hash))) {
        return res.status(401).json({ error: 'Session expired. Please log in again.' });
      }
    }

    req.user = decoded;
  } catch (err) {
    return next(err);
  }
  next();
}

// user needs user_id, email, role, full_name and password_hash
function generateToken(user) {
  return jwt.sign(
    { user_id: user.user_id, email: user.email, role: user.role, full_name: user.full_name, pv: passwordVersion(user.password_hash) },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRY }
  );
}

module.exports = { authenticateToken, generateToken, JWT_SECRET, setDb };
