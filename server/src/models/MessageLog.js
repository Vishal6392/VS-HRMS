import mongoose from 'mongoose';

const messageLogSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    channel: {
      type: String,
      enum: ['IN_APP', 'EMAIL', 'WHATSAPP'],
      required: true,
    },
    eventKey: {
      type: String,
      required: true,
      trim: true,
    },
    templateKey: {
      type: String,
      default: '',
      trim: true,
    },
    recipient: {
      type: String,
      required: true,
      trim: true,
    },
    language: {
      type: String,
      default: 'en',
    },
    status: {
      type: String,
      enum: [
        'SENT',
        'SKIPPED_QUIET_HOURS',
        'SKIPPED_FLAG_OFF',
        'SKIPPED_NO_CONSENT',
        'SKIPPED_RULE_DISABLED',
        'FAILED',
      ],
      required: true,
    },
    provider: {
      type: String,
      default: '',
    },
    externalId: {
      type: String,
      default: '',
    },
    error: {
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

messageLogSchema.index({ tenantId: 1, createdAt: -1 });

export default mongoose.model('MessageLog', messageLogSchema);
