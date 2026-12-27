const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');
const Person = require('../models/Person');
const logger = require('../utils/logger');
const { cosineSimilarity, getPersonEmbeddings } = require('../utils/similarity');

const DEFAULT_STORE_PATH = path.resolve(__dirname, '../data/people.json');
const MAX_ANGLE_EMBEDDINGS = 10;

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
    const angleCount = getPersonEmbeddings(plain).length;
    delete plain.embeddings;
    delete plain.angleEmbeddings;
    return {
      ...plain,
      _id: id,
      id,
      angleCount,
    };
  }

  async getAllWithEmbeddings(patientId = null) {
    const filter = patientId ? { patientId } : {};
    if (this.isDbConnected()) {
      try {
        return await Person.find(filter)
          .select('patientId name relationship summary lastSeen meetingCount photoUrl embeddings angleEmbeddings conversations')
          .lean();
      } catch (err) {
        logger.warn('db_query_failed_fallback', { error: err.message });
      }
    }
    if (!patientId) return this.fallbackPeople;
    return this.fallbackPeople.filter((p) => (p.patientId || 'default') === patientId);
  }

  async listSummaries(patientId = null) {
    const filter = patientId ? { patientId } : {};
    if (this.isDbConnected()) {
      try {
        const docs = await Person.find(filter).select('-embeddings -angleEmbeddings').sort({ lastSeen: -1 });
        return docs.map((d) => this.formatSummary(d));
      } catch (err) {
        logger.warn('db_list_failed_fallback', { error: err.message });
      }
    }
    return [...this.fallbackPeople]
      .filter((p) => !patientId || (p.patientId || 'default') === patientId)
      .sort((a, b) => new Date(b.lastSeen) - new Date(a.lastSeen))
      .map((p) => this.formatSummary(p));
  }

  async findById(id, patientId = null) {
    if (!id || typeof id !== 'string') return null;

    if (this.isDbConnected() && !id.startsWith('temp_')) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const doc = await Person.findById(id);
      if (!doc) return null;
      if (patientId && (doc.patientId || 'default') !== patientId) return null;
      return doc;
    }

    const found = this.fallbackPeople.find((p) => p.tempId === id || p._id?.toString() === id) || null;
    if (!found) return null;
    if (patientId && (found.patientId || 'default') !== patientId) return null;
    return found;
  }

  async create({ name, embeddings, angleEmbeddings = [], relationship, summary, photoUrl, patientId = 'default' }) {
    const safePhotoUrl =
      typeof photoUrl === 'string' && /^(https?:\/\/|data:image\/)/i.test(photoUrl.trim())
        ? photoUrl.trim().slice(0, 500)
        : '';

    const sanitizedAngles = Array.isArray(angleEmbeddings)
      ? angleEmbeddings.slice(0, MAX_ANGLE_EMBEDDINGS - 1)
      : [];

    const personData = {
      patientId: patientId || 'default',
      name,
      embeddings,
      angleEmbeddings: sanitizedAngles,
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

  async addAngleEmbedding(person, newEmbedding) {
    const existing = getPersonEmbeddings(person, newEmbedding.length);
    const isNearDuplicate = existing.some((vec) => cosineSimilarity(vec, newEmbedding) > 0.985);
    if (isNearDuplicate) {
      return { added: false, angleCount: existing.length, reason: 'duplicate' };
    }

    if (!Array.isArray(person.angleEmbeddings)) {
      person.angleEmbeddings = [];
    }

    if (existing.length >= MAX_ANGLE_EMBEDDINGS) {
      person.angleEmbeddings.shift();
    }
    person.angleEmbeddings.push(newEmbedding);
    await this.saveRecord(person);
    return { added: true, angleCount: getPersonEmbeddings(person, newEmbedding.length).length };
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

  async deleteById(id, patientId = null) {
    if (!id || typeof id !== 'string') return null;

    if (this.isDbConnected() && !id.startsWith('temp_')) {
      if (!mongoose.Types.ObjectId.isValid(id)) return null;
      const filter = patientId ? { _id: id, patientId } : { _id: id };
      return Person.findOneAndDelete(filter);
    }

    const idx = this.fallbackPeople.findIndex(
      (p) => (p.tempId === id || p._id?.toString() === id) && (!patientId || (p.patientId || 'default') === patientId)
    );
    if (idx === -1) return null;
    const [removed] = this.fallbackPeople.splice(idx, 1);
    this._persistToDisk();
    return removed;
  }
}

module.exports = new PersonStore();
module.exports.PersonStore = PersonStore;
