const { put } = require('@vercel/blob');

const UPLOAD_TIMEOUT_MS = 20000;

// True only when a real Vercel Blob token is configured (not empty or the .env placeholder)
function blobConfigured() {
  const token = process.env.BLOB_READ_WRITE_TOKEN || '';
  return token.startsWith('vercel_blob_rw_') && !token.includes('REPLACE_ME');
}

class BlobNotConfiguredError extends Error {
  constructor() {
    super('File storage is not configured on the server (BLOB_READ_WRITE_TOKEN).');
    this.status = 503;
  }
}

// Upload with a timeout so a bad token or network issue can't hang the request forever
async function uploadBlob(pathname, body, options = {}) {
  if (!blobConfigured()) throw new BlobNotConfiguredError();
  return put(pathname, body, {
    access: 'public',
    token: process.env.BLOB_READ_WRITE_TOKEN,
    abortSignal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
    ...options,
  });
}

module.exports = { uploadBlob, blobConfigured, BlobNotConfiguredError };
