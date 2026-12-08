import mongoose from 'mongoose';

const advanceLedgerSchema = new mongoose.Schema(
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
    totalAmount: {
      type: Number,
      required: true,
      min: 1,
    },
    monthlyDeduction: {
      type: Number,
      required: true,
      min: 1,
    },
    remainingBalance: {
      type: Number,
      required: true,
      min: 0,
    },
    reason: {
      type: String,
      default: 'Salary Advance / Udhaar',
      trim: true,
    },
    issuedDate: {
      type: Date,
      default: Date.now,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'SETTLED', 'PAUSED'],
      default: 'ACTIVE',
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
  },
  { timestamps: true }
);

advanceLedgerSchema.index({ tenantId: 1, employee: 1, status: 1 });

export default mongoose.model('AdvanceLedger', advanceLedgerSchema);
