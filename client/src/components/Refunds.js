import React, { useState } from 'react';
import { api } from '../utils/api';
import { inr } from '../utils/fees';
import { Section } from './ui';

const day = (v) => new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

function Due({ refund, onDone }) {
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api.recordRefund(refund.refund_id, reference);
      await onDone();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <div style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
      <strong>{inr(refund.amount)}</strong> <span className="ui-muted">to {refund.client_name}{refund.client_phone ? ` · ${refund.client_phone}` : ''}</span>
      <div style={{ fontSize: 14 }}>Consultation on {day(refund.scheduled_date)}{refund.invoice_number ? ` · ${refund.invoice_number}` : ''}{refund.utr ? ` · paid with UTR ${refund.utr}` : ''}</div>
      {refund.reason && <div className="ui-muted">{refund.reason}</div>}
      <form onSubmit={save} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'flex-end', marginTop: 10 }}>
        <div className="form-group" style={{ margin: 0, flex: '1 1 200px', maxWidth: 320 }}>
          <label htmlFor={`ref-${refund.refund_id}`}>Refund reference number</label>
          <input id={`ref-${refund.refund_id}`} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} required />
        </div>
        <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>Refund sent</button>
      </form>
      {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginTop: 8 }}>{error}</div>}
    </div>
  );
}

// Money to give back for cancelled consultations. It is sent from the bank or UPI app and only recorded here.
export default function Refunds({ refunds, onDone }) {
  const due = refunds.filter((r) => r.status === 'due');
  const sent = refunds.filter((r) => r.status !== 'due');
  if (refunds.length === 0) return null;
  return (
    <Section title={`Refunds to send (${due.length})`} subtitle="Send the money from your bank or UPI app first, then enter its reference number here. The client is told">
      {due.length === 0 && <div className="ui-muted">No refunds to send.</div>}
      {due.map((r) => <Due key={r.refund_id} refund={r} onDone={onDone} />)}
      {sent.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', fontSize: 14 }}>Refunds sent ({sent.length})</summary>
          {sent.map((r) => (
            <div key={r.refund_id} className="ui-list-row">
              <div><strong>{inr(r.amount)}</strong> <span className="ui-muted">{r.client_name}{r.invoice_number ? ` · ${r.invoice_number}` : ''} · reference {r.reference}</span></div>
              <span className="ui-muted">{r.refunded_by_name}, {day(r.refunded_at)}</span>
            </div>
          ))}
        </details>
      )}
    </Section>
  );
}
