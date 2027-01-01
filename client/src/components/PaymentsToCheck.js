import React, { useState } from 'react';
import { api } from '../utils/api';
import { Section } from './ui';

const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const when = (v) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const slot = (p) => new Date(`${p.scheduled_date}T${p.scheduled_time}:00+05:30`).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
// What the money is for: a booking waiting to be confirmed, or an invoice
const paidFor = (p) => {
  if (p.kind === 'urgent') return `Urgent Help, call ${p.phone}`;
  if (p.kind === 'consultation') return `Consultation with ${p.advocate_name || 'an advocate'}, ${slot(p)}`;
  return p.invoice_number;
};
const clock = (v) => new Date(v).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
const NOT_FOUND = 'We did not find this payment in our account.';

function Waiting({ payment, onDone }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState(NOT_FOUND);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [newTime, setNewTime] = useState(null); // { new_date, new_time } when the booked time was lost

  const review = async (data) => {
    setBusy(true);
    setError('');
    try {
      await api.reviewPayment(payment.payment_id, data);
      await onDone();
    } catch (err) {
      setError(err.message);
      if (err.data?.need_time) setNewTime((t) => t || { new_date: '', new_time: '' });
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: '12px 0', borderBottom: '1px solid var(--line)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <strong>{inr(payment.amount)}</strong> <span className="ui-muted">from {payment.client_name} · {when(payment.created_at)}</span>
          <div style={{ fontSize: 14 }}>{paidFor(payment)}</div>
          <div style={{ fontSize: 14 }}>UTR <strong style={{ letterSpacing: '.04em' }}>{payment.utr}</strong></div>
          {payment.order_status === 'checking' && <div style={{ fontSize: 13, color: '#7A5A1A' }}>Check by {clock(payment.review_until)}. After that the booking fails and the client is asked to book again.</div>}
          {payment.order_status === 'failed' && <div style={{ fontSize: 13, color: '#8B2B25' }}>Not checked in time, so the booking failed. If the money did arrive, confirm it here to book it after all.</div>}
        </div>
        {!rejecting && !newTime && (
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => review({ status: 'confirmed' })}>Money received</button>
            <button className="btn btn-sm btn-line" disabled={busy} onClick={() => setRejecting(true)}>Not received</button>
          </div>
        )}
      </div>
      {newTime && (
        <form onSubmit={(e) => { e.preventDefault(); review({ status: 'confirmed', ...newTime }); }} style={{ marginTop: 10 }}>
          <div className="ui-field-grid">
            <div className="form-group" style={{ marginBottom: 10 }}>
              <label htmlFor={`day-${payment.payment_id}`}>New date</label>
              <input id={`day-${payment.payment_id}`} type="date" value={newTime.new_date} onChange={(e) => setNewTime({ ...newTime, new_date: e.target.value })} required />
            </div>
            <div className="form-group" style={{ marginBottom: 10 }}>
              <label htmlFor={`time-${payment.payment_id}`}>New time</label>
              <input id={`time-${payment.payment_id}`} type="time" value={newTime.new_time} onChange={(e) => setNewTime({ ...newTime, new_time: e.target.value })} required />
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-sm btn-primary" disabled={busy}>Money received, book this time</button>
            <button type="button" className="btn btn-sm btn-line" disabled={busy} onClick={() => { setNewTime(null); setError(''); }}>Cancel</button>
          </div>
        </form>
      )}
      {rejecting && (
        <form onSubmit={(e) => { e.preventDefault(); review({ status: 'rejected', reason }); }} style={{ marginTop: 10 }}>
          <div className="form-group" style={{ marginBottom: 10 }}>
            <label htmlFor={`why-${payment.payment_id}`}>Message to the client</label>
            <input id={`why-${payment.payment_id}`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required />
            {payment.kind && <div className="ui-muted" style={{ marginTop: 6 }}>The booking fails{payment.kind === 'consultation' ? ', its time is free again,' : ''} and the client is told by email and in the app.</div>}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="btn btn-sm btn-danger" disabled={busy}>{payment.kind ? 'Fail the booking' : 'Tell the client'}</button>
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
    <Section title={`UPI payments to check (${waiting.length})`} subtitle="Find each UTR and amount in your bank or UPI app before you confirm. A number alone does not prove payment. Confirming a booking also creates its matter and invoice, and emails the client">
      {waiting.length === 0 && <div className="ui-muted">Nothing to check.</div>}
      {waiting.map((p) => <Waiting key={p.payment_id} payment={p} onDone={onDone} />)}
      {checked.length > 0 && (
        <details style={{ marginTop: 12 }}>
          <summary style={{ cursor: 'pointer', fontSize: 14 }}>Checked payments ({checked.length})</summary>
          {checked.map((p) => (
            <div key={p.payment_id} className="ui-list-row">
              <div>
                <strong>{inr(p.amount)}</strong> <span className="ui-muted">{p.client_name} · {paidFor(p)}{p.kind && p.invoice_number ? ` · ${p.invoice_number}` : ''} · UTR {p.utr}</span>
                <div className="ui-muted">{p.reviewed_by_name ? `${p.reviewed_by_name}, ` : ''}{when(p.reviewed_at)}{p.reject_reason ? ` · ${p.reject_reason}` : ''}</div>
              </div>
              <span className={`badge ${p.status === 'confirmed' ? 'badge-active' : 'badge-overdue'}`}>{p.status === 'confirmed' ? 'Received' : 'Not received'}</span>
            </div>
          ))}
        </details>
      )}
    </Section>
  );
}
