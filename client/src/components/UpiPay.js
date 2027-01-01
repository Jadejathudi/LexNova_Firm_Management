import React, { useEffect, useMemo, useRef, useState } from 'react';
import qrcode from 'qrcode-generator';
import { Section } from './ui';
import Icon from './Icon';
import Logo from './Logo';
import { inr } from '../utils/fees';

const UPI_DAILY_LIMIT = 100000; // the usual limit; banks can set a lower one
export const isPhone = /Android|iPhone|iPad/i.test(navigator.userAgent);

export function CopyRow({ label, value }) {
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

// Without an amount, the person types it in their UPI app
export function upiLink(payTo, amount, note) {
  const params = { pa: payTo.upi_id, pn: payTo.payee_name, ...(amount ? { am: Number(amount).toFixed(2) } : {}), cu: 'INR', ...(note ? { tn: note } : {}) };
  return `upi://pay?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v).replace(/%40/g, '@')}`).join('&')}`;
}

// Draws a QR code, such as an upiLink
export function QrCode({ value, label }) {
  const { size, path } = useMemo(() => {
    const qr = qrcode(0, 'M');
    qr.addData(value);
    qr.make();
    const n = qr.getModuleCount();
    let d = '';
    for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { size: n + 8, path: d }; // 4 empty squares on each side, which scanners need
  }, [value]);
  return (
    <svg className="pay-qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

// deadline: a time in milliseconds on this device's clock
function TimeLeft({ deadline, onExpire }) {
  const [now, setNow] = useState(Date.now());
  const expire = useRef(onExpire);
  expire.current = onExpire;
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    const end = setTimeout(() => expire.current?.(), Math.max(0, deadline - Date.now()) + 1000);
    return () => { clearInterval(tick); clearTimeout(end); };
  }, [deadline]);
  const left = Math.max(0, Math.round((deadline - now) / 1000));
  return (
    <div className={`checkout-time${left < 60 ? ' soon' : ''}`}>
      Time left to pay <strong role="timer">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</strong>
    </div>
  );
}

// The client pays in their own UPI app, then enters the transaction number here.
// payTo: the firm's UPI details, null while UPI is off. closed: only take a transaction number.
// payment: the last one reported, to show why it was not accepted.
// forWhat: a line under the amount. deadline, onExpire: when the booking stops waiting.
// onFailed: given when the client can say that the payment did not work.
export default function UpiPay({ amount, note, payTo, forWhat, deadline, onExpire, closed = false, payment, onSubmit, onFailed }) {
  const [utr, setUtr] = useState('');
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);
  const [askFailed, setAskFailed] = useState(false);
  const [badImage, setBadImage] = useState(false);
  const uploadedQr = payTo?.qr_image && !payTo.qr_made && !badImage ? payTo.qr_image : null;

  const send = async (work) => {
    setSending(true);
    setFormError('');
    try {
      await work();
    } catch (err) {
      setFormError(err.message);
      setSending(false);
    }
  };
  const submit = (e) => {
    e.preventDefault();
    if (utr.length !== 12) { setFormError('The transaction number has 12 digits'); return; }
    send(() => onSubmit(utr));
  };

  const numberForm = (
    <form onSubmit={submit}>
      <div className="form-group">
        <label htmlFor="pay-utr">UPI transaction number (UTR)</label>
        <input id="pay-utr" value={utr} onChange={(e) => { setUtr(e.target.value.replace(/\D/g, '').slice(0, 12)); setFormError(''); }} inputMode="numeric" autoComplete="off" placeholder="12 digits" aria-describedby={formError ? 'pay-utr-error' : 'pay-utr-help'} />
        {formError
          ? <div id="pay-utr-error" role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginTop: 6 }}>{formError}</div>
          : <div id="pay-utr-help" className="ui-muted" style={{ marginTop: 6 }}>Open the payment in your UPI app. It is also called UPI transaction ID or UPI Ref No.</div>}
      </div>
      <button type="submit" className="btn btn-primary btn-full" disabled={sending || !utr}>{sending ? 'Sending…' : 'Submit transaction number'}</button>
    </form>
  );

  const rejected = payment?.status === 'rejected' && !closed && (
    <div className="notice" role="status" style={{ background: 'var(--danger-bg)', color: '#8B2B25', marginBottom: 18 }}>
      <span>We could not confirm UTR {payment.utr}: {payment.reject_reason} If the money has left your account, check the number and enter it again below instead of paying twice.</span>
    </div>
  );

  if (closed || !payTo) {
    return (
      <>
        {rejected}
        {!closed && <Section title="UPI payments are not available right now"><div className="ui-muted">Please contact us to pay.</div></Section>}
        <Section title="Has money left your account?" subtitle="Enter the transaction number and we will check it. Please do not pay again" delay={80}>{numberForm}</Section>
      </>
    );
  }

  return (
    <>
      {rejected}
      <section className="checkout rise" aria-label="Payment">
        <div className="checkout-side">
          <div className="checkout-brand"><Logo size={30} /><span>{payTo.payee_name}</span></div>
          <div>
            <div className="checkout-label">Amount to pay</div>
            <div className="checkout-amount">{inr(amount)}</div>
            {forWhat && <div className="checkout-for">{forWhat}</div>}
          </div>
          {deadline && <TimeLeft deadline={deadline} onExpire={onExpire} />}
          <div className="checkout-note"><Icon e="🔒" /> You pay the firm directly from your own UPI app</div>
        </div>

        <div className="checkout-main">
          <h2>1. Scan and pay</h2>
          {amount > UPI_DAILY_LIMIT && (
            <div className="notice" style={{ background: 'var(--warn-bg)', color: '#7A5A1A', marginBottom: 14 }}>Most banks allow up to ₹1 lakh a day by UPI. Please contact us before paying.</div>
          )}
          {uploadedQr
            ? <img src={uploadedQr} onError={() => setBadImage(true)} alt={`UPI QR code for ${payTo.payee_name}`} className="pay-qr" />
            : payTo.upi_id && <QrCode value={upiLink(payTo, amount, note)} label={`UPI QR code to pay ${inr(amount)} to ${payTo.payee_name}`} />}
          {(uploadedQr || payTo.upi_id) && (
            <div className="ui-muted" style={{ textAlign: 'center', marginBottom: 12 }}>
              {isPhone ? 'Scan from another phone, or pay with the details below.' : 'Google Pay, PhonePe, Paytm, BHIM or any UPI app.'}{uploadedQr ? ` Enter ${inr(amount)} if it is not filled in.` : ''}
            </div>
          )}
          {payTo.upi_id && isPhone && <a className="btn btn-primary btn-full" href={upiLink(payTo, amount, note)} style={{ marginBottom: 10 }}>Open my UPI app</a>}
          {payTo.upi_id && <CopyRow label="UPI ID" value={payTo.upi_id} />}
          {payTo.mobile && <CopyRow label="Mobile number" value={payTo.mobile} />}
          <div className="ui-muted" style={{ margin: '10px 0 20px' }}>Before you pay, check that your app shows <strong>{payTo.payee_name}</strong>.</div>

          <h2>2. Enter the transaction number</h2>
          {numberForm}

          {onFailed && (askFailed ? (
            <div className="checkout-failed" role="group" aria-label="Payment did not work">
              <p>This marks the booking as failed and frees the time. If money has left your account, enter the transaction number instead.</p>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-sm btn-danger" disabled={sending} onClick={() => send(onFailed)}>Mark as failed</button>
                <button type="button" className="btn btn-sm btn-line" disabled={sending} onClick={() => setAskFailed(false)}>Go back</button>
              </div>
            </div>
          ) : (
            <button type="button" className="checkout-link" onClick={() => setAskFailed(true)}>My payment failed, or I have no transaction number</button>
          ))}
        </div>
      </section>
    </>
  );
}
