require('dotenv').config();
const { neon, types } = require('@neondatabase/serverless');

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is not set. Add it to server/.env');
}

// Keep Postgres DATE values as plain 'YYYY-MM-DD' strings. By default the driver
// turns them into JS Date objects, which serialise as '2026-12-23T00:00:00.000Z'
// and break date formatting in the client ("Invalid Date").
types.setTypeParser(1082, (value) => value);

const sql = neon(process.env.DATABASE_URL);

module.exports = { sql };
