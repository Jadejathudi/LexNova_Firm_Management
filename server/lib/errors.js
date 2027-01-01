// What people see when a request fails: a clear message for bad input, never the database's own text

const BAD_VALUE = ['22P02', '22001', '22003', '22007', '22008', '23502', '23514']; // Postgres: wrong type, too long, impossible date, missing, not in the list

// { status, message } for an error the database raised because of what was sent, otherwise null
function inputError(err) {
  if (BAD_VALUE.includes(err?.code)) return { status: 400, message: 'Some of the details are not valid. Please check them and try again.' };
  if (err?.code === '23503') return { status: 400, message: 'One of the records this refers to does not exist.' };
  if (err?.code === '23505') return { status: 409, message: 'These details are already in use.' };
  return null;
}

function fail(res, err) {
  const known = inputError(err);
  if (known) return res.status(known.status).json({ error: known.message });
  console.error(`[${res.req.method} ${res.req.baseUrl}${res.req.path}]`, err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
}

module.exports = { fail, inputError };
