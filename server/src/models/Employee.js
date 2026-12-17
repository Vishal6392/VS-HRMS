import mongoose from 'mongoose';

const employeeDocumentSchema = new mongoose.Schema(
  {
    label: { type: String, required: true, trim: true },
    docType: { type: String, default: 'OTHER', trim: true },
    fileName: { type: String, default: '', trim: true },
    fileKey: { type: String, default: '', trim: true },
    uploadedAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const employeeSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    employeeId: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    fullName: {
      type: String,
      required: true,
      trim: true,
    },
    mobile: {
      type: String,
      required: true,
      trim: true,
    },
    whatsappNumber: {
      type: String,
      default: '',
      trim: true,
    },
    whatsappOptIn: {
      type: Boolean,
      default: false,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
    },
    department: {
      type: String,
      required: true,
      trim: true,
    },
    designation: {
      type: String,
      required: true,
      trim: true,
    },
    staffType: {
      type: String,
      enum: ['MONTHLY', 'DAILY', 'HOURLY'],
      default: 'MONTHLY',
    },
    primaryLocationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      default: null,
      index: true,
    },
    joiningDate: {
      type: Date,
      required: true,
    },
    exitDate: {
      type: Date,
      default: null,
    },
    reportingManagerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
    },
    reportingManager: {
      type: String,
      default: '',
      trim: true,
    },
    assignedShift: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Shift',
      required: true,
    },
    employmentStatus: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
    },
    profilePhoto: {
      type: String,
      default: '',
    },
    attendanceLocationPolicy: {
      type: String,
      enum: ['OFFICE_ONLY', 'WFH_ONLY', 'ASSIGNED_LOCATIONS', 'ANYWHERE'],
      default: 'ASSIGNED_LOCATIONS',
    },
    weeklyOffDays: {
      type: [Number],
      default: null,
    },
    biometricUserId: {
      type: String,
      default: '',
      trim: true,
    },
    faceEnrolled: {
      type: Boolean,
      default: false,
    },
    faceDescriptor: {
      type: [Number],
      default: [],
      select: false,
    },
    faceSamplePhoto: {
      type: String,
      default: '',
      select: false,
    },
    faceEnrolledAt: {
      type: Date,
      default: null,
    },
    faceEnrolledBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    faceLockStatus: {
      type: String,
      enum: ['UNENROLLED', 'ENROLLED', 'RESET_REQUIRED'],
      default: 'UNENROLLED',
    },
    documents: [employeeDocumentSchema],
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

employeeSchema.index({ tenantId: 1, employeeId: 1 }, { unique: true });
employeeSchema.index({ tenantId: 1, email: 1 }, { unique: true });
employeeSchema.index({ tenantId: 1, primaryLocationId: 1, employmentStatus: 1 });
employeeSchema.index(
  { tenantId: 1, biometricUserId: 1 },
  { unique: true, partialFilterExpression: { biometricUserId: { $type: 'string', $gt: '' } } }
);

export default mongoose.model('Employee', employeeSchema);
