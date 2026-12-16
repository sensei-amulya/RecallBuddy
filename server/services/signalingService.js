const logger = require('../utils/logger');

/**
 * Attach Socket.IO presence, direct call ringing, WebRTC signaling, and room chat handlers.
 */
function attachSignaling(io) {
  const rooms = new Map(); // roomId -> Map<socketId, username>
  const onlineUsers = new Map(); // socketId -> { socketId, userId, displayName, role, status }

  function broadcastPresence() {
    io.emit('presence:list', Array.from(onlineUsers.values()));
  }

  function leaveCurrentRoom(socket) {
    if (socket.roomId && rooms.has(socket.roomId)) {
      const roomUsers = rooms.get(socket.roomId);
      roomUsers.delete(socket.id);
      if (roomUsers.size === 0) {
        rooms.delete(socket.roomId);
      } else {
        socket.to(socket.roomId).emit('user-disconnected', { id: socket.id });
      }
      socket.leave(socket.roomId);
      socket.roomId = null;
    }

    const user = onlineUsers.get(socket.id);
    if (user) {
      user.status = 'online';
      broadcastPresence();
    }
  }

  io.on('connection', (socket) => {
    logger.debug('socket_connected', { socketId: socket.id });

    // Presence registration
    socket.on('presence:register', ({ userId, displayName, role = 'Caregiver' } = {}) => {
      const safeName = (typeof displayName === 'string' && displayName.trim()) || 'Guest';
      onlineUsers.set(socket.id, {
        socketId: socket.id,
        userId: userId || socket.id,
        displayName: safeName.slice(0, 60),
        role: String(role).slice(0, 30),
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

    // Direct Skype-style call invites & ringing
    socket.on('call:invite', ({ toSocketId, roomId, callerName } = {}) => {
      if (typeof toSocketId !== 'string' || !io.sockets.sockets.has(toSocketId) || !roomId) return;
      io.to(toSocketId).emit('call:incoming', {
        fromSocketId: socket.id,
        roomId: String(roomId).slice(0, 80),
        callerName: (typeof callerName === 'string' && callerName.trim()) || 'Caller',
      });
    });

    socket.on('call:accept', ({ toSocketId, roomId } = {}) => {
      if (typeof toSocketId !== 'string' || !io.sockets.sockets.has(toSocketId) || !roomId) return;
      io.to(toSocketId).emit('call:accepted-invite', {
        fromSocketId: socket.id,
        roomId: String(roomId).slice(0, 80),
      });
    });

    socket.on('call:decline', ({ toSocketId, reason = 'declined' } = {}) => {
      if (typeof toSocketId !== 'string' || !io.sockets.sockets.has(toSocketId)) return;
      io.to(toSocketId).emit('call:declined', {
        fromSocketId: socket.id,
        reason: String(reason).slice(0, 40),
      });
    });

    socket.on('call:cancel', ({ toSocketId } = {}) => {
      if (typeof toSocketId !== 'string' || !io.sockets.sockets.has(toSocketId)) return;
      io.to(toSocketId).emit('call:cancelled', {
        fromSocketId: socket.id,
      });
    });

    // Face detection broadcast (scoped to current room only)
    socket.on('face-detected', (data) => {
      if (socket.roomId) {
        socket.to(socket.roomId).emit('face-event', data);
      }
    });

    // WebRTC Signaling: Join Room
    socket.on('join-room', ({ roomId, username } = {}) => {
      if (!roomId || typeof roomId !== 'string') return;

      if (socket.roomId && socket.roomId !== roomId) {
        leaveCurrentRoom(socket);
      }

      socket.join(roomId);
      socket.roomId = roomId;
      socket.username = (typeof username === 'string' && username.trim()) || 'Guest';

      if (!rooms.has(roomId)) {
        rooms.set(roomId, new Map());
      }
      const roomUsers = rooms.get(roomId);
      roomUsers.set(socket.id, socket.username);

      const user = onlineUsers.get(socket.id);
      if (user) {
        user.status = 'in-call';
        broadcastPresence();
      }

      logger.info('room_joined', { socketId: socket.id, roomId, username: socket.username });

      const otherUsers = Array.from(roomUsers.entries())
        .filter(([id]) => id !== socket.id)
        .map(([id, name]) => ({ id, name }));

      socket.emit('all-users', otherUsers);

      socket.to(roomId).emit('user-joined', {
        callerId: socket.id,
        username: socket.username,
      });
    });

    // In-call text chat (strictly scoped to the room the socket has joined)
    socket.on('room:chat', ({ sender, text } = {}) => {
      const targetRoom = socket.roomId;
      const trimmed = typeof text === 'string' ? text.trim() : '';
      if (!targetRoom || !trimmed) return;

      io.to(targetRoom).emit('room:chat', {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        senderId: socket.id,
        sender: (typeof sender === 'string' && sender.trim()) || socket.username || 'Guest',
        text: trimmed.slice(0, 1000),
        timestamp: new Date().toISOString(),
      });
    });

    // WebRTC Signaling: Offer / Answer / ICE
    socket.on('call-user', ({ userToCall, signalData, from, callerName } = {}) => {
      if (!userToCall) return;
      io.to(userToCall).emit('incoming-call', {
        signal: signalData,
        from,
        callerName,
      });
    });

    socket.on('answer-call', ({ to, signal } = {}) => {
      if (!to) return;
      io.to(to).emit('call-accepted', { signal, from: socket.id });
    });

    socket.on('ice-candidate', ({ target, candidate } = {}) => {
      if (!target || !candidate) return;
      io.to(target).emit('ice-candidate', { candidate, from: socket.id });
    });

    socket.on('end-call', ({ to } = {}) => {
      if (to) {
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
