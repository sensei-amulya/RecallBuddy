const mongoose = require('mongoose');


const personSchema = new mongoose.Schema({
  // Scope records to a patient/care-circle
  patientId: {
    type: String,
    default: 'default',
    index: true,
  },

  // Display name of the person
  name: {
    type: String,
    required: true,
    trim: true,
  },

  // Primary face descriptor embedding (128-dimensional vector from face-api.js)
  embeddings: {
    type: [Number],
    required: true,
    validate: {
      validator: (arr) => arr.length === 128,
      message: 'Embeddings must be a 128-dimensional vector',
    },
  },

  // Additional angle descriptors (up to 10 128-dim vectors)
  angleEmbeddings: {
    type: [[Number]],
    default: [],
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

// Indexes for faster queries and sorting
personSchema.index({ name: 1 });
personSchema.index({ lastSeen: -1 });

module.exports = mongoose.model('Person', personSchema);
