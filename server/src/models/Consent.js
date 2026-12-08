import mongoose from 'mongoose';

const consentSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
    },
    channel: {
      type: String,
      enum: ['WHATSAPP', 'EMAIL'],
      required: true,
    },
    optedIn: {
      type: Boolean,
      default: false,
    },
    source: {
      type: String,
      default: 'ADMIN_PORTAL',
      trim: true,
    },
  },
  { timestamps: true }
);

consentSchema.index({ tenantId: 1, employee: 1, channel: 1 }, { unique: true });

export default mongoose.model('Consent', consentSchema);
