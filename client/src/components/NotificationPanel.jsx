/**
 * NotificationPanel Component
 * Compact single-line pills in the top-right corner.
 * Only shows the most recent event — not a full list.
 */

export default function NotificationPanel({ notifications }) {
  if (!notifications.length) return null;

  // Only show the 2 most recent
  const recent = notifications.slice(0, 2);

  return (
    <div className="notification-panel" id="notification-panel">
      {recent.map((notif) => (
        <div key={notif.id} className="notification-pill">
          <span className="notification-pill__dot" />
          <span className="notification-pill__name">{notif.title}</span>
          {notif.body && (
            <span className="notification-pill__body"> — {notif.body}</span>
          )}
        </div>
      ))}
    </div>
  );
}
