import mongoose from 'mongoose';

const tenantBrandingSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      unique: true,
    },
    appName: {
      type: String,
      default: 'GridNest HRMS',
      trim: true,
    },
    logoUrl: {
      type: String,
      default: '',
      trim: true,
    },
    primaryColor: {
      type: String,
      default: '#0269D9',
      trim: true,
    },
    accentColor: {
      type: String,
      default: '#0F172A',
      trim: true,
    },
    loginTagline: {
      type: String,
      default: 'Smarter Workforce. Better Management.',
      trim: true,
    },
    emailHeaderText: {
      type: String,
      default: 'GridNest HRMS',
      trim: true,
    },
    showPoweredByGridNest: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('TenantBranding', tenantBrandingSchema);
