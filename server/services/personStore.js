const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Person = require('../models/Person');
const logger = require('../utils/logger');

const DEFAULT_STORE_PATH = path.resolve(__dirname, '../data/people.json');

class PersonStore {
  constructor(storePath = process.env.FALLBACK_STORE_PATH || DEFAULT_STORE_PATH) {
    this.storePath = storePath;
    this.fallbackPeople = this._loadFromDisk();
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
      logger.warn('fallback_store_load_failed', { path: this.storePath, error: err.message });
      return [];
    }
  }

  _persistToDisk() {
    if (!this.storePath) return;
    try {
      const dir = path.dirname(this.storePath);
      fs.mkdirSync(dir, { recursive: true });
      const tmpPath = `${this.storePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(this.fallbackPeople, null, 2), 'utf8');
      fs.renameSync(tmpPath, this.storePath);
    } catch (err) {
      logger.warn('fallback_store_persist_failed', { path: this.storePath, error: err.message });
    }
  }

  formatSummary(person) {
    const plain = person.toObject ? person.toObject() : { ...person };
    const id = (plain._id || plain.tempId || plain.id || '').toString();
    delete plain.embeddings;
    return {
      ...plain,
      _id: id,
      id,
    };
  }

  async getAllWithEmbeddings() {
    if (this.isDbConnected()) {
      try {
        return await Person.find({})
          .select('name relationship summary lastSeen meetingCount photoUrl embeddings conversations')
          .lean();
      } catch (err) {
        logger.warn('db_query_failed_fallback', { error: err.message });
      }
    }
    return this.fallbackPeople;
  }

  async listSummaries() {
    if (this.isDbConnected()) {
      try {
        const docs = await Person.find({}).select('-embeddings').sort({ lastSeen: -1 });
        return docs.map((d) => this.formatSummary(d));
      } catch (err) {
        logger.warn('db_list_failed_fallback', { error: err.message });
      }
    }
    return [...this.fallbackPeople]
      .sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen))
      .map((p) => this.formatSummary(p));
  }

  async findById(id) {
    if (!id || typeof id !== 'string') return null;

    if (this.isDbConnected() && !id.startsWith('temp_')) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      return Person.findById(id);
    }

    return this.fallbackPeople.find((p) => p.tempId === id || p._id?.toString() === id) || null;
  }

  async create({ name, embeddings, relationship, summary, photoUrl }) {
    const safePhotoUrl =
      typeof photoUrl === 'string' && /^(https?:\/\/|data:image\/)/i.test(photoUrl.trim())
        ? photoUrl.trim().slice(0, 500)
        : '';

    const personData = {
      name,
      embeddings,
      relationship: relationship || 'Unknown',
      summary: summary || `${name} — newly registered (${relationship || 'Unknown'}).`,
      photoUrl: safePhotoUrl,
      conversations: [],
      meetingCount: 1,
      lastSeen: new Date().toISOString(),
    };

    if (this.isDbConnected()) {
      try {
        const doc = new Person(personData);
        return await doc.save();
      } catch (err) {
        logger.warn('db_create_failed_fallback', { error: err.message });
      }
    }

    personData.tempId = `temp_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
    this.fallbackPeople.push(personData);
    this._persistToDisk();
    return personData;
  }

  async recordSighting(person) {
    const now = new Date();
    if (this.isDbConnected() && person._id) {
      try {
        await Person.updateOne(
          { _id: person._id },
          { $set: { lastSeen: now }, $inc: { meetingCount: 1 } }
        );
        person.lastSeen = now;
        person.meetingCount = (person.meetingCount || 0) + 1;
        return;
      } catch (err) {
        logger.warn('db_sighting_save_failed', { error: err.message });
      }
    }

    person.lastSeen = now.toISOString();
    person.meetingCount = (person.meetingCount || 1) + 1;
    this._persistToDisk();
  }

  async saveRecord(person) {
    if (this.isDbConnected() && person.save) {
      await person.save();
      return;
    }
    this._persistToDisk();
  }

  async deleteById(id) {
    if (!id || typeof id !== 'string') return null;

    if (this.isDbConnected() && !id.startsWith('temp_')) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      return Person.findByIdAndDelete(id);
    }

    const idx = this.fallbackPeople.findIndex((p) => p.tempId === id || p._id?.toString() === id);
    if (idx === -1) return null;
    const [removed] = this.fallbackPeople.splice(idx, 1);
    this._persistToDisk();
    return removed;
  }
}

module.exports = new PersonStore();
module.exports.PersonStore = PersonStore;
