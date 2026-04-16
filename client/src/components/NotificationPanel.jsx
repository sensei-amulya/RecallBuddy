/**
 * NotificationPanel Component
 * Displays a bottom-right notification panel showing recent face detection events.
 */

export default function NotificationPanel({ notifications }) {
  if (!notifications.length) return null;

  return (
    <div className="notification-panel" id="notification-panel">
      {notifications.map((notif) => (
        <div key={notif.id} className="notification-card">
          <div className="notification-card__header">
            <span className="notification-card__name">{notif.title}</span>
            <span className="notification-card__time">
              {notif.time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
          <div className="notification-card__body">
            {notif.body}
          </div>
        </div>
      ))}
    </div>
  );
}
