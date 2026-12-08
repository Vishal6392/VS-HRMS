import mongoose from 'mongoose';

const salaryProfileSchema = new mongoose.Schema(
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
    payType: {
      type: String,
      enum: ['MONTHLY', 'DAILY', 'HOURLY'],
      default: 'MONTHLY',
    },
    basePay: {
      type: Number,
      required: true,
      min: 0,
    },
    hra: {
      type: Number,
      default: 0,
      min: 0,
    },
    specialAllowance: {
      type: Number,
      default: 0,
      min: 0,
    },
    overtimeHourlyRate: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Optional statutory rules (OFF by default per GridNest blueprint)
    pfEnabled: {
      type: Boolean,
      default: false,
    },
    pfEmployeePercent: {
      type: Number,
      default: 12,
      min: 0,
      max: 100,
    },
    esiEnabled: {
      type: Boolean,
      default: false,
    },
    esiEmployeePercent: {
      type: Number,
      default: 0.75,
      min: 0,
      max: 100,
    },
    ptEnabled: {
      type: Boolean,
      default: false,
    },
    ptAmount: {
      type: Number,
      default: 200,
      min: 0,
    },
    bankAccountNumber: {
      type: String,
      default: '',
      trim: true,
    },
    ifscCode: {
      type: String,
      default: '',
      trim: true,
      uppercase: true,
    },
    upiId: {
      type: String,
      default: '',
      trim: true,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

salaryProfileSchema.index({ tenantId: 1, employee: 1 }, { unique: true });

export default mongoose.model('SalaryProfile', salaryProfileSchema);
