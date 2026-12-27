import { useCallback, useEffect, useRef, useState } from 'react';
import { getIceServers } from '../services/api';

const DEFAULT_ICE_SERVERS = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
  iceTransportPolicy: 'all',
  bundlePolicy: 'max-bundle',
  rtcpMuxPolicy: 'require',
};

function createFallbackCanvasStream() {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#12121a';
  ctx.fillRect(0, 0, 640, 480);
  ctx.fillStyle = '#6c63ff';
  ctx.font = '22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('Participant (No Camera)', 320, 220);
  ctx.fillStyle = '#8888a0';
  ctx.font = '16px sans-serif';
  ctx.fillText('Audio / Receive Only', 320, 260);
  return canvas.captureStream(10);
}

export default function useWebRTC(socketRef) {
  const [inCall, setInCall] = useState(false);
  const [callStatus, setCallStatus] = useState('Disconnected');
  const [remotePeers, setRemotePeers] = useState([]); // [{ id, name, stream }]
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const [isVideoOff, setIsVideoOff] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  const [chatMessages, setChatMessages] = useState([]);

  const localStreamRef = useRef(null);
  const screenTrackRef = useRef(null);
  const peerConnectionsRef = useRef(new Map());
  const pendingCandidatesRef = useRef(new Map());
  const peerNamesRef = useRef(new Map());
  const iceConfigRef = useRef(DEFAULT_ICE_SERVERS);
  const activeRoomRef = useRef(null);
  const userNameRef = useRef('User');

  const cleanupMediaAndPeers = useCallback(() => {
    peerConnectionsRef.current.forEach((pc) => pc.close());
    peerConnectionsRef.current.clear();
    pendingCandidatesRef.current.clear();
    peerNamesRef.current.clear();

    if (screenTrackRef.current) {
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        track.enabled = false;
        track.stop();
      });
      localStreamRef.current = null;
    }

    setRemotePeers([]);
    setIsAudioMuted(false);
    setIsVideoOff(false);
    setIsScreenSharing(false);
    setInCall(false);
    setCallStatus('Disconnected');
    activeRoomRef.current = null;
  }, []);

  const createPeerConnection = useCallback(
    (targetSocketId, isInitiator, stream, peerName = 'Participant') => {
      if (peerConnectionsRef.current.has(targetSocketId)) {
        return peerConnectionsRef.current.get(targetSocketId);
      }

      if (peerName) {
        peerNamesRef.current.set(targetSocketId, peerName);
      }

      const pc = new RTCPeerConnection(iceConfigRef.current);
      peerConnectionsRef.current.set(targetSocketId, pc);

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'disconnected' || pc.iceConnectionState === 'failed') {
          if (typeof pc.restartIce === 'function') {
            pc.restartIce();
          }
        }
      };

      if (stream) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      } else {
        // Ensure we can still receive remote video/audio even without a local camera
        pc.addTransceiver('video', { direction: 'recvonly' });
        pc.addTransceiver('audio', { direction: 'recvonly' });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate && socketRef.current) {
          socketRef.current.emit('ice-candidate', {
            target: targetSocketId,
            candidate: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const remoteStream = event.streams?.[0] || new MediaStream([event.track]);

        setRemotePeers((prev) => {
          const name = peerNamesRef.current.get(targetSocketId) || 'Participant';
          const exists = prev.find((p) => p.id === targetSocketId);
          if (exists) {
            const merged = new MediaStream(exists.stream.getTracks());
            if (!merged.getTracks().some((t) => t.id === event.track.id)) {
              merged.addTrack(event.track);
            }
            return prev.map((p) => (p.id === targetSocketId ? { ...p, stream: merged, name } : p));
          }
          return [...prev, { id: targetSocketId, name, stream: remoteStream }];
        });
        setCallStatus('Connected');
      };

      if (isInitiator) {
        pc.createOffer()
          .then((offer) => pc.setLocalDescription(offer))
          .then(() => {
            socketRef.current?.emit('call-user', {
              userToCall: targetSocketId,
              signalData: pc.localDescription,
              from: socketRef.current.id,
              callerName: userNameRef.current,
            });
          })
          .catch((err) => console.error('Error creating SDP offer:', err));
      }

      return pc;
    },
    [socketRef]
  );

  // Register WebRTC & room chat socket listeners
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket) return undefined;

    const handleAllUsers = (users) => {
      const stream = localStreamRef.current;
      users.forEach(({ id, name }) => {
        createPeerConnection(id, true, stream, name);
      });
    };

    const handleUserJoined = ({ callerId, username }) => {
      const stream = localStreamRef.current;
      createPeerConnection(callerId, false, stream, username);
    };

    const handleIncomingCall = async ({ signal, from, callerName }) => {
      const stream = localStreamRef.current;

      let pc = peerConnectionsRef.current.get(from);
      if (!pc) {
        pc = createPeerConnection(from, false, stream, callerName);
      }

      await pc.setRemoteDescription(new RTCSessionDescription(signal));

      const queued = pendingCandidatesRef.current.get(from) || [];
      for (const cand of queued) {
        await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
      }
      pendingCandidatesRef.current.delete(from);

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit('answer-call', {
        to: from,
        signal: pc.localDescription,
      });
      setCallStatus('Connected');
    };

    const handleCallAccepted = async ({ signal, from }) => {
      const pc = peerConnectionsRef.current.get(from);
      if (pc) {
        await pc.setRemoteDescription(new RTCSessionDescription(signal));
        const queued = pendingCandidatesRef.current.get(from) || [];
        for (const cand of queued) {
          await pc.addIceCandidate(new RTCIceCandidate(cand)).catch(() => {});
        }
        pendingCandidatesRef.current.delete(from);
      }
      setCallStatus('Connected');
    };

    const handleIceCandidate = async ({ candidate, from }) => {
      if (!candidate) return;
      const pc = peerConnectionsRef.current.get(from);
      if (pc && pc.remoteDescription && pc.remoteDescription.type) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      } else {
        if (!pendingCandidatesRef.current.has(from)) {
          pendingCandidatesRef.current.set(from, []);
        }
        pendingCandidatesRef.current.get(from).push(candidate);
      }
    };

    const handleUserDisconnected = ({ id }) => {
      const pc = peerConnectionsRef.current.get(id);
      if (pc) pc.close();
      peerConnectionsRef.current.delete(id);
      peerNamesRef.current.delete(id);
      setRemotePeers((prev) => prev.filter((p) => p.id !== id));
      if (peerConnectionsRef.current.size === 0) {
        setCallStatus('In Room — Waiting for Peer...');
      }
    };

    const handleRoomChat = (msg) => {
      setChatMessages((prev) => [...prev.slice(-99), msg]);
    };

    socket.on('all-users', handleAllUsers);
    socket.on('user-joined', handleUserJoined);
    socket.on('incoming-call', handleIncomingCall);
    socket.on('call-accepted', handleCallAccepted);
    socket.on('ice-candidate', handleIceCandidate);
    socket.on('user-disconnected', handleUserDisconnected);
    socket.on('room:chat', handleRoomChat);

    return () => {
      socket.off('all-users', handleAllUsers);
      socket.off('user-joined', handleUserJoined);
      socket.off('incoming-call', handleIncomingCall);
      socket.off('call-accepted', handleCallAccepted);
      socket.off('ice-candidate', handleIceCandidate);
      socket.off('user-disconnected', handleUserDisconnected);
      socket.off('room:chat', handleRoomChat);
    };
  }, [socketRef, createPeerConnection]);

  const joinRoom = useCallback(
    async (roomId, userName) => {
      if (!roomId?.trim() || !socketRef.current) return null;

      setCallStatus('Connecting...');
      setChatMessages([]);
      userNameRef.current = userName || 'User';
      activeRoomRef.current = roomId.trim();

      try {
        const config = await getIceServers();
        if (Array.isArray(config?.iceServers)) {
          iceConfigRef.current = { ...DEFAULT_ICE_SERVERS, iceServers: config.iceServers };
        }
      } catch {
        iceConfigRef.current = DEFAULT_ICE_SERVERS;
      }

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: true,
        });
      } catch {
        stream = createFallbackCanvasStream();
      }

      localStreamRef.current = stream;
      setInCall(true);
      setCallStatus('In Room — Waiting for Peer...');

      socketRef.current.emit('join-room', {
        roomId: activeRoomRef.current,
        username: userNameRef.current,
      });

      return stream;
    },
    [socketRef]
  );

  const leaveRoom = useCallback(() => {
    if (socketRef.current && activeRoomRef.current) {
      socketRef.current.emit('end-call', { to: null });
    }
    cleanupMediaAndPeers();
  }, [socketRef, cleanupMediaAndPeers]);

  const toggleAudio = useCallback(() => {
    const audioTrack = localStreamRef.current?.getAudioTracks()[0];
    if (audioTrack) {
      audioTrack.enabled = !audioTrack.enabled;
      setIsAudioMuted(!audioTrack.enabled);
    }
  }, []);

  const toggleVideo = useCallback(async () => {
    if (!isVideoOff) {
      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((track) => {
          track.enabled = false;
          track.stop();
          localStreamRef.current.removeTrack(track);
        });
      }
      peerConnectionsRef.current.forEach((pc) => {
        const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) videoSender.replaceTrack(null);
      });
      setIsVideoOff(true);
    } else {
      try {
        const newStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const newTrack = newStream.getVideoTracks()[0];
        if (newTrack && localStreamRef.current) {
          localStreamRef.current.addTrack(newTrack);
          peerConnectionsRef.current.forEach((pc) => {
            const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
            if (videoSender) {
              videoSender.replaceTrack(newTrack);
            } else {
              pc.addTrack(newTrack, localStreamRef.current);
            }
          });
        }
        setIsVideoOff(false);
      } catch (err) {
        console.error('Error re-enabling camera:', err);
      }
    }
  }, [isVideoOff]);

  const stopScreenShare = useCallback(async () => {
    if (screenTrackRef.current) {
      screenTrackRef.current.stop();
      screenTrackRef.current = null;
    }

    if (!isVideoOff && localStreamRef.current) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const camTrack = camStream.getVideoTracks()[0];
        if (camTrack) {
          localStreamRef.current.getVideoTracks().forEach((t) => localStreamRef.current.removeTrack(t));
          localStreamRef.current.addTrack(camTrack);
          peerConnectionsRef.current.forEach((pc) => {
            const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
            if (sender) sender.replaceTrack(camTrack);
          });
        }
      } catch (err) {
        console.warn('Could not restore camera after screen share:', err);
      }
    }
    setIsScreenSharing(false);
  }, [isVideoOff]);

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharing) {
      await stopScreenShare();
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({ video: true });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenTrackRef.current = screenTrack;
      screenTrack.onended = () => {
        stopScreenShare();
      };

      peerConnectionsRef.current.forEach((pc) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) {
          sender.replaceTrack(screenTrack);
        } else if (localStreamRef.current) {
          pc.addTrack(screenTrack, localStreamRef.current);
        }
      });

      setIsScreenSharing(true);
    } catch (err) {
      console.warn('Screen share cancelled or unavailable:', err);
    }
  }, [isScreenSharing, stopScreenShare]);

  const sendChatMessage = useCallback(
    (text) => {
      if (!socketRef.current || !activeRoomRef.current || !text?.trim()) return;
      socketRef.current.emit('room:chat', {
        roomId: activeRoomRef.current,
        sender: userNameRef.current,
        text: text.trim(),
      });
    },
    [socketRef]
  );

  return {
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
  };
}
