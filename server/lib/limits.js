// Slows down password guessing and code spam. Counts live in the database because on
// Vercel each request may reach a different server with its own memory.
const crypto = require('crypto');

const LIMITS = {
  // Many people can share one address (offices, mobile networks), so that limit is the loosest
  login_pair: { max: 10, minutes: 15 },    // one email from one address
  login_address: { max: 50, minutes: 15 }, // all emails from one address
  login_email: { max: 50, minutes: 60 },   // one email from anywhere
  code_address: { max: 20, minutes: 60 },  // sign-up and reset codes asked from one address
};

class LimitError extends Error {
  constructor(minutes) {
    super(`Too many attempts. Please try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`);
    this.status = 429;
  }
}

// Hashed, so the table holds no emails or addresses
const bucketFor = (name, key) => `${name}:${crypto.createHash('sha256').update(key).digest('hex')}`;

// One home connection owns a whole block of IPv6 addresses, so those count together
const addressOf = (ip = '') => ip.split(':').slice(0, 4).join(':');

module.exports = function (sql) {
  // Before migrate-email-verification.js has run there is no table; sign-in must still work
  async function ifReady(work) {
    try {
      return await work();
    } catch (err) {
      if (err.code !== '42P01') throw err;
      console.error('[LIMITS] Off: run npm run migrate:email-verification');
    }
  }

  // Counts one attempt, and throws when that is over the limit
  async function hit(name, key) {
    const { max, minutes } = LIMITS[name];
    const rows = await ifReady(() => sql`
      INSERT INTO request_limits (bucket) VALUES (${bucketFor(name, key)})
      ON CONFLICT (bucket) DO UPDATE SET
        hits = CASE WHEN request_limits.started_at < NOW() - make_interval(mins => ${minutes}::int) THEN 1 ELSE request_limits.hits + 1 END,
        started_at = CASE WHEN request_limits.started_at < NOW() - make_interval(mins => ${minutes}::int) THEN NOW() ELSE request_limits.started_at END
      RETURNING hits, GREATEST(1, CEIL(${minutes}::int - EXTRACT(EPOCH FROM NOW() - started_at) / 60))::int AS wait`);
    if (rows && rows[0].hits > max) throw new LimitError(rows[0].wait);
  }

  // Called before the password is compared, so parallel guesses can't pass the limit
  async function beforeLogin(email, ip) {
    const address = addressOf(ip);
    await hit('login_pair', `${email} ${address}`);
    await hit('login_address', address);
    await hit('login_email', email);
  }

  // Only failures should count: a right password takes its own attempt back
  async function afterLogin(email, ip) {
    const address = addressOf(ip);
    await ifReady(() => sql.transaction([
      sql`DELETE FROM request_limits WHERE bucket IN (${bucketFor('login_pair', `${email} ${address}`)}, ${bucketFor('login_email', email)})`,
      sql`UPDATE request_limits SET hits = GREATEST(hits - 1, 0) WHERE bucket = ${bucketFor('login_address', address)}`,
    ]));
  }

  async function beforeCode(ip) {
    await ifReady(() => sql`DELETE FROM request_limits WHERE started_at < NOW() - INTERVAL '1 day'`);
    await hit('code_address', addressOf(ip));
  }

  return { beforeLogin, afterLogin, beforeCode };
};

module.exports.LimitError = LimitError;
