import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../utils/api';
import { Section, Skeleton } from '../components/ui';
import Icon from '../components/Icon';
import UpiPay from '../components/UpiPay';
import InvoicePdfButton from '../components/InvoicePdfButton';
import { inr } from '../utils/fees';

const fmtDay = (v) => new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

// A client pays one invoice in their own UPI app, then enters the reference number here
export default function PayInvoice() {
  const { invoiceId } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  const load = useCallback(() => api.getInvoiceToPay(invoiceId).then(setData), [invoiceId]);
  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  const back = <button className="back-btn" onClick={() => navigate('/dashboard')}>← Dashboard</button>;
  if (error) return <div className="page-with-nav ui-page">{back}<div className="notice" role="alert" style={{ background: 'var(--danger-bg)', color: '#8B2B25' }}>Could not open this invoice: {error}</div></div>;
  if (!data) return <div className="page-with-nav ui-page">{back}<Section><Skeleton lines={5} /></Section></div>;

  const { invoice, payment, pay_to: payTo } = data;
  const due = ['sent', 'overdue'].includes(invoice.status);
  const checking = due && payment?.status === 'submitted';

  return (
    <div className="page-with-nav ui-page" style={{ maxWidth: due && !checking ? 900 : 720 }}>
      {back}
      <Section
        title={`Invoice ${invoice.invoice_number}`}
        subtitle={`${invoice.matter_number} · ${invoice.matter_title}`}
        action={<span className={`badge badge-${checking ? 'pending' : invoice.status}`}>{checking ? 'Being checked' : due && invoice.status === 'sent' ? 'To pay' : invoice.status}</span>}
      >
        <div className="pay-amount">{inr(invoice.total_amount)}</div>
        {invoice.description && <div className="ui-muted">{invoice.description}</div>}
        {invoice.gst_amount > 0 && <div className="ui-muted">{inr(invoice.amount_base)} + {inr(invoice.gst_amount)} GST</div>}
        {due && <div className="ui-muted">Due {fmtDay(invoice.due_date)}</div>}
        <InvoicePdfButton invoiceId={invoice.invoice_id} number={invoice.invoice_number} style={{ marginTop: 12 }} />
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
        <UpiPay
          amount={invoice.total_amount}
          note={invoice.invoice_number}
          forWhat={`Invoice ${invoice.invoice_number}`}
          payTo={payTo}
          payment={payment}
          onSubmit={async (utr) => { await api.submitPayment(invoiceId, utr); await load(); }}
        />
      )}
    </div>
  );
}
