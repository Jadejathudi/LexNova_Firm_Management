// Unpaid invoices become overdue the day after their due date (India time). Called before invoices are shown or counted.
module.exports = (sql) => sql`
  UPDATE invoices SET status = 'overdue'
  WHERE status = 'sent' AND due_date < (NOW() AT TIME ZONE 'Asia/Kolkata')::date`;
