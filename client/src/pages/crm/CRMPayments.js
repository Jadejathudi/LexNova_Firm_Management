import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../utils/api';
import { Section, Skeleton } from '../../components/ui';
import PaymentsToCheck from '../../components/PaymentsToCheck';

const EVERY_MS = 30000; // urgent help is waiting on these, so new ones appear without a refresh

// UPI transactions to check, for the managing partner and the roles they chose on their profile
export default function CRMPayments() {
  const [payments, setPayments] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api.getPayments().then((rows) => { setPayments(rows); setError(''); }), []);
  useEffect(() => {
    load().catch((e) => setError(e.message));
    const timer = setInterval(() => { if (!document.hidden) load().catch(() => {}); }, EVERY_MS);
    return () => clearInterval(timer);
  }, [load]);

  return (
    <div>
      <h2 style={{ color: '#1C2A40', margin: '0 0 20px' }}>Payments</h2>
      {error && <div className="notice" role="alert" style={{ background: 'var(--danger-bg)', color: '#8B2B25', marginBottom: 18 }}>{error}</div>}
      {!payments && !error && <Section><Skeleton lines={4} /></Section>}
      {payments?.length === 0 && <Section title="Nothing to check"><div className="ui-muted">Transaction numbers that clients enter will show here.</div></Section>}
      {payments?.length > 0 && <PaymentsToCheck payments={payments} onDone={load} />}
    </div>
  );
}
