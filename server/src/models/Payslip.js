import mongoose from 'mongoose';

const payslipSchema = new mongoose.Schema(
  {
    tenantId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    payrollRun: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PayrollRun',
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
    employeeName: {
      type: String,
      required: true,
    },
    department: {
      type: String,
      default: '',
    },
    designation: {
      type: String,
      default: '',
    },
    year: {
      type: Number,
      required: true,
    },
    month: {
      type: Number,
      required: true,
    },
    payType: {
      type: String,
      enum: ['MONTHLY', 'DAILY', 'HOURLY'],
      default: 'MONTHLY',
    },
    calendarDays: { type: Number, default: 30 },
    payableDays: { type: Number, default: 0 },
    presentDays: { type: Number, default: 0 },
    absentDays: { type: Number, default: 0 },
    weekOffWorkedDays: { type: Number, default: 0 },
    holidayWorkedDays: { type: Number, default: 0 },
    totalWorkingHours: { type: Number, default: 0 },
    overtimeHours: { type: Number, default: 0 },
    earnings: {
      basicEarned: { type: Number, default: 0 },
      hraEarned: { type: Number, default: 0 },
      allowanceEarned: { type: Number, default: 0 },
      overtimePay: { type: Number, default: 0 },
      grossPay: { type: Number, default: 0 },
    },
    deductions: {
      pf: { type: Number, default: 0 },
      esi: { type: Number, default: 0 },
      pt: { type: Number, default: 0 },
      advanceEmi: { type: Number, default: 0 },
      totalDeductions: { type: Number, default: 0 },
    },
    netPay: {
      type: Number,
      default: 0,
    },
    paymentStatus: {
      type: String,
      enum: ['UNPAID', 'PAID'],
      default: 'UNPAID',
    },
    unlockedForEmployee: {
      type: Boolean,
      default: false,
    },
    emailedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

payslipSchema.index({ tenantId: 1, employee: 1, year: 1, month: 1 }, { unique: true });

export default mongoose.model('Payslip', payslipSchema);
