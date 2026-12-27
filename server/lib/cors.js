// Which websites may use the API from a browser: ClearCase's own addresses, and any listed in
// ALLOWED_ORIGINS (separated by commas). While CLIENT_URL is not set, every website may, as before.
const OWN = [
  /^https:\/\/(www\.)?clearcase\.in$/,
  /^https:\/\/lex-nova-firm-management-client\.vercel\.app$/,
  /^https:\/\/lex-nova-firm-management-clien[a-z0-9-]*-jadejathudis-projects\.vercel\.app$/, // Vercel's address for each deploy
];
const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

const originOf = (address) => { try { return new URL(address.trim()).origin; } catch { return null; } };

function isAllowed(origin) {
  const { CLIENT_URL, ALLOWED_ORIGINS, VERCEL } = process.env;
  if (!CLIENT_URL) return true;
  const listed = [CLIENT_URL, ...(ALLOWED_ORIGINS || '').split(',')].map(originOf);
  return listed.includes(origin) || OWN.some(re => re.test(origin)) || (!VERCEL && LOCAL.test(origin));
}

// For the lists everyone sees alike. Vercel keeps one copy for a minute and refreshes it behind the scenes;
// that copy goes to any website, so it can't name one. Signed-in requests always get a fresh answer.
function shareable(req, res) {
  if (req.headers.authorization) return;
  res.removeHeader('Vary');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=600');
}

module.exports = function cors(req, res, next) {
  const { origin } = req.headers;
  res.setHeader('Vary', 'Origin');
  if (origin && isAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
};
module.exports.shareable = shareable;
