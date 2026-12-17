import mongoose from 'mongoose';

const featureFlagSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      unique: true,
    },
    leaveManagement: { type: Boolean, default: true },
    mobilePunch: { type: Boolean, default: true },
    payroll: { type: Boolean, default: false },
    whatsappAlerts: { type: Boolean, default: false }, // Opt-in add-on (OFF by default)
    biometricSync: { type: Boolean, default: false },
    selfieVerification: { type: Boolean, default: true },
    faceRecognition: { type: Boolean, default: false },
    geofenceVerification: { type: Boolean, default: true },
    locationQrPunch: { type: Boolean, default: false },
    bilingualUi: { type: Boolean, default: true },
    customReports: { type: Boolean, default: false },
    allowWhiteLabel: { type: Boolean, default: false },
    extraNotes: { type: String, default: '', trim: true },
  },
  { timestamps: true }
);

export default mongoose.model('FeatureFlag', featureFlagSchema);
