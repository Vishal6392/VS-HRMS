import mongoose from 'mongoose';

const biometricPunchLogSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    device: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'BiometricDevice',
      required: true,
      index: true,
    },
    serialNumber: {
      type: String,
      required: true,
      trim: true,
    },
    biometricUserId: {
      type: String,
      required: true,
      trim: true,
    },
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
    },
    employeeId: {
      type: String,
      default: '',
    },
    punchTimestamp: {
      type: Date,
      required: true,
    },
    attendanceDate: {
      type: String,
      default: '',
    },
    verifyMode: {
      type: String,
      enum: ['FACE', 'FINGERPRINT', 'CARD', 'PIN', 'UNKNOWN'],
      default: 'FINGERPRINT',
    },
    sourceProtocol: {
      type: String,
      enum: ['ADMS', 'WEBHOOK', 'SIMULATOR'],
      default: 'SIMULATOR',
    },
    resolvedEventType: {
      type: String,
      enum: ['CHECK_IN', 'CHECK_OUT', 'DEBOUNCED', 'IGNORED', 'FAILED'],
      required: true,
    },
    statusMessage: {
      type: String,
      default: '',
    },
    rawPayload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
  },
  { timestamps: true }
);

biometricPunchLogSchema.index({ tenantId: 1, createdAt: -1 });
biometricPunchLogSchema.index({ tenantId: 1, device: 1, punchTimestamp: -1 });

export default mongoose.model('BiometricPunchLog', biometricPunchLogSchema);
