const mongoose = require('mongoose');

const dropRequestSchema = new mongoose.Schema({
  token: {
    type: String,
    required: true,
    unique: true,
    index: true,
  },
  ownerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  folderId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Folder',
    default: null,
    index: true,
  },
  title: {
    type: String,
    default: 'File Request',
    trim: true,
    maxlength: 120,
  },
  description: {
    type: String,
    default: '',
    trim: true,
    maxlength: 300,
  },
  pinHash: {
    type: String,
    default: null,
  },
  hasPin: {
    type: Boolean,
    default: false,
  },
  maxFiles: {
    type: Number,
    default: 50,
    min: 1,
    max: 200,
  },
  receivedCount: {
    type: Number,
    default: 0,
  },
  receivedBytes: {
    type: Number,
    default: 0,
  },
  expiresAt: {
    type: Date,
    required: true,
  },
  revoked: {
    type: Boolean,
    default: false,
  },
  createdAt: {
    type: Date,
    default: Date.now,
  },
});

dropRequestSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 86400 });

module.exports = mongoose.models.DropRequest || mongoose.model('DropRequest', dropRequestSchema);
