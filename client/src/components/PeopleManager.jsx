/**
 * PeopleManager Component
 * Displays registered people with search, relationship filtering,
 * expandable conversation history + manual memory notes, editing, and deletion.
 */
import { useState, useEffect, useCallback, useMemo } from 'react';
import { Pencil, Trash2, Check, X, Users } from 'lucide-react';
import { getPeople, getContext, storeConversation, updatePerson, deletePerson } from '../services/api';

export default function PeopleManager({ onClose }) {
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [relationshipFilter, setRelationshipFilter] = useState('All');

  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editRelationship, setEditRelationship] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  const [expandedId, setExpandedId] = useState(null);
  const [expandedConversations, setExpandedConversations] = useState([]);
  const [newNote, setNewNote] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  const fetchPeople = useCallback(async () => {
    try {
      setError('');
      const data = await getPeople();
      setPeople(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to fetch people:', err);
      setError(err.message || 'Failed to load people.');
      setPeople([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchPeople();
  }, [fetchPeople]);

  const filteredPeople = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return people.filter((p) => {
      const matchesName = !q || p.name.toLowerCase().includes(q);
      const matchesRel =
        relationshipFilter === 'All' || (p.relationship || 'Unknown') === relationshipFilter;
      return matchesName && matchesRel;
    });
  }, [people, searchQuery, relationshipFilter]);

  const handleEdit = (person) => {
    setEditingId(person._id || person.id);
    setEditName(person.name);
    setEditRelationship(person.relationship || 'Unknown');
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = async () => {
    if (!editingId || !editName.trim()) return;

    try {
      setError('');
      await updatePerson(editingId, {
        name: editName.trim(),
        relationship: editRelationship,
      });
      setEditingId(null);
      fetchPeople();
    } catch (err) {
      console.error('Update failed:', err);
      setError(err.message || 'Failed to update person.');
    }
  };

  const handleDelete = async (id) => {
    try {
      setError('');
      await deletePerson(id);
      setConfirmDeleteId(null);
      if (expandedId === id) {
        setExpandedId(null);
        setExpandedConversations([]);
      }
      fetchPeople();
    } catch (err) {
      console.error('Delete failed:', err);
      setError(err.message || 'Failed to delete person.');
    }
  };

  const toggleExpand = async (id) => {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedConversations([]);
      setNewNote('');
      return;
    }
    try {
      setError('');
      const data = await getContext(id);
      setExpandedId(id);
      setExpandedConversations(data?.person?.conversations || []);
      setNewNote('');
    } catch (err) {
      console.error('Failed to load context:', err);
      setError(err.message || 'Failed to load conversation history.');
    }
  };

  const handleAddNote = async (personId) => {
    if (!newNote.trim() || savingNote) return;
    setSavingNote(true);
    setError('');
    try {
      await storeConversation(personId, newNote.trim());
      setNewNote('');
      const data = await getContext(personId);
      setExpandedConversations(data?.person?.conversations || []);
      fetchPeople();
    } catch (err) {
      console.error('Failed to add note:', err);
      setError(err.message || 'Failed to save memory note.');
    } finally {
      setSavingNote(false);
    }
  };

  const getInitials = (name) => {
    return (name || '?')
      .split(' ')
      .filter(Boolean)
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
    <div className="side-panel" id="people-panel" role="dialog" aria-label="Known People">
      <div className="side-panel__header">
        <h2 className="side-panel__title">
          Known People ({people.length})
        </h2>
        <button className="side-panel__close" onClick={onClose} aria-label="Close panel">
          <X size={16} />
        </button>
      </div>

      <div className="side-panel__content">
        {people.length > 0 && (
          <div className="people-toolbar">
            <input
              type="search"
              className="form-input"
              placeholder="Search by name..."
              aria-label="Search people by name"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              style={{ flex: 1 }}
            />
            <select
              className="form-select"
              aria-label="Filter by relationship"
              value={relationshipFilter}
              onChange={(e) => setRelationshipFilter(e.target.value)}
              style={{ width: '124px' }}
            >
              <option value="All">All</option>
              {relationships.map((r) => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
          </div>
        )}

        {error && (
          <div className="alert-inline alert-inline--error" role="alert" style={{ marginBottom: '12px' }}>
            {error}
          </div>
        )}

        {loading ? (
          <div className="empty-state">
            <div className="loading-spinner" />
            <p className="empty-state__text">Loading people...</p>
          </div>
        ) : people.length === 0 ? (
          <div className="empty-state">
            <span className="empty-state__icon" aria-hidden="true">
              <Users size={20} />
            </span>
            <p className="empty-state__text">No people registered yet</p>
            <p className="form-hint">
              Use the &quot;Register&quot; panel to add new faces.
            </p>
          </div>
        ) : filteredPeople.length === 0 ? (
          <div className="empty-state">
            <p className="empty-state__text">No matching people</p>
            <p style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
              Try clearing the search or relationship filter.
            </p>
          </div>
        ) : (
          <div className="people-list">
            {filteredPeople.map((person) => {
              const personId = person._id || person.id;
              return (
                <div key={personId} className="person-card">
                  <div className="person-card__avatar">
                    {getInitials(person.name)}
                  </div>

                  <div className="person-card__info">
                    {editingId === personId ? (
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
                        <button
                          onClick={() => toggleExpand(personId)}
                          style={{
                            marginTop: '6px',
                            background: 'none',
                            border: 'none',
                            color: 'var(--text-accent)',
                            fontSize: '0.74rem',
                            cursor: 'pointer',
                            padding: 0,
                          }}
                        >
                          {expandedId === personId ? '▾ Hide history & notes' : '▸ View history & add note'}
                        </button>
                        {expandedId === personId && (
                          <div style={{ marginTop: '8px', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                            {expandedConversations.length === 0 ? (
                              <span style={{ color: 'var(--text-muted)' }}>No conversations or notes yet.</span>
                            ) : (
                              expandedConversations.slice(-5).map((c, idx) => (
                                <div key={idx} style={{ marginBottom: '4px' }}>
                                  • {c.text}
                                </div>
                              ))
                            )}
                            <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
                              <input
                                type="text"
                                className="form-input"
                                placeholder="Add a memory note..."
                                value={newNote}
                                onChange={(e) => setNewNote(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') handleAddNote(personId);
                                }}
                                style={{ flex: 1, padding: '5px 8px', fontSize: '0.75rem' }}
                              />
                              <button
                                className="btn-primary"
                                onClick={() => handleAddNote(personId)}
                                disabled={!newNote.trim() || savingNote}
                                style={{ padding: '5px 10px', fontSize: '0.72rem' }}
                              >
                                {savingNote ? '...' : 'Add'}
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {editingId !== personId && (
                    <div className="person-card__actions">
                      {confirmDeleteId === personId ? (
                        <>
                          <button
                            className="person-card__action-btn person-card__action-btn--danger"
                            onClick={() => handleDelete(personId)}
                            title="Confirm delete"
                            aria-label={`Confirm delete ${person.name}`}
                          >
                            <Check size={14} />
                          </button>
                          <button
                            className="person-card__action-btn"
                            onClick={() => setConfirmDeleteId(null)}
                            title="Cancel delete"
                            aria-label="Cancel delete"
                          >
                            <X size={14} />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            className="person-card__action-btn"
                            onClick={() => handleEdit(person)}
                            title="Edit"
                            aria-label={`Edit ${person.name}`}
                          >
                            <Pencil size={14} />
                          </button>
                          <button
                            className="person-card__action-btn person-card__action-btn--danger"
                            onClick={() => setConfirmDeleteId(personId)}
                            title="Delete"
                            aria-label={`Delete ${person.name}`}
                          >
                            <Trash2 size={14} />
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
