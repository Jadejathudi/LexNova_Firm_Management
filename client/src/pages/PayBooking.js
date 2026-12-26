import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../utils/api';
import { inr } from '../utils/fees';
import { Section, Skeleton } from '../components/ui';
import Icon from '../components/Icon';
import UpiPay from '../components/UpiPay';
import InvoicePdfButton from '../components/InvoicePdfButton';

const MODES = { video: 'Video call', phone: 'Phone call', office: 'Office visit' };
const inIndia = (v, options) => new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata', ...options });
const slotText = (o) => inIndia(`${o.scheduled_date}T${o.scheduled_time}:00+05:30`, { weekday: 'short', year: 'numeric' });

// The step between the booking form and a confirmed booking: the client pays and enters the reference number
export default function PayBooking() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api.getBookingToPay(orderId).then(setData), [orderId]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  // Shows the answer without a refresh while the payment is being checked
  const checking = data?.order.status === 'checking';
  useEffect(() => {
    if (!checking) return undefined;
    const timer = setInterval(() => load().catch(() => {}), 30000);
    return () => clearInterval(timer);
  }, [checking, load]);

  const back = <button className="back-btn" onClick={() => navigate('/dashboard')}>← Dashboard</button>;
  if (error) return <div className="page-with-nav ui-page">{back}<div className="notice" role="alert" style={{ background: 'var(--danger-bg)', color: '#8B2B25' }}>Could not open this booking: {error}</div></div>;
  if (!data) return <div className="page-with-nav ui-page">{back}<Section><Skeleton lines={5} /></Section></div>;

  const { order, payment, pay_to: payTo } = data;
  const urgent = order.kind === 'urgent';
  const confirmed = order.status === 'confirmed';
  const waiting = order.status === 'awaiting_payment';
  const expired = waiting && !order.is_held;
  const [tone, label] = confirmed ? ['active', 'Confirmed'] : checking ? ['pending', 'Payment being checked'] : expired ? ['closed', 'Expired'] : ['sent', 'To pay'];

  return (
    <div className="page-with-nav ui-page" style={{ maxWidth: 720 }}>
      {back}
      <Section
        title={urgent ? 'Urgent Help' : `Consultation with ${order.advocate_name || 'an advocate'}`}
        subtitle={urgent ? `We will call you on ${order.details.phone}` : `${slotText(order)} IST · ${MODES[order.details.mode]} · 30 minutes`}
        action={<span className={`badge badge-${tone}`}>{label}</span>}
      >
        <div className="pay-amount">{inr(order.amount)}</div>
        {waiting && !expired && (
          <div className="ui-muted">
            {urgent
              ? 'Once we confirm your payment, an advocate will call you within 10 to 25 minutes.'
              : <>Your booking is not confirmed yet. We are holding this time for you until <strong>{inIndia(order.hold_until)}</strong>.</>}
          </div>
        )}
      </Section>

      {confirmed && (
        <Section title={<><Icon e="✅" /> {urgent ? 'Payment confirmed' : 'Your consultation is booked'}</>}>
          <div className="ui-muted" style={{ marginBottom: 14 }}>
            {urgent ? `An advocate will call you on ${order.details.phone} within 10 to 25 minutes of the confirmation.` : 'We have emailed you the details and your invoice.'}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!urgent && order.details.mode === 'video' && <a className="btn btn-primary btn-sm" href={`/call/${order.session_id}`}>Open the video call</a>}
            <InvoicePdfButton invoiceId={order.invoice_id} />
          </div>
        </Section>
      )}

      {checking && (
        <Section title={<><Icon e="⏳" /> We are checking your payment</>}>
          <div className="ui-muted">
            You entered UTR <strong>{payment.utr}</strong>. {urgent
              ? 'An advocate will call you within 10 to 25 minutes of us confirming it.'
              : 'Your booking is confirmed once we find the payment in our account. We will then email you the details and your invoice.'} Please do not pay again.
          </div>
        </Section>
      )}

      {expired && (
        <Section title="This booking has expired">
          <div className="ui-muted" style={{ marginBottom: 14 }}>If you have not paid, please book again. If you have already paid, enter the reference number below and we will sort it out with you.</div>
          <button className="btn btn-primary btn-sm" onClick={() => navigate(urgent ? '/urgent' : order.advocate_id ? `/book?advocateId=${order.advocate_id}` : '/advocates')}>{urgent ? 'Ask again' : 'Choose a time again'}</button>
        </Section>
      )}

      {waiting && (
        <UpiPay
          amount={order.amount}
          note={urgent ? 'Urgent help' : 'Consultation'}
          payTo={payTo}
          closed={expired}
          payment={payment}
          onSubmit={async (utr) => { await api.submitBookingPayment(orderId, utr); await load(); window.scrollTo(0, 0); }}
        />
      )}
    </div>
  );
}
