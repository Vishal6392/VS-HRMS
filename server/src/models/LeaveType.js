import mongoose from 'mongoose';

const leaveTypeSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
    },
    code: {
      type: String,
      required: true,
      uppercase: true,
      trim: true,
    },
    isPaid: {
      type: Boolean,
      default: true,
    },
    annualQuota: {
      type: Number,
      default: 12,
      min: 0,
    },
    allowHalfDay: {
      type: Boolean,
      default: true,
    },
    carryForwardMax: {
      type: Number,
      default: 0,
      min: 0,
    },
    color: {
      type: String,
      default: '#4F46E5',
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
    },
  },
  { timestamps: true }
);

leaveTypeSchema.index({ tenantId: 1, code: 1 }, { unique: true });

export default mongoose.model('LeaveType', leaveTypeSchema);
