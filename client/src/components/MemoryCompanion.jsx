import { useEffect, useState, useCallback } from 'react';
import { Volume2, UserPlus, Users, Sparkles } from 'lucide-react';
import { getStats } from '../services/api';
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

export default function MemoryCompanion({
  lastIdentifiedPerson,
  lastContextReminder,
  onOpenRegister,
  onOpenPeople,
  refreshTrigger = 0,
}) {
  const { speak } = useSpeechSynthesis();
  const [stats, setStats] = useState({
    totalPeople: 0,
    totalConversations: 0,
    totalCalls: 0,
    recentPeople: [],
  });

  const loadStats = useCallback(async () => {
    try {
      const data = await getStats();
      if (data && typeof data.totalPeople === 'number') {
        setStats(data);
      }
    } catch {
      // Keep previous stats on transient failure
    }
  }, []);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      loadStats();
    });
    return () => cancelAnimationFrame(frame);
  }, [loadStats, refreshTrigger]);

  return (
    <aside className="side-panel" aria-label="Memory Companion">
      <div className="side-panel__header">
        <h2 className="side-panel__title icon-inline">
          <Sparkles size={16} />
          <span>Memory Companion</span>
        </h2>
        <button className="btn btn--secondary" onClick={onOpenRegister} style={{ padding: '6px 10px', fontSize: '0.76rem' }}>
          <UserPlus size={14} />
          <span>Add</span>
        </button>
      </div>

      <div className="side-panel__content">
        {/* Live Recognition Card */}
        <div className={`companion-spotlight ${lastIdentifiedPerson ? 'companion-spotlight--active' : ''}`}>
          <div className="companion-spotlight__label">
            {lastIdentifiedPerson ? 'Currently Recognized' : 'Live Recognition'}
          </div>

          {lastIdentifiedPerson ? (
            <>
              <div className="companion-spotlight__header">
                <div className="person-card__avatar">{getInitials(lastIdentifiedPerson.name)}</div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="companion-spotlight__name">{lastIdentifiedPerson.name}</div>
                  <div className="companion-spotlight__rel">
                    {lastIdentifiedPerson.relationship || 'Known Contact'} · Met {lastIdentifiedPerson.meetingCount || 1}x
                  </div>
                </div>
                <button
                  className="person-card__action-btn"
                  onClick={() =>
                    speak(
                      lastContextReminder ||
                        `${lastIdentifiedPerson.name}, ${lastIdentifiedPerson.relationship || 'someone you know'}.`
                    )
                  }
                  title="Read reminder aloud"
                  aria-label="Read reminder aloud"
                >
                  <Volume2 size={15} />
                </button>
              </div>

              {lastContextReminder && (
                <p className="companion-spotlight__reminder">{lastContextReminder}</p>
              )}
            </>
          ) : (
            <p className="form-hint">
              Point the camera toward someone to see their name, relationship, and recent memory context here.
            </p>
          )}
        </div>

        {/* KPI Overview */}
        <div className="stats-grid">
          <div className="stat-card">
            <div className="stat-card__value">{stats.totalPeople}</div>
            <div className="stat-card__label">People</div>
          </div>
          <div className="stat-card">
            <div className="stat-card__value">{stats.totalConversations}</div>
            <div className="stat-card__label">Memories</div>
          </div>
          <div className="stat-card">
            <div className="stat-card__value">{stats.totalCalls}</div>
            <div className="stat-card__label">Calls</div>
          </div>
        </div>

        {/* Recent People Quick-List */}
        <div className="section-heading">
          <span>Recent People</span>
          <button className="section-link" onClick={onOpenPeople}>
            View all
          </button>
        </div>

        {stats.recentPeople.length === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            <span className="empty-state__icon" aria-hidden="true">
              <Users size={18} />
            </span>
            <p className="empty-state__text">No people registered yet</p>
            <p className="form-hint">Register family, friends, or caregivers to start.</p>
          </div>
        ) : (
          <div className="people-list">
            {stats.recentPeople.map((person) => (
              <div
                key={person._id || person.id}
                className="person-card"
                onClick={onOpenPeople}
                style={{ cursor: 'pointer' }}
              >
                <div className="person-card__avatar">{getInitials(person.name)}</div>
                <div className="person-card__info">
                  <div className="person-card__name">{person.name}</div>
                  <div className="person-card__detail">
                    {person.relationship || 'Unknown'} · Met {person.meetingCount || 1}x
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
