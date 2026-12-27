const express = require('express');
const router = express.Router();
const personStore = require('../services/personStore');
const callHistoryStore = require('../services/callHistoryStore');
const { findBestMatch } = require('../utils/similarity');
const { generateContextReminder, generateSummary, invalidateCache, getLlmStatus } = require('../services/llmService');
const { transcribeAudio, isSttConfigured } = require('../services/sttService');
const metricsService = require('../services/metricsService');
const { attachAuth, requireAuth, requireRole, getScopePatientId } = require('../middleware/auth');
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

// Attach JWT user (if Authorization header is present) & enforce AUTH_REQUIRED when enabled
router.use(attachAuth);
router.use(requireAuth(false));

/**
 * POST /api/identify-face
 * Receives a face embedding, finds the best match in storage (multi-angle),
 * and returns identity + contextual memory summary.
 */
router.post(
  '/identify-face',
  asyncHandler(async (req, res) => {
    const { embedding, currentInteraction } = req.body;

    if (!isValidEmbedding(embedding)) {
      throw new AppError('Valid 128-dimensional embedding array required', 400, 'INVALID_EMBEDDING');
    }

    const patientId = getScopePatientId(req);
    const people = await personStore.getAllWithEmbeddings(patientId);
    const isDummy = !personStore.isDbConnected();

    if (people.length === 0) {
      metricsService.recordFaceIdentify(false);
      return res.json({
        identified: false,
        person: null,
        contextReminder: 'No known people in memory yet. Use the Register panel to add someone!',
        isDummy,
      });
    }

    const { match, similarity } = findBestMatch(embedding, people);

    if (match) {
      metricsService.recordFaceIdentify(true);
      await personStore.recordSighting(match);

      const safeInteraction = typeof currentInteraction === 'string' ? currentInteraction.slice(0, 1000) : '';
      const contextReminder = await generateContextReminder(
        match.name,
        match.conversations || [],
        match.summary,
        safeInteraction,
        match.relationship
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

    metricsService.recordFaceIdentify(false);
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
 * Registers a new person with one or multiple 128-dim face embeddings.
 */
router.post(
  '/register-face',
  asyncHandler(async (req, res) => {
    const { name, embedding, embeddings, angleEmbeddings, relationship, photoUrl } = req.body;
    const trimmedName = typeof name === 'string' ? name.trim() : '';

    if (!trimmedName || trimmedName.length > 100) {
      throw new AppError('Valid name (1-100 characters) is required', 400, 'INVALID_NAME');
    }

    // Support single `embedding` or array `embeddings` / `angleEmbeddings`
    let primaryEmbedding = null;
    let extraAngles = [];

    if (isValidEmbedding(embedding)) {
      primaryEmbedding = embedding;
      if (Array.isArray(angleEmbeddings)) {
        extraAngles = angleEmbeddings.filter(isValidEmbedding);
      }
    } else if (Array.isArray(embeddings) && embeddings.length > 0) {
      if (typeof embeddings[0] === 'number' && isValidEmbedding(embeddings)) {
        primaryEmbedding = embeddings;
      } else {
        const validList = embeddings.filter(isValidEmbedding);
        if (validList.length > 0) {
          primaryEmbedding = validList[0];
          extraAngles = validList.slice(1);
        }
      }
    }

    if (!primaryEmbedding) {
      throw new AppError('Valid 128-dimensional embedding array is required', 400, 'INVALID_EMBEDDING');
    }

    const safeRelationship =
      typeof relationship === 'string' && relationship.trim()
        ? relationship.trim().slice(0, 60)
        : 'Unknown';

    const savedPerson = await personStore.create({
      patientId: getScopePatientId(req),
      name: trimmedName,
      embeddings: primaryEmbedding,
      angleEmbeddings: extraAngles,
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
        angleCount: 1 + extraAngles.length,
      },
      isDummy,
    });
  })
);

/**
 * POST /api/people/:id/embeddings
 * Add an additional face angle embedding to an existing person.
 */
router.post(
  '/people/:id/embeddings',
  asyncHandler(async (req, res) => {
    const { embedding } = req.body || {};
    if (!isValidEmbedding(embedding)) {
      throw new AppError('Valid 128-dimensional embedding array is required', 400, 'INVALID_EMBEDDING');
    }

    const person = await personStore.findById(req.params.id, getScopePatientId(req));
    if (!person) {
      throw new AppError('Person not found', 404, 'PERSON_NOT_FOUND');
    }

    const result = await personStore.addAngleEmbedding(person, embedding);
    res.json({
      message: result.added ? 'Angle embedding added' : 'Similar angle already stored',
      ...result,
    });
  })
);

/**
 * POST /api/store-conversation
 * Stores a conversation log for a person and updates summary.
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

    const person = await personStore.findById(personId, getScopePatientId(req));
    if (!person) {
      throw new AppError('Person not found', 404, 'PERSON_NOT_FOUND');
    }

    if (!person.conversations) person.conversations = [];
    person.conversations.push({ text: trimmedText, timestamp: new Date().toISOString() });

    invalidateCache(person.name);

    if (person.conversations.length === 1 || person.conversations.length % 2 === 0) {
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
 * POST /api/stt/transcribe
 * Server-side Speech-to-Text endpoint (Groq/OpenAI Whisper with graceful fallback).
 * Supports dual-speaker attribution (`speaker`: 'Patient' | 'Caller' | name).
 */
router.post(
  '/stt/transcribe',
  asyncHandler(async (req, res) => {
    const { audioBase64, mimeType, speaker, language, transcriptHint, personId } = req.body || {};

    if (!audioBase64 && !transcriptHint) {
      throw new AppError('audioBase64 or transcriptHint is required', 400, 'INVALID_AUDIO');
    }

    if (typeof audioBase64 === 'string' && audioBase64.length > 8 * 1024 * 1024) {
      throw new AppError('Audio payload exceeds 8MB limit', 413, 'AUDIO_TOO_LARGE');
    }

    const result = await transcribeAudio({
      audioBase64: audioBase64 || '',
      mimeType: typeof mimeType === 'string' ? mimeType : 'audio/webm',
      speaker: typeof speaker === 'string' ? speaker : 'Speaker',
      language: typeof language === 'string' ? language : 'en',
      transcriptHint: typeof transcriptHint === 'string' ? transcriptHint : '',
    });

    if (personId && result.text) {
      const person = await personStore.findById(personId, getScopePatientId(req));
      if (person) {
        if (!person.conversations) person.conversations = [];
        person.conversations.push({
          text: `[${result.speaker}]: ${result.text}`,
          timestamp: new Date().toISOString(),
        });
        invalidateCache(person.name);
        await personStore.saveRecord(person);
      }
    }

    res.json(result);
  })
);

/**
 * GET /api/get-context/:id
 * Returns full context (summary + recent conversations) for a known person.
 */
router.get(
  '/get-context/:id',
  asyncHandler(async (req, res) => {
    const person = await personStore.findById(req.params.id, getScopePatientId(req));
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
    const people = await personStore.listSummaries(getScopePatientId(req));
    res.json(people);
  })
);

/**
 * PUT /api/people/:id
 * Update a person's name or relationship (Caregiver-only when authenticated).
 */
router.put(
  '/people/:id',
  requireRole('Caregiver'),
  asyncHandler(async (req, res) => {
    const { name, relationship } = req.body;
    const person = await personStore.findById(req.params.id, getScopePatientId(req));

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
 * Remove a person from storage (Caregiver-only when authenticated).
 */
router.delete(
  '/people/:id',
  requireRole('Caregiver'),
  asyncHandler(async (req, res) => {
    const deleted = await personStore.deleteById(req.params.id, getScopePatientId(req));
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
    const urls = process.env.TURN_URL.split(',').map((u) => u.trim()).filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({
        urls: urls.length === 1 ? urls[0] : urls,
        ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
        ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
      });
    }
  }

  res.json({ iceServers });
});

/**
 * GET /api/calls
 * List recent video call history records.
 */
router.get(
  '/calls',
  asyncHandler(async (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
    const calls = await callHistoryStore.listAsync(limit, getScopePatientId(req));
    res.json(calls);
  })
);

/**
 * POST /api/calls
 * Save a completed call record (participants, duration, identified faces, summary).
 */
router.post(
  '/calls',
  asyncHandler(async (req, res) => {
    const { roomId, callerName, participants, startedAt, endedAt, durationSec, identifiedNames, transcriptSummary } =
      req.body || {};
    const record = await callHistoryStore.createAsync({
      patientId: getScopePatientId(req),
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
  })
);

/**
 * DELETE /api/calls/:id
 * Remove a call history entry (Caregiver-only when authenticated).
 */
router.delete(
  '/calls/:id',
  requireRole('Caregiver'),
  asyncHandler(async (req, res) => {
    const deleted = await callHistoryStore.deleteByIdAsync(req.params.id, getScopePatientId(req));
    if (!deleted) {
      throw new AppError('Call record not found', 404, 'CALL_NOT_FOUND');
    }
    res.json({ message: 'Call record deleted' });
  })
);

/**
 * GET /api/stats
 * Aggregated caregiver dashboard statistics.
 */
router.get(
  '/stats',
  asyncHandler(async (req, res) => {
    const patientId = getScopePatientId(req);
    const people = await personStore.listSummaries(patientId);
    const calls = await callHistoryStore.listAsync(200, patientId);

    let totalConversations = 0;
    const relationshipBreakdown = {};
    for (const p of people) {
      totalConversations += Array.isArray(p.conversations) ? p.conversations.length : 0;
      const rel = p.relationship || 'Unknown';
      relationshipBreakdown[rel] = (relationshipBreakdown[rel] || 0) + 1;
    }

    res.json({
      totalPeople: people.length,
      totalConversations,
      totalCalls: calls.length,
      relationshipBreakdown,
      recentPeople: people.slice(0, 5),
    });
  })
);

/**
 * GET /api/metrics
 * Operational monitoring & telemetry endpoint (Caregiver-only when authenticated).
 */
router.get('/metrics', requireRole('Caregiver'), (req, res) => {
  const extra = {
    llm: getLlmStatus(),
    sttConfigured: isSttConfigured(),
  };

  if (req.query.format === 'prometheus' || req.headers.accept?.includes('text/plain')) {
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    return res.send(metricsService.toPrometheusText(extra));
  }

  return res.json(metricsService.getSnapshot(extra));
});

module.exports = router;
