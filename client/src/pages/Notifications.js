import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../utils/api';
import { formatMessageTime } from '../utils/useChat';
import { useUnread } from '../context/UnreadContext';
import { withIcon } from '../components/Icon';

const ICONS = { message: '💬', consultation: '📅', bench: '🏛', hearing: '⚖️', case: '📁', invoice: '💰', alert: '⚠️', account: '👤' };

export default function Notifications() {
  const navigate = useNavigate();
  const { count, refresh } = useUnread();
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');

  // Loads on opening, and again when the shared count changes (something new arrived)
  useEffect(() => {
    let live = true;
    api.getNotifications()
      .then(rows => { if (live) { setItems(rows); setError(''); } })
      .catch(err => { if (live) setError(err.message || 'Could not load notifications'); });
    return () => { live = false; };
  }, [count]);

  const markRead = async (n) => {
    if (n.is_read) return;
    try {
      await api.markNotifRead(n.notification_id);
      setItems(prev => prev.map(i => i.notification_id === n.notification_id ? { ...i, is_read: 1 } : i));
      setError('');
      refresh();
    } catch (err) { setError(err.message || 'Could not mark as read'); }
  };

  const open = async (n) => {
    await markRead(n);
    if (n.link) navigate(n.link);
  };

  const markAll = async () => {
    try {
      await api.markAllNotifsRead();
      setItems(prev => prev.map(i => ({ ...i, is_read: 1 })));
      setError('');
      refresh();
    } catch (err) { setError(err.message || 'Could not mark all as read'); }
  };

  return (
    <div className="page-with-nav notif-page">
      <div className="notif-head">
        <h1>Notifications</h1>
        {count > 0 && <button className="btn btn-outline btn-sm" onClick={markAll}>Mark all as read</button>}
      </div>
      {error && <div className="chat-error" role="alert">{error}</div>}
      {!items && !error && <div className="loading">Loading notifications...</div>}
      {items?.length === 0 && <div className="notif-empty">You have no notifications yet.</div>}
      {items?.map(n => (
        <div key={n.notification_id} className={`notif-item${n.is_read ? '' : ' unread'}`}>
          <button className="notif-open" onClick={() => open(n)}>
            <span className="notif-icon" aria-hidden="true">{withIcon(ICONS[n.type] || '🔔')}</span>
            <span className="notif-text">
              <strong>{n.title}</strong>
              <span>{n.message}</span>
              <small>{formatMessageTime(n.created_at)}{n.link ? ' · Open →' : ''}</small>
            </span>
          </button>
          {!n.is_read && <button className="notif-mark" onClick={() => markRead(n)}>Mark as read</button>}
        </div>
      ))}
    </div>
  );
}
