import React, { useState, useEffect } from 'react';
import { api } from '../utils/api';
import CodeBoxes, { EMPTY_CODE } from './CodeBoxes';

const RESEND_SECONDS = 60;

// Asks for the 6-digit code we emailed. Used at sign-up and for password reset.
// pending: { code_id, email, delivery } from the server; onSubmit(code) may throw to show an error;
// children: extra fields shown under the code.
export default function EmailCodeForm({ pending, setPending, onSubmit, submitLabel, backLabel, sentNote, children }) {
  const [digits, setDigits] = useState(EMPTY_CODE);
  const code = digits.join('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (wait <= 0) return undefined;
    const timer = setTimeout(() => setWait(w => w - 1), 1000);
    return () => clearTimeout(timer);
  }, [wait]);

  const run = async (action) => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    run(() => onSubmit(code));
  };

  const handleResend = () => run(async () => {
    setPending(await api.resendCode(pending.code_id));
    setDigits(EMPTY_CODE);
    setWait(RESEND_SECONDS);
    setNotice('A new code is on its way. The old one no longer works.');
  });

  const linkStyle = { background: 'none', border: 'none', padding: 0, font: 'inherit', fontWeight: 600, color: '#2A4F85', cursor: 'pointer' };

  return (
    <>
      <p style={{ fontSize: 14, color: '#5E6577', textAlign: 'center', marginBottom: 20 }}>
        {pending.delivery === 'console'
          ? <>Email isn't set up on this local server. The code for <strong>{pending.email}</strong> is printed in the server's terminal.</>
          : <>{sentNote || 'We emailed a 6-digit code to'} <strong>{pending.email}</strong>. It expires in 10 minutes. If you don't see it, check your spam folder.</>}
      </p>
      {error && <div className="error-msg" role="alert">{error}</div>}
      {notice && <p role="status" style={{ fontSize: 13, color: '#2E8E86', textAlign: 'center', marginBottom: 12 }}>{notice}</p>}
      <form onSubmit={handleSubmit}>
        <div className="form-group">
          <label id="email-code-label" htmlFor="email-code">Verification code</label>
          <CodeBoxes id="email-code" labelledBy="email-code-label" digits={digits} onChange={setDigits} />
        </div>
        {children}
        <button className="btn btn-primary btn-full" type="submit" disabled={busy || code.length !== 6}>
          {busy ? 'Please wait...' : submitLabel}
        </button>
      </form>
      <div style={{ textAlign: 'center', marginTop: 16, fontSize: 14, color: '#5E6577' }}>
        <p>
          {wait > 0
            ? `You can ask for a new code in ${wait}s`
            : <button type="button" onClick={handleResend} disabled={busy} style={linkStyle}>Send a new code</button>}
        </p>
        <p style={{ marginTop: 8 }}>
          <button type="button" onClick={() => setPending(null)} disabled={busy} style={linkStyle}>{backLabel}</button>
        </p>
      </div>
    </>
  );
}
