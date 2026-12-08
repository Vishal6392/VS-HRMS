import mongoose from 'mongoose';

const biometricDeviceSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    deviceName: {
      type: String,
      required: true,
      trim: true,
    },
    serialNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    deviceType: {
      type: String,
      enum: ['FACE', 'FINGERPRINT', 'COMBO'],
      default: 'COMBO',
    },
    protocol: {
      type: String,
      enum: ['ZKTECO_ADMS', 'ESSL_ADMS', 'WEBHOOK', 'SIMULATOR'],
      default: 'ZKTECO_ADMS',
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      default: null,
    },
    deviceKey: {
      type: String,
      required: true,
      unique: true,
      trim: true,
    },
    webhookSecret: {
      type: String,
      required: true,
      select: false,
    },
    debounceSeconds: {
      type: Number,
      default: 120,
      min: 0,
      max: 3600,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    lastHeartbeatAt: {
      type: Date,
      default: null,
    },
    lastPunchAt: {
      type: Date,
      default: null,
    },
    punchCount: {
      type: Number,
      default: 0,
    },
  },
  { timestamps: true }
);

biometricDeviceSchema.index({ tenantId: 1, serialNumber: 1 }, { unique: true });

export default mongoose.model('BiometricDevice', biometricDeviceSchema);
