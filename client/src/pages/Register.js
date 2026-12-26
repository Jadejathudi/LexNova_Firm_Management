import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import Logo from '../components/Logo';
import EmailCodeForm from '../components/EmailCodeForm';
import Icon from '../components/Icon';

// Remembered for this tab, so a reload while the user checks their email keeps the code step
const PENDING_KEY = 'clearcase_pending_registration';

function loadPending() {
  try {
    return JSON.parse(sessionStorage.getItem(PENDING_KEY));
  } catch {
    return null;
  }
}

export default function Register() {
  const navigate = useNavigate();
  const location = useLocation();
  const { verifyRegistration } = useAuth();
  const [pending, setPendingState] = useState(loadPending);
  const [form, setForm] = useState({ full_name: '', email: '', phone: '', password: '', confirm: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const from = location.state?.from || null;
  const message = location.state?.message || null;

  const setPending = (value) => {
    if (value) sessionStorage.setItem(PENDING_KEY, JSON.stringify(value));
    else sessionStorage.removeItem(PENDING_KEY);
    setPendingState(value);
  };

  const handleVerify = async (code) => {
    await verifyRegistration(pending.code_id, code);
    sessionStorage.removeItem(PENDING_KEY);
    navigate(from || '/dashboard', { replace: true });
  };

  const update = (field, value) => setForm(f => ({ ...f, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) return setError('Passwords do not match');
    if (form.password.length < 6) return setError('Password must be at least 6 characters');
    if (!/^\d{10}$/.test(form.phone)) return setError('Phone must be 10 digits');

    setLoading(true);
    try {
      const { full_name, email, phone, password } = form;
      setPending(await api.register({ full_name, email, phone, password }));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mesh" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
      <div className="rise" style={{ background: 'white', borderRadius: '28px 8px 28px 28px', padding: 40, width: '100%', maxWidth: 420, boxShadow: '0 24px 48px rgba(0,0,0,.28)' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <Logo size={48} variant="light" style={{ display: 'inline-block' }} />
          <h1 style={{ fontSize: 24, color: '#1C2A40', marginTop: 8, fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700 }}>{pending ? 'Verify your email' : 'Create Account'}</h1>
          <p style={{ color: '#5E6577', fontSize: 14, marginTop: 4 }}>{pending ? 'One last step to create your account' : 'Join ClearCase to manage your legal matters'}</p>
        </div>

        {message && (
          <div style={{ background: '#FAF0DF', border: '1px solid rgba(176,127,42,.3)', borderRadius: 11, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#7A5A1A', fontWeight: 600 }}>
            <Icon e="🔒" /> {message}
          </div>
        )}
        {from && !message && (
          <div style={{ background: '#EAF1F8', border: '1px solid rgba(42,84,127,.2)', borderRadius: 11, padding: '10px 14px', marginBottom: 16, fontSize: 13, color: '#2A547F' }}>
            Sign up to continue — you'll be taken back to where you left off.
          </div>
        )}

        {pending && (
          <EmailCodeForm pending={pending} setPending={setPending} onSubmit={handleVerify}
            submitLabel="Verify and create account →" backLabel="← Change my details" />
        )}
        {!pending && error && <div className="error-msg">{error}</div>}

        {!pending && <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label>Full Name *</label>
            <input placeholder="Your full name" value={form.full_name} onChange={e => update('full_name', e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Email *</label>
            <input type="email" placeholder="you@example.com" value={form.email} onChange={e => update('email', e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Phone Number *</label>
            <input placeholder="10-digit number" value={form.phone} maxLength={10}
              onChange={e => update('phone', e.target.value.replace(/\D/g, ''))} required />
          </div>
          <div className="form-group">
            <label>Password *</label>
            <input type="password" placeholder="Min 6 characters" value={form.password} onChange={e => update('password', e.target.value)} required />
          </div>
          <div className="form-group">
            <label>Confirm Password *</label>
            <input type="password" placeholder="Confirm your password" value={form.confirm} onChange={e => update('confirm', e.target.value)} required />
          </div>
          <button className="btn btn-primary btn-full" type="submit" disabled={loading}>
            {loading ? 'Sending code...' : 'Continue →'}
          </button>
        </form>}

        <div style={{ textAlign: 'center', marginTop: 16 }}>
          <p style={{ fontSize: 14, color: '#5E6577' }}>
            Already have an account?{' '}
            <Link to="/login" style={{ color: '#2A4F85', fontWeight: 600 }} state={from ? { from, message } : undefined}>Sign In</Link>
          </p>
        </div>
      </div>
    </div>
  );
}
