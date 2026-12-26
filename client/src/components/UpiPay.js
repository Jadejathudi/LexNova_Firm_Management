import React, { useState } from 'react';
import { Section } from './ui';
import { inr } from '../utils/fees';

const UPI_DAILY_LIMIT = 100000; // the usual limit; banks can set a lower one
const isPhone = /Android|iPhone|iPad/i.test(navigator.userAgent);

function CopyRow({ label, value }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* copying is not allowed here; the value is on screen */ }
  };
  return (
    <div className="ui-list-row">
      <div style={{ minWidth: 0 }}>
        <div className="ui-muted">{label}</div>
        <strong style={{ overflowWrap: 'anywhere' }}>{value}</strong>
      </div>
      <button type="button" className="btn btn-line btn-sm" onClick={copy} aria-label={`Copy ${label}`}>{copied ? 'Copied' : 'Copy'}</button>
    </div>
  );
}

function upiLink(payTo, amount, note) {
  const params = { pa: payTo.upi_id, pn: payTo.payee_name, am: Number(amount).toFixed(2), cu: 'INR', tn: note };
  return `upi://pay?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

// The client pays in their own UPI app, then enters the reference number here.
// payTo: the firm's UPI details, null while UPI is off. closed: only take a reference number.
// payment: the last one reported, to show why it was not accepted.
export default function UpiPay({ amount, note, payTo, closed = false, payment, onSubmit }) {
  const [utr, setUtr] = useState('');
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (utr.length !== 12) { setFormError('The reference number has 12 digits'); return; }
    setSending(true);
    setFormError('');
    try {
      await onSubmit(utr);
    } catch (err) {
      setFormError(err.message);
      setSending(false);
    }
  };

  const showDetails = !closed && payTo;
  return (
    <>
      {payment?.status === 'rejected' && (
        <div className="notice" role="status" style={{ background: 'var(--danger-bg)', color: '#8B2B25', marginBottom: 18 }}>
          <span>We could not confirm UTR {payment.utr}: {payment.reject_reason} If the money has left your account, check the number and enter it again below instead of paying twice.</span>
        </div>
      )}

      {!closed && !payTo && (
        <Section title="UPI payments are not available right now"><div className="ui-muted">Please contact us to pay. If you have already paid by UPI, enter the reference number below.</div></Section>
      )}

      {showDetails && (
        <Section title={`1. Pay ${inr(amount)}`} subtitle="Use Google Pay, PhonePe, Paytm, BHIM or any UPI app">
          {amount > UPI_DAILY_LIMIT && (
            <div className="notice" style={{ background: 'var(--warn-bg)', color: '#7A5A1A', marginBottom: 14 }}>Most banks allow up to ₹1 lakh a day by UPI. Please contact us before paying.</div>
          )}
          {payTo.qr_image && (
            <div style={{ textAlign: 'center' }}>
              <img src={payTo.qr_image} alt={`UPI QR code for ${payTo.payee_name}`} className="pay-qr" />
              <div className="ui-muted" style={{ marginBottom: 10 }}>{isPhone ? 'Scan this from another phone, or use the details below' : 'Scan with your UPI app, then enter the amount above if it is not filled in'}</div>
            </div>
          )}
          {payTo.upi_id && isPhone && <a className="btn btn-primary btn-full" href={upiLink(payTo, amount, note)} style={{ marginBottom: 10 }}>Open my UPI app</a>}
          {payTo.upi_id && <CopyRow label="UPI ID" value={payTo.upi_id} />}
          {payTo.mobile && <CopyRow label="Mobile number" value={payTo.mobile} />}
          <div className="ui-list-row"><div><div className="ui-muted">Check that your app shows this name before you pay</div><strong>{payTo.payee_name}</strong></div></div>
        </Section>
      )}

      <Section title={showDetails ? '2. Enter the reference number' : 'Already paid?'} subtitle="Open the payment in your UPI app and find the 12-digit UTR, also called UPI transaction ID or UPI Ref No." delay={80}>
        <form onSubmit={submit}>
          <div className="form-group">
            <label htmlFor="pay-utr">UPI reference number (UTR)</label>
            <input id="pay-utr" value={utr} onChange={(e) => { setUtr(e.target.value.replace(/\D/g, '').slice(0, 12)); setFormError(''); }} inputMode="numeric" autoComplete="off" placeholder="12 digits" aria-describedby={formError ? 'pay-utr-error' : undefined} />
            {formError && <div id="pay-utr-error" role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginTop: 6 }}>{formError}</div>}
          </div>
          <button type="submit" className="btn btn-primary btn-full" disabled={sending || !utr}>{sending ? 'Sending…' : 'I have paid'}</button>
        </form>
      </Section>
    </>
  );
}
