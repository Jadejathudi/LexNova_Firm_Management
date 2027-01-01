import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { homeFor } from '../utils/roleHome';
import { api } from '../utils/api';
import PublicNavbar from '../components/PublicNavbar';
import Icon from '../components/Icon';

const NAVY = '#1C2A40', BG = '#F5F5F1', GRAY = '#5E6577';
const CARD = { background: '#fff', border: '1px solid #E2E8F0', borderRadius: '14px', padding: '20px', marginBottom: '20px' };

function formatDay(date) {
  return new Date(`${String(date).slice(0, 10)}T00:00:00`)
    .toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

export default function CaseMonitoring() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [hearings, setHearings] = useState(null); // null while loading
  const [error, setError] = useState('');

  const isClient = user?.role === 'client';
  const dashPath = user ? homeFor(user.role) : '/login';

  useEffect(() => {
    if (!isClient) return;
    api.getUpcomingHearings()
      .then(setHearings)
      .catch(() => setError("We couldn't load your hearings. Please try again."));
  }, [isClient]);

  return (
    <div style={{ fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif", background: BG, minHeight: '100vh' }}>
      <PublicNavbar />

      {/* Header */}
      <div style={{ background: '#121C2C', padding: '40px 48px 28px' }}>
        <div style={{ maxWidth: '700px', margin: '0 auto' }}>
          <h1 style={{ color: '#fff', fontFamily: "'Space Grotesk', sans-serif", fontSize: '30px', fontWeight: 700, margin: '0 0 8px' }}><Icon e="🔔" /> Case Monitoring</h1>
          <p style={{ color: 'rgba(255,255,255,.6)', fontSize: '14px' }}>Your upcoming hearings in one place. ClearCase emails you and your assigned advocate a reminder the day before each hearing.</p>
        </div>
      </div>

      <div style={{ maxWidth: '700px', margin: '0 auto', padding: '28px 24px' }}>
        {!user ? (
          <div className="sheet" style={{ background: '#fff', padding: '48px 24px', textAlign: 'center' }}>
            <span style={{ fontSize: '48px', display: 'block', marginBottom: '16px' }}><Icon e="🔒" /></span>
            <h3 style={{ fontSize: '20px', fontWeight: 700, color: NAVY, marginBottom: '8px', fontFamily: "'Space Grotesk', sans-serif" }}>Sign in to see your hearings</h3>
            <p style={{ color: GRAY, fontSize: '14px', lineHeight: 1.7, maxWidth: '360px', margin: '0 auto 24px' }}>This page lists the hearings on your own cases.</p>
            <div style={{ display: 'flex', gap: '12px', justifyContent: 'center' }}>
              <button onClick={() => navigate('/login', { state: { from: '/case-monitoring' } })} style={{ padding: '12px 28px', background: NAVY, color: '#fff', border: 'none', borderRadius: '10px', fontWeight: 700, fontSize: '14px', cursor: 'pointer', fontFamily: 'inherit' }}>Sign In</button>
              <button onClick={() => navigate('/register', { state: { from: '/case-monitoring' } })} style={{ padding: '12px 28px', background: 'transparent', color: NAVY, border: `2px solid ${NAVY}`, borderRadius: '10px', fontWeight: 700, fontSize: '14px', cursor: 'pointer', fontFamily: 'inherit' }}>Register</button>
            </div>
          </div>
        ) : (
          <>
            <div style={CARD}>
              <h3 style={{ fontSize: '15px', fontWeight: 700, color: NAVY, marginBottom: '14px' }}><Icon e="📅" /> Upcoming Hearings</h3>
              {!isClient && <p style={{ fontSize: '14px', color: GRAY, margin: 0 }}>This page lists hearings for clients. Staff can see hearings on each case.</p>}
              {error && <div className="error-msg">{error}</div>}
              {isClient && !error && !hearings && <p style={{ fontSize: '14px', color: GRAY, margin: 0 }}>Loading…</p>}
              {hearings?.length === 0 && <p style={{ fontSize: '14px', color: GRAY, margin: 0 }}>You have no upcoming hearings. When one is scheduled on your case, it will appear here.</p>}
              {hearings?.map((h, i) => (
                <div key={h.hearing_id} role="button" tabIndex={0}
                  onClick={() => navigate(`/cases/${h.matter_id}`)}
                  onKeyDown={e => e.key === 'Enter' && navigate(`/cases/${h.matter_id}`)}
                  style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '14px', padding: '14px 0', borderTop: i > 0 ? '1px solid #E2E8F0' : 'none', cursor: 'pointer' }}>
                  <div style={{ background: '#EEF2FF', borderRadius: '7px', padding: '6px 10px', fontSize: '12px', fontWeight: 700, color: NAVY, whiteSpace: 'nowrap' }}>
                    {formatDay(h.hearing_date)}{h.hearing_time ? ` · ${h.hearing_time}` : ''}
                  </div>
                  <div style={{ flex: '1 1 240px' }}>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: NAVY }}>{h.matter_number} · {h.matter_title}</div>
                    <div style={{ fontSize: '13px', color: GRAY }}>{h.court_name}{h.courtroom_number ? `, courtroom ${h.courtroom_number}` : ''}{h.purpose ? ` · ${h.purpose}` : ''}</div>
                  </div>
                </div>
              ))}
            </div>

            <button onClick={() => navigate(dashPath)} style={{ width: '100%', padding: '14px', background: NAVY, color: '#fff', border: 'none', borderRadius: '12px', fontWeight: 700, fontSize: '14px', cursor: 'pointer', fontFamily: 'inherit' }}>
              Open Full Dashboard →
            </button>
          </>
        )}
      </div>
    </div>
  );
}
