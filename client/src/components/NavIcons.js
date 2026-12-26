import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useUnread } from '../context/UnreadContext';
import { CHAT_ROLES } from '../utils/roleHome';
import Icon from './Icon';

export function UnreadBadge({ count }) {
  return count > 0 ? <span className="count">{count > 99 ? '99+' : count}</span> : null;
}

// Chat and notification icons for the top bars. Shows nothing to signed-out visitors.
export default function NavIcons() {
  const { user } = useAuth();
  const { count, messages } = useUnread();
  if (!user) return null;
  return (
    <>
      {CHAT_ROLES.includes(user.role) && (
        <Link to="/chat" className="notif-badge" title="Chat" aria-label={`Chat, ${messages} unread`}>
          <Icon e="💬" /><UnreadBadge count={messages} />
        </Link>
      )}
      <Link to="/notifications" className="notif-badge" title="Notifications" aria-label={`Notifications, ${count} unread`}>
        <Icon e="🔔" /><UnreadBadge count={count} />
      </Link>
    </>
  );
}
