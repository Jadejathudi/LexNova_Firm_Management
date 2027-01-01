import React, { useState } from 'react';
import { useNavigate, useLocation, Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import Logo from '../components/Logo';
import EmailCodeForm from '../components/EmailCodeForm';

export default function ForgotPassword() {
  const navigate = useNavigate();
  const location = useLocation();
  const { clearSession } = useAuth();
  const from = location.state?.from || null;
  const [email, setEmail] = useState(location.state?.email || '');
  const [pending, setPending] = useState(null);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const requestCode = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      setPending(await api.forgotPassword(email));
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const reset = async (code) => {
    if (password !== confirm) throw new Error('Passwords do not match');
    await api.resetPassword({ code_id: pending.code_id, code, new_password: password });
    clearSession(); // every device is signed out, including this one
    navigate('/login', { replace: true, state: { from, message: 'Password updated. Sign in with your new password.' } });
  };

  return (
    <div className="mesh" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '40px 20px' }}>
      <div className="rise" style={{ background: 'white', borderRadius: '28px 8px 28px 28px', padding: 40, width: '100%', maxWidth: 420, boxShadow: '0 24px 48px rgba(0,0,0,.28)' }}>
        <div style={{ textAlign: 'center', marginBottom: 24 }}>
          <Logo size={48} variant="light" style={{ display: 'inline-block' }} />
          <h1 style={{ fontSize: 24, color: '#1C2A40', marginTop: 8, fontFamily: "'Space Grotesk', sans-serif", fontWeight: 700 }}>Reset your password</h1>
          {!pending && <p style={{ color: '#5E6577', fontSize: 14, marginTop: 4 }}>We'll email you a code to choose a new one</p>}
        </div>

        {pending ? (
          <EmailCodeForm pending={pending} setPending={setPending} onSubmit={reset}
            submitLabel="Save new password" backLabel="← Use a different email"
            sentNote="If there is an account for this email, we sent a 6-digit code to">
            <div className="form-group">
              <label htmlFor="new-password">New password</label>
              <input id="new-password" type="password" autoComplete="new-password" placeholder="Min 8 characters" minLength={8}
                value={password} onChange={e => setPassword(e.target.value)} required />
            </div>
            <div className="form-group">
              <label htmlFor="confirm-password">Confirm new password</label>
              <input id="confirm-password" type="password" autoComplete="new-password" minLength={8}
                value={confirm} onChange={e => setConfirm(e.target.value)} required />
            </div>
          </EmailCodeForm>
        ) : (
          <>
            {error && <div className="error-msg" role="alert">{error}</div>}
            <form onSubmit={requestCode}>
              <div className="form-group">
                <label htmlFor="reset-email">Email</label>
                <input id="reset-email" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} required />
              </div>
              <button className="btn btn-primary btn-full" type="submit" disabled={loading}>{loading ? 'Sending code...' : 'Email me a code →'}</button>
            </form>
          </>
        )}

        <p style={{ textAlign: 'center', marginTop: 16, fontSize: 14 }}>
          <Link to="/login" state={from ? { from } : undefined} style={{ color: '#2A4F85' }}>Back to sign in</Link>
        </p>
      </div>
    </div>
  );
}
