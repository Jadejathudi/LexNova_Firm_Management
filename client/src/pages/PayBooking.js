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
const BADGES = { confirmed: ['active', 'Confirmed'], checking: ['pending', 'Payment being checked'], failed: ['overdue', 'Booking failed'], awaiting_payment: ['sent', 'To pay'] };

// The step between the booking form and a confirmed booking: the client pays and enters the transaction number
export default function PayBooking() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  // The time left comes from the server, so a wrong clock on this device does not matter
  const load = useCallback(() => api.getBookingToPay(orderId).then((d) => setData({ ...d, deadline: Date.now() + d.order.seconds_left * 1000 })), [orderId]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  // Shows the answer without a refresh while the payment is being checked
  const status = data?.order.status;
  useEffect(() => {
    if (status !== 'checking') return undefined;
    const timer = setInterval(() => load().catch(() => {}), 30000);
    return () => clearInterval(timer);
  }, [status, load]);

  const back = <button className="back-btn" onClick={() => navigate('/dashboard')}>← Dashboard</button>;
  if (error) return <div className="page-with-nav ui-page">{back}<div className="notice" role="alert" style={{ background: 'var(--danger-bg)', color: '#8B2B25' }}>Could not open this booking: {error}</div></div>;
  if (!data) return <div className="page-with-nav ui-page">{back}<Section><Skeleton lines={5} /></Section></div>;

  const { order, payment, pay_to: payTo, reply_message: reply } = data;
  const urgent = order.kind === 'urgent';
  const waiting = status === 'awaiting_payment';
  const unchecked = status === 'failed' && payment?.status === 'submitted'; // we ran out of time to check it
  const title = urgent ? 'Urgent Help' : `Consultation with ${order.advocate_name || 'an advocate'}`;
  const subtitle = urgent ? `We will call you on ${order.details.phone}` : `${slotText(order)} IST · ${MODES[order.details.mode]} · 30 minutes`;
  const [tone, label] = BADGES[status];
  const act = (work) => async (...args) => { await work(...args); await load(); window.scrollTo(0, 0); };

  return (
    <div className="page-with-nav ui-page" style={{ maxWidth: waiting ? 900 : 720 }}>
      {back}
      <Section title={title} subtitle={subtitle} action={<span className={`badge badge-${tone}`}>{label}</span>}>
        {waiting
          ? <div className="ui-muted">Not booked yet. Pay {inr(order.amount)} and enter the transaction number before the time runs out. {reply}</div>
          : <div className="pay-amount">{inr(order.amount)}</div>}
      </Section>

      {status === 'confirmed' && (
        <Section title={<><Icon e="✅" /> {urgent ? 'Payment confirmed' : 'Your consultation is booked'}</>}>
          <div className="ui-muted" style={{ marginBottom: 14 }}>
            {urgent ? `An advocate will call you on ${order.details.phone}. ${reply}` : 'We have emailed you the details and your invoice.'}
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {!urgent && order.details.mode === 'video' && <a className="btn btn-primary btn-sm" href={`/call/${order.session_id}`}>Open the video call</a>}
            <InvoicePdfButton invoiceId={order.invoice_id} />
          </div>
        </Section>
      )}

      {status === 'checking' && (
        <Section title={<><Icon e="⏳" /> We are checking your payment</>}>
          <p style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink)', margin: '0 0 8px' }}>{reply}</p>
          <div className="ui-muted">
            You entered transaction number <strong>{payment.utr}</strong> on {inIndia(payment.created_at)}. {urgent ? 'Please keep your phone with you.' : 'Your booking is confirmed once we find the payment, and we will email you the details and your invoice.'}{order.review_until ? ` ${urgent ? 'We check it' : 'Nobody else can book this time while we check it,'} by ${inIndia(order.review_until, { day: undefined, month: undefined })} at the latest.` : ''} Please do not pay again.
          </div>
        </Section>
      )}

      {status === 'failed' && (
        <Section title={<><Icon e="❌" /> This booking failed</>}>
          <div className="ui-muted" style={{ marginBottom: 14 }}>{order.fail_reason || 'You started another booking instead.'} {urgent ? 'Your request was not sent.' : 'The time is free for others again.'}
            {unchecked && <> Please try again. If money has left your account, <strong>do not pay again</strong>: enter the same transaction number, <strong>{payment.utr}</strong>, on the new booking.</>}
          </div>
          <button className="btn btn-primary btn-sm" onClick={() => navigate(urgent ? '/urgent' : order.advocate_id ? `/book?advocateId=${order.advocate_id}` : '/advocates')}>{urgent ? 'Ask again' : 'Book again'}</button>
        </Section>
      )}

      {(waiting || (status === 'failed' && !unchecked)) && (
        <UpiPay
          key={status}
          amount={order.amount}
          note={urgent ? 'Urgent help' : 'Consultation'}
          forWhat={urgent ? 'Urgent Help' : title}
          payTo={payTo}
          closed={!waiting}
          deadline={data.deadline}
          onExpire={() => load().catch(() => {})}
          payment={payment}
          onSubmit={act((utr) => api.submitBookingPayment(orderId, utr))}
          onFailed={act(() => api.failBookingPayment(orderId))}
        />
      )}
    </div>
  );
}
