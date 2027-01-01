// Video rooms people enter straight from ClearCase, without another login.
// The only file that knows the video provider (Daily, https://docs.daily.co).
// Without DAILY_API_KEY, calls fall back to the session's Jitsi link, where the
// first person to join may be asked to sign in with Google, GitHub or Facebook.
const API = 'https://api.daily.co/v1';
const TIMEOUT_MS = 10000;
const TOKEN_HOURS = 4;

async function daily(method, path, body) {
  const res = await fetch(API + path, {
    method,
    headers: { Authorization: `Bearer ${process.env.DAILY_API_KEY}`, 'Content-Type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (res.ok) return res.json();
  const err = new Error(`Video service answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
  err.status = res.status;
  throw err;
}

async function getOrCreateRoom(name) {
  const get = () => daily('GET', `/rooms/${name}`);
  try {
    return await get();
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  try {
    // Private: only people holding a token made below can enter
    return await daily('POST', '/rooms', { name, privacy: 'private' });
  } catch (err) {
    if (err.status !== 400) throw err;
    return get(); // the other person created it a moment earlier
  }
}

// Returns { provider: 'daily', url, token } or { provider: 'link', url }
async function joinCall({ sessionId, fallbackUrl, user, isHost }) {
  if (!process.env.DAILY_API_KEY) return { provider: 'link', url: fallbackUrl };
  const room = await getOrCreateRoom(`cc-${sessionId.replace(/-/g, '')}`);
  const { token } = await daily('POST', '/meeting-tokens', {
    properties: {
      room_name: room.name,
      user_name: user.full_name,
      user_id: user.user_id,
      is_owner: isHost,
      exp: Math.floor(Date.now() / 1000) + TOKEN_HOURS * 3600,
      enable_prejoin_ui: false, // straight into the call
    },
  });
  return { provider: 'daily', url: room.url, token };
}

module.exports = { joinCall };
