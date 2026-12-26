import React, { useEffect, useState } from 'react';
import { api } from '../utils/api';
import { Section, Skeleton } from './ui';

const EMPTY = { is_enabled: false, payee_name: '', upi_id: '', mobile: '', qr_image: '' };
const toForm = (s) => Object.fromEntries(Object.keys(EMPTY).map((k) => [k, s[k] || EMPTY[k]]));

// The firm's own UPI details, on the managing partner's profile. Clients see them on the payment page.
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
      onToast('ok', s.is_enabled ? 'Saved. Clients can now pay by UPI' : 'Saved. UPI payments are off');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  const changed = saved && JSON.stringify(form) !== JSON.stringify(toForm(saved));

  return (
    <Section
      title="UPI payments"
      subtitle="Where clients pay their invoices. Only signed-in clients with an invoice see these details"
      action={saved && <span className={`badge ${saved.is_enabled ? 'badge-active' : 'badge-closed'}`}>{saved.is_enabled ? 'On' : 'Off'}</span>}
      delay={140}
    >
      {!saved ? (error ? <div role="alert" className="ui-muted">Could not load the UPI details: {error}</div> : <Skeleton lines={3} />) : (
        <form onSubmit={save}>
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
          </div>
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 14, marginBottom: 14 }}>
            <input type="checkbox" checked={form.is_enabled} onChange={(e) => set('is_enabled', e.target.checked)} /> Let clients pay by UPI
          </label>
          {error && <div role="alert" className="notice" style={{ background: 'var(--danger-bg)', color: '#8B2B25', marginBottom: 14 }}>{error}</div>}
          <button type="submit" className="btn btn-primary" disabled={saving || !changed}>{saving ? 'Saving…' : 'Save UPI details'}</button>
          <p className="ui-muted" style={{ margin: '12px 0 0' }}>Scan the QR code with your own phone after saving, and check that it opens your account.</p>
        </form>
      )}
    </Section>
  );
}
