// Works out the page each notification opens. The notifications table has no link column,
// so this uses the type and the reference number in the text (M-2026-0001, CC-2026-0001, INV-2026-0001, BCH-12345).
const REF = /\b(?:M|CC|INV)-\d{4}-\d+\b|\bBCH-\d+\b/;

const BOOKINGS_PAGE = {
  client: '/dashboard', senior_advocate: '/advocate-dashboard', junior_advocate: '/advocate-dashboard',
  managing_partner: '/crm/consultations', advisor: '/crm/consultations', reception: '/crm/consultations',
};

function linkFor(role, { type, title }, found) {
  if (type === 'account') return title.startsWith('Welcome') ? '/advocates' : '/profile';
  if (type === 'message' && found && found.kind !== 'invoice') return `/chat?${found.kind}=${found.id}`;
  if (type === 'hearing' && found?.kind === 'case') return `/cases/${found.id}?tab=timeline`;
  if (type === 'bench') {
    if (role === 'judge') return found?.kind === 'bench' ? `/judge/session/${found.id}` : '/judge/dashboard';
    return role === 'client' ? '/bench/my-sessions' : '/crm/bench';
  }
  if (type === 'consultation') return title === 'Consultation Request Declined' ? '/advocates' : BOOKINGS_PAGE[role] || null;
  if (type === 'invoice') {
    if (role !== 'client' && title.endsWith('payment to check')) return '/crm/payments';
    if (role === 'client') return found?.kind === 'invoice' ? `/pay/${found.id}` : '/dashboard';
    return ['managing_partner', 'billing'].includes(role) ? '/crm/finance' : null;
  }
  if (found?.kind === 'case') return `/cases/${found.id}`;
  if (found?.kind === 'matter') return `/matters/${found.id}`;
  return null;
}

async function addLinks(sql, role, notifications) {
  const refs = [...new Set(notifications.map(n => REF.exec(n.message)?.[0]).filter(Boolean))];
  const rows = refs.length === 0 ? [] : await sql`
    SELECT matter_ref AS ref, matter_id AS id, 'matter' AS kind FROM matters WHERE matter_ref = ANY(${refs})
    UNION ALL SELECT matter_number, matter_id, 'case' FROM cases WHERE matter_number = ANY(${refs})
    UNION ALL SELECT invoice_number, invoice_id, 'invoice' FROM invoices WHERE invoice_number = ANY(${refs})
    UNION ALL SELECT booking_ref, booking_id, 'bench' FROM bench_bookings WHERE booking_ref = ANY(${refs})`;
  const byRef = Object.fromEntries(rows.map(r => [r.ref, r]));
  return notifications.map(n => ({ ...n, link: linkFor(role, n, byRef[REF.exec(n.message)?.[0]]) }));
}

module.exports = { addLinks };
