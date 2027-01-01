import React, { createContext, useContext, useState, useEffect } from 'react';
import { api } from '../utils/api';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const token = localStorage.getItem('clearcase_token');
    const savedUser = localStorage.getItem('clearcase_user');
    if (token && savedUser) {
      try {
        setUser(JSON.parse(savedUser));
      } catch { /* ignore parse errors */ }
    }
    setLoading(false);
  }, []);

  const login = async (email, password) => {
    const data = await api.login({ email, password });
    localStorage.setItem('clearcase_token', data.token);
    const userData = { user_id: data.user_id, role: data.role, full_name: data.full_name, email };
    localStorage.setItem('clearcase_user', JSON.stringify(userData));
    setUser(userData);
    return userData;
  };

  // Registering takes two steps: api.register emails a code, and entering it here
  // creates the account and signs the user in.
  const verifyRegistration = async (code_id, code) => {
    const data = await api.verifyRegistration({ code_id, code });
    localStorage.setItem('clearcase_token', data.token);
    const userData = { user_id: data.user_id, role: data.role, full_name: data.full_name, email: data.email };
    localStorage.setItem('clearcase_user', JSON.stringify(userData));
    setUser(userData);
    return userData;
  };

  // Forget the user on this device only
  const clearSession = () => {
    localStorage.removeItem('clearcase_token');
    localStorage.removeItem('clearcase_user');
    setUser(null);
  };

  const logout = () => {
    api.logout().catch(() => {});
    clearSession();
  };

  // Merge changed fields (e.g. a new name from the profile page) into the saved user
  const updateUser = (changes) => {
    setUser((prev) => {
      if (!prev) return prev;
      const next = { ...prev, ...changes };
      localStorage.setItem('clearcase_user', JSON.stringify(next));
      return next;
    });
  };

  const isInternal = user && !['client', 'judge'].includes(user.role);

  // Whether to show the payments page. The managing partner chooses the roles, so the server is asked.
  const [canCheckPayments, setCanCheckPayments] = useState(false);
  const userId = user?.user_id;
  useEffect(() => {
    let live = true;
    setCanCheckPayments(false);
    if (userId && isInternal) api.getPaymentAccess().then(d => { if (live) setCanCheckPayments(d.can_review); }).catch(() => {});
    return () => { live = false; };
  }, [userId, isInternal]);

  const isPartner = user && user.role === 'managing_partner';

  return (
    <AuthContext.Provider value={{ user, login, verifyRegistration, logout, clearSession, updateUser, loading, isInternal, isPartner, canCheckPayments }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
