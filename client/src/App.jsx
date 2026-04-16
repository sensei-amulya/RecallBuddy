/**
 * App Component — Recall AI
 * Main application shell that orchestrates:
 * - Webcam view with face detection
 * - Side panels for registration and people management
 * - Speech-to-text conversation capture
 * - Toast notifications
 */
import { useState, useCallback } from 'react';
import WebcamView from './components/WebcamView';
import RegisterFace from './components/RegisterFace';
import PeopleManager from './components/PeopleManager';
import SpeechControl from './components/SpeechControl';
import { storeConversation } from './services/api';
import './index.css';

export default function App() {
  const [activePanel, setActivePanel] = useState(null); // 'register' | 'people' | null
  const [currentTranscript, setCurrentTranscript] = useState('');
  const [lastIdentifiedPerson, setLastIdentifiedPerson] = useState(null);
  const [toasts, setToasts] = useState([]);

  // Show a toast message
  const showToast = useCallback((message, type = 'info') => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  // Handle new face detection from WebcamView
  const handleFaceDetected = useCallback((result) => {
    if (result.identified && result.person) {
      setLastIdentifiedPerson(result.person);
    }
  }, []);

  // Handle transcript update from SpeechControl
  const handleTranscriptUpdate = useCallback((text) => {
    setCurrentTranscript(text);
  }, []);

  // Handle conversation end — store in DB
  const handleConversationEnd = useCallback(async (text) => {
    if (lastIdentifiedPerson?.id && text.trim()) {
      try {
        await storeConversation(lastIdentifiedPerson.id, text.trim());
        showToast(`💬 Conversation saved for ${lastIdentifiedPerson.name}`, 'success');
      } catch (err) {
        console.error('Failed to store conversation:', err);
        showToast('Failed to save conversation', 'error');
      }
    }
    setCurrentTranscript('');
  }, [lastIdentifiedPerson, showToast]);

  // Handle successful registration
  const handleRegistered = useCallback((result) => {
    showToast(`✅ ${result.person?.name || 'Person'} registered!`, 'success');
  }, [showToast]);

  // Toggle panels
  const togglePanel = (panel) => {
    setActivePanel((prev) => (prev === panel ? null : panel));
  };

  return (
    <div className="app-container" id="app">
      {/* Header */}
      <header className="app-header">
        <div className="app-header__logo">
          <div className="app-header__icon">🧠</div>
          <div>
            <h1 className="app-header__title">Recall AI</h1>
            <p className="app-header__subtitle">Memory Assistant for Dementia Care</p>
          </div>
        </div>

        <nav className="app-header__nav">
          <button
            className={`nav-btn ${activePanel === 'register' ? 'nav-btn--active' : ''}`}
            onClick={() => togglePanel('register')}
            id="nav-register"
          >
            ➕ Register
          </button>
          <button
            className={`nav-btn ${activePanel === 'people' ? 'nav-btn--active' : ''}`}
            onClick={() => togglePanel('people')}
            id="nav-people"
          >
            👥 People
          </button>
        </nav>
      </header>

      {/* Main Content Area */}
      <main className="main-content">
        {/* Webcam + Face Detection */}
        <WebcamView
          onFaceDetected={handleFaceDetected}
          currentTranscript={currentTranscript}
        />

        {/* Speech Controls — bottom left of webcam */}
        <SpeechControl
          onTranscriptUpdate={handleTranscriptUpdate}
          onConversationEnd={handleConversationEnd}
        />

        {/* Side Panels */}
        {activePanel === 'register' && (
          <RegisterFace
            onClose={() => setActivePanel(null)}
            onRegistered={handleRegistered}
          />
        )}

        {activePanel === 'people' && (
          <PeopleManager onClose={() => setActivePanel(null)} />
        )}
      </main>

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="toast-container">
          {toasts.map((toast) => (
            <div key={toast.id} className={`toast toast--${toast.type}`}>
              {toast.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
