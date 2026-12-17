import mongoose from 'mongoose';

const planDefinitionSchema = new mongoose.Schema(
  {
    planCode: {
      type: String,
      enum: ['STARTER', 'GROWTH', 'PRO'],
      required: true,
      unique: true,
      uppercase: true,
    },
    displayName: {
      type: String,
      required: true,
      trim: true,
    },
    tagline: {
      type: String,
      default: '',
      trim: true,
    },
    monthlyPriceInr: {
      type: Number,
      default: 0,
      min: 0,
    },
    limits: {
      maxEmployees: { type: Number, default: 25, min: 1 },
      maxLocations: { type: Number, default: 3, min: 1 },
      whatsappMonthlyQuota: { type: Number, default: 0, min: 0 },
    },
    features: {
      mobilePunch: { type: Boolean, default: true },
      geofenceVerification: { type: Boolean, default: true },
      selfieVerification: { type: Boolean, default: true },
      locationQrPunch: { type: Boolean, default: false },
      leaveManagement: { type: Boolean, default: true },
      biometricSync: { type: Boolean, default: false },
      faceRecognition: { type: Boolean, default: false },
      payroll: { type: Boolean, default: false },
      customReports: { type: Boolean, default: true },
      bilingualUi: { type: Boolean, default: true },
      whatsappAlerts: { type: Boolean, default: false },
      allowWhiteLabel: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

export default mongoose.model('PlanDefinition', planDefinitionSchema);
