import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import { StatTile, QuickAction, greeting as greet } from '../components/ui';
import Icon, { withIcon } from '../components/Icon';
import SessionActions from '../components/SessionActions';

const NAVY = '#1C2A40';
const GRAY = '#64748B';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_FULL = { Mon: 'Monday', Tue: 'Tuesday', Wed: 'Wednesday', Thu: 'Thursday', Fri: 'Friday', Sat: 'Saturday', Sun: 'Sunday' };
const TIME_OPTIONS = ['08:00','09:00','10:00','11:00','12:00','13:00','14:00','15:00','16:00','17:00','18:00','19:00','20:00'];

function fmt12h(t) {
  const [h, m] = t.split(':').map(Number);
  const period = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${period}`;
}

const STATUS_BADGE = {
  intake: 'badge-draft', active: 'badge-active', hearing_pending: 'badge-pending',
  awaiting_docs: 'badge-pending', judgment: 'badge-sent', closed: 'badge-closed',
};
const STATUS_LABEL = {
  intake: 'INTAKE', active: 'ACTIVE', hearing_pending: 'HEARING PENDING',
  awaiting_docs: 'AWAITING DOCS', judgment: 'JUDGMENT', closed: 'CLOSED',
};

function MeetLinkBadge({ link }) {
  if (!link) return null;
  return (
    <a
      href={link}
      target="_blank"
      rel="noreferrer"
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        marginTop: '10px',
        padding: '10px 16px',
        background: '#1A73E8',
        color: '#FFFFFF',
        borderRadius: '8px',
        fontSize: '13px',
        fontWeight: 700,
        textDecoration: 'none',
      }}
      onClick={e => e.stopPropagation()}
    >
      <Icon e="📹" /> Join Video Meeting
    </a>
  );
}

export default function AdvocateDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [view, setView] = useState('overview');

  const [scheduleData, setScheduleData] = useState(null);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [scheduleSaving, setScheduleSaving] = useState(false);
  const [scheduleSaved, setScheduleSaved] = useState(false);
  const [scheduleError, setScheduleError] = useState('');

  const loadData = useCallback(() => {
    setLoading(true);
    api.getAdvocateDashboard()
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    if (view !== 'schedule' || !data?.advocate?.advocate_id) return;
    if (scheduleData) return;
    setScheduleLoading(true);
    api.getAdvocateAvailability(data.advocate.advocate_id)
      .then(rows => {
        const map = {};
        rows.forEach(r => { map[r.day_of_week] = r; });
        setScheduleData(DAYS.map(day => ({
          day_of_week: day,
          is_available: map[day] ? Boolean(map[day].is_available) : day !== 'Sun',
          start_time: map[day]?.start_time || '09:00',
          end_time: map[day]?.end_time || '18:00',
        })));
      })
      .catch(() => setScheduleError('Failed to load schedule'))
      .finally(() => setScheduleLoading(false));
  }, [view, data, scheduleData]);

  function updateScheduleDay(idx, field, value) {
    setScheduleData(prev => prev.map((d, i) => i === idx ? { ...d, [field]: value } : d));
  }

  async function saveSchedule() {
    if (!scheduleData || !data?.advocate?.advocate_id) return;
    setScheduleSaving(true);
    setScheduleError('');
    setScheduleSaved(false);
    try {
      await api.updateAdvocateAvailability(data.advocate.advocate_id, scheduleData);
      setScheduleSaved(true);
      setTimeout(() => setScheduleSaved(false), 3000);
    } catch (err) {
      setScheduleError(err.message || 'Failed to save schedule');
    } finally {
      setScheduleSaving(false);
    }
  }

  if (loading) return <div className="loading">Loading your dashboard...</div>;
  if (!data) return <div className="loading">Unable to load dashboard</div>;

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const todaySessions = data.consultation_sessions.filter(
    s => String(s.scheduled_date).slice(0, 10) === todayStr
  );
  const upcomingSessions = data.consultation_sessions.filter(
    s => String(s.scheduled_date).slice(0, 10) >= todayStr
  );

  return (
    <div className="dashboard page-with-nav">
      <div className="ui-hero rise">
        <div className="eyebrow">Advocate · {now.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        <h1>{greet()}, Adv. {user?.full_name?.split(' ')[0]}</h1>
        <p>{data.stats.active_matters} active cases · {upcomingSessions.length} upcoming sessions · {todaySessions.length} today</p>
      </div>

      {/* Quick Stats */}
      <div className="ui-stat-grid">
        <StatTile label="Active Cases" value={data.stats.active_matters} icon="⚖" delay={0} onClick={() => navigate('/crm/cases')} />
        <StatTile label="Upcoming Sessions" value={upcomingSessions.length} icon="📹" delay={60} onClick={upcomingSessions.length > 0 ? () => setView('sessions') : undefined} />
        <StatTile label="Today's Sessions" value={todaySessions.length} icon="📅" tone={todaySessions.length ? 'warn' : 'blue'} delay={120} />
        <StatTile label="Earnings This Month" value={Number(data.stats.earnings_this_month) || 0} icon="💰" tone="ok" format={(n) => `₹${Math.round(n).toLocaleString('en-IN')}`} delay={180} />
      </div>

      <div className="ui-quick-grid">
        <QuickAction icon="📁" label="My matters" sub="Intake and notes" onClick={() => navigate('/crm/matters')} delay={60} />
        <QuickAction icon="💬" label="Secure chat" sub="Message clients" onClick={() => navigate('/chat')} delay={120} />
        <QuickAction icon="👤" label="My profile" sub="Bio, practice areas, availability" onClick={() => navigate('/profile')} delay={180} />
      </div>

      {/* View Tabs */}
      <div style={{ display: 'flex', gap: '10px', marginBottom: '24px', flexWrap: 'wrap' }}>
        {[
          { key: 'overview', label: '📊 Overview' },
          { key: 'sessions', label: `📹 Sessions (${data.consultation_sessions.length})` },
          { key: 'schedule', label: '📅 Schedule' },
        ].map(tab => (
          <button
            key={tab.key}
            className={`btn ${view === tab.key ? 'btn-navy' : 'btn-outline'}`}
            onClick={() => setView(tab.key)}
          >
            {withIcon(tab.label)}
          </button>
        ))}
      </div>

      {/* ── OVERVIEW TAB ─────────────────────────────────────────────────────── */}
      {view === 'overview' && (
        <>
          {/* Today's Sessions */}
          {todaySessions.length > 0 && (
            <>
              <h3 style={{ marginBottom: '12px', fontSize: '16px', fontWeight: 700 }}><Icon e="📅" /> Today's Sessions</h3>
              {todaySessions.map(session => {
                const modeIcon = session.session_mode === 'video' ? '📹' : session.session_mode === 'phone' ? '📞' : '🏢';
                return (
                  <div key={session.session_id} className="case-card" style={{ cursor: 'pointer' }} onClick={() => setView('sessions')}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <div className="case-number">{withIcon(modeIcon)} {session.session_mode === 'video' ? 'Video' : session.session_mode === 'phone' ? 'Phone' : 'In-Person'} Consultation</div>
                        <div className="case-title">{session.client_name}</div>
                        <div className="case-advocate"><Icon e="🕐" /> {session.scheduled_time} · {session.duration_minutes} min</div>
                      </div>
                      <span className="badge badge-active">SCHEDULED</span>
                    </div>
                    {session.meeting_link && <MeetLinkBadge link={`/call/${session.session_id}`} />}
                    <span className="view-link">View Details →</span>
                  </div>
                );
              })}
            </>
          )}

          {todaySessions.length === 0 && (
            <div style={{ background: '#F8FAFC', borderRadius: '12px', padding: '20px', marginBottom: '20px', textAlign: 'center', color: GRAY, fontSize: '14px' }}>
              No sessions scheduled for today.
            </div>
          )}

          {/* Pending Consultation Requests */}
          {data.consultation_requests && data.consultation_requests.filter(r => r.status === 'pending').length > 0 && (
            <>
              <h3 style={{ marginTop: '24px', marginBottom: '12px', fontSize: '16px', fontWeight: 700 }}><Icon e="⏳" /> Pending Consultation Requests</h3>
              {data.consultation_requests.filter(r => r.status === 'pending').map(req => {
                const modeIcon = req.preferred_mode === 'video' ? '📹' : req.preferred_mode === 'phone' ? '📞' : '🏢';
                return (
                  <div key={req.request_id} style={{ background: '#FFFBEB', border: '1px solid #FDE68A', borderRadius: '12px', padding: '16px', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '8px' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '14px', color: '#1C2A40' }}><Icon e="👤" /> {req.client_name || 'Client'}</div>
                        {req.client_phone && (
                          <div style={{ fontSize: '12px', color: GRAY }}><Icon e="📞" /> {req.client_phone}</div>
                        )}
                      </div>
                      <span style={{ fontSize: '11px', fontWeight: 700, padding: '4px 10px', borderRadius: '20px', background: '#FEF3C7', color: '#92400E' }}>AWAITING RESPONSE</span>
                    </div>
                    <div style={{ fontSize: '13px', color: GRAY, marginBottom: '4px' }}>
                      {req.matter_type && req.matter_type.charAt(0).toUpperCase() + req.matter_type.slice(1)} · {withIcon(req.urgency === 'high' ? '⚡ Urgent' : 'Standard')} · {withIcon(modeIcon)} {req.preferred_mode === 'video' ? 'Video' : req.preferred_mode === 'phone' ? 'Phone' : 'In-Person'}
                    </div>
                    <div style={{ fontSize: '13px', color: GRAY }}>Preferred: {req.preferred_date || '—'} at {req.preferred_time || '—'}</div>
                    {req.brief && (
                      <div style={{ fontSize: '12px', color: GRAY, marginTop: '6px', fontStyle: 'italic' }}>
                        "{req.brief.length > 100 ? req.brief.substring(0, 100) + '…' : req.brief}"
                      </div>
                    )}
                    <div style={{ fontSize: '12px', color: '#92400E', marginTop: '8px', fontWeight: 600 }}>
                      Review the request and accept or decline. The client will be notified of your response.
                    </div>
                  </div>
                );
              })}
            </>
          )}

          {/* Active Cases */}
          <h3 style={{ marginTop: '24px', marginBottom: '12px', fontSize: '16px', fontWeight: 700 }}><Icon e="📋" /> Your Active Cases</h3>
          {data.active_matters.map(matter => (
            <div key={matter.matter_id} className="case-card" onClick={() => navigate('/crm/matters')} style={{ cursor: 'pointer' }}>
              <div className="case-number"><Icon e="📁" /> MATTER #{matter.matter_number}</div>
              <div className="case-title">{matter.title}</div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4 }}>
                <span className={`badge ${STATUS_BADGE[matter.status] || 'badge-draft'}`}>
                  ● {STATUS_LABEL[matter.status] || matter.status}
                </span>
                <span className="badge badge-active">{matter.role_on_matter}</span>
              </div>
              <div className="case-advocate">Priority: {matter.urgency} · {matter.upcoming_hearings} upcoming hearings</div>
              <span className="view-link">View Details →</span>
            </div>
          ))}
          {data.active_matters.length === 0 && (
            <div className="card" style={{ textAlign: 'center', padding: 40 }}>
              <p style={{ fontSize: 16, color: GRAY }}>No active cases assigned yet.</p>
            </div>
          )}
        </>
      )}

      {/* ── SESSIONS TAB ─────────────────────────────────────────────────────── */}
      {view === 'sessions' && (
        <>
          <h3 style={{ marginBottom: '16px', fontSize: '18px', fontWeight: 700 }}><Icon e="📹" /> Scheduled Sessions</h3>
          {data.consultation_sessions.map(session => {
            const modeIcon = session.session_mode === 'video' ? '📹' : session.session_mode === 'phone' ? '📞' : '🏢';
            const dateFormatted = session.scheduled_date
              ? new Date(String(session.scheduled_date).split('T')[0] + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
              : '—';
            const timeFormatted = (() => {
              if (!session.scheduled_time) return '—';
              const [h, m] = session.scheduled_time.split(':').map(Number);
              const period = h >= 12 ? 'PM' : 'AM';
              return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${period}`;
            })();
            return (
              <div className="sheet" key={session.session_id} style={{ background: '#FFFFFF', borderLeft: '4px solid #3D6FB0', padding: '18px 20px', marginBottom: '14px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '12px' }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '15px', color: '#1C2A40' }}>{withIcon(modeIcon)} {session.client_name || 'Client'}</div>
                    <div style={{ fontSize: '13px', color: GRAY, marginTop: '4px' }}>
                      {session.matter_type ? session.matter_type.charAt(0).toUpperCase() + session.matter_type.slice(1) : 'Consultation'} · {session.session_mode === 'video' ? 'Video Call' : session.session_mode === 'phone' ? 'Phone Call' : 'In-Person'}
                    </div>
                  </div>
                  <span className={`badge ${session.status === 'scheduled' ? 'badge-pending' : session.status === 'active' ? 'badge-active' : session.status === 'completed' ? 'badge-sent' : 'badge-closed'}`}>
                    {session.status.toUpperCase()}
                  </span>
                </div>

                {/* Date & Time */}
                <div className="keep-cols" style={{ background: '#F8FAFC', borderRadius: '9px', padding: '12px 14px', marginBottom: '12px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '13px' }}>
                  <div><span style={{ color: '#94A3B8', fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '2px' }}>DATE</span><span style={{ fontWeight: 600, color: '#1C2A40' }}>{dateFormatted}</span></div>
                  <div><span style={{ color: '#94A3B8', fontSize: '11px', fontWeight: 700, display: 'block', marginBottom: '2px' }}>TIME</span><span style={{ fontWeight: 600, color: '#1C2A40' }}>{timeFormatted} · {session.duration_minutes} min</span></div>
                </div>

                {/* Mode-specific client contact block */}
                {session.session_mode === 'video' ? (
                  session.meeting_link ? (
                    <div style={{ borderRadius: '9px', overflow: 'hidden', border: '1px solid #BFDBFE' }}>
                      <div style={{ padding: '12px 16px', background: '#EFF6FF', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 700, color: '#1D4ED8' }}><Icon e="📹" /> Video Meeting Room</div>
                          <div style={{ fontSize: '11px', color: '#3B82F6', marginTop: '3px' }}>
                            <Icon e="📅" /> Please join on <strong>{new Date(String(session.scheduled_date).split('T')[0] + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}</strong> at <strong>{(() => { const [h, m] = session.scheduled_time.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2,'0')} ${h >= 12 ? 'PM' : 'AM'}`; })()}</strong>
                          </div>
                          <div style={{ fontSize: '11px', color: '#3B82F6', marginTop: '2px' }}>
                            Opens your private video room in ClearCase.
                          </div>
                        </div>
                        <a href={`/call/${session.session_id}`} target="_blank" rel="noreferrer" onClick={e => e.stopPropagation()} style={{ padding: '9px 18px', background: '#1A73E8', color: '#FFF', borderRadius: '8px', fontSize: '13px', fontWeight: 700, textDecoration: 'none', whiteSpace: 'nowrap' }}>
                          Join Meeting →
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div style={{ padding: '12px 14px', background: '#FEF9C3', borderRadius: '9px', fontSize: '13px', color: '#92400E', fontWeight: 600 }}>
                      <Icon e="🔄" /> Video Meeting link pending — will appear here once generated
                    </div>
                  )
                ) : session.session_mode === 'phone' ? (
                  <div style={{ background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '9px', padding: '12px 16px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#166534', marginBottom: '6px' }}><Icon e="📞" /> Phone Consultation — Call the Client</div>
                    {session.client_phone ? (
                      <div style={{ fontSize: '14px', color: '#15803D', fontWeight: 700 }}>
                        <a href={`tel:${session.client_phone}`} style={{ color: '#15803D', textDecoration: 'none' }}>{session.client_phone}</a>
                      </div>
                    ) : (
                      <div style={{ fontSize: '13px', color: '#15803D' }}>Client phone not available</div>
                    )}
                    {session.client_email && (
                      <div style={{ fontSize: '12px', color: '#166534', marginTop: '4px' }}>{session.client_email}</div>
                    )}
                    <div style={{ fontSize: '12px', color: '#15803D', marginTop: '6px', fontStyle: 'italic' }}>You initiate the call at the scheduled time.</div>
                  </div>
                ) : (
                  <div style={{ background: '#FFF8E8', border: '1px solid #FDE68A', borderRadius: '9px', padding: '12px 16px' }}>
                    <div style={{ fontSize: '12px', fontWeight: 700, color: '#92400E', marginBottom: '6px' }}><Icon e="🏢" /> In-Person Meeting</div>
                    <div style={{ fontSize: '13px', color: '#92400E' }}>Client will visit your chambers at the scheduled time.</div>
                    {session.client_phone && (
                      <div style={{ marginTop: '6px', fontSize: '13px', color: '#92400E', fontWeight: 600 }}>
                        Client: <a href={`tel:${session.client_phone}`} style={{ color: '#92400E' }}>{session.client_phone}</a>
                      </div>
                    )}
                    {session.client_email && (
                      <div style={{ fontSize: '12px', color: '#92400E', marginTop: '3px' }}>{session.client_email}</div>
                    )}
                  </div>
                )}

                {session.notes && (
                  <div style={{ marginTop: '10px', fontSize: '12px', color: GRAY, fontStyle: 'italic', paddingLeft: '4px' }}>"{session.notes.length > 120 ? session.notes.slice(0, 120) + '…' : session.notes}"</div>
                )}
                <div style={{ marginTop: 14 }}><SessionActions key={`${session.scheduled_date}${session.scheduled_time}`} session={session} onDone={loadData} /></div>
              </div>
            );
          })}
          {data.consultation_sessions.length === 0 && (
            <div className="card" style={{ textAlign: 'center', padding: 40 }}>
              <p style={{ fontSize: 16, color: GRAY }}>No scheduled sessions yet. Clients can book consultations directly from your public profile.</p>
            </div>
          )}
        </>
      )}

      {/* ── SCHEDULE TAB ─────────────────────────────────────────────────────── */}
      {view === 'schedule' && (
        <div className="card">
          <h3 style={{ marginBottom: '8px', fontSize: '18px', fontWeight: 700 }}><Icon e="📅" /> Weekly Availability</h3>
          <p style={{ color: GRAY, fontSize: '13px', marginBottom: '20px' }}>
            Toggle days on or off and set your working hours. Clients can only book slots within your available windows.
          </p>

          {scheduleLoading && (
            <div style={{ textAlign: 'center', color: GRAY, padding: '30px', fontSize: '14px' }}>Loading schedule…</div>
          )}

          {!scheduleLoading && scheduleData && (
            <>
              {scheduleData.map((day, idx) => (
                <div
                  key={day.day_of_week}
                  style={{
                    display: 'flex', alignItems: 'center', gap: '16px', flexWrap: 'wrap',
                    padding: '14px 16px', borderRadius: '10px', marginBottom: '10px',
                    background: day.is_available ? '#F8FAFC' : '#F1F5F9',
                    border: `1px solid ${day.is_available ? '#CBD5E1' : '#E2E8F0'}`,
                    opacity: day.is_available ? 1 : 0.7,
                    transition: 'opacity 0.15s',
                  }}
                >
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', cursor: 'pointer', minWidth: '120px' }}>
                    <input
                      type="checkbox"
                      checked={day.is_available}
                      onChange={e => updateScheduleDay(idx, 'is_available', e.target.checked)}
                      style={{ width: '18px', height: '18px', cursor: 'pointer', accentColor: NAVY }}
                    />
                    <span style={{ fontWeight: 700, fontSize: '14px', color: '#1C2A40' }}>{DAY_FULL[day.day_of_week]}</span>
                  </label>

                  {day.is_available ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <span style={{ fontSize: '12px', color: GRAY, fontWeight: 600 }}>FROM</span>
                        <select
                          value={day.start_time}
                          onChange={e => updateScheduleDay(idx, 'start_time', e.target.value)}
                          style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '13px', background: '#FFF', color: '#1C2A40' }}
                        >
                          {TIME_OPTIONS.map(t => <option key={t} value={t}>{fmt12h(t)}</option>)}
                        </select>
                        <span style={{ fontSize: '12px', color: GRAY, fontWeight: 600 }}>TO</span>
                        <select
                          value={day.end_time}
                          onChange={e => updateScheduleDay(idx, 'end_time', e.target.value)}
                          style={{ padding: '6px 10px', borderRadius: '6px', border: '1px solid #CBD5E1', fontSize: '13px', background: '#FFF', color: '#1C2A40' }}
                        >
                          {TIME_OPTIONS.map(t => <option key={t} value={t}>{fmt12h(t)}</option>)}
                        </select>
                      </div>
                      <span style={{ fontSize: '12px', color: '#059669', fontWeight: 600, marginLeft: 'auto' }}>✓ Available</span>
                    </>
                  ) : (
                    <span style={{ fontSize: '13px', color: '#94A3B8', fontStyle: 'italic' }}>
                      Day off — clients cannot book on this day
                    </span>
                  )}
                </div>
              ))}

              {scheduleError && (
                <div style={{ padding: '12px 16px', background: '#FEF2F2', border: '1px solid #FECACA', borderRadius: '8px', color: '#DC2626', fontSize: '13px', marginBottom: '14px' }}>
                  {scheduleError}
                </div>
              )}
              {scheduleSaved && (
                <div style={{ padding: '12px 16px', background: '#F0FDF4', border: '1px solid #BBF7D0', borderRadius: '8px', color: '#15803D', fontSize: '13px', fontWeight: 600, marginBottom: '14px' }}>
                  ✓ Schedule saved! Clients will see your updated availability immediately.
                </div>
              )}

              <button
                className="btn btn-navy"
                onClick={saveSchedule}
                disabled={scheduleSaving}
                style={{ marginTop: '8px', width: '100%', padding: '14px', fontSize: '15px', fontWeight: 700 }}
              >
                {withIcon(scheduleSaving ? 'Saving…' : '💾 Save Schedule')}
              </button>
            </>
          )}
        </div>
      )}

      {/* Quick Actions */}
      <div className="quick-actions">
        <div className="quick-action" onClick={() => navigate('/crm/matters')}>
          <span className="icon"><Icon e="📁" /></span>
          <span className="label">My Cases</span>
        </div>
        <div className="quick-action" onClick={() => setView('sessions')}>
          <span className="icon"><Icon e="📹" /></span>
          <span className="label">My Sessions</span>
        </div>
        <div className="quick-action" onClick={() => navigate('/profile')}>
          <span className="icon"><Icon e="👤" /></span>
          <span className="label">Profile</span>
        </div>
      </div>
    </div>
  );
}
