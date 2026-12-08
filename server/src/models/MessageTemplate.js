import mongoose from 'mongoose';

const messageTemplateSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    templateKey: {
      type: String,
      required: true,
      trim: true,
    },
    language: {
      type: String,
      enum: ['en', 'hi'],
      default: 'en',
    },
    channel: {
      type: String,
      enum: ['EMAIL', 'IN_APP', 'WHATSAPP'],
      default: 'EMAIL',
    },
    subject: {
      type: String,
      default: '',
      trim: true,
    },
    body: {
      type: String,
      required: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

messageTemplateSchema.index(
  { tenantId: 1, templateKey: 1, language: 1, channel: 1 },
  { unique: true }
);

export default mongoose.model('MessageTemplate', messageTemplateSchema);
