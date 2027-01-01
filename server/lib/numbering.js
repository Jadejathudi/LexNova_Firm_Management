// Yearly running numbers such as M-2026-0007, CC-2026-0004 and INV-2026-0012.
// The next number follows the highest one in use. Counting rows is not safe:
// after a delete it hands out a number that already exists.
const SERIES = {
  matter: { table: 'matters', column: 'matter_ref', prefix: 'M' },
  case: { table: 'cases', column: 'matter_number', prefix: 'CC' },
  invoice: { table: 'invoices', column: 'invoice_number', prefix: 'INV' },
};
const MAX_ATTEMPTS = 10;

// Calls insert(number) and returns the number used. If another request took the
// number first, tries again with the next one. Any other error is thrown as is.
async function insertWithNumber(sql, seriesName, insert) {
  const { table, column, prefix } = SERIES[seriesName];
  const start = `${prefix}-${new Date().getFullYear()}-`;
  for (let attempt = 1; ; attempt++) {
    const rows = await sql(
      `SELECT COALESCE(MAX(SUBSTRING(${column} FROM $1::text)::int), 0) AS last FROM ${table}`,
      [`^${start}(\\d{1,9})$`]
    );
    const number = start + String(Number(rows[0].last) + 1).padStart(4, '0');
    try {
      await insert(number);
      return number;
    } catch (err) {
      const taken = err.code === '23505' && err.constraint === `${table}_${column}_key`;
      if (!taken || attempt >= MAX_ATTEMPTS) throw err;
    }
  }
}

module.exports = { insertWithNumber };
