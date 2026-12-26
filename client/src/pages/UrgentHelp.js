import React, { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import PublicNavbar from '../components/PublicNavbar';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import Icon from '../components/Icon';

const SUPPORT_PHONE = '+91 9701833676', SUPPORT_HOURS = 'Mon–Sat, 9 AM–6 PM IST';
const MUTED = 'rgba(255,255,255,.65)';
const CARD = { background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.12)', borderRadius: '13px', padding: '22px', marginBottom: '16px' };
const FIELD = { background: '#1B1B1B', border: '1.5px solid rgba(255,255,255,.2)', color: '#fff', borderRadius: '9px', padding: '11px 14px', fontSize: '14px', width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', marginBottom: '14px' };
const LABEL = { display: 'block', color: MUTED, fontSize: '12px', fontWeight: 700, marginBottom: '6px' };
const BUTTON = { width: '100%', padding: '14px', fontSize: '14px', background: '#DC2626', color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' };

const MATTER_TYPES = [
  ['criminal', 'Criminal'], ['civil', 'Civil'], ['corporate', 'Corporate'],
  ['family', 'Family'], ['real_estate', 'Real Estate'], ['other', 'Other'],
];

function CallUs() {
  return (
    <div style={{ ...CARD, textAlign: 'center' }}>
      <div style={{ color: MUTED, fontSize: '13px', marginBottom: '6px' }}>Prefer to call us?</div>
      <a href={`tel:${SUPPORT_PHONE.replace(/\s/g, '')}`} style={{ color: '#fff', fontSize: '20px', fontWeight: 800 }}>{SUPPORT_PHONE}</a>
      <div style={{ color: MUTED, fontSize: '12px', marginTop: '6px' }}>{SUPPORT_HOURS}</div>
    </div>
  );
}

export default function UrgentHelp() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [account, setAccount] = useState(null);
  const [form, setForm] = useState({ matter_type: '', description: '' });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sentTo, setSentTo] = useState(null); // the phone number we will call

  useEffect(() => {
    if (user) api.getMe().then(setAccount).catch(() => setError("We couldn't load your details. Please refresh the page or call us."));
  }, [user]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setSending(true);
    try {
      const result = await api.requestUrgentHelp(form);
      setSentTo(result.phone);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif" }}>
      <PublicNavbar />
      <div style={{ minHeight: '90vh', background: '#0D0D0D', padding: '36px 20px' }}>
        <div style={{ maxWidth: '480px', margin: '0 auto' }}>
          {sentTo ? (
            <div role="status" style={{ textAlign: 'center', marginBottom: '26px' }}>
              <div style={{ fontSize: '46px', marginBottom: '16px' }}><Icon e="✅" /></div>
              <h1 style={{ color: '#fff', fontSize: '24px', fontWeight: 700, fontFamily: "'Space Grotesk', sans-serif", marginBottom: '12px' }}>Request received</h1>
              <p style={{ color: MUTED, fontSize: '14px', lineHeight: 1.7 }}>Our team will call you on <strong style={{ color: '#fff' }}>{sentTo}</strong> as soon as possible. We are available {SUPPORT_HOURS}; requests sent outside these hours are handled when we reopen.</p>
            </div>
          ) : (
            <>
              <div onClick={() => navigate('/')} style={{ color: MUTED, fontSize: '14px', cursor: 'pointer', marginBottom: '26px' }}>← Back</div>
              <div style={{ textAlign: 'center', marginBottom: '26px' }}>
                <div style={{ display: 'inline-flex', background: 'rgba(220,38,38,.15)', border: '1px solid rgba(220,38,38,.4)', borderRadius: '20px', padding: '6px 18px', marginBottom: '14px', color: '#FCA5A5', fontSize: '13px', fontWeight: 700 }}><Icon e="🚨" /> URGENT ASSISTANCE</div>
                <h1 style={{ color: '#fff', fontSize: '26px', fontWeight: 700, fontFamily: "'Space Grotesk', sans-serif", marginBottom: '8px' }}>Need urgent legal help?</h1>
                <p style={{ color: MUTED, fontSize: '14px', lineHeight: 1.7 }}>Tell us what happened and our team will call you to put you in touch with an advocate.</p>
              </div>

              {user ? (
                <form onSubmit={submit} style={CARD}>
                  <label style={LABEL} htmlFor="urgent-type">Type of matter</label>
                  <select id="urgent-type" required value={form.matter_type} onChange={e => setForm(f => ({ ...f, matter_type: e.target.value }))} style={FIELD}>
                    <option value="">Choose one</option>
                    {MATTER_TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                  <label style={LABEL} htmlFor="urgent-text">What happened?</label>
                  <textarea id="urgent-text" required rows="4" maxLength={2000} value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))} placeholder="For example: my brother was arrested this morning" style={{ ...FIELD, resize: 'vertical' }} />
                  {account && (
                    <p style={{ color: MUTED, fontSize: '13px', lineHeight: 1.6, marginBottom: '14px' }}>
                      We will call <strong style={{ color: '#fff' }}>{account.full_name}</strong> on <strong style={{ color: '#fff' }}>{account.phone || 'no number saved'}</strong>. <Link to="/profile" style={{ color: '#7FBDE8' }}>Change number</Link>
                    </p>
                  )}
                  {error && <div className="error-msg" role="alert">{error}</div>}
                  <button type="submit" disabled={sending} style={BUTTON}>{sending ? 'Sending…' : 'Request Urgent Help →'}</button>
                </form>
              ) : (
                <div style={{ ...CARD, textAlign: 'center' }}>
                  <p style={{ color: MUTED, fontSize: '14px', lineHeight: 1.7, marginBottom: '14px' }}>Sign in so we know who to call. You will come straight back here.</p>
                  <button onClick={() => navigate('/login', { state: { from: '/urgent', message: 'Sign in to send your urgent request' } })} style={BUTTON}>Sign in to continue →</button>
                </div>
              )}
              <p style={{ color: MUTED, fontSize: '12px', lineHeight: 1.7, textAlign: 'center', marginBottom: '16px' }}>No payment is taken here. Any consultation fee is payable to the advocate. ClearCase is not a law firm and does not give legal advice.</p>
            </>
          )}
          <CallUs />
        </div>
      </div>
    </div>
  );
}
