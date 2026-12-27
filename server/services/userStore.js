const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const logger = require('../utils/logger');
const { hashPassword, verifyPassword } = require('../utils/auth');

const DEFAULT_USERS_PATH = path.resolve(__dirname, '../data/users.json');

class UserStore {
  constructor(storePath = process.env.USERS_STORE_PATH || DEFAULT_USERS_PATH) {
    this.storePath = storePath;
    this.fallbackUsers = this._loadFromDisk();
  }

  isDbConnected() {
    return mongoose.connection.readyState === 1;
  }

  _loadFromDisk() {
    if (!this.storePath) return [];
    try {
      if (!fs.existsSync(this.storePath)) return [];
      const raw = fs.readFileSync(this.storePath, 'utf8');
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      logger.warn('users_store_load_failed', { path: this.storePath, error: err.message });
      return [];
    }
  }

  _persistToDisk() {
    if (!this.storePath) return;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.storePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.fallbackUsers, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      logger.warn('users_store_persist_failed', { path: this.storePath, error: err.message });
    }
  }

  sanitize(user) {
    if (!user) return null;
    const plain = user.toObject ? user.toObject() : { ...user };
    const id = (plain._id || plain.id || '').toString();
    delete plain.passwordHash;
    return {
      id,
      username: plain.username,
      displayName: plain.displayName,
      role: plain.role,
      patientId: plain.patientId,
      createdAt: plain.createdAt,
    };
  }

  async findByUsername(username) {
    const normalized = String(username || '').trim().toLowerCase();
    if (!normalized) return null;

    if (this.isDbConnected()) {
      try {
        return await User.findOne({ username: normalized });
      } catch (err) {
        logger.warn('db_user_find_failed', { error: err.message });
      }
    }

    return this.fallbackUsers.find((u) => u.username === normalized) || null;
  }

  async findById(id) {
    if (!id || typeof id !== 'string') return null;

    if (this.isDbConnected() && !id.startsWith('usr_')) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      return User.findById(id);
    }

    return this.fallbackUsers.find((u) => u.id === id || u._id?.toString() === id) || null;
  }

  async createUser({ username, password, displayName, role = 'Caregiver', patientId }) {
    const normalized = String(username || '').trim().toLowerCase();
    const existing = await this.findByUsername(normalized);
    if (existing) {
      const err = new Error('Username already exists');
      err.statusCode = 409;
      err.code = 'USERNAME_EXISTS';
      throw err;
    }

    const safeRole = role === 'Patient' ? 'Patient' : 'Caregiver';
    const userId = `usr_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    const resolvedPatientId =
      (typeof patientId === 'string' && patientId.trim()) ||
      (safeRole === 'Patient' ? userId : 'default');

    const userData = {
      username: normalized,
      displayName: String(displayName || normalized).trim().slice(0, 80),
      role: safeRole,
      patientId: resolvedPatientId.slice(0, 80),
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
    };

    if (this.isDbConnected()) {
      try {
        const doc = new User(userData);
        const saved = await doc.save();
        return this.sanitize(saved);
      } catch (err) {
        logger.warn('db_user_create_failed', { error: err.message });
      }
    }

    userData.id = userId;
    this.fallbackUsers.push(userData);
    this._persistToDisk();
    return this.sanitize(userData);
  }

  async authenticate(username, password) {
    const user = await this.findByUsername(username);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      return null;
    }
    return this.sanitize(user);
  }
}

module.exports = new UserStore();
module.exports.UserStore = UserStore;
