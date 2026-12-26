import React, { useState } from 'react';
import { api } from '../utils/api';
import { inr } from '../utils/fees';

const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

// Complete, move or cancel a booked consultation. setsRefund: the front desk may refund less than the client paid.
export default function SessionActions({ session, onDone, setsRefund = false }) {
  const paid = Number(session.paid_amount || 0);
  const [open, setOpen] = useState(null); // 'move' | 'cancel'
  const [form, setForm] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const field = (key) => ({ id: `${key}-${session.session_id}`, value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const show = (what, values) => { setOpen(what); setForm(values); setError(''); };

  if (!['scheduled', 'active'].includes(session.status)) return null;

  const send = async (data, done) => {
    setBusy(true);
    setError('');
    try {
      await api.updateConsultationSession(session.session_id, data);
      await onDone(done);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    if (open === 'move') send({ action: 'move', ...form }, 'Consultation moved. The client has been told.');
    else send({ action: 'cancel', ...form }, Number(form.refund) > 0 ? `Consultation cancelled. Send the ${inr(form.refund)} refund and record it in Finance.` : 'Consultation cancelled. The client has been told.');
  };

  return (
    <div className="session-actions">
      {!open && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {String(session.scheduled_date) <= today() && (
            <button className="btn btn-sm btn-primary" disabled={busy} onClick={() => send({ action: 'complete' }, 'Consultation marked complete.')}>Mark complete</button>
          )}
          <button className="btn btn-sm btn-line" disabled={busy} onClick={() => show('move', { date: session.scheduled_date, time: session.scheduled_time })}>Move</button>
          <button className="btn btn-sm btn-line" disabled={busy} onClick={() => show('cancel', { reason: '', ...(setsRefund && paid ? { refund: String(paid) } : {}) })}>Cancel</button>
        </div>
      )}
      {open && (
        <form onSubmit={submit}>
          {open === 'move' ? (
            <div className="ui-field-grid">
              <div className="form-group"><label htmlFor={`date-${session.session_id}`}>New date</label><input type="date" min={today()} required {...field('date')} /></div>
              <div className="form-group"><label htmlFor={`time-${session.session_id}`}>New time</label><input type="time" required {...field('time')} /></div>
            </div>
          ) : (
            <>
              <div className="form-group"><label htmlFor={`reason-${session.session_id}`}>Reason (the client will see this)</label><input maxLength={300} required {...field('reason')} /></div>
              {form.refund !== undefined && (
                <div className="form-group"><label htmlFor={`refund-${session.session_id}`}>Refund (₹, client paid {inr(paid)})</label><input type="number" min="0" max={paid} step="0.01" required {...field('refund')} /></div>
              )}
              {!setsRefund && <p className="ui-muted" style={{ margin: '0 0 10px' }}>If the client has paid, the office refunds them in full.</p>}
            </>
          )}
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="submit" className={`btn btn-sm ${open === 'move' ? 'btn-primary' : 'btn-danger'}`} disabled={busy}>{open === 'move' ? 'Save new time' : 'Cancel consultation'}</button>
            <button type="button" className="btn btn-sm btn-line" disabled={busy} onClick={() => show(null, {})}>Back</button>
          </div>
        </form>
      )}
      {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginTop: 8 }}>{error}</div>}
    </div>
  );
}
