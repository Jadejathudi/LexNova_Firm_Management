// Lets slow work, such as sending an email, finish after the answer has gone to the user.
// Vercel stops a function once it has answered, unless the work is handed to its waitUntil.
// This is the lookup @vercel/functions does: https://vercel.com/docs/functions/functions-api-reference/vercel-functions-package
//
// Await the result: it is immediate, except on a Vercel without waitUntil, where it waits
// for the work so that nothing is lost.
function inBackground(work, label) {
  const done = work.catch(err => console.error(`${label}:`, err.message));
  const vercel = globalThis[Symbol.for('@vercel/request-context')]?.get?.();
  if (vercel?.waitUntil) {
    vercel.waitUntil(done);
    return undefined;
  }
  return process.env.VERCEL ? done : undefined;
}

module.exports = { inBackground };
