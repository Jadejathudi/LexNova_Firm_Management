import React, { useEffect, useRef, useState } from 'react';
import { withIcon } from './Icon';

const reduceMotion = typeof window !== 'undefined' && window.matchMedia
  ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
  : false;

// Animates a number from 0 to `value` once it is known
export function useCountUp(value, duration = 700) {
  const [shown, setShown] = useState(reduceMotion ? value : 0);
  const frame = useRef();
  useEffect(() => {
    const target = Number(value) || 0;
    if (reduceMotion) { setShown(target); return undefined; }
    const start = performance.now();
    const tick = (now) => {
      const t = Math.min((now - start) / duration, 1);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(target * eased);
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [value, duration]);
  return shown;
}

export function StatTile({ label, value, format, icon, tone = 'blue', hint, delay = 0, onClick }) {
  const n = useCountUp(value);
  const text = format ? format(n) : Math.round(n).toLocaleString('en-IN');
  return (
    <div
      className={`ui-stat ui-stat-${tone} rise${onClick ? ' ui-clickable' : ''}`}
      style={{ animationDelay: `${delay}ms` }}
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      onKeyDown={onClick ? (e) => { if (e.key === 'Enter') onClick(); } : undefined}
    >
      {icon && <div className="ui-stat-icon">{withIcon(icon)}</div>}
      <div className="ui-stat-value">{value === null || value === undefined ? '—' : text}</div>
      <div className="ui-stat-label">{label}</div>
      {hint && <div className="ui-stat-hint">{hint}</div>}
    </div>
  );
}

export function initialsOf(name = '') {
  return name.replace(/^(Sri\.|Shri\.|Smt\.|Dr\.)\s*/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(p => p[0]).join('').toUpperCase() || '?';
}

export function Avatar({ name, photo, size = 72 }) {
  return photo
    ? <img src={photo} alt={name} className="ui-avatar" style={{ width: size, height: size }} />
    : <div className="ui-avatar ui-avatar-initials" style={{ width: size, height: size, fontSize: size * 0.36 }}>{initialsOf(name)}</div>;
}

export function Skeleton({ lines = 3, height = 14 }) {
  return (
    <div className="ui-skeleton-wrap" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="ui-skeleton" style={{ height, width: `${90 - i * 12}%` }} />
      ))}
    </div>
  );
}

export function Section({ title, subtitle, action, children, delay = 0 }) {
  return (
    <section className="card ui-section rise" style={{ animationDelay: `${delay}ms` }}>
      {(title || action) && (
        <div className="ui-section-head">
          <div>
            {title && <div className="card-header" style={{ marginBottom: subtitle ? 2 : 0 }}>{title}</div>}
            {subtitle && <div className="ui-muted">{subtitle}</div>}
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function QuickAction({ icon, label, sub, onClick, delay = 0 }) {
  return (
    <button type="button" className="ui-quick rise" style={{ animationDelay: `${delay}ms` }} onClick={onClick}>
      <span className="ui-quick-icon">{withIcon(icon)}</span>
      <span className="ui-quick-text"><strong>{label}</strong>{sub && <small>{sub}</small>}</span>
      <span className="ui-quick-arrow">→</span>
    </button>
  );
}

export function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export const ROLE_LABELS = {
  managing_partner: 'Managing Partner',
  advisor: 'Advisor',
  senior_advocate: 'Senior Advocate',
  junior_advocate: 'Junior Advocate',
  billing: 'Billing',
  reception: 'Front Desk',
  judge: 'Bench Judge',
  client: 'Client',
};
