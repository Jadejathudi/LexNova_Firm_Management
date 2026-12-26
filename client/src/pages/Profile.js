import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { api } from '../utils/api';
import { homeFor } from '../utils/roleHome';
import PaymentSettings from '../components/PaymentSettings';
import { Avatar, StatTile, Section, Skeleton, ROLE_LABELS } from '../components/ui';

const ADVOCATE_ROLES = ['senior_advocate', 'junior_advocate'];
const TIER_LABELS = { hc: 'Retired High Court Judge', district: 'Retired District Judge', senior: 'Retired Senior Civil Judge', junior: 'Retired Junior Civil Judge' };

const fmtDate = (v) => (v ? new Date(v).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const fmtDateTime = (v) => (v ? new Date(v).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
const listText = (v) => (Array.isArray(v) ? v.join(', ') : v || '');

function statsFor(role, raw) {
  const stats = raw || {};
  if (role === 'client') return [
    { label: 'Open matters', value: stats.open_matters, icon: '📁' },
    { label: 'Active cases', value: stats.active_cases, icon: '⚖' },
    { label: 'Consultations', value: stats.consultations, icon: '📅' },
  ];
  if (ADVOCATE_ROLES.includes(role)) return [
    { label: 'Active cases', value: stats.active_cases, icon: '⚖' },
    { label: 'Matters', value: stats.matters, icon: '📁' },
    { label: 'Rating', value: stats.rating, icon: '★', format: (n) => n.toFixed(1) },
  ];
  if (role === 'judge') return [
    { label: 'Bench sessions', value: stats.sessions, icon: '🏛' },
    { label: 'Monthly slots', value: stats.monthly_slots, icon: '🗓' },
  ];
  return [];
}

function Chips({ items }) {
  if (!items || !items.length) return <div className="ui-readonly">—</div>;
  return <div>{items.map((s) => <span key={s} className="ui-chip">{s}</span>)}</div>;
}

function Field({ id, label, hint, wide, editing, view, children }) {
  return (
    <div className="form-group" style={wide ? { gridColumn: '1 / -1' } : undefined}>
      <label htmlFor={editing ? id : undefined}>{label}{hint && <span className="ui-muted"> ({hint})</span>}</label>
      {editing && children ? children : view}
    </div>
  );
}

function PhotoField({ onPhoto, onClear, hasPhoto }) {
  return (
    <div className="form-group">
      <label htmlFor="pf-photo">Profile photo <span className="ui-muted">(JPG, PNG or WebP, max 500 KB)</span></label>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input id="pf-photo" type="file" accept="image/jpeg,image/png,image/webp" onChange={onPhoto} />
        {hasPhoto && <button type="button" className="btn btn-line btn-sm" onClick={onClear}>Remove photo</button>}
      </div>
    </div>
  );
}

export default function Profile() {
  const { user, logout, updateUser } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);
  const [pw, setPw] = useState({ current_password: '', new_password: '', confirm: '' });
  const [pwSaving, setPwSaving] = useState(false);

  const showToast = (kind, text) => {
    setToast({ kind, text });
    setTimeout(() => setToast(null), 3500);
  };

  const toForm = useCallback((p) => {
    const d = p.details || {};
    return {
      full_name: p.user.full_name || '',
      phone: String(p.user.phone || '').replace(/\D/g, ''),
      address: d.address || '',
      bio: d.bio || '',
      city: d.city || '',
      state: d.state || '',
      experience_years: d.experience_years ?? '',
      specializations: listText(d.specializations),
      languages: listText(d.languages),
      education: d.education || '',
      is_available: Boolean(d.is_available),
      profile_photo: d.profile_photo || '',
    };
  }, []);

  useEffect(() => {
    api.getProfile()
      .then((p) => { setData(p); setForm(toForm(p)); })
      .catch((e) => setError(e.message));
  }, [toForm]);

  const role = data?.user?.role || user?.role;
  const isAdvocate = ADVOCATE_ROLES.includes(role);
  const isJudge = role === 'judge';
  const isClient = role === 'client';
  const d = data?.details || {};

  const set = (key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    setForm((f) => ({ ...f, [key]: value }));
  };

  const onPhoto = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { showToast('err', 'Photo must be JPG, PNG or WebP'); return; }
    if (file.size > 500 * 1024) { showToast('err', 'Photo must be 500 KB or smaller'); return; }
    const reader = new FileReader();
    reader.onload = () => setForm((f) => ({ ...f, profile_photo: reader.result }));
    reader.readAsDataURL(file);
  };

  const cancelEdit = () => { setForm(toForm(data)); setEditing(false); };

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const details = {};
      if (isClient) details.address = form.address;
      if (isAdvocate) {
        Object.assign(details, {
          bio: form.bio,
          city: form.city,
          state: form.state,
          specializations: form.specializations,
          languages: form.languages,
          is_available: form.is_available,
        });
        if (form.experience_years !== '') details.experience_years = Number(form.experience_years);
      }
      if (isJudge) Object.assign(details, { bio: form.bio, education: form.education, languages: form.languages });
      // Only send the photo when it changed (it can be a few hundred KB)
      if ((isAdvocate || isJudge) && form.profile_photo !== (d.profile_photo || '')) details.profile_photo = form.profile_photo;
      const updated = await api.updateProfile({ full_name: form.full_name, phone: form.phone, details });
      setData(updated);
      setForm(toForm(updated));
      if (updateUser) updateUser({ full_name: updated.user.full_name });
      setEditing(false);
      showToast('ok', 'Profile saved');
    } catch (err) {
      showToast('err', err.message);
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async (e) => {
    e.preventDefault();
    if (pw.new_password !== pw.confirm) { showToast('err', 'New passwords do not match'); return; }
    setPwSaving(true);
    try {
      const { token } = await api.changePassword({ current_password: pw.current_password, new_password: pw.new_password });
      localStorage.setItem('clearcase_token', token); // the old one stopped working
      setPw({ current_password: '', new_password: '', confirm: '' });
      showToast('ok', 'Password updated');
    } catch (err) {
      showToast('err', err.message);
    } finally {
      setPwSaving(false);
    }
  };

  if (error) {
    return (
      <div className="page-with-nav ui-page">
        <div className="notice" style={{ background: 'var(--danger-bg)', color: '#8B2B25' }}>Could not load your profile: {error}</div>
      </div>
    );
  }

  const stats = statsFor(role, data && data.stats);
  const photo = editing ? form && form.profile_photo : d.profile_photo;
  const name = (data && data.user.full_name) || (user && user.full_name);

  return (
    <div className="page-with-nav ui-page">
      {toast && <div className={`ui-toast ui-toast-${toast.kind}`} role="status">{toast.text}</div>}

      <div className="ui-hero rise">
        <div className="ui-hero-row">
          <Avatar name={name} photo={photo} size={84} />
          <div style={{ flex: 1, minWidth: 200 }}>
            <div className="eyebrow">{ROLE_LABELS[role] || role}{isAdvocate && d.is_verified ? ' · Verified' : ''}</div>
            <h1>{name}</h1>
            <p>{(data && data.user.email) || (user && user.email)}{data && data.user.phone ? ` · ${data.user.phone}` : ''}</p>
            {data && <p className="ui-hero-meta">Member since {fmtDate(data.user.created_at)} · Last sign-in {fmtDateTime(data.user.last_login)}</p>}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(homeFor(role))}>My dashboard</button>
            {!editing && data && <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(true)}>Edit profile</button>}
          </div>
        </div>
      </div>

      {!data ? <Section><Skeleton lines={5} /></Section> : (
        <>
          {stats.length > 0 && (
            <div className="ui-stat-grid">
              {stats.map((s, i) => <StatTile key={s.label} {...s} delay={i * 60} />)}
            </div>
          )}

          <form onSubmit={save}>
            <Section title="Personal details" subtitle={editing ? 'Update your name, phone and contact details' : 'How the firm and your clients reach you'} delay={80}>
              <div className="ui-field-grid">
                <Field id="pf-name" label="Full name" editing={editing} view={<div className="ui-readonly">{data.user.full_name}</div>}>
                  <input id="pf-name" value={form.full_name} onChange={set('full_name')} required maxLength={120} />
                </Field>
                <Field id="pf-phone" label="Phone" editing={editing} view={<div className="ui-readonly">{data.user.phone || 'Not set'}</div>}>
                  <input id="pf-phone" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value.replace(/\D/g, '').slice(0, 10) }))} inputMode="numeric" pattern="[0-9]{10}" title="10 digit phone number" required />
                </Field>
                <Field label="Email" hint="ask the firm to change it" view={<div className="ui-readonly">{data.user.email}</div>} />
                <Field label="Role" view={<div className="ui-readonly">{ROLE_LABELS[role] || role}</div>} />
                {isClient && (
                  <Field id="pf-address" label="Address" wide editing={editing} view={<div className="ui-readonly">{d.address || 'Not set'}</div>}>
                    <textarea id="pf-address" rows={2} value={form.address} onChange={set('address')} />
                  </Field>
                )}
                {isClient && d.client_type && <Field label="Client type" view={<div className="ui-readonly" style={{ textTransform: 'capitalize' }}>{d.client_type}</div>} />}
                {isClient && <Field label="KYC" view={<div className="ui-readonly">{d.kyc_verified ? 'Verified' : 'Pending'}</div>} />}
              </div>
            </Section>

            {isAdvocate && (
              <Section title="Practice profile" subtitle="Shown on your advocate profile" delay={140}>
                <div className="ui-field-grid">
                  <Field label="Bar number" view={<div className="ui-readonly">{d.bar_number || '—'}</div>} />
                  <Field id="pf-exp" label="Experience (years)" editing={editing} view={<div className="ui-readonly">{d.experience_years ?? '—'}</div>}>
                    <input id="pf-exp" type="number" min="0" max="70" value={form.experience_years} onChange={set('experience_years')} />
                  </Field>
                  <Field id="pf-city" label="City" editing={editing} view={<div className="ui-readonly">{d.city || '—'}</div>}>
                    <input id="pf-city" value={form.city} onChange={set('city')} />
                  </Field>
                  <Field id="pf-state" label="State" editing={editing} view={<div className="ui-readonly">{d.state || '—'}</div>}>
                    <input id="pf-state" value={form.state} onChange={set('state')} />
                  </Field>
                  <Field id="pf-specs" label="Specialisations" hint={editing ? 'comma separated' : undefined} wide editing={editing} view={<Chips items={d.specializations} />}>
                    <input id="pf-specs" value={form.specializations} onChange={set('specializations')} required />
                  </Field>
                  <Field id="pf-langs" label="Languages" hint={editing ? 'comma separated' : undefined} wide editing={editing} view={<Chips items={d.languages} />}>
                    <input id="pf-langs" value={form.languages} onChange={set('languages')} />
                  </Field>
                  <Field id="pf-bio" label="Bio" wide editing={editing} view={<div className="ui-readonly" style={{ whiteSpace: 'pre-wrap' }}>{d.bio || '—'}</div>}>
                    <textarea id="pf-bio" rows={4} value={form.bio} onChange={set('bio')} />
                  </Field>
                  <Field id="pf-avail" label="Taking new consultations" editing={editing} view={<div className="ui-readonly">{d.is_available ? 'Yes' : 'No'}</div>}>
                    <label style={{ display: 'flex', gap: 8, alignItems: 'center', fontWeight: 500 }}>
                      <input id="pf-avail" type="checkbox" checked={form.is_available} onChange={set('is_available')} style={{ width: 'auto' }} /> Available
                    </label>
                  </Field>
                  {editing && <PhotoField onPhoto={onPhoto} onClear={() => setForm((f) => ({ ...f, profile_photo: '' }))} hasPhoto={Boolean(form.profile_photo)} />}
                </div>
                {d.advocate_id && !editing && (
                  <button type="button" className="btn btn-line btn-sm" onClick={() => navigate(`/advocates/${d.advocate_id}`)}>View my advocate page →</button>
                )}
              </Section>
            )}

            {isJudge && (
              <Section title="Bench profile" subtitle="Shown to clients booking a Bench session" delay={140}>
                <div className="ui-field-grid">
                  <Field label="Tier" view={<div className="ui-readonly">{TIER_LABELS[d.tier] || d.tier || '—'}</div>} />
                  <Field label="Location" view={<div className="ui-readonly">{[d.city, d.state].filter(Boolean).join(', ') || '—'}</div>} />
                  <Field label="Areas" wide view={<Chips items={d.areas} />} />
                  <Field id="pf-jlangs" label="Languages" hint={editing ? 'comma separated' : undefined} wide editing={editing} view={<Chips items={d.languages} />}>
                    <input id="pf-jlangs" value={form.languages} onChange={set('languages')} />
                  </Field>
                  <Field id="pf-edu" label="Education" wide editing={editing} view={<div className="ui-readonly">{d.education || '—'}</div>}>
                    <input id="pf-edu" value={form.education} onChange={set('education')} />
                  </Field>
                  <Field id="pf-jbio" label="Bio" wide editing={editing} view={<div className="ui-readonly" style={{ whiteSpace: 'pre-wrap' }}>{d.bio || '—'}</div>}>
                    <textarea id="pf-jbio" rows={4} value={form.bio} onChange={set('bio')} />
                  </Field>
                  {editing && <PhotoField onPhoto={onPhoto} onClear={() => setForm((f) => ({ ...f, profile_photo: '' }))} hasPhoto={Boolean(form.profile_photo)} />}
                </div>
              </Section>
            )}

            {editing && (
              <div className="ui-sticky-actions">
                <button type="button" className="btn btn-line" onClick={cancelEdit} disabled={saving}>Cancel</button>
                <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save changes'}</button>
              </div>
            )}
          </form>

          {role === 'managing_partner' && <PaymentSettings onToast={showToast} />}

          <Section title="Security" subtitle="Changing your password signs you out on your other devices" delay={200}>
            <form onSubmit={changePassword} className="ui-field-grid">
              <div className="form-group">
                <label htmlFor="pw-cur">Current password</label>
                <input id="pw-cur" type="password" autoComplete="current-password" value={pw.current_password} onChange={(e) => setPw({ ...pw, current_password: e.target.value })} required />
              </div>
              <div className="form-group">
                <label htmlFor="pw-new">New password <span className="ui-muted">(8+ characters)</span></label>
                <input id="pw-new" type="password" autoComplete="new-password" minLength={8} value={pw.new_password} onChange={(e) => setPw({ ...pw, new_password: e.target.value })} required />
              </div>
              <div className="form-group">
                <label htmlFor="pw-conf">Confirm new password</label>
                <input id="pw-conf" type="password" autoComplete="new-password" minLength={8} value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required />
              </div>
              <div className="form-group" style={{ display: 'flex', alignItems: 'flex-end' }}>
                <button type="submit" className="btn btn-ink btn-full" disabled={pwSaving}>{pwSaving ? 'Updating…' : 'Update password'}</button>
              </div>
            </form>
            <button type="button" className="btn btn-line btn-sm" onClick={() => navigate('/forgot-password', { state: { email: data.user.email } })}>Don't remember it? Get a code by email</button>
          </Section>

          <button type="button" className="btn btn-danger btn-full" onClick={logout} style={{ marginBottom: 24 }}>Sign out</button>
        </>
      )}
    </div>
  );
}
