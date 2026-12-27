const mongoose = require('mongoose');

const callRecordSchema = new mongoose.Schema(
  {
    patientId: {
      type: String,
      default: 'default',
      index: true,
    },
    roomId: {
      type: String,
      required: true,
      trim: true,
    },
    callerName: {
      type: String,
      default: 'User',
      trim: true,
    },
    participants: {
      type: [String],
      default: [],
    },
    startedAt: {
      type: Date,
      default: Date.now,
    },
    endedAt: {
      type: Date,
      default: Date.now,
    },
    durationSec: {
      type: Number,
      default: 0,
    },
    identifiedNames: {
      type: [String],
      default: [],
    },
    transcriptSummary: {
      type: String,
      default: '',
    },
  },
  { timestamps: true }
);

callRecordSchema.index({ patientId: 1, startedAt: -1 });

module.exports = mongoose.model('CallRecord', callRecordSchema);
