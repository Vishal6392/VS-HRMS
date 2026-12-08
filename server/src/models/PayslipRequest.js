import mongoose from 'mongoose';

const payslipRequestSchema = new mongoose.Schema(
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
      index: true,
    },
    payslip: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Payslip',
      required: true,
    },
    year: {
      type: Number,
      required: true,
    },
    month: {
      type: Number,
      required: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
    },
    requestNote: {
      type: String,
      default: '',
      trim: true,
    },
    reviewRemarks: {
      type: String,
      default: '',
      trim: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

payslipRequestSchema.index({ tenantId: 1, employee: 1, year: 1, month: 1 }, { unique: true });

export default mongoose.model('PayslipRequest', payslipRequestSchema);
