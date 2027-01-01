// A tab left open across a release keeps running the old pages. Some old pages misread the answer to these
// requests: a booking looked free and confirmed before it was paid for, and a sign-up looked finished before
// the emailed code was entered. Today's pages send page_version (client/src/utils/api.js); others are asked to refresh.
// It is a body field, not a header, because browsers refuse headers that the server has not yet learned to allow.
const PAGE_VERSION = 2;

function requireCurrentPage(req, res, next) {
  if (Number(req.body?.page_version) >= PAGE_VERSION) return next();
  res.status(409).json({ error: 'ClearCase has been updated. Please refresh the page and try again.' });
}

module.exports = { requireCurrentPage };
