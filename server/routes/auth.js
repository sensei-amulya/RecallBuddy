const express = require('express');
const router = express.Router();
const userStore = require('../services/userStore');
const { signToken } = require('../utils/auth');
const { attachAuth, requireAuth } = require('../middleware/auth');
const { AppError } = require('../middleware/errorHandler');

const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function buildTokenResponse(user) {
  const token = signToken({
    sub: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    patientId: user.patientId,
  });
  return { token, user };
}

router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { username, password, displayName, role, patientId } = req.body || {};
    const cleanUsername = typeof username === 'string' ? username.trim().toLowerCase() : '';

    if (!cleanUsername || cleanUsername.length < 3 || cleanUsername.length > 50) {
      throw new AppError('Username must be 3 to 50 characters', 400, 'INVALID_USERNAME');
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 128) {
      throw new AppError('Password must be 6 to 128 characters', 400, 'INVALID_PASSWORD');
    }

    const user = await userStore.createUser({
      username: cleanUsername,
      password,
      displayName: displayName || cleanUsername,
      role: role === 'Patient' ? 'Patient' : 'Caregiver',
      patientId,
    });

    res.status(201).json(buildTokenResponse(user));
  })
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      throw new AppError('Username and password are required', 400, 'INVALID_CREDENTIALS');
    }

    const user = await userStore.authenticate(username, password);
    if (!user) {
      throw new AppError('Invalid username or password', 401, 'INVALID_CREDENTIALS');
    }

    res.json(buildTokenResponse(user));
  })
);

router.get(
  '/me',
  attachAuth,
  requireAuth(true),
  (req, res) => {
    res.json({ user: req.user });
  }
);

module.exports = router;
