const logger = require('../utils/logger');
const { verifyToken, isAuthRequired } = require('../utils/auth');
const metricsService = require('./metricsService');

/**
 * Attach Socket.IO presence, direct call ringing, WebRTC signaling, room chat,
 * and dual-speaker transcript relay with optional JWT handshake auth.
 */
function attachSignaling(io) {
  const rooms = new Map(); // roomId -> Map<socketId, username>
  const onlineUsers = new Map(); // socketId -> { socketId, userId, displayName, role, patientId, status }

  // Handshake authentication middleware
  io.use((socket, next) => {
    const authToken =
      socket.handshake.auth?.token ||
      (typeof socket.handshake.headers?.authorization === 'string' &&
      socket.handshake.headers.authorization.startsWith('Bearer ')
        ? socket.handshake.headers.authorization.slice(7).trim()
        : null);

    if (!authToken) {
      if (isAuthRequired()) {
        return next(new Error('Authentication required'));
      }
      socket.user = null;
      return next();
    }

    try {
      const payload = verifyToken(authToken);
      socket.user = {
        id: payload.sub || payload.id,
        username: payload.username,
        displayName: payload.displayName,
        role: payload.role === 'Patient' ? 'Patient' : 'Caregiver',
        patientId: payload.patientId || 'default',
      };
      return next();
    } catch {
      return next(new Error('Invalid authentication token'));
    }
  });

  function updateMetrics() {
    metricsService.setSocketStats({
      connections: onlineUsers.size,
      rooms: rooms.size,
    });
  }

  function broadcastPresence() {
    // Group users by patientId so care circles stay isolated
    const byPatient = new Map();
    for (const user of onlineUsers.values()) {
      const pid = user.patientId || 'default';
      if (!byPatient.has(pid)) byPatient.set(pid, []);
      byPatient.get(pid).push(user);
    }

    for (const [socketId, user] of onlineUsers.entries()) {
      const pid = user.patientId || 'default';
      io.to(socketId).emit('presence:list', byPatient.get(pid) || []);
    }
    updateMetrics();
  }

  function getSocketPatientId(socket) {
    return socket.user?.patientId || onlineUsers.get(socket.id)?.patientId || 'default';
  }

  function isSameCareCircle(socketA, targetSocketId) {
    const targetSocket = io.sockets.sockets.get(targetSocketId);
    if (!targetSocket) return false;
    return getSocketPatientId(socketA) === getSocketPatientId(targetSocket);
  }

  function leaveCurrentRoom(socket) {
    if (socket.roomKey && rooms.has(socket.roomKey)) {
      const roomUsers = rooms.get(socket.roomKey);
      roomUsers.delete(socket.id);
      if (roomUsers.size === 0) {
        rooms.delete(socket.roomKey);
      } else {
        socket.to(socket.roomKey).emit('user-disconnected', { id: socket.id });
      }
      socket.leave(socket.roomKey);
      socket.roomKey = null;
      socket.roomId = null;
    }

    const user = onlineUsers.get(socket.id);
    if (user) {
      user.status = 'online';
    }
    broadcastPresence();
  }

  io.on('connection', (socket) => {
    logger.debug('socket_connected', { socketId: socket.id, authenticated: Boolean(socket.user) });

    // Auto-register if authenticated via JWT
    if (socket.user) {
      onlineUsers.set(socket.id, {
        socketId: socket.id,
        userId: socket.user.id,
        displayName: socket.user.displayName,
        role: socket.user.role,
        patientId: socket.user.patientId || 'default',
        status: 'online',
      });
      broadcastPresence();
    }

    // Presence registration
    socket.on('presence:register', ({ userId, displayName, role = 'Caregiver' } = {}) => {
      const safeName =
        socket.user?.displayName ||
        (typeof displayName === 'string' && displayName.trim()) ||
        'Guest';
      const resolvedRole = socket.user?.role || String(role).slice(0, 30);
      const resolvedPatientId = socket.user?.patientId || 'default';

      onlineUsers.set(socket.id, {
        socketId: socket.id,
        userId: socket.user?.id || userId || socket.id,
        displayName: safeName.slice(0, 60),
        role: resolvedRole,
        patientId: resolvedPatientId,
        status: socket.roomId ? 'in-call' : 'online',
      });
      broadcastPresence();
    });

    socket.on('presence:status', ({ status } = {}) => {
      const user = onlineUsers.get(socket.id);
      if (user && (status === 'online' || status === 'in-call' || status === 'busy')) {
        user.status = status;
        broadcastPresence();
      }
    });

    // Direct Skype-style call invites & ringing (scoped to same patientId)
    socket.on('call:invite', ({ toSocketId, roomId, callerName } = {}) => {
      if (typeof toSocketId !== 'string' || !roomId || !isSameCareCircle(socket, toSocketId)) return;
      io.to(toSocketId).emit('call:incoming', {
        fromSocketId: socket.id,
        roomId: String(roomId).slice(0, 80),
        callerName: socket.user?.displayName || (typeof callerName === 'string' && callerName.trim()) || 'Caller',
      });
    });

    socket.on('call:accept', ({ toSocketId, roomId } = {}) => {
      if (typeof toSocketId !== 'string' || !roomId || !isSameCareCircle(socket, toSocketId)) return;
      io.to(toSocketId).emit('call:accepted-invite', {
        fromSocketId: socket.id,
        roomId: String(roomId).slice(0, 80),
      });
    });

    socket.on('call:decline', ({ toSocketId, reason = 'declined' } = {}) => {
      if (typeof toSocketId !== 'string' || !isSameCareCircle(socket, toSocketId)) return;
      io.to(toSocketId).emit('call:declined', {
        fromSocketId: socket.id,
        reason: String(reason).slice(0, 40),
      });
    });

    socket.on('call:cancel', ({ toSocketId } = {}) => {
      if (typeof toSocketId !== 'string' || !isSameCareCircle(socket, toSocketId)) return;
      io.to(toSocketId).emit('call:cancelled', {
        fromSocketId: socket.id,
      });
    });

    // Face detection broadcast (scoped to current room only)
    socket.on('face-detected', (data) => {
      if (socket.roomKey) {
        socket.to(socket.roomKey).emit('face-event', data);
      }
    });

    // WebRTC Signaling: Join Room (isolated by patientId care circle)
    socket.on('join-room', ({ roomId, username } = {}) => {
      if (!roomId || typeof roomId !== 'string') return;
      const patientId = getSocketPatientId(socket);
      const roomKey = `${patientId}::${roomId}`;

      if (socket.roomKey && socket.roomKey !== roomKey) {
        leaveCurrentRoom(socket);
      }

      socket.join(roomKey);
      socket.roomId = roomId;
      socket.roomKey = roomKey;
      socket.username =
        socket.user?.displayName || (typeof username === 'string' && username.trim()) || 'Guest';

      if (!rooms.has(roomKey)) {
        rooms.set(roomKey, new Map());
      }
      const roomUsers = rooms.get(roomKey);
      roomUsers.set(socket.id, socket.username);

      const user = onlineUsers.get(socket.id);
      if (user) {
        user.status = 'in-call';
        broadcastPresence();
      } else {
        updateMetrics();
      }

      logger.info('room_joined', { socketId: socket.id, roomId, patientId, username: socket.username });

      const otherUsers = Array.from(roomUsers.entries())
        .filter(([id]) => id !== socket.id)
        .map(([id, name]) => ({ id, name }));

      socket.emit('all-users', otherUsers);

      socket.to(roomKey).emit('user-joined', {
        callerId: socket.id,
        username: socket.username,
      });
    });

    // In-call text chat (strictly scoped to the room & care circle the socket has joined)
    socket.on('room:chat', ({ sender, text } = {}) => {
      const targetRoom = socket.roomKey;
      const trimmed = typeof text === 'string' ? text.trim() : '';
      if (!targetRoom || !trimmed) return;

      io.to(targetRoom).emit('room:chat', {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderId: socket.id,
        sender:
          socket.user?.displayName ||
          (typeof sender === 'string' && sender.trim()) ||
          socket.username ||
          'Guest',
        text: trimmed.slice(0, 1000),
        timestamp: new Date().toISOString(),
      });
    });

    // Dual-speaker live transcript relay (scoped to room & care circle)
    socket.on('room:transcript', ({ speaker, role, text } = {}) => {
      const targetRoom = socket.roomKey;
      const trimmed = typeof text === 'string' ? text.trim() : '';
      if (!targetRoom || !trimmed) return;

      socket.to(targetRoom).emit('room:transcript', {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderId: socket.id,
        speaker:
          (typeof speaker === 'string' && speaker.trim()) ||
          socket.username ||
          'Caller',
        role: (typeof role === 'string' && role.trim()) || socket.user?.role || 'Caller',
        text: trimmed.slice(0, 1000),
        timestamp: new Date().toISOString(),
      });
    });

    // WebRTC Signaling: Offer / Answer / ICE (scoped to same care circle)
    socket.on('call-user', ({ userToCall, signalData, from, callerName } = {}) => {
      if (!userToCall || !isSameCareCircle(socket, userToCall)) return;
      io.to(userToCall).emit('incoming-call', {
        signal: signalData,
        from,
        callerName,
      });
    });

    socket.on('answer-call', ({ to, signal } = {}) => {
      if (!to || !isSameCareCircle(socket, to)) return;
      io.to(to).emit('call-accepted', { signal, from: socket.id });
    });

    socket.on('ice-candidate', ({ target, candidate } = {}) => {
      if (!target || !candidate || !isSameCareCircle(socket, target)) return;
      io.to(target).emit('ice-candidate', { candidate, from: socket.id });
    });

    socket.on('end-call', ({ to } = {}) => {
      if (to && isSameCareCircle(socket, to)) {
        io.to(to).emit('call-ended', { from: socket.id });
      }
      leaveCurrentRoom(socket);
    });

    socket.on('disconnect', () => {
      logger.debug('socket_disconnected', { socketId: socket.id });
      onlineUsers.delete(socket.id);
      leaveCurrentRoom(socket);
    });
  });

  return { rooms, onlineUsers };
}

module.exports = { attachSignaling };
