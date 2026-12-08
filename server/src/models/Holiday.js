import mongoose from 'mongoose';

const holidaySchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    holidayName: {
      type: String,
      required: true,
      trim: true,
    },
    date: {
      type: String, // "YYYY-MM-DD"
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: ['NATIONAL', 'PUBLIC', 'COMPANY', 'OPTIONAL'],
      default: 'PUBLIC',
      required: true,
    },
    description: {
      type: String,
      default: '',
      trim: true,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

holidaySchema.index({ tenantId: 1, date: 1 }, { unique: true });
holidaySchema.index({ tenantId: 1, date: 1, status: 1 });

export default mongoose.model('Holiday', holidaySchema);
