/**
 * App Component — RecallBuddy
 * Spatial Graphite Studio Layout:
 * - Sleek top header with centered segmented navigation
 * - Two-column stage: Live AR Camera + Speech Dock | Memory Companion / Drawer
 */
import { useState, useCallback, useEffect } from 'react';
import {
  Brain,
  Camera,
  CameraOff,
  Video,
  UserPlus,
  Users,
  PhoneIncoming,
  Check,
  X,
  Sun,
  Moon,
  Eye,
  LogIn,
  LogOut,
  HeartHandshake,
} from 'lucide-react';
import WebcamView from './components/WebcamView';
import RegisterFace from './components/RegisterFace';
import PeopleManager from './components/PeopleManager';
import MemoryCompanion from './components/MemoryCompanion';
import SpeechControl from './components/SpeechControl';
import VideoCall from './components/VideoCall';
import PatientHome from './components/PatientHome';
import AuthModal from './components/AuthModal';
import useSpeechSynthesis from './hooks/useSpeechSynthesis';
import usePresenceAndCalls from './hooks/usePresenceAndCalls';
import useTheme from './hooks/useTheme';
import {
  getHealth,
  storeConversation,
  getAuthToken,
  getStoredUser,
  clearAuth,
} from './services/api';
import './index.css';

export default function App() {
  const [authUser, setAuthUser] = useState(() => getStoredUser());
  const [authToken, setAuthToken] = useState(() => getAuthToken());
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [viewMode, setViewMode] = useState(() =>
    getStoredUser()?.role === 'Patient' ? 'patient' : 'caregiver'
  );
  const [activePanel, setActivePanel] = useState(null); // 'register' | 'people' | 'videocall' | null
  const [isCameraEnabled, setIsCameraEnabled] = useState(true);
  const [currentTranscript, setCurrentTranscript] = useState('');
  const [lastIdentifiedPerson, setLastIdentifiedPerson] = useState(null);
  const [lastContextReminder, setLastContextReminder] = useState('');
  const [isAssistantActive, setIsAssistantActive] = useState(false);
  const [toasts, setToasts] = useState([]);
  const [serverStatus, setServerStatus] = useState(null);
  const [pendingCallRoomId, setPendingCallRoomId] = useState(null);
  const [statsVersion, setStatsVersion] = useState(0);

  const { theme, toggleTheme } = useTheme();
  const { speak, stop: stopSpeaking } = useSpeechSynthesis();
  const presence = usePresenceAndCalls(
    authUser?.displayName || 'Patient / User',
    authUser?.role || 'Patient',
    authToken
  );
  const { acceptedRoomId, clearAcceptedRoom, setDisplayName, setRole } = presence;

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

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && activePanel) {
        setActivePanel(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel]);

  const showToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4000);
  }, []);

  const handleFaceDetected = useCallback((result) => {
    if (result.identified && result.person) {
      setLastIdentifiedPerson(result.person);
      setLastContextReminder(result.contextReminder);
    }
  }, []);

  const handleAssistantTrigger = useCallback(
    (active) => {
      setIsAssistantActive(active);
      if (!active) {
        stopSpeaking();
      } else {
        showToast('Listening — ask about the person in front of you.', 'info');
      }
    },
    [stopSpeaking, showToast]
  );

  const handleTranscriptUpdate = useCallback((text) => {
    setCurrentTranscript(text);
  }, []);

  const handleConversationEnd = useCallback(
    async (text) => {
      if (isAssistantActive) {
        setIsAssistantActive(false);

        if (lastIdentifiedPerson) {
          const response = lastContextReminder || `That is ${lastIdentifiedPerson.name}.`;
          speak(response);
          showToast(`Assistant: ${response.slice(0, 50)}...`, 'success');
        } else {
          const fallback =
            'I am sorry, I do not see a familiar face clearly yet. Try looking directly at the camera.';
          speak(fallback);
          showToast('No face identified yet', 'warning');
        }
      } else if (lastIdentifiedPerson?.id && text.trim()) {
        try {
          await storeConversation(lastIdentifiedPerson.id, text.trim());
          setStatsVersion((v) => v + 1);
          showToast(`Conversation saved for ${lastIdentifiedPerson.name}`, 'success');
        } catch (err) {
          console.error('Failed to store conversation:', err);
          showToast('Failed to save conversation', 'error');
        }
      }
      setCurrentTranscript('');
    },
    [isAssistantActive, lastIdentifiedPerson, lastContextReminder, speak, showToast]
  );

  const handleRegistered = useCallback(
    (result) => {
      setStatsVersion((v) => v + 1);
      showToast(`${result.person?.name || 'Person'} registered!`, 'success');
    },
    [showToast]
  );

  const togglePanel = (panel) => {
    setActivePanel((prev) => (prev === panel ? null : panel));
  };

  return (
    <div className="app-container" id="app">
      {/* Top Header */}
      <header className="app-header">
        <div className="app-header__logo">
          <div className="app-header__icon" aria-hidden="true">
            <Brain size={19} strokeWidth={2.2} />
          </div>
          <div>
            <h1 className="app-header__title">RecallBuddy</h1>
            <p className="app-header__subtitle">Memory Assistant for Dementia Care</p>
          </div>
        </div>

        {/* Centered Segmented Navigation */}
        <nav className="segmented-nav" aria-label="Primary Navigation">
          <button
            className={`seg-btn ${activePanel === null ? 'seg-btn--active' : ''}`}
            onClick={() => setActivePanel(null)}
            aria-pressed={activePanel === null}
          >
            <Eye size={15} />
            <span>Live AR</span>
          </button>

          <button
            className={`seg-btn ${activePanel === 'videocall' ? 'seg-btn--active' : ''}`}
            onClick={() => togglePanel('videocall')}
            id="nav-videocall"
            aria-pressed={activePanel === 'videocall'}
          >
            <Video size={15} />
            <span>Video Call</span>
            {presence.onlineUsers.length > 0 && (
              <span className="seg-badge">{presence.onlineUsers.length}</span>
            )}
          </button>

          <button
            className={`seg-btn ${activePanel === 'register' ? 'seg-btn--active' : ''}`}
            onClick={() => togglePanel('register')}
            id="nav-register"
            aria-pressed={activePanel === 'register'}
          >
            <UserPlus size={15} />
            <span>Register</span>
          </button>

          <button
            className={`seg-btn ${activePanel === 'people' ? 'seg-btn--active' : ''}`}
            onClick={() => togglePanel('people')}
            id="nav-people"
            aria-pressed={activePanel === 'people'}
          >
            <Users size={15} />
            <span>People</span>
          </button>
        </nav>

        {/* Right Controls */}
        <div className="app-header__actions">
          <button
            className={`icon-pill-btn ${viewMode === 'patient' ? 'seg-btn--active' : ''}`}
            onClick={() => {
              setViewMode((prev) => (prev === 'patient' ? 'caregiver' : 'patient'));
              setActivePanel(null);
            }}
            id="nav-toggle-viewmode"
            title={viewMode === 'patient' ? 'Switch to Caregiver Studio' : 'Switch to Patient-First Home'}
          >
            <HeartHandshake size={15} />
            <span>{viewMode === 'patient' ? 'Patient Mode' : 'Caregiver'}</span>
          </button>

          <button
            className={`icon-pill-btn ${!isCameraEnabled ? 'icon-pill-btn--off' : ''}`}
            onClick={() => setIsCameraEnabled((prev) => !prev)}
            id="nav-toggle-camera"
            aria-pressed={isCameraEnabled}
            title={isCameraEnabled ? 'Turn Off Camera' : 'Turn On Camera'}
          >
            {isCameraEnabled ? <Camera size={15} /> : <CameraOff size={15} />}
            <span>{isCameraEnabled ? 'Cam On' : 'Cam Off'}</span>
          </button>

          <button
            className="icon-pill-btn"
            onClick={toggleTheme}
            id="nav-toggle-theme"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            title={`Switch to ${theme === 'dark' ? 'Light' : 'Dark'} Theme`}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>

          {authUser ? (
            <button
              className="icon-pill-btn"
              onClick={() => {
                clearAuth();
                setAuthUser(null);
                setAuthToken('');
                setDisplayName('Patient / User');
                setRole('Patient');
                setLastIdentifiedPerson(null);
                setLastContextReminder('');
                setStatsVersion((v) => v + 1);
                showToast('Signed out', 'info');
              }}
              id="nav-signout"
              title={`Signed in as ${authUser.displayName} (${authUser.role}) — Click to Sign Out`}
            >
              <LogOut size={15} />
              <span>{authUser.displayName}</span>
            </button>
          ) : (
            <button
              className="icon-pill-btn"
              onClick={() => setAuthModalOpen(true)}
              id="nav-signin"
              title="Sign In or Create Caregiver / Patient Account"
            >
              <LogIn size={15} />
              <span>Sign In</span>
            </button>
          )}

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
                ? 'Offline'
                : serverStatus.database === 'connected'
                  ? 'DB Connected'
                  : 'Local Mode'}
            </span>
          )}
        </div>
      </header>

      {/* Main Workspace: Patient-First Home OR Caregiver Studio */}
      {viewMode === 'patient' && activePanel === null ? (
        <main className="main-content main-content--patient">
          <PatientHome
            presence={presence}
            lastIdentifiedPerson={lastIdentifiedPerson}
            lastContextReminder={lastContextReminder}
            onOpenLiveAr={() => setViewMode('caregiver')}
            onOpenVideoCall={() => setActivePanel('videocall')}
            refreshTrigger={statsVersion}
            onStartCallRoom={(roomSlug) => {
              setPendingCallRoomId(roomSlug);
              setActivePanel('videocall');
            }}
          />
        </main>
      ) : (
        <main className="main-content">
          <div className="stage-column">
            <WebcamView
              isCameraEnabled={isCameraEnabled && activePanel !== 'videocall' && activePanel !== 'register'}
              onFaceDetected={handleFaceDetected}
              currentTranscript={currentTranscript}
            />

            <SpeechControl
              onTranscriptUpdate={handleTranscriptUpdate}
              onConversationEnd={handleConversationEnd}
              onAssistantTrigger={handleAssistantTrigger}
              isAssistantActive={isAssistantActive}
            />
          </div>

          {/* Right Column: Register / People Drawer OR Memory Companion */}
          {activePanel === 'register' ? (
            <RegisterFace
              onClose={() => setActivePanel(null)}
              onRegistered={handleRegistered}
            />
          ) : activePanel === 'people' ? (
            <PeopleManager onClose={() => setActivePanel(null)} />
          ) : (
            <MemoryCompanion
              lastIdentifiedPerson={lastIdentifiedPerson}
              lastContextReminder={lastContextReminder}
              onOpenRegister={() => setActivePanel('register')}
              onOpenPeople={() => setActivePanel('people')}
              refreshTrigger={statsVersion}
            />
          )}
        </main>
      )}

      {activePanel === 'videocall' && (
        <VideoCall
          onClose={() => {
            setActivePanel(null);
            setStatsVersion((v) => v + 1);
          }}
          presence={presence}
          initialRoomId={pendingCallRoomId}
          onConsumedInitialRoom={() => setPendingCallRoomId(null)}
          onPersonIdentified={handleFaceDetected}
        />
      )}

      {authModalOpen && (
        <AuthModal
          onClose={() => setAuthModalOpen(false)}
          onAuthenticated={(data) => {
            setAuthUser(data.user);
            setAuthToken(data.token);
            setDisplayName(data.user.displayName);
            setRole(data.user.role);
            setLastIdentifiedPerson(null);
            setLastContextReminder('');
            setViewMode(data.user.role === 'Patient' ? 'patient' : 'caregiver');
            setStatsVersion((v) => v + 1);
            showToast(`Welcome, ${data.user.displayName}!`, 'success');
          }}
        />
      )}

      {/* Incoming Call Banner */}
      {presence.incomingCall && (
        <div className="incoming-call-banner" role="alertdialog" aria-label="Incoming Video Call">
          <div className="incoming-call-banner__info">
            <span className="incoming-call-banner__pulse" aria-hidden="true">
              <PhoneIncoming size={20} />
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
