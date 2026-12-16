const express = require('express');
const router = express.Router();
const personStore = require('../services/personStore');
const callHistoryStore = require('../services/callHistoryStore');
const { findBestMatch } = require('../utils/similarity');
const { generateContextReminder, generateSummary, invalidateCache } = require('../services/llmService');
const { AppError } = require('../middleware/errorHandler');

/**
 * Validate a 128-dimensional face embedding vector.
 */
function isValidEmbedding(embedding) {
  return (
    Array.isArray(embedding) &&
    embedding.length === 128 &&
    embedding.every((val) => typeof val === 'number' && Number.isFinite(val))
  );
}

/**
 * Wrap async route handlers so errors flow cleanly to errorHandler.
 */
const asyncHandler = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/**
 * POST /api/identify-face
 * Receives a face embedding, finds the best match in storage,
 * and returns identity + contextual memory summary.
 */
router.post(
  '/identify-face',
  asyncHandler(async (req, res) => {
    const { embedding, currentInteraction } = req.body;

    if (!isValidEmbedding(embedding)) {
      throw new AppError('Valid 128-dimensional embedding array required', 400, 'INVALID_EMBEDDING');
    }

    const people = await personStore.getAllWithEmbeddings();
    const isDummy = !personStore.isDbConnected();

    if (people.length === 0) {
      return res.json({
        identified: false,
        person: null,
        contextReminder: 'No known people in memory yet. Use the Register panel to add someone!',
        isDummy,
      });
    }

    const { match, similarity } = findBestMatch(embedding, people);

    if (match) {
      await personStore.recordSighting(match);

      const safeInteraction = typeof currentInteraction === 'string' ? currentInteraction.slice(0, 1000) : '';
      const contextReminder = await generateContextReminder(
        match.name,
        match.conversations || [],
        match.summary,
        safeInteraction
      );

      return res.json({
        identified: true,
        person: {
          id: (match._id || match.tempId).toString(),
          name: match.name,
          relationship: match.relationship,
          summary: match.summary,
          lastSeen: match.lastSeen,
          meetingCount: match.meetingCount,
          photoUrl: match.photoUrl,
        },
        similarity: Number(similarity.toFixed(4)),
        contextReminder,
        isDummy,
      });
    }

    return res.json({
      identified: false,
      person: null,
      contextReminder: 'Unknown person detected.',
      similarity: Number(similarity.toFixed(4)),
      isDummy,
    });
  })
);

/**
 * POST /api/register-face
 * Registers a new person with their face embedding.
 */
router.post(
  '/register-face',
  asyncHandler(async (req, res) => {
    const { name, embedding, relationship, photoUrl } = req.body;
    const trimmedName = typeof name === 'string' ? name.trim() : '';

    if (!trimmedName || trimmedName.length > 100) {
      throw new AppError('Valid name (1-100 characters) is required', 400, 'INVALID_NAME');
    }

    if (!isValidEmbedding(embedding)) {
      throw new AppError('Valid 128-dimensional embedding array is required', 400, 'INVALID_EMBEDDING');
    }

    const safeRelationship =
      typeof relationship === 'string' && relationship.trim()
        ? relationship.trim().slice(0, 60)
        : 'Unknown';

    const savedPerson = await personStore.create({
      name: trimmedName,
      embeddings: embedding,
      relationship: safeRelationship,
      summary: `${trimmedName} — newly registered (${safeRelationship}).`,
      photoUrl: typeof photoUrl === 'string' ? photoUrl.slice(0, 500) : '',
    });

    const isDummy = !personStore.isDbConnected();

    res.status(201).json({
      message: `${trimmedName} registered successfully${isDummy ? ' (Local Persistence)' : ''}`,
      person: {
        id: (savedPerson._id || savedPerson.tempId).toString(),
        name: savedPerson.name,
        relationship: savedPerson.relationship,
      },
      isDummy,
    });
  })
);

/**
 * POST /api/store-conversation
 * Stores a conversation log for a person and updates summary every 3 entries.
 */
router.post(
  '/store-conversation',
  asyncHandler(async (req, res) => {
    const { personId, text } = req.body;
    const trimmedText = typeof text === 'string' ? text.trim() : '';

    if (!personId || !trimmedText) {
      throw new AppError('personId and non-empty text are required', 400, 'INVALID_INPUT');
    }

    if (trimmedText.length > 5000) {
      throw new AppError('Conversation text exceeds 5000 character limit', 400, 'TEXT_TOO_LONG');
    }

    const person = await personStore.findById(personId);
    if (!person) {
      throw new AppError('Person not found', 404, 'PERSON_NOT_FOUND');
    }

    if (!person.conversations) person.conversations = [];
    person.conversations.push({ text: trimmedText, timestamp: new Date().toISOString() });

    invalidateCache(person.name);

    if (person.conversations.length % 3 === 0) {
      person.summary = await generateSummary(person.name, person.conversations, person.relationship);
    }

    await personStore.saveRecord(person);

    res.json({
      message: 'Conversation stored',
      conversationCount: person.conversations.length,
      summary: person.summary,
      isDummy: !personStore.isDbConnected(),
    });
  })
);

/**
 * GET /api/get-context/:id
 * Returns full context (summary + recent conversations) for a known person.
 */
router.get(
  '/get-context/:id',
  asyncHandler(async (req, res) => {
    const person = await personStore.findById(req.params.id);
    if (!person) {
      throw new AppError('Person not found', 404, 'PERSON_NOT_FOUND');
    }

    res.json({
      person: personStore.formatSummary(person),
      isDummy: !personStore.isDbConnected(),
    });
  })
);

/**
 * GET /api/people
 * Lists all registered people (without 128-dim embeddings).
 */
router.get(
  '/people',
  asyncHandler(async (req, res) => {
    const people = await personStore.listSummaries();
    res.json(people);
  })
);

/**
 * PUT /api/people/:id
 * Update a person's name or relationship.
 */
router.put(
  '/people/:id',
  asyncHandler(async (req, res) => {
    const { name, relationship } = req.body;
    const person = await personStore.findById(req.params.id);

    if (!person) {
      throw new AppError('Person not found', 404, 'PERSON_NOT_FOUND');
    }

    const oldName = person.name;

    if (typeof name === 'string' && name.trim()) {
      if (name.trim().length > 100) {
        throw new AppError('Name must be 100 characters or fewer', 400, 'INVALID_NAME');
      }
      person.name = name.trim();
    }

    if (typeof relationship === 'string' && relationship.trim()) {
      person.relationship = relationship.trim().slice(0, 60);
    }

    await personStore.saveRecord(person);
    invalidateCache(oldName);
    invalidateCache(person.name);

    res.json({ message: 'Person updated', person: personStore.formatSummary(person) });
  })
);

/**
 * DELETE /api/people/:id
 * Remove a person from storage.
 */
router.delete(
  '/people/:id',
  asyncHandler(async (req, res) => {
    const deleted = await personStore.deleteById(req.params.id);
    if (!deleted) {
      throw new AppError('Person not found', 404, 'PERSON_NOT_FOUND');
    }

    invalidateCache(deleted.name);
    res.json({ message: 'Person deleted' });
  })
);

/**
 * GET /api/ice-servers
 * Returns STUN + optional TURN server configuration for WebRTC.
 */
router.get('/ice-servers', (req, res) => {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL,
      ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
      ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
    });
  }

  res.json({ iceServers });
});

/**
 * GET /api/calls
 * List recent video call history records.
 */
router.get('/calls', (req, res) => {
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  res.json(callHistoryStore.list(limit));
});

/**
 * POST /api/calls
 * Save a completed call record (participants, duration, identified faces, summary).
 */
router.post('/calls', (req, res) => {
  const { roomId, callerName, participants, startedAt, endedAt, durationSec, identifiedNames, transcriptSummary } = req.body || {};
  const record = callHistoryStore.create({
    roomId,
    callerName,
    participants,
    startedAt,
    endedAt,
    durationSec,
    identifiedNames,
    transcriptSummary,
  });
  res.status(201).json(record);
});

/**
 * DELETE /api/calls/:id
 * Remove a call history entry.
 */
router.delete('/calls/:id', (req, res) => {
  const deleted = callHistoryStore.deleteById(req.params.id);
  if (!deleted) {
    throw new AppError('Call record not found', 404, 'CALL_NOT_FOUND');
  }
  res.json({ message: 'Call record deleted' });
});

module.exports = router;
