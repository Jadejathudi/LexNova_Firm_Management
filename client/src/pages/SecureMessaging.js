import React, { useState, useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useUnread } from '../context/UnreadContext';
import { UnreadBadge } from '../components/NavIcons';
import { useChat, formatMessageTime } from '../utils/useChat';
import { api } from '../utils/api';
import { withIcon } from '../components/Icon';

// Matters and filed cases each have their own chat; both are listed here
function toChats(matters, cases) {
  return [
    ...matters.map(m => ({ kind: 'matter', id: m.matter_id, ref: m.matter_ref, title: m.title, client: m.client_name, advocate: m.advocate_name })),
    ...cases.map(c => ({ kind: 'case', id: c.matter_id, ref: c.matter_number, title: c.title, client: c.client_name, advocate: c.advocates?.map(a => a.full_name).join(', ') })),
  ];
}

export default function SecureMessaging() {
  const { user } = useAuth();
  const { messages: unreadTotal } = useUnread();
  const [params, setParams] = useSearchParams();
  const [chats, setChats] = useState([]);
  const [unread, setUnread] = useState({});
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const listRef = useRef(null);

  useEffect(() => {
    // Judges have matters but no filed cases
    Promise.all([api.getMatters(), user?.role === 'judge' ? [] : api.getCases()])
      .then(([matters, cases]) => setChats(toChats(matters, cases)))
      .catch(err => setLoadError(err.message || 'Could not load your chats'))
      .finally(() => setLoading(false));
  }, [user?.role]);

  useEffect(() => {
    api.getUnreadCount().then(d => setUnread(d.by_ref || {})).catch(() => {});
  }, [unreadTotal]);

  // The address picks the chat (?matter=… or ?case=…); without one, the first in the list
  const kind = params.get('case') ? 'case' : 'matter';
  const asked = params.get('case') || params.get('matter');
  const selected = asked ? chats.find(c => c.kind === kind && c.id === asked) : chats[0];
  const { messages, loading: opening, error, sending, send } = useChat(selected?.kind, selected?.id);

  const lastId = messages[messages.length - 1]?.message_id;
  useEffect(() => {
    if (listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [lastId]);

  const pick = (chat) => {
    setText('');
    setParams({ [chat.kind]: chat.id }, { replace: true });
  };

  const submit = async (e) => {
    e.preventDefault();
    if (await send(text)) setText('');
  };

  if (loading) return <div className="loading">Loading messages...</div>;

  const otherSide = user?.role === 'client' ? selected?.advocate || 'ClearCase team' : selected?.client || 'Client';
  const emptyText = loadError
    || (chats.length === 0 ? 'You have no chats yet. A chat opens with each matter or case.' : !selected ? 'This chat is not available to you.' : opening ? 'Loading messages...' : error ? '' : 'No messages yet. Start the conversation.');

  return (
    <div className="chat-page">
      {chats.length > 0 && (chats.length > 1 || !selected) && (
        <div className="chat-picker">
          {chats.map(c => (
            <button key={c.id} className={`doc-filter ${selected === c ? 'active' : ''}`} title={c.title} onClick={() => pick(c)}>
              {c.ref}{selected !== c && <UnreadBadge count={unread[c.ref]} />}
            </button>
          ))}
        </div>
      )}

      {selected && (
        <div className="chat-header">
          <div style={{ minWidth: 0 }}>
            <div className="name">{otherSide}</div>
            <div className="about">{selected.ref}{selected.title ? ` · ${selected.title}` : ''}</div>
          </div>
          <div className="encrypted">{withIcon(user?.role === 'client' ? '🔒 Private to you and your legal team' : '🔒 Private to the client and legal team')}</div>
        </div>
      )}

      <div className="chat-messages" ref={listRef}>
        {messages.length === 0 && emptyText && <div style={{ textAlign: 'center', color: '#64748B', padding: 40 }}>{emptyText}</div>}
        {messages.map(m => (
          <div key={m.message_id} className={`chat-msg ${m.sender_id === user?.user_id ? 'sent' : 'received'}`}>
            {m.sender_id !== user?.user_id && <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 4 }}>{m.sender_name}</div>}
            {m.content}
            <div className="msg-time">
              {formatMessageTime(m.created_at || m.sent_at)}
              {m.sender_id === user?.user_id && <span title={m.is_read ? 'Read' : 'Sent'}>{m.is_read ? ' ✓✓' : ' ✓'}</span>}
            </div>
          </div>
        ))}
      </div>

      {error && <div className="chat-error" role="alert">{error}</div>}
      {selected && (
        <form className="chat-input-area" onSubmit={submit}>
          <input placeholder="Type a message..." aria-label="Message" value={text} maxLength={5000} onChange={e => setText(e.target.value)} />
          <button type="submit" aria-label="Send" disabled={sending || !text.trim()}>➤</button>
        </form>
      )}
    </div>
  );
}
