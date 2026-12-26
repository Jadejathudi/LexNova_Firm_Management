import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { homeFor, CRM_PAGE_ROLES } from '../utils/roleHome';
import { useAuth } from '../context/AuthContext';
import { useUnread } from '../context/UnreadContext';
import { UnreadBadge } from './NavIcons';
import { withIcon } from './Icon';

export default function BottomNav() {
  const location = useLocation();
  const { user, isInternal } = useAuth();
  const { messages } = useUnread();

  if (!user) return null;

  let NAV_ITEMS = [];

  if (user.role === 'judge') {
    NAV_ITEMS = [
      { path: '/judge/dashboard', icon: '🏛', label: 'Sessions' },
      { path: '/bench', icon: '⚖', label: 'The Bench' },
      { path: '/chat', icon: '💬', label: 'Chat' },
      { path: '/profile', icon: '👤', label: 'Profile' },
    ];
  } else if (isInternal && user.role.includes('advocate')) {
    NAV_ITEMS = [
      { path: '/advocate-dashboard', icon: '🏠', label: 'Home' },
      { path: '/crm/matters', icon: '📁', label: 'Matters' },
      { path: '/crm/cases', icon: '⚖', label: 'Cases' },
      { path: '/chat', icon: '💬', label: 'Chat' },
      { path: '/profile', icon: '👤', label: 'Profile' },
    ];
  } else if (isInternal) {
    NAV_ITEMS = [
      { path: homeFor(user.role), icon: '🏠', label: 'Home' },
      { path: '/crm/matters', icon: '📁', label: 'Matters' },
      { path: '/crm/cases', icon: '⚖', label: 'Cases' },
      { path: '/crm/clients', icon: '👥', label: 'Clients' },
      { path: '/crm/finance', icon: '💰', label: 'Finance' },
      { path: '/crm/consultations', icon: '📅', label: 'Bookings' },
      { path: '/profile', icon: '👤', label: 'Profile' },
    ].filter((item, i, all) =>
      item.path === '/profile' ||
      (all.findIndex(o => o.path === item.path) === i && (!CRM_PAGE_ROLES[item.path] || CRM_PAGE_ROLES[item.path].includes(user.role)))
    ).slice(0, 5);
  } else {
    NAV_ITEMS = [
      { path: '/dashboard', icon: '🏠', label: 'Home' },
      { path: '/cases', icon: '📁', label: 'Cases' },
      { path: '/chat', icon: '💬', label: 'Chat' },
      { path: '/documents', icon: '📄', label: 'Docs' },
      { path: '/profile', icon: '👤', label: 'Profile' },
    ];
  }

  return (
    <>
    {/* The bar is fixed; this keeps its height free at the end of every page */}
    <div className="bottom-nav-space" aria-hidden="true" />
    <div className="bottom-nav">
      {NAV_ITEMS.map(item => (
        <Link key={item.path} to={item.path}
          className={(item.path === '/crm' ? location.pathname === '/crm' : location.pathname.startsWith(item.path)) ? 'active' : ''}
          style={{ textDecoration: 'none' }}>
          <span style={{ position: 'relative' }}>{withIcon(item.icon)}{item.path === '/chat' && <UnreadBadge count={messages} />}</span>
          {item.label}
        </Link>
      ))}
    </div>
    </>
  );
}
