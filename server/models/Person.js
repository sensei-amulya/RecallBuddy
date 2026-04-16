const mongoose = require('mongoose');

/**
 * Person Schema
 * Stores face embeddings, conversation history, and LLM-generated summaries
 * for each known individual in the system.
 */
const personSchema = new mongoose.Schema({
  // Display name of the person
  name: {
    type: String,
    required: true,
    trim: true,
  },

  // Face descriptor embedding (128-dimensional vector from face-api.js)
  embeddings: {
    type: [Number],
    required: true,
    validate: {
      validator: (arr) => arr.length === 128,
      message: 'Embeddings must be a 128-dimensional vector',
    },
  },

  // Array of conversation logs with this person
  conversations: [{
    text: { type: String, required: true },
    timestamp: { type: Date, default: Date.now },
  }],

  // LLM-generated summary of relationship context
  summary: {
    type: String,
    default: '',
  },

  // Relationship label (e.g., "Family", "Friend", "Doctor")
  relationship: {
    type: String,
    default: 'Unknown',
  },

  // Optional photo URL for display
  photoUrl: {
    type: String,
    default: '',
  },

  // Last time this person was seen
  lastSeen: {
    type: Date,
    default: Date.now,
  },

  // Number of times this person has been recognized
  meetingCount: {
    type: Number,
    default: 1,
  },
}, {
  timestamps: true, // adds createdAt and updatedAt
});

// Index for faster queries
personSchema.index({ name: 1 });

module.exports = mongoose.model('Person', personSchema);
