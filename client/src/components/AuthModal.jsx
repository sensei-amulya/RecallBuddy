import { useState } from 'react';
import { X, ShieldCheck, UserPlus, LogIn } from 'lucide-react';
import { login, registerAccount } from '../services/api';

export default function AuthModal({ onClose, onAuthenticated }) {
  const [mode, setMode] = useState('login'); // 'login' | 'register'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState('Caregiver');
  const [patientId, setPatientId] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const data =
        mode === 'login'
          ? await login(username.trim(), password)
          : await registerAccount({
              username: username.trim(),
              password,
              displayName: displayName.trim() || username.trim(),
              role,
              patientId: patientId.trim() || undefined,
            });
      onAuthenticated?.(data);
      onClose();
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="video-call-modal" role="dialog" aria-label="Account Sign In">
      <div className="auth-modal-card">
        <div className="side-panel__header">
          <h2 className="side-panel__title icon-inline">
            <ShieldCheck size={17} />
            <span>{mode === 'login' ? 'Sign In to RecallBuddy' : 'Create Account'}</span>
          </h2>
          <button className="side-panel__close" onClick={onClose} aria-label="Close sign in">
            <X size={16} />
          </button>
        </div>

        <form className="side-panel__content register-form" onSubmit={handleSubmit}>
          <div className="lobby-tabs" style={{ marginBottom: '12px' }}>
            <button
              type="button"
              className={`lobby-tab icon-inline ${mode === 'login' ? 'lobby-tab--active' : ''}`}
              onClick={() => {
                setMode('login');
                setError('');
              }}
            >
              <LogIn size={14} />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              className={`lobby-tab icon-inline ${mode === 'register' ? 'lobby-tab--active' : ''}`}
              onClick={() => {
                setMode('register');
                setError('');
              }}
            >
              <UserPlus size={14} />
              <span>Create Account</span>
            </button>
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="auth-username">
              Username
            </label>
            <input
              id="auth-username"
              className="form-input"
              type="text"
              required
              minLength={3}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. caregiver_alex"
            />
          </div>

          {mode === 'register' && (
            <>
              <div className="form-group">
                <label className="form-label" htmlFor="auth-displayname">
                  Display Name
                </label>
                <input
                  id="auth-displayname"
                  className="form-input"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Alex (Daughter)"
                />
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="auth-role">
                  Role
                </label>
                <select
                  id="auth-role"
                  className="form-select"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="Caregiver">Caregiver (Full Dashboard)</option>
                  <option value="Patient">Patient (Simplified Large-Target View)</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="auth-patientid">
                  Care Circle ID (optional)
                </label>
                <input
                  id="auth-patientid"
                  className="form-input"
                  type="text"
                  value={patientId}
                  onChange={(e) => setPatientId(e.target.value)}
                  placeholder="Leave blank for default circle"
                />
              </div>
            </>
          )}

          <div className="form-group">
            <label className="form-label" htmlFor="auth-password">
              Password
            </label>
            <input
              id="auth-password"
              className="form-input"
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
            />
          </div>

          {error && (
            <div className="alert-inline alert-inline--error" role="alert">
              {error}
            </div>
          )}

          <button type="submit" className="btn-primary" disabled={loading}>
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>
      </div>
    </div>
  );
}
