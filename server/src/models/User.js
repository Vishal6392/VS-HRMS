import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const userSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      default: null,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
      minlength: 6,
    },
    role: {
      type: String,
      enum: ['employee', 'admin'],
      default: 'employee',
      required: true,
    },
    accessRole: {
      type: String,
      enum: ['PLATFORM_SUPERADMIN', 'OWNER', 'HR_ADMIN', 'AREA_MANAGER', 'EMPLOYEE'],
      default: 'EMPLOYEE',
    },
    managedLocationIds: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Location',
      },
    ],
    name: {
      type: String,
      default: null,
      trim: true,
    },
    isSuperAdmin: {
      type: Boolean,
      default: false,
    },
    adminType: {
      type: String,
      enum: ['superadmin', 'admin', 'subadmin'],
      default: null,
    },
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      default: null,
    },
    preferredLanguage: {
      type: String,
      enum: ['auto', 'en', 'hi'],
      default: 'auto',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    mustChangePassword: {
      type: Boolean,
      default: false,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
    },
    lockUntil: {
      type: Date,
      default: null,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
    sessionInvalidatedBefore: {
      type: Date,
      default: null,
    },
    lastLogin: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Compound per-tenant unique email (null tenantId allowed cleanly for Platform SuperAdmin)
userSchema.index({ tenantId: 1, email: 1 }, { unique: true });

userSchema.pre('save', async function (next) {
  // Keep legacy role + granular accessRole synchronized automatically
  if (this.isSuperAdmin || this.accessRole === 'PLATFORM_SUPERADMIN') {
    this.isSuperAdmin = true;
    this.accessRole = 'PLATFORM_SUPERADMIN';
    this.role = 'admin';
    this.adminType = 'superadmin';
  } else if (this.role === 'admin') {
    if (!['OWNER', 'HR_ADMIN', 'AREA_MANAGER'].includes(this.accessRole)) {
      this.accessRole = 'HR_ADMIN';
    }
    if (!this.adminType) {
      this.adminType = this.accessRole === 'AREA_MANAGER' ? 'subadmin' : 'admin';
    }
  } else {
    if (['OWNER', 'HR_ADMIN', 'AREA_MANAGER'].includes(this.accessRole)) {
      this.role = 'admin';
    } else {
      this.accessRole = 'EMPLOYEE';
      this.role = 'employee';
    }
  }

  if (!this.isModified('password')) return next();
  const salt = await bcrypt.genSalt(10);
  this.password = await bcrypt.hash(this.password, salt);
  if (!this.isNew) {
    this.passwordChangedAt = new Date(Date.now() - 1000);
  }
  next();
});

userSchema.methods.comparePassword = async function (candidatePassword) {
  return await bcrypt.compare(candidatePassword, this.password);
};

userSchema.methods.isLocked = function () {
  return Boolean(this.lockUntil && this.lockUntil.getTime() > Date.now());
};

export default mongoose.model('User', userSchema);
