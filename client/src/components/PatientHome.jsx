import { useEffect, useState, useCallback } from 'react';
import { Phone, Eye, Volume2, Video, Users } from 'lucide-react';
import { getPeople } from '../services/api';
import useSpeechSynthesis from '../hooks/useSpeechSynthesis';

function getInitials(name) {
  return (name || '?')
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

export default function PatientHome({
  presence,
  lastIdentifiedPerson,
  lastContextReminder,
  onOpenLiveAr,
  onStartCallRoom,
  onOpenVideoCall,
  refreshTrigger = 0,
}) {
  const [people, setPeople] = useState([]);
  const { speak } = useSpeechSynthesis();

  const loadPeople = useCallback(async () => {
    try {
      const data = await getPeople();
      setPeople(Array.isArray(data) ? data : []);
    } catch {
      setPeople([]);
    }
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      loadPeople();
    });
    return () => cancelAnimationFrame(frame);
  }, [loadPeople, refreshTrigger]);

  const onlineUsers = presence?.onlineUsers || [];

  return (
    <div className="patient-home" id="patient-home">
      {/* Primary Giant Actions */}
      <div className="patient-hero-actions">
        <button
          className="patient-big-btn patient-big-btn--primary"
          onClick={onOpenLiveAr}
          id="patient-btn-live-ar"
        >
          <Eye size={32} />
          <div>
            <div className="patient-big-btn__title">Who Is This?</div>
            <div className="patient-big-btn__sub">Open Live AR Camera &amp; Memory Helper</div>
          </div>
        </button>

        <button
          className="patient-big-btn patient-big-btn--secondary"
          onClick={onOpenVideoCall}
          id="patient-btn-video-call"
        >
          <Video size={32} />
          <div>
            <div className="patient-big-btn__title">Video Call Center</div>
            <div className="patient-big-btn__sub">
              {onlineUsers.length > 0
                ? `${onlineUsers.length} loved one${onlineUsers.length > 1 ? 's' : ''} online now`
                : 'Join or start a family video call'}
            </div>
          </div>
        </button>
      </div>

      {/* Last Recognized Person Spotlight */}
      {lastIdentifiedPerson && (
        <div className="patient-spotlight" role="status" aria-live="polite">
          <div className="patient-spotlight__row">
            <div className="patient-avatar patient-avatar--lg">
              {getInitials(lastIdentifiedPerson.name)}
            </div>
            <div style={{ flex: 1 }}>
              <div className="patient-spotlight__name">{lastIdentifiedPerson.name}</div>
              <div className="patient-spotlight__rel">
                {lastIdentifiedPerson.relationship || 'Loved One'}
              </div>
            </div>
            <button
              className="patient-call-btn"
              onClick={() =>
                speak(
                  lastContextReminder ||
                    `${lastIdentifiedPerson.name}, your ${lastIdentifiedPerson.relationship || 'contact'}.`
                )
              }
            >
              <Volume2 size={22} />
              <span>Read Aloud</span>
            </button>
          </div>
          {lastContextReminder && (
            <p className="patient-spotlight__reminder">{lastContextReminder}</p>
          )}
        </div>
      )}

      {/* Online Loved Ones (Direct Ring) */}
      {onlineUsers.length > 0 && (
        <section className="patient-section">
          <h2 className="patient-section__title">Online Now — Tap to Call</h2>
          <div className="patient-contacts-grid">
            {onlineUsers.map((u) => (
              <div key={u.socketId} className="patient-contact-card">
                <div className="patient-avatar">{getInitials(u.displayName)}</div>
                <div className="patient-contact-card__info">
                  <div className="patient-contact-card__name">{u.displayName}</div>
                  <div className="patient-contact-card__rel">{u.role} · Online</div>
                </div>
                <button
                  className="patient-call-btn"
                  disabled={Boolean(presence?.outgoingInvite)}
                  onClick={() => {
                    presence?.inviteUser?.(u);
                    onOpenVideoCall();
                  }}
                >
                  <Phone size={20} />
                  <span>Call</span>
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Registered Family & Contacts */}
      <section className="patient-section">
        <h2 className="patient-section__title">Your People</h2>
        {people.length === 0 ? (
          <div className="empty-state" style={{ padding: '28px 16px' }}>
            <span className="empty-state__icon" aria-hidden="true">
              <Users size={22} />
            </span>
            <p className="empty-state__text">No people registered yet</p>
            <p className="form-hint">Ask your caregiver to add family members and friends.</p>
          </div>
        ) : (
          <div className="patient-contacts-grid">
            {people.slice(0, 8).map((p) => {
              const roomSlug = `call-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
              return (
                <div key={p.id || p._id} className="patient-contact-card">
                  <div className="patient-avatar">{getInitials(p.name)}</div>
                  <div className="patient-contact-card__info">
                    <div className="patient-contact-card__name">{p.name}</div>
                    <div className="patient-contact-card__rel">
                      {p.relationship || 'Known Contact'}
                    </div>
                  </div>
                  <button
                    className="patient-call-btn"
                    onClick={() => onStartCallRoom(roomSlug)}
                  >
                    <Video size={20} />
                    <span>Call Room</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
