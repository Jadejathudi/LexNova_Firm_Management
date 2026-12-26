import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { api } from '../../utils/api';
import { StatTile, Section, Skeleton, QuickAction, greeting, ROLE_LABELS } from '../../components/ui';
import CRMDashboardPage from './CRMDashboardPage';
import Icon from '../../components/Icon';

const inr = (n) => `₹${Math.round(Number(n) || 0).toLocaleString('en-IN')}`;
const inrShort = (n) => {
  const v = Number(n) || 0;
  if (v >= 100000) return `₹${(v / 100000).toFixed(1)}L`;
  if (v >= 1000) return `₹${(v / 1000).toFixed(1)}K`;
  return `₹${Math.round(v)}`;
};
const todayStr = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const fmtDay = (v) => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : '—');
const firstName = (name = '') => name.replace(/^(Sri\.|Shri\.|Smt\.|Dr\.|Adv\.)\s*/i, '').split(' ')[0];

export function Hero({ user, title, subtitle }) {
  return (
    <div className="ui-hero rise">
      <div className="eyebrow">{ROLE_LABELS[user?.role] || 'Team'} · {new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
      <h1>{title || `${greeting()}, ${firstName(user?.full_name)}`}</h1>
      {subtitle && <p>{subtitle}</p>}
    </div>
  );
}

function ErrorCard({ text }) {
  return <div className="notice" style={{ background: 'var(--danger-bg)', color: '#8B2B25', marginBottom: 18 }}>{text}</div>;
}

// ── Billing home ────────────────────────────────────────────────
function BillingHome({ user }) {
  const navigate = useNavigate();
  const [invoices, setInvoices] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getInvoices().then(setInvoices).catch((e) => setError(e.message));
  }, []);

  const list = invoices || [];
  const sum = (rows) => rows.reduce((s, i) => s + (Number(i.total_amount) || 0), 0);
  const today = todayStr();
  const paid = list.filter((i) => i.status === 'paid');
  const outstanding = list.filter((i) => ['sent', 'overdue'].includes(i.status));
  const overdue = list.filter((i) => i.status === 'overdue' || (i.status === 'sent' && i.due_date && String(i.due_date).slice(0, 10) < today));
  const drafts = list.filter((i) => i.status === 'draft');
  const dueSoon = outstanding
    .filter((i) => i.due_date)
    .sort((a, b) => String(a.due_date).localeCompare(String(b.due_date)))
    .slice(0, 6);

  return (
    <div>
      <Hero user={user} subtitle={invoices ? `${outstanding.length} invoice${outstanding.length === 1 ? '' : 's'} awaiting payment, ${drafts.length} draft${drafts.length === 1 ? '' : 's'} to send.` : 'Loading your billing summary…'} />
      {error && <ErrorCard text={`Could not load invoices: ${error}`} />}
      <div className="ui-stat-grid">
        <StatTile label="Collected" value={invoices ? sum(paid) : null} format={inrShort} icon="💰" tone="ok" hint={`${paid.length} paid`} delay={0} onClick={() => navigate('/crm/finance')} />
        <StatTile label="Outstanding" value={invoices ? sum(outstanding) : null} format={inrShort} icon="⏳" hint={`${outstanding.length} sent`} delay={60} onClick={() => navigate('/crm/finance')} />
        <StatTile label="Overdue" value={invoices ? overdue.length : null} icon="⚠" tone={overdue.length ? 'danger' : 'blue'} hint={invoices ? inr(sum(overdue)) : undefined} delay={120} onClick={() => navigate('/crm/finance')} />
        <StatTile label="Drafts" value={invoices ? drafts.length : null} icon="📝" tone="warn" hint="Ready to send" delay={180} onClick={() => navigate('/crm/finance')} />
      </div>

      <div className="ui-quick-grid">
        <QuickAction icon="💳" label="Invoices & payments" sub="Raise, send and mark paid" onClick={() => navigate('/crm/finance')} delay={60} />
        <QuickAction icon="⚖" label="Filed cases" sub="Find a case to bill" onClick={() => navigate('/crm/cases')} delay={120} />
        <QuickAction icon="👤" label="My profile" sub="Your details and password" onClick={() => navigate('/profile')} delay={180} />
      </div>

      <div className="crm-two-col">
        <Section title="Due next" subtitle="Sent invoices by due date" delay={120}>
          {!invoices ? <Skeleton lines={4} /> : dueSoon.length === 0 ? <div className="ui-muted">Nothing outstanding. <Icon e="🎉" /></div> : dueSoon.map((i) => (
            <div key={i.invoice_id} className="ui-list-row">
              <div style={{ minWidth: 0 }}>
                <strong>{i.invoice_number}</strong> <span className="ui-muted">· {i.client_name || i.matter_title}</span>
                <div className="ui-muted">Due {fmtDay(i.due_date)}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontWeight: 700 }}>{inr(i.total_amount)}</div>
                <span className={`badge badge-${overdue.includes(i) ? 'overdue' : 'pending'}`}>{overdue.includes(i) ? 'overdue' : i.status}</span>
              </div>
            </div>
          ))}
        </Section>
        <Section title="Recent invoices" delay={180}>
          {!invoices ? <Skeleton lines={4} /> : list.length === 0 ? <div className="ui-muted">No invoices yet.</div> : list.slice(0, 6).map((i) => (
            <div key={i.invoice_id} className="ui-list-row">
              <div style={{ minWidth: 0 }}>
                <strong>{i.invoice_number}</strong>
                <div className="ui-muted" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.matter_number} · {i.matter_title}</div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontWeight: 700 }}>{inr(i.total_amount)}</div>
                <span className={`badge badge-${i.status === 'paid' ? 'active' : i.status === 'overdue' ? 'overdue' : 'pending'}`}>{i.status}</span>
              </div>
            </div>
          ))}
        </Section>
      </div>
    </div>
  );
}

// ── Reception / front desk home ─────────────────────────────────
function ReceptionHome({ user }) {
  const navigate = useNavigate();
  const [state, setState] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    const safe = (p) => p.catch((e) => { setError(e.message); return []; });
    Promise.all([
      safe(api.getAllConsultationSessions()),
      safe(api.getConsultationRequests()),
      safe(api.getConsultations()),
      safe(api.getBenchAdminBookings('pending')),
    ]).then(([sessions, requests, guests, bench]) => setState({ sessions, requests, guests, bench }));
  }, []);

  const today = todayStr();
  const s = state || { sessions: [], requests: [], guests: [], bench: [] };
  const todays = s.sessions
    .filter((x) => String(x.scheduled_date).slice(0, 10) === today && x.status !== 'cancelled')
    .sort((a, b) => String(a.scheduled_time).localeCompare(String(b.scheduled_time)));
  const upcoming = s.sessions
    .filter((x) => String(x.scheduled_date).slice(0, 10) > today && x.status === 'scheduled')
    .sort((a, b) => `${a.scheduled_date}${a.scheduled_time}`.localeCompare(`${b.scheduled_date}${b.scheduled_time}`));
  const pendingReq = s.requests.filter((r) => r.status === 'pending');
  const newGuests = s.guests.filter((g) => !g.status || ['pending', 'new', 'booked'].includes(g.status));
  const agenda = (todays.length ? todays : upcoming).slice(0, 6);

  return (
    <div>
      <Hero user={user} subtitle={state ? `${todays.length} session${todays.length === 1 ? '' : 's'} today and ${pendingReq.length + newGuests.length + s.bench.length} request${pendingReq.length + newGuests.length + s.bench.length === 1 ? '' : 's'} waiting at the desk.` : 'Loading the front desk…'} />
      {error && <ErrorCard text={`Some desk data could not load: ${error}`} />}
      <div className="ui-stat-grid">
        <StatTile label="Sessions today" value={state ? todays.length : null} icon="📅" delay={0} onClick={() => navigate('/crm/consultations')} />
        <StatTile label="Upcoming sessions" value={state ? upcoming.length : null} icon="🗓" delay={60} onClick={() => navigate('/crm/consultations')} />
        <StatTile label="Pending requests" value={state ? pendingReq.length + newGuests.length : null} icon="📨" tone={pendingReq.length + newGuests.length ? 'warn' : 'blue'} hint={state ? `${pendingReq.length} advocate · ${newGuests.length} guest` : undefined} delay={120} onClick={() => navigate('/crm/consultations')} />
        <StatTile label="Bench to confirm" value={state ? s.bench.length : null} icon="🏛" tone={s.bench.length ? 'warn' : 'blue'} delay={180} onClick={() => navigate('/crm/bench')} />
      </div>

      <div className="ui-quick-grid">
        <QuickAction icon="📅" label="Bookings desk" sub="Schedule and manage consultations" onClick={() => navigate('/crm/consultations')} delay={60} />
        <QuickAction icon="🏛" label="The Bench" sub="Confirm judge sessions" onClick={() => navigate('/crm/bench')} delay={120} />
        <QuickAction icon="👥" label="Clients" sub="Look up contact details" onClick={() => navigate('/crm/clients')} delay={180} />
        <QuickAction icon="👤" label="My profile" sub="Your details and password" onClick={() => navigate('/profile')} delay={240} />
      </div>

      <div className="crm-two-col">
        <Section title={todays.length ? "Today's agenda" : 'Next sessions'} subtitle={todays.length ? undefined : 'Nothing booked today'} delay={120}>
          {!state ? <Skeleton lines={4} /> : agenda.length === 0 ? <div className="ui-muted">No sessions booked.</div> : agenda.map((x) => (
            <div key={x.session_id} className="ui-list-row">
              <div style={{ minWidth: 0 }}>
                <strong>{x.client_name || 'Client'}</strong> <span className="ui-muted">with {x.advocate_name || 'advocate'}</span>
                <div className="ui-muted">{todays.length ? '' : `${fmtDay(x.scheduled_date)} · `}{x.scheduled_time} · {x.session_mode}</div>
              </div>
              <span className={`badge badge-${x.status === 'completed' ? 'active' : 'pending'}`}>{x.status}</span>
            </div>
          ))}
        </Section>
        <Section title="Waiting for the desk" delay={180}>
          {!state ? <Skeleton lines={4} /> : (pendingReq.length + newGuests.length + s.bench.length) === 0 ? <div className="ui-muted">All caught up. <Icon e="🎉" /></div> : (
            <>
              {pendingReq.slice(0, 4).map((r) => (
                <div key={r.request_id} className="ui-list-row ui-clickable" onClick={() => navigate('/crm/consultations')}>
                  <div><strong>{r.client_name}</strong> <span className="ui-muted">· {r.matter_type}</span><div className="ui-muted">Wants {r.advocate_name || 'an advocate'} on {r.preferred_date} {r.preferred_time}</div></div>
                  <span className="badge badge-pending">request</span>
                </div>
              ))}
              {newGuests.slice(0, 3).map((g) => (
                <div key={g.consultation_id} className="ui-list-row ui-clickable" onClick={() => navigate('/crm/consultations')}>
                  <div><strong>{g.guest_name}</strong> <span className="ui-muted">· {g.matter_type}</span><div className="ui-muted">{g.preferred_date} {g.preferred_time}</div></div>
                  <span className="badge badge-pending">guest</span>
                </div>
              ))}
              {s.bench.slice(0, 3).map((b) => (
                <div key={b.booking_id} className="ui-list-row ui-clickable" onClick={() => navigate('/crm/bench')}>
                  <div><strong>{b.guest_name || b.booking_ref}</strong> <span className="ui-muted">· {b.judge_name}</span><div className="ui-muted">{fmtDay(b.preferred_date)} · {b.preferred_slot}</div></div>
                  <span className="badge badge-pending">bench</span>
                </div>
              ))}
            </>
          )}
        </Section>
      </div>
    </div>
  );
}

// /crm index: each internal role gets its own home
export default function CRMHome() {
  const { user } = useAuth();
  if (user?.role === 'billing') return <BillingHome user={user} />;
  if (user?.role === 'reception') return <ReceptionHome user={user} />;
  return <CRMDashboardPage />;
}
