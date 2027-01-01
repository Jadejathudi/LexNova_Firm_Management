import React, { useEffect, useState } from 'react';
import { api } from '../utils/api';
import { Section } from './ui';

const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const EMPTY = { target: '', description: '', amount_base: '', due_date: '' };

// Raises a draft invoice for a matter or a filed case. The client sees it once it is sent.
export default function NewInvoiceForm({ onCreated, onClose }) {
  const [targets, setTargets] = useState([]);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => { api.getInvoiceTargets().then(setTargets).catch((e) => setError(e.message)); }, []);

  const set = (key) => (e) => { setForm((f) => ({ ...f, [key]: e.target.value })); setError(''); };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const { target, ...rest } = form;
      const [kind, id] = target.split(':');
      await api.createInvoice({ ...rest, [kind === 'case' ? 'matter_id' : 'light_matter_id']: id });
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
            <label htmlFor="ni-target">Matter or case</label>
            <select id="ni-target" value={form.target} onChange={set('target')} required>
              <option value="">Choose one</option>
              {targets.map((t) => <option key={t.id} value={`${t.kind}:${t.id}`}>{t.number} · {t.client_name} · {t.title}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="ni-for">What it is for</label>
            <input id="ni-for" value={form.description} onChange={set('description')} maxLength={300} placeholder="For example: drafting a legal notice" />
          </div>
          <div className="form-group">
            <label htmlFor="ni-amount">Amount (₹)</label>
            <input id="ni-amount" type="number" min="1" step="0.01" value={form.amount_base} onChange={set('amount_base')} required />
          </div>
          <div className="form-group">
            <label htmlFor="ni-due">Due date</label>
            <input id="ni-due" type="date" min={today} value={form.due_date} onChange={set('due_date')} required />
          </div>
        </div>
        {error && <div role="alert" style={{ color: 'var(--danger)', fontSize: 13, marginBottom: 12 }}>{error}</div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="submit" className="btn btn-sm btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save draft'}</button>
          <button type="button" className="btn btn-sm btn-line" onClick={onClose} disabled={saving}>Cancel</button>
        </div>
      </form>
    </Section>
  );
}
