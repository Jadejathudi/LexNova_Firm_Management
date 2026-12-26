import React, { useEffect, useState } from 'react';
import { api } from '../utils/api';
import { Section } from './ui';

const EMPTY = { matter_id: '', amount_base: '', due_date: '' };
const inr = (n) => `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

// Raises a draft invoice for a filed case. The client sees it once it is sent.
export default function NewInvoiceForm({ onCreated, onClose }) {
  const [cases, setCases] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.getCases().then(setCases).catch((e) => setError(e.message)); }, []);

  const set = (key) => (e) => { setForm((f) => ({ ...f, [key]: e.target.value })); setError(''); };
  const base = Number(form.amount_base) || 0;
  const gst = Math.round(base * 18) / 100;

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.createInvoice(form);
      await onCreated();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <Section title="New invoice" subtitle="Saved as a draft. The client sees it after you press Send">
      <form onSubmit={save}>
        <div className="ui-field-grid">
          <div className="form-group">
            <label htmlFor="ni-case">Case</label>
            <select id="ni-case" value={form.matter_id} onChange={set('matter_id')} required>
              <option value="">Choose a case</option>
              {cases.map((c) => <option key={c.matter_id} value={c.matter_id}>{c.matter_number} · {c.client_name ? `${c.client_name} · ` : ''}{c.title}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="ni-amount">Amount before GST (₹)</label>
            <input id="ni-amount" type="number" min="1" step="0.01" value={form.amount_base} onChange={set('amount_base')} required />
          </div>
          <div className="form-group">
            <label htmlFor="ni-due">Due date</label>
            <input id="ni-due" type="date" value={form.due_date} onChange={set('due_date')} required />
          </div>
        </div>
        {base > 0 && <p className="ui-muted" style={{ margin: '0 0 14px' }}>{inr(base)} + {inr(gst)} GST (18%) = <strong>{inr(base + gst)}</strong></p>}
        {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save draft'}</button>
          <button type="button" className="btn btn-sm btn-line" onClick={onClose} disabled={saving}>Cancel</button>
        </div>
      </form>
    </Section>
  );
}
