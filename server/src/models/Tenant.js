import mongoose from 'mongoose';

const tenantSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    companyCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'TRIAL', 'SUSPENDED', 'EXPIRED'],
      default: 'ACTIVE',
      index: true,
    },
    subscription: {
      startDate: { type: Date, default: null },
      endDate: { type: Date, default: null },
      graceDays: { type: Number, default: 0, min: 0, max: 30 },
      autoHoldOnExpiry: { type: Boolean, default: true },
      expiredAt: { type: Date, default: null },
    },
    planCode: {
      type: String,
      enum: ['STARTER', 'GROWTH', 'PRO'],
      default: 'STARTER',
    },
    limits: {
      maxEmployees: { type: Number, default: 25, min: 1 },
      maxLocations: { type: Number, default: 3, min: 1 },
      whatsappMonthlyQuota: { type: Number, default: 0, min: 0 },
    },
    customFeatureOverrides: {
      type: [String],
      default: [],
    },
    customLimitOverrides: {
      type: [String],
      default: [],
    },
    timezone: {
      type: String,
      default: 'Asia/Kolkata',
    },
    defaultLanguage: {
      type: String,
      enum: ['en', 'hi'],
      default: 'en',
    },
    contactEmail: {
      type: String,
      default: '',
      trim: true,
      lowercase: true,
    },
    contactPhone: {
      type: String,
      default: '',
      trim: true,
    },
    billingNotes: {
      type: String,
      default: '',
      trim: true,
    },
    suspendedReason: {
      type: String,
      default: '',
      trim: true,
    },
    suspendedAt: {
      type: Date,
      default: null,
    },
    ownerUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    onboarding: {
      completed: { type: Boolean, default: false },
      currentStep: { type: Number, default: 1, min: 1, max: 5 },
      completedSteps: { type: [Number], default: [] },
      completedAt: { type: Date, default: null },
    },
  },
  { timestamps: true }
);

export default mongoose.model('Tenant', tenantSchema);
