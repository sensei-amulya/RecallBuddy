const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const logger = require('../utils/logger');

const DEFAULT_CALLS_PATH = path.resolve(__dirname, '../data/calls.json');
const MAX_CALL_RECORDS = 200;

class CallHistoryStore {
  constructor(storePath = process.env.CALL_HISTORY_PATH || DEFAULT_CALLS_PATH) {
    this.storePath = storePath;
    this.calls = this._loadFromDisk();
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

  list(limit = 50) {
    return [...this.calls]
      .sort((a, b) => new Date(b.startedAt) - new Date(a.startedAt))
      .slice(0, limit);
  }

  create({ roomId, callerName, participants = [], startedAt, endedAt, durationSec = 0, identifiedNames = [], transcriptSummary = '' }) {
    const record = {
      id: `call_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
      roomId: String(roomId || 'caregiver-room').slice(0, 80),
      callerName: String(callerName || 'User').slice(0, 80),
      participants: Array.isArray(participants) ? participants.slice(0, 20).map((p) => String(p).slice(0, 80)) : [],
      startedAt: startedAt || new Date().toISOString(),
      endedAt: endedAt || new Date().toISOString(),
      durationSec: Math.max(0, Number(durationSec) || 0),
      identifiedNames: Array.isArray(identifiedNames) ? identifiedNames.slice(0, 20).map((n) => String(n).slice(0, 80)) : [],
      transcriptSummary: String(transcriptSummary || '').slice(0, 2000),
    };

    this.calls.unshift(record);
    if (this.calls.length > MAX_CALL_RECORDS) {
      this.calls = this.calls.slice(0, MAX_CALL_RECORDS);
    }
    this._persistToDisk();
    return record;
  }

  deleteById(id) {
    const idx = this.calls.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const [removed] = this.calls.splice(idx, 1);
    this._persistToDisk();
    return removed;
  }
}

module.exports = new CallHistoryStore();
module.exports.CallHistoryStore = CallHistoryStore;
