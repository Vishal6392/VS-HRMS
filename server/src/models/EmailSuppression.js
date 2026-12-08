import mongoose from 'mongoose';

const emailSuppressionSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
    },
    reason: {
      type: String,
      enum: ['BOUNCE', 'COMPLAINT', 'UNSUBSCRIBED', 'MANUAL'],
      default: 'MANUAL',
    },
    notes: {
      type: String,
      default: '',
    },
    active: {
      type: Boolean,
      default: true,
    },
  },
  { timestamps: true }
);

export default mongoose.model('EmailSuppression', emailSuppressionSchema);
