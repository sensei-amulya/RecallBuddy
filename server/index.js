const path = require('path');
const fs = require('fs');
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { createServer } = require('http');
const { Server } = require('socket.io');
require('dotenv').config();

const apiRoutes = require('./routes/api');
const authRoutes = require('./routes/auth');
const { isLlmConfigured, getLlmStatus } = require('./services/llmService');
const { isSttConfigured } = require('./services/sttService');
const { isAuthRequired } = require('./utils/auth');
const logger = require('./utils/logger');
const requestContext = require('./middleware/requestContext');
const { createRateLimiter } = require('./middleware/rateLimit');
const { apiNotFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { attachSignaling } = require('./services/signalingService');

const app = express();
const httpServer = createServer(app);
const PORT = process.env.PORT || 5000;
const RAW_CORS_ORIGIN = process.env.CORS_ORIGIN || '*';
const CORS_ORIGIN =
  RAW_CORS_ORIGIN === '*'
    ? '*'
    : RAW_CORS_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean);

if (process.env.NODE_ENV === 'production') {
  if (RAW_CORS_ORIGIN === '*') {
    logger.warn('cors_wildcard_in_production', { message: 'Set CORS_ORIGIN to explicit domain(s) in production' });
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    logger.warn('jwt_secret_missing', { message: 'Set JWT_SECRET (>= 16 chars) in production' });
  }
}

// Trust reverse proxy (Render/Railway/Fly/Nginx) when enabled or in production
if (process.env.TRUST_PROXY === 'true' || process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Optional HTTPS enforcement behind reverse proxy
if (process.env.HTTPS_REDIRECT === 'true') {
  app.use((req, res, next) => {
    if (req.headers['x-forwarded-proto'] === 'http') {
      return res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
    }
    return next();
  });
}

// Disable Express fingerprint header
app.disable('x-powered-by');

// Socket.IO for real-time communication
const io = new Server(httpServer, {
  cors: {
    origin: CORS_ORIGIN,
    methods: ['GET', 'POST'],
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

// Security headers
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=(self)');
  next();
});

// Middleware
app.use(cors({ origin: CORS_ORIGIN }));
app.use(requestContext);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Rate-limit API routes (configurable via env)
const apiLimiter = createRateLimiter({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX) || 180,
});

// API Routes
app.use('/api/auth', apiLimiter, authRoutes);
app.use('/api', apiLimiter, apiRoutes);
app.use('/api/{*splat}', apiNotFoundHandler);

// Health check
app.get('/health', (req, res) => {
  const dbConnected = mongoose.connection.readyState === 1;
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: Math.round(process.uptime()),
    database: dbConnected ? 'connected' : 'in-memory',
    llm: isLlmConfigured() ? 'configured' : 'fallback',
    llmProviders: getLlmStatus().providers,
    stt: isSttConfigured() ? 'configured' : 'browser-only',
    authRequired: isAuthRequired(),
    turnConfigured: Boolean(process.env.TURN_URL),
  });
});

// Serve built frontend in production (when client/dist exists)
const clientDistPath = path.resolve(__dirname, '../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath, { maxAge: '1d' }));
  app.get('/{*splat}', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Centralized error handler (must be registered after routes)
app.use(errorHandler);

// Socket.IO connection handling, Presence & WebRTC Signaling
attachSignaling(io);

// MongoDB connection
const MONGODB_URI = process.env.MONGODB_URI || 'mongodb://localhost:27017/recallbuddy';

// Disable buffering so queries fail gracefully/immediately if not connected
mongoose.set('bufferCommands', false);

async function startServer() {
  // Start HTTP server on 0.0.0.0 for local network accessibility
  await new Promise((resolve) => {
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(`🚀 Server running on http://0.0.0.0:${PORT}`);
      console.log(`📡 WebSocket & WebRTC Signaling server ready`);
      resolve();
    });
  });

  // Connect to MongoDB asynchronously without blocking server start
  mongoose
    .connect(MONGODB_URI, {
      serverSelectionTimeoutMS: 2000,
    })
    .then(() => {
      console.log('✅ Connected to MongoDB');
    })
    .catch((err) => {
      console.warn('⚠️ MongoDB connection error:', err.message);
      console.log('💡 Running in DUMMY mode (in-memory persistence fallback).');
    });
}

function shutdown(signal) {
  console.log(`\n🛑 Received ${signal}. Shutting down gracefully...`);
  io.close();
  httpServer.close(async () => {
    if (mongoose.connection.readyState === 1) {
      await mongoose.connection.close();
    }
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 5000).unref();
}

if (require.main === module) {
  startServer();
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

module.exports = { app, httpServer, io, startServer };
