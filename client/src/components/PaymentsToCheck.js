import React, { useState } from 'react';
import { api } from '../utils/api';
import { Section } from './ui';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const when = (v) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const NOT_FOUND = 'We did not find this payment in our account.';

function Waiting({ payment, onDone }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(NOT_FOUND);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const review = async (data) => {
    setBusy(true);
    setError('');
    try {
      await api.reviewPayment(payment.payment_id, data);
      await onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <strong>{inr(payment.amount)}</strong> <span className="ui-muted">from {payment.client_name} · {payment.invoice_number} · {when(payment.created_at)}</span>
          <div style={{ fontSize: 14 }}>UTR <strong style={{ letterSpacing: '.04em' }}>{payment.utr}</strong></div>
        </div>
        {!rejecting && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => review({ status: 'confirmed' })}>Money received</button>
            <button className="btn btn-sm btn-line" disabled={busy} onClick={() => setRejecting(true)}>Not received</button>
          </div>
        )}
      </div>
      {rejecting && (
        <form onSubmit={(e) => { e.preventDefault(); review({ status: 'rejected', reason }); }} style={{ marginTop: 10 }}>
          <div className="form-group" style={{ marginBottom: 10 }}>
            <label htmlFor={`why-${payment.payment_id}`}>Message to the client</label>
            <input id={`why-${payment.payment_id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-sm btn-danger" disabled={busy}>Tell the client</button>
            <button type="button" className="btn btn-sm btn-line" disabled={busy} onClick={() => setRejecting(false)}>Cancel</button>
          </div>
        </form>
      )}
      {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginTop: 8 }}>{error}</div>}
    </div>
  );
}

// UPI payments clients say they made. Each is matched by hand with the bank or UPI app.
export default function PaymentsToCheck({ payments, onDone }) {
  const waiting = payments.filter((p) => p.status === 'submitted');
  const checked = payments.filter((p) => p.status !== 'submitted');
  if (payments.length === 0) return null;
  return (
    <Section title={`UPI payments to check (${waiting.length})`} subtitle="Find each UTR and amount in your bank or UPI app before you confirm. A UTR alone does not prove payment">
      {waiting.length === 0 && <div className="ui-muted">Nothing to check.</div>}
      {waiting.map((p) => <Waiting key={p.payment_id} payment={p} onDone={onDone} />)}
      {checked.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', fontSize: 14 }}>Checked payments ({checked.length})</summary>
          {checked.map((p) => (
            <div key={p.payment_id} className="ui-list-row">
              <div>
                <strong>{inr(p.amount)}</strong> <span className="ui-muted">{p.client_name} · {p.invoice_number} · UTR {p.utr}</span>
                <div className="ui-muted">{p.reviewed_by_name}, {when(p.reviewed_at)}{p.reject_reason ? ` · ${p.reject_reason}` : ''}</div>
              </div>
              <span className={`badge ${p.status === 'confirmed' ? 'badge-active' : 'badge-overdue'}`}>{p.status === 'confirmed' ? 'Received' : 'Not received'}</span>
            </div>
          ))}
        </details>
      )}
    </Section>
  );
}
