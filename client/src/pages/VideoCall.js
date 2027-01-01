import React, { useEffect, useRef, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { api } from '../utils/api';
import { useAuth } from '../context/AuthContext';

// Full-screen video call for a consultation or a Bench session. The server checks who the user is and hands back a pass for
// this room, so nobody signs in again. Without the video service set up, it offers the Jitsi link.
export default function VideoCall() {
  const { sessionId, bookingId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const frameRef = useRef(null);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [attempt, setAttempt] = useState(0);

  // The page to return to after the call
  let exitTo = `/consultation/${sessionId}`;
  if (bookingId) {
    exitTo = { client: '/bench/my-sessions', judge: `/judge/session/${bookingId}` }[user.role] || '/crm/bench';
  }

  useEffect(() => {
    let closed = false;
    let call = null;

    async function join() {
      try {
        const room = await (bookingId ? api.joinBenchSession(bookingId) : api.joinConsultation(sessionId));
        if (closed) return;
        if (room.provider !== 'daily') { setLink(room.url); return; }

        const { default: Daily } = await import('@daily-co/daily-js');
        if (closed) return;
        call = Daily.createFrame(frameRef.current, {
          showLeaveButton: true,
          iframeStyle: { width: '100%', height: '100%', border: '0' },
        });
        call.on('left-meeting', () => { if (!closed) navigate(exitTo, { replace: true }); });
        call.on('error', (e) => { if (!closed) setError(e?.errorMsg || 'The call was interrupted.'); });
        await call.join({ url: room.url, token: room.token });
      } catch (err) {
        if (!closed) setError(err?.message || err?.errorMsg || 'The call could not be opened.');
      }
    }

    join();
    return () => {
      closed = true;
      if (call) call.destroy();
    };
  }, [sessionId, bookingId, exitTo, navigate, attempt]);

  const retry = () => { setError(''); setAttempt(n => n + 1); };

  return (
    <div style={{ position: 'fixed', inset: 0, background: '#121C2C', color: '#fff' }}>
      <div ref={frameRef} style={{ position: 'absolute', inset: 0 }} />
      {(error || link) && (
        <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, background: '#121C2C' }}>
          <div style={{ background: '#fff', color: '#1C2A40', borderRadius: 18, padding: 32, maxWidth: 420, width: '100%', textAlign: 'center' }}>
            <h1 style={{ fontSize: 20, marginBottom: 10 }}>{error ? "We couldn't open the call" : 'Your video room is ready'}</h1>
            <p role={error ? 'alert' : undefined} style={{ fontSize: 14, color: '#5E6577', marginBottom: 20 }}>
              {error || 'It opens in Jitsi Meet. The first person to join may be asked to sign in there.'}
            </p>
            {error
              ? <button type="button" className="btn btn-primary btn-full" onClick={retry}>Try again</button>
              : <a className="btn btn-primary btn-full" href={link} style={{ textDecoration: 'none' }}>Join the call →</a>}
            <button type="button" className="btn btn-line btn-full" style={{ marginTop: 10 }} onClick={() => navigate(exitTo)}>{bookingId ? 'Back to session' : 'Back to consultation'}</button>
          </div>
        </div>
      )}
      {!error && !link && <p style={{ position: 'absolute', top: '50%', width: '100%', textAlign: 'center', zIndex: -1 }}>Opening your video room...</p>}
    </div>
  );
}
