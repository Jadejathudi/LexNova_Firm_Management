import React, { useEffect, useState } from 'react';
import { api } from '../utils/api';
import { Section, Skeleton } from './ui';

const EMPTY = { is_enabled: true, payee_name: '', upi_id: '', mobile: '', qr_image: '', consultation_fee: '', urgent_fee: '', invoice_name: '', invoice_address: '' };
const toForm = (s) => Object.fromEntries(Object.keys(EMPTY).map((k) => [k, k === 'is_enabled' ? s[k] : String(s[k] ?? '')]));

// The firm's own UPI details, booking fees and invoice name, on the managing partner's profile. Clients see them on the payment page.
export default function PaymentSettings({ onToast }) {
  const [saved, setSaved] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.getPaymentSettings()
      .then((s) => { setSaved(s); setForm(toForm(s)); })
      .catch((e) => setError(e.message));
  }, []);

  const set = (key, value) => { setForm((f) => ({ ...f, [key]: value })); setError(''); };

  const onQr = (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = ''; // so the same file can be chosen again after removing it
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setError('The QR code must be a JPG, PNG or WebP image'); return; }
    if (file.size > 1024 * 1024) { setError('The QR code image must be 1 MB or smaller'); return; }
    const reader = new FileReader();
    reader.onload = () => set('qr_image', reader.result);
    reader.readAsDataURL(file);
  };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const s = await api.savePaymentSettings(form);
      setSaved(s);
      setForm(toForm(s));
      onToast('ok', s.can_pay ? 'Saved. Clients can book and pay by UPI' : 'Saved. UPI payments are off, so clients cannot book');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const changed = saved && JSON.stringify(form) !== JSON.stringify(toForm(saved));

  return (
    <Section
      title="Payments and fees"
      subtitle="Where clients pay, what a booking costs, and who the invoice is from"
      action={saved && <span className={`badge ${saved.can_pay ? 'badge-active' : saved.is_enabled ? 'badge-pending' : 'badge-closed'}`}>{saved.can_pay ? 'On' : saved.is_enabled ? 'Details needed' : 'Off'}</span>}
      delay={140}
    >
      {!saved ? (error ? <div role="alert" className="ui-muted">Could not load the payment details: {error}</div> : <Skeleton lines={3} />) : (
        <form onSubmit={save}>
          {saved.is_enabled && !saved.can_pay && <div className="notice" role="status" style={{ background: 'var(--warn-bg)', color: '#7A5A1A', marginBottom: 14 }}>UPI payments are on, but clients can't book yet. Add the account name and a UPI ID, mobile number or QR code.</div>}
          <div className="ui-field-grid">
            <div className="form-group">
              <label htmlFor="ps-name">Account name <span className="ui-muted">(as shown in UPI apps)</span></label>
              <input id="ps-name" value={form.payee_name} onChange={(e) => set('payee_name', e.target.value)} maxLength={100} placeholder="Your firm's name" />
            </div>
            <div className="form-group">
              <label htmlFor="ps-upi">UPI ID</label>
              <input id="ps-upi" value={form.upi_id} onChange={(e) => set('upi_id', e.target.value.trim())} placeholder="yourfirm@bank" autoCapitalize="none" spellCheck={false} />
            </div>
            <div className="form-group">
              <label htmlFor="ps-mobile">Mobile number <span className="ui-muted">(linked to UPI)</span></label>
              <input id="ps-mobile" value={form.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, '').slice(0, 10))} inputMode="numeric" placeholder="10-digit number" />
            </div>
            <div className="form-group">
              <label htmlFor="ps-qr">QR code <span className="ui-muted">(JPG, PNG or WebP, max 1 MB)</span></label>
              {form.qr_image && <img src={form.qr_image} alt="Your UPI QR code" className="pay-qr" style={{ width: 160, margin: '0 0 10px' }} />}
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <input id="ps-qr" type="file" accept="image/jpeg,image/png,image/webp" onChange={onQr} />
                {form.qr_image && <button type="button" className="btn btn-line btn-sm" onClick={() => set('qr_image', '')}>Remove QR code</button>}
              </div>
            </div>
            <div className="form-group">
              <label htmlFor="ps-fee">Consultation fee (₹)</label>
              <input id="ps-fee" type="number" min="1" max="100000" step="0.01" value={form.consultation_fee} onChange={(e) => set('consultation_fee', e.target.value)} required />
            </div>
            <div className="form-group">
              <label htmlFor="ps-urgent">Urgent Help fee (₹)</label>
              <input id="ps-urgent" type="number" min="1" max="100000" step="0.01" value={form.urgent_fee} onChange={(e) => set('urgent_fee', e.target.value)} required />
            </div>
            <div className="form-group">
              <label htmlFor="ps-inv-name">Name on invoices <span className="ui-muted">(the account name if empty)</span></label>
              <input id="ps-inv-name" value={form.invoice_name} onChange={(e) => set('invoice_name', e.target.value)} maxLength={100} />
            </div>
            <div className="form-group">
              <label htmlFor="ps-inv-address">Address on invoices</label>
              <textarea id="ps-inv-address" rows={3} value={form.invoice_address} onChange={(e) => set('invoice_address', e.target.value)} maxLength={300} />
            </div>
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginBottom: 14 }}>
            <input type="checkbox" checked={form.is_enabled} onChange={(e) => set('is_enabled', e.target.checked)} /> Let clients book and pay by UPI
          </label>
          {error && <div role="alert" className="notice" style={{ background: 'var(--danger-bg)', color: '#8B2B25', marginBottom: 14 }}>{error}</div>}
          <button type="submit" className="btn btn-primary" disabled={saving || !changed}>{saving ? 'Saving…' : 'Save payment details'}</button>
          <p className="ui-muted" style={{ margin: '12px 0 0' }}>Scan the QR code with your own phone after saving, and check that it opens your account.</p>
        </form>
      )}
    </Section>
  );
}
