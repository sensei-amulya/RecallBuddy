/**
 * VideoCall Component — RecallBuddy Skype-Grade Workspace
 * Features:
 * - Online Contacts directory with one-click calling & ringing
 * - Multi-participant WebRTC video grid + Screen Sharing
 * - Real-time AR Face Recognition & Emotion Overlay on remote streams
 * - Live in-call Speech-to-Text captions + auto-saved memory logs
 * - In-call text chat & persistent Call History tab
 */
import { useEffect, useRef, useState, useCallback } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  Sparkles,
  Captions,
  MessageSquare,
  Phone,
  PhoneOff,
  Users,
  History,
  Trash2,
  Dices,
  X,
  Volume2,
  UserPlus,
} from 'lucide-react';
import { detectFaces, drawDetections, descriptorToArray, getEmotionData } from '../services/faceDetection';
import {
  identifyFace,
  registerFace,
  storeConversation,
  transcribeAudioChunk,
  getCallHistory,
  saveCallRecord,
  deleteCallRecord,
} from '../services/api';
import useWebRTC from '../hooks/useWebRTC';
import useSpeechRecognition from '../hooks/useSpeechRecognition';
import useSpeechSynthesis from '../hooks/useSpeechSynthesis';
import OverlayUI from './OverlayUI';

function RemoteVideoTile({ peer, videoRef, arCanvasRef, enableArOverlay, identifiedPeople, emotionData, isPrimary }) {
  const internalRef = useRef(null);
  const resolvedRef = isPrimary ? videoRef : internalRef;
  const [autoplayMuted, setAutoplayMuted] = useState(false);

  useEffect(() => {
    const el = resolvedRef.current;
    if (el && peer.stream) {
      el.srcObject = peer.stream;
      el.play().catch(() => {
        // Browser autoplay policy blocked unmuted playback — mute and retry so video still shows
        el.muted = true;
        setAutoplayMuted(true);
        el.play().catch(() => {});
      });
    }
  }, [peer.stream, resolvedRef]);

  return (
    <div className="remote-tile">
      <video ref={resolvedRef} className="remote-video" autoPlay playsInline />
      {isPrimary && (
        <>
          <canvas ref={arCanvasRef} className="call-ar-canvas" />
          {enableArOverlay && (
            <OverlayUI
              identifiedPeople={identifiedPeople}
              videoRef={resolvedRef}
              emotionData={emotionData}
            />
          )}
        </>
      )}
      <div className="remote-tile__badge">
        {peer.name || 'Participant'}
        {autoplayMuted && (
          <button
            onClick={() => {
              const el = resolvedRef.current;
              if (el) {
                el.muted = false;
                el.play().catch(() => {});
                setAutoplayMuted(false);
              }
            }}
            style={{
              marginLeft: '8px',
              background: 'var(--brand-primary)',
              color: 'var(--brand-primary-ink)',
              border: 'none',
              borderRadius: '4px',
              padding: '2px 6px',
              fontSize: '0.68rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Tap to Unmute
          </button>
        )}
      </div>
    </div>
  );
}

export default function VideoCall({ onClose, presence, initialRoomId = null, onConsumedInitialRoom, onPersonIdentified }) {
  const {
    socketRef,
    isConnected,
    displayName,
    setDisplayName,
    role,
    setRole,
    onlineUsers,
    outgoingInvite,
    inviteStatusMessage,
    inviteUser,
    cancelOutgoingInvite,
  } = presence;

  const {
    inCall,
    callStatus,
    remotePeers,
    localStreamRef,
    isAudioMuted,
    isVideoOff,
    isScreenSharing,
    chatMessages,
    joinRoom,
    leaveRoom,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    sendChatMessage,
  } = useWebRTC(socketRef);

  const {
    isSupported: speechSupported,
    transcript,
    interimTranscript,
    startListening,
    stopListening,
    clearTranscript,
  } = useSpeechRecognition();

  const { speak, stop: stopSpeaking } = useSpeechSynthesis();
  const [lobbyTab, setLobbyTab] = useState('contacts'); // 'contacts' | 'history'
  const [roomId, setRoomId] = useState(initialRoomId || 'caregiver-room');
  const [enableArOverlay, setEnableArOverlay] = useState(true);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatInput, setChatInput] = useState('');
  const [callHistory, setCallHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [identifiedPeople, setIdentifiedPeople] = useState([]);
  const [emotionData, setEmotionData] = useState([]);
  const [savedChunksCount, setSavedChunksCount] = useState(0);
  const [unknownEmbedding, setUnknownEmbedding] = useState(null);
  const [quickRegOpen, setQuickRegOpen] = useState(false);
  const [quickRegName, setQuickRegName] = useState('');
  const [quickRegRel, setQuickRegRel] = useState('Family');
  const [quickRegSaving, setQuickRegSaving] = useState(false);
  const [dualCaptions, setDualCaptions] = useState([]); // [{ speaker, text, timestamp }]

  const localVideoRef = useRef(null);
  const primaryRemoteVideoRef = useRef(null);
  const arCanvasRef = useRef(null);
  const lastIdentifyTimeRef = useRef(0);
  const identifiedPeopleRef = useRef([]);
  const identifiedNamesSetRef = useRef(new Set());
  const callStartedAtRef = useRef(null);
  const transcriptRef = useRef('');
  const lastSavedOffsetRef = useRef(0);
  const autoJoinedRef = useRef(null);
  const onPersonIdentifiedRef = useRef(onPersonIdentified);

  useEffect(() => {
    onPersonIdentifiedRef.current = onPersonIdentified;
  }, [onPersonIdentified]);

  useEffect(() => {
    transcriptRef.current = transcript;
  }, [transcript]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const data = await getCallHistory(30);
      setCallHistory(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Failed to load call history:', err);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!inCall && lobbyTab === 'history') {
      loadHistory();
    }
  }, [inCall, lobbyTab, loadHistory]);

  const startCallInRoom = useCallback(
    async (targetRoomId) => {
      const cleanRoom = (targetRoomId || roomId).trim();
      if (!cleanRoom) return;
      setRoomId(cleanRoom);
      identifiedNamesSetRef.current = new Set();
      callStartedAtRef.current = Date.now();
      lastSavedOffsetRef.current = 0;
      setSavedChunksCount(0);
      setUnknownEmbedding(null);
      setQuickRegOpen(false);
      setDualCaptions([]);
      clearTranscript();
      await joinRoom(cleanRoom, displayName);
      if (speechSupported) {
        startListening();
      }
      setCaptionsEnabled(true);
    },
    [roomId, displayName, joinRoom, clearTranscript, speechSupported, startListening]
  );

  // Listen for remote speaker's dual-speaker transcript events
  useEffect(() => {
    const socket = socketRef.current;
    if (!inCall || !socket) return undefined;

    const handleRemoteTranscript = async ({ speaker, text, timestamp }) => {
      if (!text) return;
      const label = speaker || 'Caller';
      setDualCaptions((prev) => [...prev.slice(-14), { speaker: label, text, timestamp: timestamp || new Date().toISOString() }]);
      const primaryPerson = identifiedPeopleRef.current.find((p) => p.isIdentified && p.person?.id)?.person;
      if (primaryPerson?.id) {
        await storeConversation(primaryPerson.id, `[${label}]: ${text}`).catch(() => {});
        setSavedChunksCount((c) => c + 1);
      }
    };

    socket.on('room:transcript', handleRemoteTranscript);
    return () => socket.off('room:transcript', handleRemoteTranscript);
  }, [inCall, socketRef]);

  // Background conversation chunking every 15 seconds while in a call (local speaker -> room + store)
  useEffect(() => {
    if (!inCall) return undefined;
    const interval = setInterval(async () => {
      const fullText = transcriptRef.current || '';
      const newChunk = fullText.slice(lastSavedOffsetRef.current).trim();
      const primaryPerson = identifiedPeopleRef.current.find((p) => p.isIdentified && p.person?.id)?.person;
      if (newChunk.length >= 8) {
        lastSavedOffsetRef.current = fullText.length;
        const speakerLabel = `${displayName} (${role})`;
        setDualCaptions((prev) => [
          ...prev.slice(-14),
          { speaker: speakerLabel, text: newChunk, timestamp: new Date().toISOString() },
        ]);
        socketRef.current?.emit('room:transcript', {
          speaker: displayName,
          role,
          text: newChunk,
        });
        if (primaryPerson?.id) {
          try {
            await storeConversation(primaryPerson.id, `[${speakerLabel}]: ${newChunk}`);
            setSavedChunksCount((c) => c + 1);
          } catch (err) {
            console.warn('Background chunk save failed:', err);
          }
        }
      }
    }, 15000);
    return () => clearInterval(interval);
  }, [inCall, displayName, role, socketRef]);

  // Server-side STT capture for remote caller audio stream when captions are enabled
  useEffect(() => {
    const primaryPeer = remotePeers[0];
    if (!inCall || !captionsEnabled || !primaryPeer?.stream || typeof MediaRecorder === 'undefined') {
      return undefined;
    }

    const audioTracks = primaryPeer.stream.getAudioTracks();
    if (!audioTracks || audioTracks.length === 0) return undefined;

    let recorder = null;
    let cycleTimer = null;
    let cancelled = false;
    const audioStream = new MediaStream(audioTracks);
    const mimeType = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';

    const startCycle = () => {
      if (cancelled) return;
      try {
        recorder = mimeType ? new MediaRecorder(audioStream, { mimeType }) : new MediaRecorder(audioStream);

        recorder.ondataavailable = async (event) => {
          if (cancelled || !event.data || event.data.size < 1000) return;
          try {
            const base64 = await new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onloadend = () => resolve(String(reader.result || '').split(',')[1] || '');
              reader.onerror = reject;
              reader.readAsDataURL(event.data);
            });
            if (!base64 || cancelled) return;
            const primaryPerson = identifiedPeopleRef.current.find((p) => p.isIdentified && p.person?.id)?.person;
            const res = await transcribeAudioChunk({
              audioBase64: base64,
              mimeType: event.data.type || 'audio/webm',
              speaker: primaryPeer.name || 'Caller',
              personId: primaryPerson?.id,
            });
            if (res?.text && !cancelled) {
              setDualCaptions((prev) => [
                ...prev.slice(-14),
                { speaker: res.speaker, text: res.text, timestamp: new Date().toISOString() },
              ]);
            }
          } catch {
            // Ignore transient STT failures
          }
        };

        recorder.onstop = () => {
          if (!cancelled) {
            startCycle();
          }
        };

        recorder.start();
        cycleTimer = setTimeout(() => {
          if (recorder && recorder.state === 'recording') {
            try {
              recorder.stop();
            } catch {
              // Ignore
            }
          }
        }, 12000);
      } catch {
        // Ignore MediaRecorder unsupported stream errors
      }
    };

    startCycle();

    return () => {
      cancelled = true;
      if (cycleTimer) clearTimeout(cycleTimer);
      if (recorder && recorder.state !== 'inactive') {
        try {
          recorder.stop();
        } catch {
          // Ignore
        }
      }
    };
  }, [inCall, captionsEnabled, remotePeers]);

  // Auto-join when opened via accepted invite or incoming call
  useEffect(() => {
    if (initialRoomId && autoJoinedRef.current !== initialRoomId && !inCall) {
      autoJoinedRef.current = initialRoomId;
      startCallInRoom(initialRoomId);
      onConsumedInitialRoom?.();
    }
  }, [initialRoomId, inCall, startCallInRoom, onConsumedInitialRoom]);

  // Attach local stream to PiP video element
  useEffect(() => {
    if (inCall && localStreamRef.current && localVideoRef.current && !isVideoOff) {
      localVideoRef.current.srcObject = localStreamRef.current;
      localVideoRef.current.play().catch(() => {});
    }
  }, [inCall, isVideoOff, isScreenSharing, localStreamRef]);

  // Toggle live captions
  const toggleCaptions = () => {
    if (captionsEnabled) {
      if (speechSupported) stopListening();
      setCaptionsEnabled(false);
    } else {
      if (speechSupported) startListening();
      setCaptionsEnabled(true);
    }
  };

  // Hang up, flush remaining transcript chunk & save call history
  const handleEndCall = useCallback(async () => {
    stopSpeaking();
    if (captionsEnabled) {
      stopListening();
      setCaptionsEnabled(false);
    }

    const fullTranscript = transcriptRef.current.trim();
    const unsavedTail = fullTranscript.slice(lastSavedOffsetRef.current).trim();
    const primaryPerson = identifiedPeopleRef.current.find((p) => p.isIdentified && p.person?.id)?.person;
    const durationSec = callStartedAtRef.current
      ? Math.max(1, Math.round((Date.now() - callStartedAtRef.current) / 1000))
      : 0;

    if (primaryPerson?.id && unsavedTail) {
      lastSavedOffsetRef.current = fullTranscript.length;
      await storeConversation(primaryPerson.id, `[Video Call]: ${unsavedTail}`).catch((err) =>
        console.error('Failed to save final call chunk:', err)
      );
    }

    if (callStartedAtRef.current) {
      await saveCallRecord({
        roomId,
        callerName: displayName,
        participants: remotePeers.map((p) => p.name || 'Participant'),
        startedAt: new Date(callStartedAtRef.current).toISOString(),
        endedAt: new Date().toISOString(),
        durationSec,
        identifiedNames: Array.from(identifiedNamesSetRef.current),
        transcriptSummary: fullTranscript.slice(-500),
      }).catch((err) => console.warn('Failed to save call history:', err));
    }

    callStartedAtRef.current = null;
    identifiedPeopleRef.current = [];
    setIdentifiedPeople([]);
    setEmotionData([]);
    clearTranscript();
    leaveRoom();
  }, [stopSpeaking, captionsEnabled, stopListening, roomId, displayName, remotePeers, clearTranscript, leaveRoom]);

  // AR Face Detection loop on primary remote video (or local video if solo)
  useEffect(() => {
    if (!inCall || !enableArOverlay) return;

    let cancelled = false;
    let animationId = null;
    let timeoutId = null;

    const runDetection = async () => {
      if (cancelled) return;
      const targetVideo = primaryRemoteVideoRef.current || localVideoRef.current;
      const canvas = arCanvasRef.current;

      if (!targetVideo || !canvas || targetVideo.readyState !== 4) {
        animationId = requestAnimationFrame(runDetection);
        return;
      }

      const displaySize = {
        width: targetVideo.videoWidth,
        height: targetVideo.videoHeight,
      };

      try {
        const detections = await detectFaces(targetVideo);
        if (cancelled) return;

        const now = Date.now();
        if (detections.length > 0 && now - lastIdentifyTimeRef.current > 2000) {
          lastIdentifyTimeRef.current = now;
          const results = await Promise.all(
            detections.map(async (d) => {
              const embedding = descriptorToArray(d.descriptor);
              return identifyFace(embedding, transcriptRef.current || 'Video call session').catch(() => ({
                identified: false,
                person: null,
                contextReminder: '',
              }));
            })
          );

          if (cancelled) return;

          const identified = results.map((res, i) => {
            if (res.identified && res.person?.name) {
              identifiedNamesSetRef.current.add(res.person.name);
              onPersonIdentifiedRef.current?.(res);
            }
            return {
              detection: detections[i],
              embedding: descriptorToArray(detections[i].descriptor),
              person: res.person,
              contextReminder: res.contextReminder,
              isIdentified: res.identified,
            };
          });
          const firstUnknown = identified.find((p) => !p.isIdentified && p.embedding);
          setUnknownEmbedding(firstUnknown ? firstUnknown.embedding : null);
          identifiedPeopleRef.current = identified;
          setIdentifiedPeople(identified);
        }

        drawDetections(canvas, detections, displaySize, identifiedPeopleRef.current);
        setEmotionData(detections.map((d) => getEmotionData(d.expressions)));
      } catch (err) {
        console.warn('Call AR loop error:', err);
      }

      timeoutId = setTimeout(() => {
        if (!cancelled) {
          animationId = requestAnimationFrame(runDetection);
        }
      }, 100);
    };

    animationId = requestAnimationFrame(runDetection);

    return () => {
      cancelled = true;
      if (animationId) cancelAnimationFrame(animationId);
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [inCall, enableArOverlay]);

  const handleSendChat = async (e) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    const text = chatInput.trim();
    sendChatMessage(text);
    setChatInput('');

    const primaryPerson = identifiedPeopleRef.current.find((p) => p.isIdentified && p.person?.id)?.person;
    if (primaryPerson?.id) {
      await storeConversation(primaryPerson.id, `[Call Chat]: ${text}`).catch(() => {});
      setSavedChunksCount((c) => c + 1);
    }
  };

  const handleQuickRegisterCaller = async (e) => {
    e.preventDefault();
    if (!unknownEmbedding || !quickRegName.trim() || quickRegSaving) return;
    setQuickRegSaving(true);
    try {
      await registerFace(quickRegName.trim(), unknownEmbedding, quickRegRel);
      const res = await identifyFace(unknownEmbedding, transcriptRef.current || 'Video call session');
      if (res?.identified && res.person) {
        identifiedNamesSetRef.current.add(res.person.name);
        onPersonIdentifiedRef.current?.(res);
        const updated = identifiedPeopleRef.current.map((item) =>
          !item.isIdentified
            ? { ...item, isIdentified: true, person: res.person, contextReminder: res.contextReminder }
            : item
        );
        identifiedPeopleRef.current = updated;
        setIdentifiedPeople(updated);
      }
      setUnknownEmbedding(null);
      setQuickRegOpen(false);
      setQuickRegName('');
    } catch (err) {
      console.warn('Quick register caller failed:', err);
    } finally {
      setQuickRegSaving(false);
    }
  };

  const formatDuration = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  };

  return (
    <div className="video-call-modal" id="video-call-modal" role="dialog" aria-label="Video Call Workspace">
      <div className="video-call-container">
        {/* Header */}
        <div className="video-call-header">
          <div className="video-call-header__title">
            <span className="video-call-icon" aria-hidden="true">
              <Video size={20} />
            </span>
            <div>
              <h2>RecallBuddy Call Center</h2>
              <p className="video-call-status">
                <span className={`status-dot ${inCall || isConnected ? 'status-dot--active' : ''}`} />
                {inCall ? `${callStatus} · Room: ${roomId}` : isConnected ? 'Online & Ready for Calls' : 'Connecting...'}
              </p>
            </div>
          </div>
          <button
            className="close-btn"
            onClick={() => {
              if (inCall) handleEndCall();
              onClose();
            }}
            id="btn-close-videocall"
            aria-label="Close Video Call"
          >
            <X size={18} />
          </button>
        </div>

        {!inCall ? (
          <div className="video-call-lobby">
            {/* Profile Bar */}
            <div className="lobby-profile-bar">
              <div className="form-group" style={{ flex: 1 }}>
                <label htmlFor="user-name-input">Your Display Name</label>
                <input
                  id="user-name-input"
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Enter your name"
                />
              </div>
              <div className="form-group" style={{ width: '160px' }}>
                <label htmlFor="user-role-select">Role</label>
                <select
                  id="user-role-select"
                  className="form-select"
                  value={role}
                  onChange={(e) => setRole(e.target.value)}
                >
                  <option value="Patient">Patient</option>
                  <option value="Caregiver">Caregiver</option>
                  <option value="Family">Family</option>
                  <option value="Doctor">Doctor</option>
                </select>
              </div>
            </div>

            {/* Lobby Tabs */}
            <div className="lobby-tabs">
              <button
                className={`lobby-tab icon-inline ${lobbyTab === 'contacts' ? 'lobby-tab--active' : ''}`}
                onClick={() => setLobbyTab('contacts')}
              >
                <Users size={15} />
                <span>Contacts &amp; Rooms ({onlineUsers.length} online)</span>
              </button>
              <button
                className={`lobby-tab icon-inline ${lobbyTab === 'history' ? 'lobby-tab--active' : ''}`}
                onClick={() => setLobbyTab('history')}
              >
                <History size={15} />
                <span>Call History</span>
              </button>
            </div>

            {lobbyTab === 'contacts' ? (
              <div className="lobby-grid">
                {/* Online Contacts */}
                <div className="join-card">
                  <h3>Online Contacts</h3>
                  <p className="join-desc">
                    Ring someone directly or wait for an incoming call.
                  </p>

                  {inviteStatusMessage && (
                    <div className="invite-banner">
                      <span>{inviteStatusMessage}</span>
                      {outgoingInvite && (
                        <button className="btn btn--secondary" onClick={cancelOutgoingInvite}>
                          Cancel
                        </button>
                      )}
                    </div>
                  )}

                  {onlineUsers.length === 0 ? (
                    <div className="empty-contacts">
                      No other users online right now. Open another browser tab or device to test direct ringing, or join a room directly.
                    </div>
                  ) : (
                    <div className="contacts-list">
                      {onlineUsers.map((u) => (
                        <div key={u.socketId} className="contact-row">
                          <div>
                            <div className="contact-row__name">{u.displayName}</div>
                            <div className="contact-row__meta">
                              {u.role} ·{' '}
                              <span className={u.status === 'in-call' ? 'text-warning' : 'text-success'}>
                                {u.status === 'in-call' ? 'In Call' : 'Online'}
                              </span>
                            </div>
                          </div>
                          <button
                            className="btn btn--primary icon-inline"
                            disabled={Boolean(outgoingInvite)}
                            onClick={() => inviteUser(u)}
                          >
                            <Phone size={14} />
                            <span>Call</span>
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Quick Room Join */}
                <div className="join-card">
                  <h3>Join or Create a Room</h3>
                  <p className="join-desc">
                    Share a Room ID for multi-person video calls with live AR memory recognition.
                  </p>

                  <div className="form-group">
                    <label htmlFor="room-id-input">Call Room ID</label>
                    <div className="room-input-group">
                      <input
                        id="room-id-input"
                        type="text"
                        value={roomId}
                        onChange={(e) => setRoomId(e.target.value)}
                        placeholder="e.g. caregiver-room"
                      />
                      <button
                        className="btn btn--secondary icon-inline"
                        onClick={() => setRoomId(`room-${Math.floor(1000 + Math.random() * 9000)}`)}
                      >
                        <Dices size={15} />
                        <span>Generate</span>
                      </button>
                    </div>
                  </div>

                  <button
                    className="btn btn--primary btn--large icon-inline"
                    onClick={() => startCallInRoom(roomId)}
                    id="btn-start-call"
                  >
                    <Video size={16} />
                    <span>Join Room</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Call History Tab */
              <div className="join-card" style={{ maxWidth: '100%' }}>
                <h3>Recent Calls</h3>
                {historyLoading ? (
                  <p className="join-desc">Loading call history...</p>
                ) : callHistory.length === 0 ? (
                  <p className="join-desc">No calls recorded yet.</p>
                ) : (
                  <div className="contacts-list">
                    {callHistory.map((c) => (
                      <div key={c.id} className="contact-row">
                        <div style={{ flex: 1 }}>
                          <div className="contact-row__name">
                            Room: {c.roomId} · {formatDuration(c.durationSec)}
                          </div>
                          <div className="contact-row__meta">
                            {new Date(c.startedAt).toLocaleString()} · Participants:{' '}
                            {c.participants?.length ? c.participants.join(', ') : 'Solo / Local'}
                            {c.identifiedNames?.length ? ` · Recognized: ${c.identifiedNames.join(', ')}` : ''}
                          </div>
                          {c.transcriptSummary && (
                            <div className="contact-row__summary">{c.transcriptSummary}</div>
                          )}
                        </div>
                        <button
                          className="btn btn--secondary"
                          onClick={async () => {
                            await deleteCallRecord(c.id).catch(() => {});
                            loadHistory();
                          }}
                          title="Delete record"
                          aria-label="Delete call record"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          /* Active Multi-Party Video Call View */
          <div className="video-call-workspace">
            <div className="video-call-streams">
              <div className={`remote-grid remote-grid--count-${Math.min(4, Math.max(1, remotePeers.length))}`}>
                {remotePeers.length === 0 ? (
                  <div className="waiting-placeholder">
                    <div className="waiting-pulse">👤</div>
                    <p>Waiting for participant to join...</p>
                    <span className="room-badge">
                      Room ID: <strong>{roomId}</strong>
                    </span>
                  </div>
                ) : (
                  remotePeers.map((peer, idx) => (
                    <RemoteVideoTile
                      key={peer.id}
                      peer={peer}
                      isPrimary={idx === 0}
                      videoRef={primaryRemoteVideoRef}
                      arCanvasRef={arCanvasRef}
                      enableArOverlay={enableArOverlay}
                      identifiedPeople={identifiedPeople}
                      emotionData={emotionData}
                    />
                  ))
                )}
              </div>

              {/* Prominent 50-Word Caller Context Card */}
              {identifiedPeople.find((p) => p.isIdentified && p.person) && (() => {
                const active = identifiedPeople.find((p) => p.isIdentified && p.person);
                return (
                  <div className="call-context-card" role="status" aria-live="polite">
                    <div className="call-context-card__header">
                      <div>
                        <div className="call-context-card__name">
                          {active.person.name}
                          {active.person.relationship ? ` · ${active.person.relationship}` : ''}
                        </div>
                        <div className="call-context-card__meta">
                          Met {active.person.meetingCount || 1}x
                          {savedChunksCount > 0 ? ` · ${savedChunksCount} memory chunk${savedChunksCount > 1 ? 's' : ''} saved` : ''}
                        </div>
                      </div>
                      <button
                        className="face-label__speak-btn"
                        onClick={() => speak(active.contextReminder || active.person.name)}
                        title="Read context aloud"
                        aria-label="Read caller context aloud"
                      >
                        <Volume2 size={14} />
                      </button>
                    </div>
                    <p className="call-context-card__body">{active.contextReminder}</p>
                  </div>
                );
              })()}

              {/* Unknown-Caller Quick Register Prompt */}
              {unknownEmbedding && !identifiedPeople.some((p) => p.isIdentified) && (
                <div className="call-quick-register" role="region" aria-label="Register Unknown Caller">
                  {!quickRegOpen ? (
                    <button
                      className="btn btn--primary icon-inline"
                      onClick={() => setQuickRegOpen(true)}
                      id="btn-quick-register-caller"
                    >
                      <UserPlus size={15} />
                      <span>Unknown Caller · Register This Caller</span>
                    </button>
                  ) : (
                    <form className="quick-register-form" onSubmit={handleQuickRegisterCaller}>
                      <input
                        type="text"
                        className="form-input"
                        placeholder="Caller's name"
                        value={quickRegName}
                        onChange={(e) => setQuickRegName(e.target.value)}
                        required
                      />
                      <select
                        className="form-select"
                        value={quickRegRel}
                        onChange={(e) => setQuickRegRel(e.target.value)}
                      >
                        <option value="Family">Family</option>
                        <option value="Friend">Friend</option>
                        <option value="Doctor">Doctor</option>
                        <option value="Caregiver">Caregiver</option>
                        <option value="Other">Other</option>
                      </select>
                      <button type="submit" className="btn btn--primary" disabled={quickRegSaving || !quickRegName.trim()}>
                        {quickRegSaving ? 'Saving...' : 'Save'}
                      </button>
                      <button type="button" className="btn btn--secondary" onClick={() => setQuickRegOpen(false)}>
                        Cancel
                      </button>
                    </form>
                  )}
                </div>
              )}

              {/* Self Video PiP */}
              <div className="pip-stream-wrapper">
                {!isVideoOff ? (
                  <video
                    ref={localVideoRef}
                    className="local-video"
                    autoPlay
                    muted
                    playsInline
                    id="local-video"
                  />
                ) : (
                  <div className="camera-off-avatar">
                    <div className="avatar-icon">👤</div>
                    <span className="avatar-text">Camera Off</span>
                  </div>
                )}
                <div className="pip-label">
                  {isScreenSharing ? '🖥️ Sharing Screen' : `You (${displayName})`}
                </div>
              </div>

              {/* Live Dual-Speaker Captions Bar */}
              {captionsEnabled && (
                <div className="call-captions-bar" role="status" aria-live="polite">
                  <span>📝 </span>
                  {interimTranscript ? (
                    <span>
                      <strong>{displayName}:</strong> {interimTranscript}
                    </span>
                  ) : dualCaptions.length > 0 ? (
                    <span>
                      <strong>{dualCaptions[dualCaptions.length - 1].speaker}:</strong>{' '}
                      {dualCaptions[dualCaptions.length - 1].text.slice(-140)}
                    </span>
                  ) : (
                    <span>{transcript.slice(-140) || 'Listening for speech (Patient & Caller)...'}</span>
                  )}
                </div>
              )}

              {/* Floating Control Bar */}
              <div className="call-control-bar">
                <button
                  className={`control-btn ${isAudioMuted ? 'control-btn--muted' : ''}`}
                  onClick={toggleAudio}
                  title={isAudioMuted ? 'Unmute Mic' : 'Mute Mic'}
                  aria-label={isAudioMuted ? 'Unmute Mic' : 'Mute Mic'}
                  id="btn-toggle-audio"
                >
                  {isAudioMuted ? <MicOff size={20} /> : <Mic size={20} />}
                </button>

                <button
                  className={`control-btn ${isVideoOff ? 'control-btn--muted' : ''}`}
                  onClick={toggleVideo}
                  title={isVideoOff ? 'Turn On Camera' : 'Turn Off Camera'}
                  aria-label={isVideoOff ? 'Turn On Camera' : 'Turn Off Camera'}
                  id="btn-toggle-video"
                >
                  {isVideoOff ? <VideoOff size={20} /> : <Video size={20} />}
                </button>

                <button
                  className={`control-btn ${isScreenSharing ? 'control-btn--active' : ''}`}
                  onClick={toggleScreenShare}
                  title={isScreenSharing ? 'Stop Screen Share' : 'Share Screen'}
                  aria-label={isScreenSharing ? 'Stop Screen Share' : 'Share Screen'}
                  id="btn-toggle-screenshare"
                >
                  <MonitorUp size={20} />
                </button>

                <button
                  className={`control-btn ${enableArOverlay ? 'control-btn--active' : ''}`}
                  onClick={() => setEnableArOverlay((prev) => !prev)}
                  title="Toggle Memory AR Overlay"
                  aria-label="Toggle Memory AR Overlay"
                  id="btn-toggle-ar"
                >
                  <Sparkles size={19} />
                </button>

                <button
                  className={`control-btn ${captionsEnabled ? 'control-btn--active' : ''}`}
                  onClick={toggleCaptions}
                  title="Toggle Live Captions & Memory Logging"
                  aria-label="Toggle Live Captions"
                  id="btn-toggle-captions"
                >
                  <Captions size={20} />
                </button>

                <button
                  className={`control-btn ${chatOpen ? 'control-btn--active' : ''}`}
                  onClick={() => setChatOpen((prev) => !prev)}
                  title="Toggle In-Call Chat"
                  aria-label="Toggle In-Call Chat"
                  id="btn-toggle-chat"
                >
                  <MessageSquare size={19} />
                </button>

                <button
                  className="control-btn control-btn--hangup"
                  onClick={handleEndCall}
                  title="End Call"
                  aria-label="End Call"
                  id="btn-end-call"
                >
                  <PhoneOff size={20} />
                </button>
              </div>
            </div>

            {/* In-Call Chat Drawer */}
            {chatOpen && (
              <aside className="call-chat-drawer" aria-label="In-Call Chat">
                <div className="call-chat-drawer__header">
                  <span>In-Call Chat</span>
                  <button className="side-panel__close" onClick={() => setChatOpen(false)}>
                    ✕
                  </button>
                </div>
                <div className="call-chat-drawer__messages">
                  {chatMessages.length === 0 ? (
                    <p className="call-chat-empty">No messages yet. Say hello!</p>
                  ) : (
                    chatMessages.map((m) => (
                      <div key={m.id} className="call-chat-msg">
                        <div className="call-chat-msg__meta">
                          <strong>{m.sender}</strong> · {new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div>{m.text}</div>
                      </div>
                    ))
                  )}
                </div>
                <form className="call-chat-drawer__form" onSubmit={handleSendChat}>
                  <input
                    type="text"
                    className="form-input"
                    placeholder="Type a message..."
                    value={chatInput}
                    onChange={(e) => setChatInput(e.target.value)}
                  />
                  <button type="submit" className="btn btn--primary" disabled={!chatInput.trim()}>
                    Send
                  </button>
                </form>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
