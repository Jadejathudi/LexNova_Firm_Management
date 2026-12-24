import { useState, useEffect, useRef, useCallback } from 'react';
import { api } from './api';
import { useUnread } from '../context/UnreadContext';

const EVERY_MS = 8000;

// One conversation. kind is 'matter' or 'case'. While active it checks for new messages every
// 8 seconds (only when the tab is visible); opening it clears its unread count.
export function useChat(kind, id, active = true) {
  const { refresh } = useUnread();
  const [messages, setMessages] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const current = useRef('');   // the open chat, so a late answer for another one is ignored
  const latest = useRef(0);
  const newest = useRef('');
  const key = active && id ? `${kind}:${id}` : '';

  const load = useCallback(async () => {
    const request = ++latest.current;
    try {
      const rows = await (kind === 'case' ? api.getMatterMessages(id) : api.getMatterChat(id));
      if (current.current !== key || request !== latest.current) return;
      setMessages(rows);
      setError('');
      const last = rows[rows.length - 1]?.message_id || '';
      if (last !== newest.current) { newest.current = last; refresh(); }
    } catch (err) {
      if (current.current === key && request === latest.current) setError(err.message || 'Could not load messages');
    } finally {
      if (current.current === key) setLoading(false);
    }
  }, [kind, id, key, refresh]);

  useEffect(() => {
    current.current = key;
    newest.current = null;
    setMessages([]);
    setError('');
    setLoading(!!key);
    if (!key) return undefined;
    load();
    const ifVisible = () => { if (!document.hidden) load(); };
    const timer = setInterval(ifVisible, EVERY_MS);
    document.addEventListener('visibilitychange', ifVisible);
    return () => { current.current = ''; clearInterval(timer); document.removeEventListener('visibilitychange', ifVisible); };
  }, [key, load]);

  // Returns true once the message is saved, so the page knows it can clear the box
  const send = async (text) => {
    if (!text.trim() || !key || sending) return false;
    setSending(true);
    try {
      await (kind === 'case' ? api.sendMessage({ matter_id: id, content: text }) : api.sendMatterMessage(id, { content: text }));
    } catch (err) {
      if (current.current === key) setError(`Message not sent. ${err.message || 'Please try again.'}`);
      return false;
    } finally {
      setSending(false);
    }
    if (current.current === key) await load();
    return true;
  };

  return { messages, loading, error, sending, send };
}

// "10:32 am" today, "13 Dec, 10:32 am" on other days, with the year when it is not this one
export function formatMessageTime(value) {
  const date = new Date(value), now = new Date();
  const time = { hour: '2-digit', minute: '2-digit' };
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString('en-IN', time);
  return date.toLocaleString('en-IN', { day: 'numeric', month: 'short', ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }), ...time });
}
