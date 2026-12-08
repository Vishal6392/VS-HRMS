import mongoose from 'mongoose';

const notificationRuleSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    eventKey: {
      type: String,
      enum: [
        'LATE_ARRIVAL',
        'ABSENT_ALERT',
        'DAILY_OWNER_SUMMARY',
        'BIOMETRIC_PUNCH',
        'LEAVE_UPDATE',
      ],
      required: true,
    },
    label: {
      type: String,
      default: '',
      trim: true,
    },
    isEnabled: {
      type: Boolean,
      default: true,
    },
    channels: {
      inApp: { type: Boolean, default: true },
      email: { type: Boolean, default: true },
      whatsapp: { type: Boolean, default: false },
    },
    recipients: {
      type: String,
      enum: ['EMPLOYEE', 'APPROVERS', 'OWNER', 'EMPLOYEE_AND_APPROVERS'],
      default: 'EMPLOYEE_AND_APPROVERS',
    },
    quietHoursEnabled: {
      type: Boolean,
      default: false,
    },
    quietHoursStart: {
      type: String,
      default: '22:00',
    },
    quietHoursEnd: {
      type: String,
      default: '07:00',
    },
    thresholdMinutes: {
      type: Number,
      default: 15,
      min: 0,
    },
  },
  { timestamps: true }
);

notificationRuleSchema.index({ tenantId: 1, eventKey: 1 }, { unique: true });

export default mongoose.model('NotificationRule', notificationRuleSchema);
