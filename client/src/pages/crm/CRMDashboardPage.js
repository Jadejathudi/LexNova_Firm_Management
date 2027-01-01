import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../../utils/api';
import { useAuth } from '../../context/AuthContext';
import { StatTile, Skeleton, Section, QuickAction, greeting, ROLE_LABELS } from '../../components/ui';
import Icon from '../../components/Icon';

const firstName = (name = '') => name.replace(/^(Sri\.|Shri\.|Smt\.|Dr\.|Adv\.)\s*/i, '').split(' ')[0];

export default function CRMDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.getDashboard()
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const hero = (
    <div className="ui-hero rise">
      <div className="eyebrow">{ROLE_LABELS[user?.role] || 'Team'} · Command Centre</div>
      <h1>{greeting()}, {firstName(user?.full_name)}</h1>
      <p>{data ? `${data.stats.active_matters} active matters and ${data.stats.hearings_this_week} hearings this week.` : 'Pulling together the firm at a glance…'}</p>
    </div>
  );

  if (loading) return <div>{hero}<Section><Skeleton lines={5} /></Section></div>;
  if (!data) return <div>{hero}<div className="loading">Unable to load dashboard</div></div>;

  const maxCases = Math.max(...data.advocate_workloads.map(a => a.active_cases), 1);
  const isPartner = user?.role === 'managing_partner';

  return (
    <div>
      {hero}

      <div className="ui-stat-grid">
        <StatTile label="Active Matters" value={data.stats.active_matters} icon="📁" delay={0} onClick={() => navigate('/crm/matters')} />
        <StatTile label="Hearings This Week" value={data.stats.hearings_this_week} icon="⚖" delay={60} onClick={() => navigate('/crm/cases')} />
        <StatTile label="Overdue Invoices" value={data.stats.overdue_invoices} icon="⚠" tone={data.stats.overdue_invoices > 0 ? 'danger' : 'blue'} delay={120} onClick={isPartner ? () => navigate('/crm/finance') : undefined} />
        <StatTile label="Total Revenue" value={Number(data.stats.total_revenue) || 0} icon="💰" tone="ok" format={(n) => `₹${Math.round(n).toLocaleString('en-IN')}`} delay={180} onClick={isPartner ? () => navigate('/crm/finance') : undefined} />
      </div>

      <div className="ui-quick-grid">
        <QuickAction icon="📁" label="Matters" sub="Intake and assignments" onClick={() => navigate('/crm/matters')} delay={60} />
        <QuickAction icon="👔" label="Team" sub="Advocates and staff" onClick={() => navigate('/crm/team')} delay={120} />
        <QuickAction icon="📅" label="Bookings" sub="Consultations desk" onClick={() => navigate('/crm/consultations')} delay={180} />
        <QuickAction icon="👤" label="My profile" sub="Your details and password" onClick={() => navigate('/profile')} delay={240} />
      </div>

      <div className="crm-two-col">
        {/* Advocate Workloads */}
        <div className="card">
          <div className="card-header">Advocate Workloads</div>
          {data.advocate_workloads.map(a => {
            const pct = (a.active_cases / Math.max(maxCases, 20)) * 100;
            const level = a.active_cases > 14 ? 'danger' : a.active_cases > 10 ? 'warning' : 'normal';
            return (
              <div key={a.user_id} className="workload-bar">
                <div className="name">
                  <span>{a.full_name}</span>
                  <span>{a.active_cases} cases</span>
                </div>
                <div className="bar">
                  <div className={`fill ${level}`} style={{ width: `${Math.min(pct, 100)}%` }} />
                </div>
              </div>
            );
          })}
        </div>

        {/* Recent Activity */}
        <div className="card">
          <div className="card-header">Recent Activity</div>
          <ul className="activity-list">
            {data.recent_activity.map((a, i) => (
              <li key={i} className="activity-item">
                <strong>{a.actor_name}</strong> — {a.action.replace('_', ' ')} ({a.resource_type})
                <div className="time">{new Date(a.timestamp).toLocaleString('en-IN')}</div>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Matters needing attention */}
      {data.stale_matters.length > 0 && (
        <div className="card" style={{ marginTop: 20 }}>
          <div className="card-header"><Icon e="⚠" /> Matters Needing Attention</div>
          {data.stale_matters.map(m => (
            <div key={m.matter_id} style={{ padding: '8px 0', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span><Icon e="⚠" /> #{m.matter_number} — {m.title}</span>
              <span className={`badge badge-${m.status === 'active' ? 'active' : 'pending'}`}>{m.status}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
