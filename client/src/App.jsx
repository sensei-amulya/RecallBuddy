/**
 * App Component — RecallBuddy
 * Main application shell that orchestrates:
 * - Webcam view with face detection
 * - Side panels for registration and people management
 * - Speech-to-text conversation capture
 * - Toast notifications
 */
import { useState, useCallback, useEffect } from 'react';
import { Brain, Camera, CameraOff, Video, UserPlus, Users, PhoneIncoming, Check, X } from 'lucide-react';
import WebcamView from './components/WebcamView';
import RegisterFace from './components/RegisterFace';
import PeopleManager from './components/PeopleManager';
import SpeechControl from './components/SpeechControl';
import VideoCall from './components/VideoCall';
import useSpeechSynthesis from './hooks/useSpeechSynthesis';
import usePresenceAndCalls from './hooks/usePresenceAndCalls';
import { getHealth, storeConversation } from './services/api';
import './index.css';

export default function App() {
  const [activePanel, setActivePanel] = useState(null); // 'register' | 'people' | 'videocall' | null
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [currentTranscript, setCurrentTranscript] = useState('');
  const [lastIdentifiedPerson, setLastIdentifiedPerson] = useState(null);
  const [lastContextReminder, setLastContextReminder] = useState('');
  const [isAssistantActive, setIsAssistantActive] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [serverStatus, setServerStatus] = useState(null); // { database, llm } | 'offline'
  const [pendingCallRoomId, setPendingCallRoomId] = useState(null);

  const { speak, stop: stopSpeaking } = useSpeechSynthesis();
  const presence = usePresenceAndCalls();
  const { acceptedRoomId, clearAcceptedRoom } = presence;

  // Open VideoCall automatically when an outgoing invite is accepted
  useEffect(() => {
    if (acceptedRoomId) {
      const frame = requestAnimationFrame(() => {
        setPendingCallRoomId(acceptedRoomId);
        setActivePanel('videocall');
        clearAcceptedRoom();
      });
      return () => cancelAnimationFrame(frame);
    }
    return undefined;
  }, [acceptedRoomId, clearAcceptedRoom]);

  // Poll backend health status
  useEffect(() => {
    let mounted = true;
    const checkHealth = async () => {
      try {
        const health = await getHealth();
        if (mounted) setServerStatus(health);
      } catch {
        if (mounted) setServerStatus('offline');
      }
    };
    checkHealth();
    const interval = setInterval(checkHealth, 30000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, []);

  // Close active side panel on Escape key
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && activePanel) {
        setActivePanel(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel]);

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
          <div className="app-header__icon" aria-hidden="true">
            <Brain size={20} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="app-header__title">RecallBuddy</h1>
            <p className="app-header__subtitle">
              Memory Assistant for Dementia Care
              {serverStatus && (
                <span
                  className={`app-header__status-pill ${
                    serverStatus === 'offline'
                      ? 'app-header__status-pill--offline'
                      : serverStatus.database === 'connected'
                        ? 'app-header__status-pill--ok'
                        : 'app-header__status-pill--warn'
                  }`}
                  title={
                    serverStatus === 'offline'
                      ? 'Backend server is unreachable'
                      : `DB: ${serverStatus.database} | AI: ${serverStatus.llm}`
                  }
                >
                  <span className="status-pill-dot" />
                  {serverStatus === 'offline'
                    ? 'Server Offline'
                    : serverStatus.database === 'connected'
                      ? 'DB Connected'
                      : 'Local Persistence'}
                </span>
              )}
            </p>
          </div>
        </div>

        <nav className="app-header__nav" aria-label="Primary">
          <button
            className={`nav-btn ${!isCameraEnabled ? 'nav-btn--off' : ''}`}
            onClick={() => setIsCameraEnabled((prev) => !prev)}
            id="nav-toggle-camera"
            aria-pressed={isCameraEnabled}
            title={isCameraEnabled ? 'Turn Off Main Camera' : 'Turn On Main Camera'}
          >
            {isCameraEnabled ? <Camera size={16} /> : <CameraOff size={16} />}
            <span>{isCameraEnabled ? 'Camera On' : 'Camera Off'}</span>
          </button>
          <button
            className={`nav-btn ${activePanel === 'videocall' ? 'nav-btn--active' : ''}`}
            onClick={() => togglePanel('videocall')}
            id="nav-videocall"
            aria-pressed={activePanel === 'videocall'}
          >
            <Video size={16} />
            <span>Video Call{presence.onlineUsers.length > 0 ? ` (${presence.onlineUsers.length})` : ''}</span>
          </button>
          <button
            className={`nav-btn ${activePanel === 'register' ? 'nav-btn--active' : ''}`}
            onClick={() => togglePanel('register')}
            id="nav-register"
            aria-pressed={activePanel === 'register'}
          >
            <UserPlus size={16} />
            <span>Register</span>
          </button>
          <button
            className={`nav-btn ${activePanel === 'people' ? 'nav-btn--active' : ''}`}
            onClick={() => togglePanel('people')}
            id="nav-people"
            aria-pressed={activePanel === 'people'}
          >
            <Users size={16} />
            <span>People</span>
          </button>
        </nav>
      </header>

      {/* Main Content Area */}
      <main className="main-content">
        {/* Webcam + Face Detection */}
        <WebcamView
          isCameraEnabled={isCameraEnabled}
          onFaceDetected={handleFaceDetected}
          currentTranscript={currentTranscript}
        />

        {/* Speech Controls — bottom left of webcam */}
        <SpeechControl
          onTranscriptUpdate={handleTranscriptUpdate}
          onConversationEnd={handleConversationEnd}
          onAssistantTrigger={handleAssistantTrigger}
          isAssistantActive={isAssistantActive}
        />

        {/* Side Panels */}
        {activePanel === 'videocall' && (
          <VideoCall
            onClose={() => setActivePanel(null)}
            presence={presence}
            initialRoomId={pendingCallRoomId}
            onConsumedInitialRoom={() => setPendingCallRoomId(null)}
          />
        )}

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

      {/* Incoming Call Banner (Skype-style Ringing) */}
      {presence.incomingCall && (
        <div className="incoming-call-banner" role="alertdialog" aria-label="Incoming Video Call">
          <div className="incoming-call-banner__info">
            <span className="incoming-call-banner__pulse" aria-hidden="true">
              <PhoneIncoming size={22} />
            </span>
            <div>
              <div className="incoming-call-banner__title">
                {presence.incomingCall.callerName} is calling...
              </div>
              <div className="incoming-call-banner__sub">
                Room: {presence.incomingCall.roomId}
              </div>
            </div>
          </div>
          <div className="incoming-call-banner__actions">
            <button
              className="btn btn--accept icon-inline"
              onClick={() => {
                const room = presence.acceptIncomingCall();
                if (room) {
                  setPendingCallRoomId(room);
                  setActivePanel('videocall');
                }
              }}
            >
              <Check size={15} />
              <span>Accept</span>
            </button>
            <button
              className="btn btn--decline icon-inline"
              onClick={presence.declineIncomingCall}
            >
              <X size={15} />
              <span>Decline</span>
            </button>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="toast-container" role="status" aria-live="polite">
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
