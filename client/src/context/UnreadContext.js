import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import { api } from '../utils/api';

const NONE = { count: 0, messages: 0 };
const EVERY_MS = 30000;
const UnreadContext = createContext({ ...NONE, refresh: () => {} });

// One shared unread count for every bell and chat icon. It is refreshed on each page change,
// every 30 seconds while the tab is visible, and when a page calls refresh().
export function UnreadProvider({ children }) {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const userId = user?.user_id;
  const [unread, setUnread] = useState(NONE);
  const latest = useRef(0);

  const refresh = useCallback(() => {
    const request = ++latest.current; // an older, slower answer must not replace a newer one
    if (!userId) return setUnread(NONE);
    // A failed request keeps the last known count
    return api.getUnreadNotifCount()
      .then(d => { if (request === latest.current) setUnread({ count: d.count || 0, messages: d.messages || 0 }); })
      .catch(() => {});
  }, [userId]);

  useEffect(() => { setUnread(NONE); }, [userId]);
  useEffect(() => { refresh(); }, [refresh, pathname]);

  useEffect(() => {
    if (!userId) return undefined;
    const ifVisible = () => { if (!document.hidden) refresh(); };
    const timer = setInterval(ifVisible, EVERY_MS);
    document.addEventListener('visibilitychange', ifVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', ifVisible); };
  }, [userId, refresh]);

  return <UnreadContext.Provider value={{ ...unread, refresh }}>{children}</UnreadContext.Provider>;
}

export const useUnread = () => useContext(UnreadContext);
