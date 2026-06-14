/**
 * App Component — RecallBuddy
 * Main application shell that orchestrates:
 * - Webcam view with face detection
 * - Side panels for registration and people management
 * - Speech-to-text conversation capture
 * - Toast notifications
 */
import { useState, useCallback, useRef } from 'react';
import WebcamView from './components/WebcamView';
import RegisterFace from './components/RegisterFace';
import PeopleManager from './components/PeopleManager';
import SpeechControl from './components/SpeechControl';
import useSpeechSynthesis from './hooks/useSpeechSynthesis';
import { storeConversation } from './services/api';
import './index.css';

export default function App() {
  const [activePanel, setActivePanel] = useState(null); // 'register' | 'people' | null
  const [currentTranscript, setCurrentTranscript] = useState('');
  const [lastIdentifiedPerson, setLastIdentifiedPerson] = useState(null);
  const [lastContextReminder, setLastContextReminder] = useState('');
  const [isAssistantActive, setIsAssistantActive] = useState(false);
  const [toasts, setToasts] = useState([]);

  const { speak, stop: stopSpeaking, isSpeaking } = useSpeechSynthesis();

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
      setLastContextReminder(result.contextReminder);
    }
  }, []);

  // Handle Assistant Trigger
  const handleAssistantTrigger = useCallback((active) => {
    setIsAssistantActive(active);
    if (!active) {
      stopSpeaking();
    } else {
      showToast('👂 I am listening. How can I help?', 'info');
    }
  }, [stopSpeaking, showToast]);

  // Handle transcript update from SpeechControl
  const handleTranscriptUpdate = useCallback((text) => {
    setCurrentTranscript(text);
  }, []);

  // Handle conversation end (or Assistant question end)
  const handleConversationEnd = useCallback(async (text) => {
    if (isAssistantActive) {
      // Flow for Assistant Help
      setIsAssistantActive(false);
      
      if (lastIdentifiedPerson) {
        const response = lastContextReminder || `That is ${lastIdentifiedPerson.name}.`;
        speak(response);
        showToast(`🗣️ Assistant: ${response.slice(0, 50)}...`, 'success');
      } else {
        const fallback = 'I am sorry, I do not see a familiar face clearly yet. Try looking directly at the camera.';
        speak(fallback);
        showToast('⚠️ No face identified yet', 'warning');
      }
    } else {
      // Flow for regular conversation logging
      if (lastIdentifiedPerson?.id && text.trim()) {
        try {
          await storeConversation(lastIdentifiedPerson.id, text.trim());
          showToast(`💬 Conversation saved for ${lastIdentifiedPerson.name}`, 'success');
        } catch (err) {
          console.error('Failed to store conversation:', err);
          showToast('Failed to save conversation', 'error');
        }
      }
    }
    setCurrentTranscript('');
  }, [isAssistantActive, lastIdentifiedPerson, lastContextReminder, speak, showToast]);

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
            <h1 className="app-header__title">RecallBuddy</h1>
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
          isHighPriority={isAssistantActive}
        />

        {/* Speech Controls — bottom left of webcam */}
        <SpeechControl
          onTranscriptUpdate={handleTranscriptUpdate}
          onConversationEnd={handleConversationEnd}
          onAssistantTrigger={handleAssistantTrigger}
          isAssistantActive={isAssistantActive}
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
