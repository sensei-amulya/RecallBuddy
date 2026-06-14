const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Person = require('../models/Person');
const { findBestMatch } = require('../utils/similarity');
const { generateContextReminder, generateSummary } = require('../services/llmService');

// In-memory fallback for DUMMY MODE (no database)
let inMemoryPeople = [];

/**
 * Helper to check if DB is connected
 */
const isDbConnected = () => mongoose.connection.readyState === 1;

/**
 * POST /api/identify-face
 * Receives a face embedding, finds the best match in the database,
 * and returns identity + contextual memory summary.
 */
router.post('/identify-face', async (req, res) => {
  try {
    const { embedding, currentInteraction } = req.body;

    if (!embedding || !Array.isArray(embedding)) {
      return res.status(400).json({ error: 'Valid embedding array required' });
    }

    // Get people from DB or in-memory fallback
    let people = [];
    if (isDbConnected()) {
      try {
        people = await Person.find({});
      } catch (err) {
        console.warn('DB query failed, falling back to in-memory');
        people = inMemoryPeople;
      }
    } else {
      people = inMemoryPeople;
    }

    if (people.length === 0) {
      return res.json({
        identified: false,
        person: null,
        contextReminder: 'No known people in memory yet. Use the Register panel to add someone!',
        isDummy: !isDbConnected(),
      });
    }

    // Find best matching person using cosine similarity
    const { match, similarity } = findBestMatch(embedding, people);

    if (match) {
      // Update last seen and meeting count (if possible)
      if (isDbConnected() && match._id) {
        try {
          match.lastSeen = new Date();
          match.meetingCount += 1;
          await match.save();
        } catch (e) {
          console.warn('Could not save seen status to DB');
        }
      } else {
        match.lastSeen = new Date();
        match.meetingCount = (match.meetingCount || 1) + 1;
      }

      // Generate LLM contextual reminder (requires Groq/OpenAI key)
      const contextReminder = await generateContextReminder(
        match.name,
        match.conversations || [],
        match.summary,
        currentInteraction || ''
      );

      return res.json({
        identified: true,
        person: {
          id: match._id || match.tempId,
          name: match.name,
          relationship: match.relationship,
          summary: match.summary,
          lastSeen: match.lastSeen,
          meetingCount: match.meetingCount,
          photoUrl: match.photoUrl,
        },
        similarity: similarity.toFixed(4),
        contextReminder,
        isDummy: !isDbConnected(),
      });
    }

    return res.json({
      identified: false,
      person: null,
      contextReminder: 'Unknown person detected.',
      similarity: similarity.toFixed(4),
      isDummy: !isDbConnected(),
    });
  } catch (error) {
    console.error('Identify Face Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/register-face
 * Registers a new person with their face embedding.
 */
router.post('/register-face', async (req, res) => {
  try {
    const { name, embedding, relationship } = req.body;

    if (!name || !embedding) {
      return res.status(400).json({ error: 'Name and embedding are required' });
    }

    const personData = {
      name,
      embeddings: embedding,
      relationship: relationship || 'Unknown',
      summary: `${name} — newly registered.`,
      conversations: [],
      meetingCount: 1,
      lastSeen: new Date(),
    };

    let savedPerson;

    if (isDbConnected()) {
      try {
        const person = new Person(personData);
        savedPerson = await person.save();
      } catch (err) {
        console.warn('DB save failed, falling back to in-memory');
        personData.tempId = `temp_${Date.now()}`;
        inMemoryPeople.push(personData);
        savedPerson = personData;
      }
    } else {
      personData.tempId = `temp_${Date.now()}`;
      inMemoryPeople.push(personData);
      savedPerson = personData;
    }

    res.status(201).json({
      message: `${name} registered successfully${isDbConnected() ? '' : ' (In-Memory Only)'}`,
      person: {
        id: savedPerson._id || savedPerson.tempId,
        name: savedPerson.name,
        relationship: savedPerson.relationship,
      },
      isDummy: !isDbConnected(),
    });
  } catch (error) {
    console.error('Register Face Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * POST /api/store-conversation
 */
router.post('/store-conversation', async (req, res) => {
  try {
    const { personId, text } = req.body;

    if (!personId || !text) {
      return res.status(400).json({ error: 'personId and text are required' });
    }

    let person;
    if (isDbConnected() && !personId.startsWith('temp_')) {
      person = await Person.findById(personId);
    } else {
      person = inMemoryPeople.find(p => p.tempId === personId || p._id?.toString() === personId);
    }

    if (!person) {
      return res.status(404).json({ error: 'Person not found' });
    }

    // Add conversation entry
    const entry = { text, timestamp: new Date() };
    if (!person.conversations) person.conversations = [];
    person.conversations.push(entry);

    // Update summary every few conversations
    if (person.conversations.length % 3 === 0) {
      const newSummary = await generateSummary(
        person.name,
        person.conversations,
        person.relationship
      );
      person.summary = newSummary;
    }

    if (isDbConnected() && person.save) {
      await person.save();
    }

    res.json({
      message: 'Conversation stored',
      conversationCount: person.conversations.length,
      summary: person.summary,
      isDummy: !isDbConnected(),
    });
  } catch (error) {
    console.error('Store Conversation Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * GET /api/people
 */
router.get('/people', async (req, res) => {
  try {
    let people = [];
    if (isDbConnected()) {
      try {
        people = await Person.find({}).select('-embeddings').sort({ lastSeen: -1 });
      } catch (e) {
        people = inMemoryPeople.map(({ embeddings, ...p }) => p);
      }
    } else {
      // Return in-memory but hide embeddings for the list view
      people = inMemoryPeople.map(({ embeddings, ...p }) => p);
    }
    res.json(people);
  } catch (error) {
    console.error('Get People Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * PUT /api/people/:id
 * Update a person's name or relationship.
 */
router.put('/people/:id', async (req, res) => {
  try {
    const { name, relationship } = req.body;
    const person = await Person.findById(req.params.id);
    if (!person) {
      return res.status(404).json({ error: 'Person not found' });
    }

    if (name) person.name = name;
    if (relationship) person.relationship = relationship;
    await person.save();

    res.json({ message: 'Person updated', person });
  } catch (error) {
    console.error('Update Person Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

/**
 * DELETE /api/people/:id
 * Remove a person from the database.
 */
router.delete('/people/:id', async (req, res) => {
  try {
    await Person.findByIdAndDelete(req.params.id);
    res.json({ message: 'Person deleted' });
  } catch (error) {
    console.error('Delete Person Error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
