import { useEffect, useRef, useState, useCallback } from 'react';
import { io } from 'socket.io-client';
import { getAuthToken } from '../services/api';

const SOCKET_SERVER_URL = import.meta.env.VITE_API_URL || window.location.origin;

function playGentleRingtone() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    [523.25, 659.25].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.18);
      gain.gain.setValueAtTime(0.08, now + idx * 0.18);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.18 + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.18);
      osc.stop(now + idx * 0.18 + 0.36);
    });

    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore autoplay restrictions before user gesture
  }
}

export default function usePresenceAndCalls(
  initialName = 'Patient / User',
  initialRole = 'Patient',
  authToken = ''
) {
  const socketRef = useRef(null);
  const [mySocketId, setMySocketId] = useState(null);
  const [isConnected, setIsConnected] = useState(false);
  const [displayName, setDisplayName] = useState(initialName);
  const [role, setRole] = useState(initialRole);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [incomingCall, setIncomingCall] = useState(null); // { fromSocketId, roomId, callerName }
  const [outgoingInvite, setOutgoingInvite] = useState(null); // { toSocketId, roomId, targetName }
  const [acceptedRoomId, setAcceptedRoomId] = useState(null);
  const [inviteStatusMessage, setInviteStatusMessage] = useState('');

  useEffect(() => {
    const token = authToken || getAuthToken();
    const socket = io(SOCKET_SERVER_URL, {
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
      timeout: 10000,
      ...(token ? { auth: { token } } : {}),
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
      setMySocketId(socket.id);
      socket.emit('presence:register', { displayName, role });
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('presence:list', (users) => {
      setOnlineUsers(Array.isArray(users) ? users : []);
    });

    socket.on('call:incoming', (payload) => {
      setIncomingCall(payload);
      playGentleRingtone();
    });

    socket.on('call:accepted-invite', ({ roomId }) => {
      setOutgoingInvite(null);
      setAcceptedRoomId(roomId);
      setInviteStatusMessage('');
    });

    socket.on('call:declined', ({ reason }) => {
      setOutgoingInvite(null);
      setInviteStatusMessage(`Call ${reason || 'declined'}`);
      setTimeout(() => setInviteStatusMessage(''), 4000);
    });

    socket.on('call:cancelled', () => {
      setIncomingCall(null);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
    // Reconnect when authToken changes so Socket.IO handshake carries updated JWT
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authToken]);

  useEffect(() => {
    if (socketRef.current?.connected) {
      socketRef.current.emit('presence:register', { displayName, role });
    }
  }, [displayName, role]);

  const inviteUser = useCallback(
    (targetUser) => {
      if (!socketRef.current || !targetUser?.socketId) return null;
      const roomId = `call-${Math.floor(1000 + Math.random() * 9000)}`;
      socketRef.current.emit('call:invite', {
        toSocketId: targetUser.socketId,
        roomId,
        callerName: displayName,
      });
      setOutgoingInvite({
        toSocketId: targetUser.socketId,
        roomId,
        targetName: targetUser.displayName,
      });
      setInviteStatusMessage(`Ringing ${targetUser.displayName}...`);
      return roomId;
    },
    [displayName]
  );

  const acceptIncomingCall = useCallback(() => {
    if (!incomingCall || !socketRef.current) return null;
    socketRef.current.emit('call:accept', {
      toSocketId: incomingCall.fromSocketId,
      roomId: incomingCall.roomId,
    });
    const roomId = incomingCall.roomId;
    setIncomingCall(null);
    return roomId;
  }, [incomingCall]);

  const declineIncomingCall = useCallback(() => {
    if (!incomingCall || !socketRef.current) return;
    socketRef.current.emit('call:decline', {
      toSocketId: incomingCall.fromSocketId,
      reason: 'declined',
    });
    setIncomingCall(null);
  }, [incomingCall]);

  const cancelOutgoingInvite = useCallback(() => {
    if (!outgoingInvite || !socketRef.current) return;
    socketRef.current.emit('call:cancel', {
      toSocketId: outgoingInvite.toSocketId,
    });
    setOutgoingInvite(null);
    setInviteStatusMessage('');
  }, [outgoingInvite]);

  const clearAcceptedRoom = useCallback(() => {
    setAcceptedRoomId(null);
  }, []);

  const otherOnlineUsers = onlineUsers.filter((u) => u.socketId !== mySocketId);

  return {
    socketRef,
    mySocketId,
    isConnected,
    displayName,
    setDisplayName,
    role,
    setRole,
    onlineUsers: otherOnlineUsers,
    incomingCall,
    outgoingInvite,
    acceptedRoomId,
    clearAcceptedRoom,
    inviteStatusMessage,
    inviteUser,
    acceptIncomingCall,
    declineIncomingCall,
    cancelOutgoingInvite,
  };
}
