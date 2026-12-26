import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../utils/api';
import { Section, Skeleton } from '../components/ui';
import Icon from '../components/Icon';

const UPI_DAILY_LIMIT = 100000; // the usual limit; banks can set a lower one
const inr = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const fmtDay = (v) => new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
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

function upiLink(payTo, invoice) {
  const params = { pa: payTo.upi_id, pn: payTo.payee_name, am: Number(invoice.total_amount).toFixed(2), cu: 'INR', tn: invoice.invoice_number };
  return `upi://pay?${Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}

// A client pays one invoice in their own UPI app, then enters the reference number here
export default function PayInvoice() {
  const { invoiceId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [utr, setUtr] = useState('');
  const [formError, setFormError] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(() => api.getInvoiceToPay(invoiceId).then(setData), [invoiceId]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  const submit = async (e) => {
    e.preventDefault();
    if (utr.length !== 12) { setFormError('The reference number has 12 digits'); return; }
    setSending(true);
    setFormError('');
    try {
      await api.submitPayment(invoiceId, utr);
      await load();
    } catch (err) {
      setFormError(err.message);
    } finally {
      setSending(false);
    }
  };

  const back = <button className="back-btn" onClick={() => navigate('/dashboard')}>← Dashboard</button>;
  if (error) return <div className="page-with-nav ui-page">{back}<div className="notice" role="alert" style={{ background: 'var(--danger-bg)', color: '#8B2B25' }}>Could not open this invoice: {error}</div></div>;
  if (!data) return <div className="page-with-nav ui-page">{back}<Section><Skeleton lines={5} /></Section></div>;

  const { invoice, payment, pay_to: payTo } = data;
  const due = ['sent', 'overdue'].includes(invoice.status);
  const checking = due && payment?.status === 'submitted';

  return (
    <div className="page-with-nav ui-page" style={{ maxWidth: 720 }}>
      {back}
      <Section
        title={`Invoice ${invoice.invoice_number}`}
        subtitle={`${invoice.matter_number} · ${invoice.matter_title}`}
        action={<span className={`badge badge-${checking ? 'pending' : invoice.status}`}>{checking ? 'Being checked' : due && invoice.status === 'sent' ? 'To pay' : invoice.status}</span>}
      >
        <div className="pay-amount">{inr(invoice.total_amount)}</div>
        <div className="ui-muted">{inr(invoice.amount_base)} + {inr(invoice.gst_amount)} GST · Due {fmtDay(invoice.due_date)}</div>
      </Section>

      {invoice.status === 'paid' && (
        <Section title={<><Icon e="✅" /> Paid</>}><div className="ui-muted">Thank you. We have received this payment{payment?.status === 'confirmed' ? ` (UTR ${payment.utr})` : ''}.</div></Section>
      )}

      {checking && (
        <Section title={<><Icon e="⏳" /> We are checking your payment</>}>
          <div className="ui-muted">You entered UTR <strong>{payment.utr}</strong>. We will notify you once we have found it in our account. Please do not pay again.</div>
        </Section>
      )}

      {due && !checking && (
        <>
          {payment?.status === 'rejected' && (
            <div className="notice" role="status" style={{ background: 'var(--danger-bg)', color: '#8B2B25', marginBottom: 18 }}>
              <span>We could not confirm UTR {payment.utr}: {payment.reject_reason} If the money has left your account, check the number and enter it again below instead of paying twice.</span>
            </div>
          )}

          {!payTo ? (
            <Section title="UPI payments are not available right now"><div className="ui-muted">Please contact us to pay this invoice. If you have already paid by UPI, enter the reference number below.</div></Section>
          ) : (
            <Section title={`1. Pay ${inr(invoice.total_amount)}`} subtitle="Use Google Pay, PhonePe, Paytm, BHIM or any UPI app">
              {invoice.total_amount > UPI_DAILY_LIMIT && (
                <div className="notice" style={{ background: 'var(--warn-bg)', color: '#7A5A1A', marginBottom: 14 }}>Most banks allow up to ₹1 lakh a day by UPI. Please contact us before paying this invoice.</div>
              )}
              {payTo.qr_image && (
                <div style={{ textAlign: 'center' }}>
                  <img src={payTo.qr_image} alt={`UPI QR code for ${payTo.payee_name}`} className="pay-qr" />
                  <div className="ui-muted" style={{ marginBottom: 10 }}>{isPhone ? 'Scan this from another phone, or use the details below' : 'Scan with your UPI app, then enter the amount above if it is not filled in'}</div>
                </div>
              )}
              {payTo.upi_id && isPhone && <a className="btn btn-primary btn-full" href={upiLink(payTo, invoice)} style={{ marginBottom: 10 }}>Open my UPI app</a>}
              {payTo.upi_id && <CopyRow label="UPI ID" value={payTo.upi_id} />}
              {payTo.mobile && <CopyRow label="Mobile number" value={payTo.mobile} />}
              <div className="ui-list-row"><div><div className="ui-muted">Check that your app shows this name before you pay</div><strong>{payTo.payee_name}</strong></div></div>
            </Section>
          )}

          <Section title={payTo ? '2. Enter the reference number' : 'Already paid?'} subtitle="Open the payment in your UPI app and find the 12-digit UTR, also called UPI transaction ID or UPI Ref No." delay={80}>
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
      )}
    </div>
  );
}
