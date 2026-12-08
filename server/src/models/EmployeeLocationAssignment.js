import mongoose from 'mongoose';

const employeeLocationAssignmentSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    employeeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Employee',
      required: true,
      index: true,
    },
    locationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Location',
      required: true,
      index: true,
    },
    validFrom: {
      type: Date,
      default: null,
    },
    validTill: {
      type: Date,
      default: null,
    },
    status: {
      type: String,
      enum: ['ACTIVE', 'INACTIVE'],
      default: 'ACTIVE',
      index: true,
    },
    assignedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
    },
  },
  {
    timestamps: true,
  }
);

employeeLocationAssignmentSchema.index({ tenantId: 1, employeeId: 1, locationId: 1 });
employeeLocationAssignmentSchema.index({ tenantId: 1, employeeId: 1, status: 1 });
employeeLocationAssignmentSchema.index({ tenantId: 1, locationId: 1, status: 1 });

export default mongoose.model('EmployeeLocationAssignment', employeeLocationAssignmentSchema);
