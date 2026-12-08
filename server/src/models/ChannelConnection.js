import mongoose from 'mongoose';

const channelConnectionSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    channel: {
      type: String,
      enum: ['EMAIL', 'WHATSAPP_PLUSCHAT'],
      required: true,
    },
    status: {
      type: String,
      enum: ['CONNECTED', 'DISCONNECTED', 'DISABLED'],
      default: 'DISABLED',
    },
    isEnabled: {
      type: Boolean,
      default: false,
    },
    endpointUrl: {
      type: String,
      default: '',
      trim: true,
    },
    senderId: {
      type: String,
      default: '',
      trim: true,
    },
    configMasked: {
      type: String,
      default: '',
    },
    lastTestedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

channelConnectionSchema.index({ tenantId: 1, channel: 1 }, { unique: true });

export default mongoose.model('ChannelConnection', channelConnectionSchema);
