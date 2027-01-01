import React, { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { homeFor, CRM_PAGE_ROLES, CHAT_ROLES } from '../utils/roleHome';
import { useAuth } from '../context/AuthContext';
import { useUnread } from '../context/UnreadContext';
import NavIcons, { UnreadBadge } from './NavIcons';
import PayIcon from './PayIcon';
import Logo from './Logo';
import Icon, { withIcon } from './Icon';

export default function Navbar() {
  const { user, logout, isInternal, canCheckPayments } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { count, messages } = useUnread();
  const [menuOpen, setMenuOpen] = useState(false);

  // Close mobile menu on route change
  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  if (!user) return null;

  const isLinkActive = (path, exact = false) =>
    exact ? location.pathname === path : location.pathname.startsWith(path);

  const clientLinks = [
    { to: '/', label: 'Home', exact: true },
    { to: '/advocates', label: 'Find Advocate' },
    { to: '/bench', label: '⚖ The Bench' },
    { to: '/matters', label: 'My Matters' },
    { to: '/dashboard', label: 'Dashboard', exact: true },
  ];

  const paymentLinks = canCheckPayments ? [{ to: '/crm/payments', label: 'Payments' }] : [];

  const advocateLinks = [
    { to: '/advocate-dashboard', label: 'Dashboard', exact: true },
    { to: '/crm/matters', label: 'Matters' },
    { to: '/crm/cases', label: 'Filed Cases' },
    ...paymentLinks,
  ];

  const staffLinks = [
    { to: '/crm', label: 'Dashboard', exact: true },
    { to: '/crm/matters', label: 'Matters' },
    { to: '/crm/cases', label: 'Filed Cases' },
    { to: '/crm/clients', label: 'Clients' },
    { to: '/crm/consultations', label: 'Bookings' },
    { to: '/crm/team', label: 'Team' },
    { to: '/crm/finance', label: 'Finance' },
  ].filter(l => (CRM_PAGE_ROLES[l.to] || []).includes(user.role)).concat(paymentLinks);

  const judgeLinks = [
    { to: '/judge/dashboard', label: 'My Sessions', exact: true },
    { to: '/profile', label: 'Profile', exact: true },
  ];

  const links = user.role === 'judge'
    ? judgeLinks
    : isInternal
      ? (user.role.includes('advocate') ? advocateLinks : staffLinks)
      : clientLinks;

  const brandTo = isInternal || user.role === 'judge' ? homeFor(user.role) : '/';

  return (
    <>
      <nav className="navbar">
        {/* Brand */}
        <Link to={brandTo} className="navbar-brand" style={{ textDecoration: 'none' }}>
          <Logo size={26} />
          ClearCase
        </Link>

        {/* Desktop links */}
        <div className="navbar-links">
          {links.map(({ to, label, exact }) => (
            <Link key={to} to={to} className={isLinkActive(to, exact) ? 'active' : ''}>
              {withIcon(label)}
            </Link>
          ))}
        </div>

        {/* Right side */}
        <div className="navbar-user">
          <PayIcon />
          <NavIcons />
          <Link to="/profile" className="user-info" title="My profile" style={{ color: 'inherit', textDecoration: 'none' }}>{user.full_name}</Link>
          <button className="logout-btn" onClick={logout}>Logout</button>

          {/* Hamburger (mobile only) */}
          <button
            className="navbar-hamburger"
            onClick={() => setMenuOpen(o => !o)}
            aria-label="Toggle menu"
          >
            {menuOpen ? '✕' : '☰'}
          </button>
        </div>
      </nav>

      {/* Mobile drawer */}
      <div className={`navbar-mobile-drawer${menuOpen ? ' open' : ''}`}>
        {links.map(({ to, label, exact }) => (
          <Link key={to} to={to} className={isLinkActive(to, exact) ? 'active' : ''}>
            {withIcon(label)}
          </Link>
        ))}
        {CHAT_ROLES.includes(user.role) && <Link to="/chat" className={isLinkActive('/chat') ? 'active' : ''}><Icon e="💬" /> Chat<UnreadBadge count={messages} /></Link>}
        <Link to="/notifications" className={isLinkActive('/notifications') ? 'active' : ''}><Icon e="🔔" /> Notifications<UnreadBadge count={count} /></Link>
        <Link to="/profile" style={{ color: 'rgba(255,255,255,.6)' }}><Icon e="👤" /> Profile</Link>
        <a
          href="#logout"
          onClick={e => { e.preventDefault(); logout(); }}
          style={{ color: '#FCA5A5', borderBottom: 'none' }}
        >
          Sign Out
        </a>
      </div>

      {/* Compliance banner */}
      <div className="navbar-compliance">
        <p>
          <Icon e="⚖" /> ClearCase is a legal technology platform, not a law firm. Advocates are independently enrolled with Bar Councils.{' '}
          <button onClick={() => navigate('/compliance')}>View full compliance notice</button>
        </p>
      </div>
    </>
  );
}
