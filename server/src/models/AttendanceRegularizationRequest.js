import mongoose from 'mongoose';

const attendanceRegularizationRequestSchema = new mongoose.Schema(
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
    employeeId: {
      type: String,
      required: true,
    },
    attendanceDate: {
      type: String, // YYYY-MM-DD
      required: true,
      index: true,
    },
    eventType: {
      type: String,
      enum: ['CHECK_IN', 'CHECK_OUT', 'BREAK_START', 'BREAK_END'],
      required: true,
    },
    requestedTimestamp: {
      type: Date,
      required: true,
    },
    approvedTimestamp: {
      type: Date,
      default: null,
    },
    reason: {
      type: String,
      required: true,
      trim: true,
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED'],
      default: 'PENDING',
      index: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewRemarks: {
      type: String,
      default: '',
      trim: true,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    createdEventId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'AttendanceEvent',
      default: null,
    },
  },
  { timestamps: true }
);

attendanceRegularizationRequestSchema.index({ tenantId: 1, status: 1, createdAt: -1 });

export default mongoose.model(
  'AttendanceRegularizationRequest',
  attendanceRegularizationRequestSchema
);
