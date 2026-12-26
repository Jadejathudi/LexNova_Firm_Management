// Profile photos are saved in the database as data URLs. Lists carry a short link to each photo
// instead, so they stay small and browsers can keep the photos.

// SQL for that link. It changes with the photo, so a kept copy is never out of date.
const photoLink = (base, idColumn, column) =>
  `CASE WHEN ${column} LIKE 'data:%' THEN '${base}/' || ${idColumn} || '/photo?v=' || LEFT(MD5(${column}), 10) ELSE NULLIF(${column}, '') END`;

function sendPhoto(res, dataUrl) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(dataUrl || '');
  if (!match) return res.status(404).json({ error: 'Photo not found' });
  res.setHeader('Content-Type', match[1]);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'public, max-age=31536000, s-maxage=31536000, immutable');
  res.send(Buffer.from(match[2], 'base64'));
}

module.exports = { photoLink, sendPhoto };
