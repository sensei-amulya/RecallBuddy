/**
 * PeopleManager Component
 * Displays a list of all registered people and allows
 * editing names, relationships, and deleting entries.
 */
import { useState, useEffect, useCallback } from 'react';
import { getPeople, updatePerson, deletePerson } from '../services/api';

export default function PeopleManager({ onClose }) {
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editRelationship, setEditRelationship] = useState('');

  const fetchPeople = useCallback(async () => {
    try {
      const data = await getPeople();
      setPeople(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch people:', err);
      setPeople([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPeople();
  }, [fetchPeople]);

  const handleEdit = (person) => {
    setEditingId(person._id);
    setEditName(person.name);
    setEditRelationship(person.relationship || '');
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editName.trim()) return;

    try {
      await updatePerson(editingId, {
        name: editName.trim(),
        relationship: editRelationship,
      });
      setEditingId(null);
      fetchPeople();
    } catch (err) {
      console.error('Update failed:', err);
    }
  };

  const handleDelete = async (id) => {
    try {
      await deletePerson(id);
      fetchPeople();
    } catch (err) {
      console.error('Delete failed:', err);
    }
  };

  const getInitials = (name) => {
    return name
      .split(' ')
      .map((w) => w[0])
      .join('')
      .toUpperCase()
      .slice(0, 2);
  };

  const formatDate = (dateStr) => {
    if (!dateStr) return 'Never';
    const d = new Date(dateStr);
    const now = new Date();
    const diffMs = now - d;
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return d.toLocaleDateString();
  };

  const relationships = ['Family', 'Friend', 'Doctor', 'Caregiver', 'Neighbor', 'Colleague', 'Other', 'Unknown'];

  return (
    <div className="side-panel" id="people-panel">
      <div className="side-panel__header">
        <h2 className="side-panel__title">
          Known People ({people.length})
        </h2>
        <button className="side-panel__close" onClick={onClose} aria-label="Close panel">
          ✕
        </button>
      </div>

      <div className="side-panel__content">
        {loading ? (
          <div className="empty-state">
            <div className="loading-spinner" />
            <p className="empty-state__text">Loading people...</p>
          </div>
        ) : people.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state__icon">👥</span>
            <p className="empty-state__text">No people registered yet</p>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Use the "Register" panel to add new faces.
            </p>
          </div>
        ) : (
          <div className="people-list">
            {people.map((person) => (
              <div key={person._id} className="person-card">
                <div className="person-card__avatar">
                  {getInitials(person.name)}
                </div>

                <div className="person-card__info">
                  {editingId === person._id ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <input
                        className="form-input"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        style={{ padding: '6px 10px', fontSize: '0.82rem' }}
                        autoFocus
                      />
                      <select
                        className="form-select"
                        value={editRelationship}
                        onChange={(e) => setEditRelationship(e.target.value)}
                        style={{ padding: '6px 10px', fontSize: '0.78rem' }}
                      >
                        {relationships.map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                      <div style={{ display: 'flex', gap: '4px' }}>
                        <button
                          className="btn-primary"
                          onClick={handleSaveEdit}
                          style={{ padding: '4px 10px', fontSize: '0.72rem', flex: 1 }}
                        >
                          Save
                        </button>
                        <button
                          className="btn-secondary"
                          onClick={() => setEditingId(null)}
                          style={{ padding: '4px 10px', fontSize: '0.72rem' }}
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="person-card__name">{person.name}</div>
                      <div className="person-card__detail">
                        {person.relationship || 'Unknown'} · Last seen: {formatDate(person.lastSeen)} · Met {person.meetingCount || 1}x
                      </div>
                      {person.summary && (
                        <div className="person-card__detail" style={{ marginTop: '4px', color: 'var(--text-secondary)' }}>
                          {person.summary}
                        </div>
                      )}
                    </>
                  )}
                </div>

                {editingId !== person._id && (
                  <div className="person-card__actions">
                    <button
                      className="person-card__action-btn"
                      onClick={() => handleEdit(person)}
                      title="Edit"
                    >
                      ✏️
                    </button>
                    <button
                      className="person-card__action-btn person-card__action-btn--danger"
                      onClick={() => handleDelete(person._id)}
                      title="Delete"
                    >
                      🗑️
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
