import React, { useState, useEffect } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { withIcon } from '../../components/Icon';

const NAV_ITEMS = [
  { path: '/crm', label: '📊 Home', roles: ['managing_partner', 'advisor', 'billing', 'reception'] },
  { path: '/crm/matters', label: '📁 Matters', roles: ['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate'] },
  { path: '/crm/cases', label: '⚖ Filed Cases', roles: ['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'billing', 'reception'] },
  { path: '/crm/clients', label: '👥 Clients', roles: ['managing_partner', 'advisor', 'senior_advocate', 'junior_advocate', 'reception'] },
  { path: '/crm/team', label: '👔 Team', roles: ['managing_partner', 'advisor'] },
  { path: '/crm/finance', label: '💰 Finance', roles: ['managing_partner', 'billing'] },
  { path: '/crm/payments', label: '💳 Payments', payments: true },
  { path: '/crm/consultations', label: '📅 Bookings', roles: ['managing_partner', 'reception', 'advisor'] },
  { path: '/crm/bench', label: '⚖ The Bench', roles: ['managing_partner', 'advisor', 'reception'] },
];

export default function CRMLayout() {
  const { user, canCheckPayments } = useAuth();
  const location = useLocation();
  const visibleNav = NAV_ITEMS.filter(n => (n.payments ? canCheckPayments : n.roles.includes(user?.role)));

  const isActive = (itemPath) => {
    if (itemPath === '/crm') return location.pathname === '/crm';
    return location.pathname.startsWith(itemPath);
  };

  return (
    <div className="crm-layout">
      <div className="crm-sidebar">
        {visibleNav.map(item => (
          <Link key={item.path} to={item.path}
            className={isActive(item.path) ? 'active' : ''}>
            {withIcon(item.label)}
          </Link>
        ))}
      </div>
      <div className="crm-content">
        <Outlet />
      </div>
    </div>
  );
}
