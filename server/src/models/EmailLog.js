import mongoose from 'mongoose';

const emailLogSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    to: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    templateKey: {
      type: String,
      required: true,
    },
    language: {
      type: String,
      enum: ['en', 'hi'],
      default: 'en',
    },
    provider: {
      type: String,
      default: 'smtp',
    },
    subject: {
      type: String,
      required: true,
    },
    status: {
      type: String,
      enum: ['QUEUED', 'SENT', 'SKIPPED_SUPPRESSED', 'FAILED'],
      default: 'QUEUED',
    },
    providerMessageId: {
      type: String,
      default: '',
    },
    errorMessage: {
      type: String,
      default: '',
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
  },
  { timestamps: true }
);

emailLogSchema.index({ tenantId: 1, createdAt: -1 });
emailLogSchema.index({ to: 1, templateKey: 1 });

export default mongoose.model('EmailLog', emailLogSchema);
