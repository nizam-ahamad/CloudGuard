const mongoose = require('mongoose');

const fileSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: [255, 'File name cannot exceed 255 characters'] },
    originalName: { type: String, trim: true, maxlength: [255, 'Original name cannot exceed 255 characters'] },
    sanitizedName: { type: String },
    diskName: { type: String },
    size: { type: Number, required: true },
    sha256: { type: String, default: null, index: true },
    mimetype: { type: String },
    mimeType: { type: String },
    s3Key: { type: String, required: true },
    thumbnailKey: {
      type: String,
      default: null,
    },
    location: { type: String },
    relativePath: { type: String },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    folder: { type: mongoose.Schema.Types.ObjectId, ref: 'Folder', default: null },
    folderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Folder', default: null },
    isTrash: { type: Boolean, default: false },
    trashedAt: { type: Date, default: null },
    isDeleted: { type: Boolean, default: false },
    isMalicious: { type: Boolean, default: false },
    status: { type: String, default: 'safe' },
    securityStatus: { type: String, default: 'clean' },
    uploadedAt: { type: Date, default: Date.now },
    createdAt: { type: Date, default: Date.now },
  },
  {
    versionKey: false, // Disables __v to save document storage space
    timestamps: false,
  }
);

// High-speed compound indexes matching exact queries
fileSchema.index({ userId: 1, folder: 1, isTrash: 1 });
fileSchema.index({ userId: 1, folderId: 1, isTrash: 1 });
fileSchema.index({ userId: 1, uploadedAt: -1 });
fileSchema.index({ userId: 1, sha256: 1, size: 1 });

module.exports = mongoose.models.File || mongoose.model('File', fileSchema);
