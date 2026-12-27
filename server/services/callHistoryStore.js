const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const CallRecord = require('../models/CallRecord');
const logger = require('../utils/logger');

const DEFAULT_CALLS_PATH = path.resolve(__dirname, '../data/calls.json');
const MAX_CALL_RECORDS = 200;

class CallHistoryStore {
  constructor(storePath = process.env.CALL_HISTORY_PATH || DEFAULT_CALLS_PATH) {
    this.storePath = storePath;
    this.calls = this._loadFromDisk();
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
      logger.warn('call_history_load_failed', { path: this.storePath, error: err.message });
      return [];
    }
  }

  _persistToDisk() {
    if (!this.storePath) return;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.storePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.calls, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      logger.warn('call_history_persist_failed', { path: this.storePath, error: err.message });
    }
  }

  _formatDoc(doc) {
    const plain = doc.toObject ? doc.toObject() : { ...doc };
    const id = (plain._id || plain.id || '').toString();
    return {
      ...plain,
      id,
      _id: id,
    };
  }

  _sanitizeRecord({
    patientId = 'default',
    roomId,
    callerName,
    participants = [],
    startedAt,
    endedAt,
    durationSec = 0,
    identifiedNames = [],
    transcriptSummary = '',
  }) {
    return {
      patientId: String(patientId || 'default').slice(0, 80),
      roomId: String(roomId || 'caregiver-room').slice(0, 80),
      callerName: String(callerName || 'User').slice(0, 80),
      participants: Array.isArray(participants)
        ? participants.slice(0, 20).map((p) => String(p).slice(0, 80))
        : [],
      startedAt: startedAt || new Date().toISOString(),
      endedAt: endedAt || new Date().toISOString(),
      durationSec: Math.max(0, Number(durationSec) || 0),
      identifiedNames: Array.isArray(identifiedNames)
        ? identifiedNames.slice(0, 20).map((n) => String(n).slice(0, 80))
        : [],
      transcriptSummary: String(transcriptSummary || '').slice(0, 2000),
    };
  }

  // Synchronous methods (JSON-backed, kept for backward compatibility)
  list(limit = 50, patientId = null) {
    return [...this.calls]
      .filter((c) => !patientId || (c.patientId || 'default') === patientId)
      .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
      .slice(0, limit);
  }

  create(payload) {
    const record = {
      id: `call_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      ...this._sanitizeRecord(payload || {}),
    };

    this.calls.unshift(record);
    if (this.calls.length > MAX_CALL_RECORDS) {
      this.calls = this.calls.slice(0, MAX_CALL_RECORDS);
    }
    this._persistToDisk();
    return record;
  }

  deleteById(id, patientId = null) {
    const idx = this.calls.findIndex(
      (c) => c.id === id && (!patientId || (c.patientId || 'default') === patientId)
    );
    if (idx === -1) return null;
    const [removed] = this.calls.splice(idx, 1);
    this._persistToDisk();
    return removed;
  }

  // Unified async methods (MongoDB when connected, JSON fallback otherwise)
  async listAsync(limit = 50, patientId = null) {
    if (this.isDbConnected()) {
      try {
        const filter = patientId ? { patientId } : {};
        const docs = await CallRecord.find(filter).sort({ startedAt: -1 }).limit(limit);
        return docs.map((d) => this._formatDoc(d));
      } catch (err) {
        logger.warn('db_call_list_failed_fallback', { error: err.message });
      }
    }
    return this.list(limit, patientId);
  }

  async createAsync(payload) {
    const sanitized = this._sanitizeRecord(payload || {});
    if (this.isDbConnected()) {
      try {
        const doc = new CallRecord(sanitized);
        const saved = await doc.save();
        return this._formatDoc(saved);
      } catch (err) {
        logger.warn('db_call_create_failed_fallback', { error: err.message });
      }
    }
    return this.create(sanitized);
  }

  async deleteByIdAsync(id, patientId = null) {
    if (this.isDbConnected() && typeof id === 'string' && !id.startsWith('call_')) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      try {
        const filter = patientId ? { _id: id, patientId } : { _id: id };
        const deleted = await CallRecord.findOneAndDelete(filter);
        return deleted ? this._formatDoc(deleted) : null;
      } catch (err) {
        logger.warn('db_call_delete_failed_fallback', { error: err.message });
      }
    }
    return this.deleteById(id, patientId);
  }
}

module.exports = new CallHistoryStore();
module.exports.CallHistoryStore = CallHistoryStore;
