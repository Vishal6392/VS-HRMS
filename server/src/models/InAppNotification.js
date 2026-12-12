import mongoose from 'mongoose';

const inAppNotificationSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    recipientUser: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: [
        'LEAVE_APPLIED',
        'LEAVE_APPROVED',
        'LEAVE_REJECTED',
        'LEAVE_CANCELLED',
        'QR_ATTENDANCE',
        'LATE_ARRIVAL',
        'ABSENT_ALERT',
        'DAILY_OWNER_SUMMARY',
        'BIOMETRIC_PUNCH',
        'PAYSLIP_REQUESTED',
        'PAYSLIP_APPROVED',
        'PAYSLIP_REJECTED',
        'REGULARIZATION_REQUESTED',
        'REGULARIZATION_APPROVED',
        'REGULARIZATION_REJECTED',
        'SYSTEM',
      ],
      default: 'SYSTEM',
    },
    title: {
      type: String,
      required: true,
      trim: true,
    },
    message: {
      type: String,
      required: true,
      trim: true,
    },
    link: {
      type: String,
      default: '',
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    isRead: {
      type: Boolean,
      default: false,
      index: true,
    },
    readAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

inAppNotificationSchema.index({ recipientUser: 1, isRead: 1, createdAt: -1 });

export default mongoose.model('InAppNotification', inAppNotificationSchema);
