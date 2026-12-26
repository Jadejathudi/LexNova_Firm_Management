import React, { useState, useEffect } from 'react';
import { api } from '../../utils/api';
import PaymentsToCheck from '../../components/PaymentsToCheck';
import Refunds from '../../components/Refunds';
import { inr } from '../../utils/fees';
import InvoicePdfButton from '../../components/InvoicePdfButton';
import NewInvoiceForm from '../../components/NewInvoiceForm';

export default function CRMFinance() {
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [refunds, setRefunds] = useState([]);
  const [fees, setFees] = useState(null);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState('all');

  const load = async () => {
    const [inv, pay, back, now] = await Promise.all([api.getInvoices(), api.getPayments().catch(() => []), api.getRefunds().catch(() => []), api.getFees().catch(() => null)]);
    setInvoices(inv);
    setPayments(pay);
    setRefunds(back);
    setFees(now);
  };

  useEffect(() => {
    load()
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const filtered = filterStatus === 'all' ? invoices : invoices.filter(i => i.status === filterStatus);
  const waiting = new Set(payments.filter(p => p.status === 'submitted').map(p => p.invoice_id));
  const totalPaid = invoices.filter(i => i.status === 'paid').reduce((s, i) => s + i.total_amount, 0)
    - refunds.filter(r => r.status === 'refunded').reduce((s, r) => s + Number(r.amount), 0);
  const totalPending = invoices.filter(i => ['sent', 'overdue'].includes(i.status)).reduce((s, i) => s + i.total_amount, 0);
  const totalOverdue = invoices.filter(i => i.status === 'overdue').reduce((s, i) => s + i.total_amount, 0);

  const hasGst = invoices.some(i => i.gst_amount > 0); // older invoices only

  const updateStatus = async (id, status) => {
    try {
      await api.updateInvoiceStatus(id, status);
      await load();
    } catch (err) {
      alert(err.message);
    }
  };

  if (loading) return <div className="loading">Loading invoices...</div>;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 20 }}>
        <h2 style={{ color: '#1C2A40', margin: 0 }}>Finance</h2>
        {!adding && <button className="btn btn-sm btn-primary" onClick={() => setAdding(true)}>New invoice</button>}
      </div>

      {adding && <NewInvoiceForm onClose={() => setAdding(false)} onCreated={async () => { await load(); setAdding(false); }} />}
      {fees && !fees.enabled && <div className="notice" role="status" style={{ background: 'var(--warn-bg)', color: '#7A5A1A', marginBottom: 18 }}>Clients can't book or pay online right now. The managing partner needs to add the firm's UPI details, or turn on UPI payments, under Payments and fees on their profile.</div>}
      <PaymentsToCheck payments={payments} onDone={load} />
      <Refunds refunds={refunds} onDone={load} />

      <div className="stats-grid">
        <div className="stat-card">
          <div className="stat-value" style={{ color: '#22C55E' }}>₹{(totalPaid / 1000).toFixed(0)}K</div>
          <div className="stat-label">Total Received</div>
        </div>
        <div className="stat-card">
          <div className="stat-value" style={{ color: '#F59E0B' }}>₹{(totalPending / 1000).toFixed(0)}K</div>
          <div className="stat-label">Pending</div>
        </div>
        <div className="stat-card">
          <div className="stat-value" style={{ color: '#EF4444' }}>₹{(totalOverdue / 1000).toFixed(0)}K</div>
          <div className="stat-label">Overdue</div>
        </div>
        <div className="stat-card">
          <div className="stat-value">{invoices.length}</div>
          <div className="stat-label">Total Invoices</div>
        </div>
      </div>

      <div className="doc-filters" style={{ marginBottom: 16 }}>
        {['all', 'draft', 'sent', 'paid', 'overdue', 'waived'].map(s => (
          <div key={s} className={`doc-filter ${filterStatus === s ? 'active' : ''}`} onClick={() => setFilterStatus(s)}>
            {s.charAt(0).toUpperCase() + s.slice(1)}
          </div>
        ))}
      </div>

      <table className="data-table">
        <thead>
          <tr>
            <th>Invoice #</th>
            <th>Matter</th>
            <th>Client</th>
            {hasGst && <><th>Amount</th><th>GST</th></>}
            <th>Total</th>
            <th>Status</th>
            <th>Due Date</th>
            <th>Actions</th>
          </tr>
        </thead>
        <tbody>
          {filtered.map(inv => (
            <tr key={inv.invoice_id}>
              <td><strong>{inv.invoice_number}</strong></td>
              <td>{inv.matter_number || inv.matter_title}</td>
              <td>{inv.client_name || '—'}</td>
              {hasGst && <><td>₹{inv.amount_base?.toLocaleString('en-IN')}</td><td>₹{inv.gst_amount?.toLocaleString('en-IN')}</td></>}
              <td><strong>₹{inv.total_amount?.toLocaleString('en-IN')}</strong></td>
              <td><span className={`badge badge-${inv.status}`}>{inv.status}</span>{inv.refund_status && <div className="ui-muted">{inv.refund_status === 'due' ? `Refund ${inr(inv.refund_amount)} to send` : `Refunded ${inr(inv.refund_amount)}`}</div>}</td>
              <td>{new Date(String(inv.due_date).split('T')[0] + 'T00:00:00').toLocaleDateString('en-IN')}</td>
              <td>
                <InvoicePdfButton invoiceId={inv.invoice_id} number={inv.invoice_number} style={{ marginRight: 6 }} />
                {inv.status === 'draft' && (
                  <button className="btn btn-sm btn-navy" onClick={() => updateStatus(inv.invoice_id, 'sent')}>Send</button>
                )}
                {waiting.has(inv.invoice_id) && <span className="ui-muted">UPI payment to check above</span>}
                {inv.status === 'sent' && !waiting.has(inv.invoice_id) && (
                  <button className="btn btn-sm btn-gold" onClick={() => updateStatus(inv.invoice_id, 'paid')}>Mark Paid</button>
                )}
                {inv.status === 'overdue' && !waiting.has(inv.invoice_id) && (
                  <button className="btn btn-sm btn-gold" onClick={() => updateStatus(inv.invoice_id, 'paid')}>Mark Paid</button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
