import mongoose from 'mongoose';

const attendanceEventSchema = new mongoose.Schema(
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
      index: true,
    },
    attendanceDate: {
      type: String, // "YYYY-MM-DD"
      required: true,
      index: true,
    },
    eventType: {
      type: String,
      enum: ['CHECK_IN', 'BREAK_START', 'BREAK_END', 'CHECK_OUT'],
      required: true,
    },
    timestamp: {
      type: Date,
      required: true,
      default: Date.now,
    },
    latitude: {
      type: Number,
      required: true,
    },
    longitude: {
      type: Number,
      required: true,
    },
    accuracy: {
      type: Number, // Accuracy in meters
      default: 0,
    },
    photoUrl: {
      type: String, // Base64 data URL, relative URL, or R2 URL
      default: '',
    },
    photoKey: {
      type: String, // Tenant-prefixed R2 object key
      default: '',
    },
    photoStorageProvider: {
      type: String,
      enum: ['NONE', 'INLINE', 'R2'],
      default: 'NONE',
    },
    photoExpiresAt: {
      type: Date,
      default: null,
      index: true,
    },
    photoPurgedAt: {
      type: Date,
      default: null,
    },
    breakType: {
      type: String,
      default: 'LUNCH', // e.g. LUNCH, TEA, PERSONAL
    },
    segmentIndex: {
      type: Number,
      default: 0, // For split shifts (0 = segment 1, 1 = segment 2)
    },
    deviceMetadata: {
      userAgent: { type: String, default: '' },
      platform: { type: String, default: '' },
      ip: { type: String, default: '' },
    },
    notes: {
      type: String,
      default: '',
    },
    matchedLocation: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      default: null,
    },
    matchedLocationName: {
      type: String,
      default: '',
    },
    distanceFromLocation: {
      type: Number,
      default: 0,
    },
    geofenceStatus: {
      type: String,
      enum: ['ALLOWED', 'BLOCKED', 'EXEMPT', 'NOT_APPLICABLE', 'BYPASSED'],
      default: 'ALLOWED',
    },
    punchSource: {
      type: String,
      enum: ['MOBILE_GPS', 'LOCATION_QR', 'BIOMETRIC', 'MANUAL'],
      default: 'MOBILE_GPS',
    },
    qrLocationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

attendanceEventSchema.index({ tenantId: 1, employee: 1, attendanceDate: 1, eventType: 1, timestamp: 1 });
attendanceEventSchema.index({ tenantId: 1, attendanceDate: 1 });

export default mongoose.model('AttendanceEvent', attendanceEventSchema);
