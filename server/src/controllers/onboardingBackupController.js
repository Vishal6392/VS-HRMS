import crypto from 'crypto';
import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import FeatureFlag from '../models/FeatureFlag.js';
import Location from '../models/Location.js';
import Shift from '../models/Shift.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import LeaveType from '../models/LeaveType.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveRequest from '../models/LeaveRequest.js';
import BiometricDevice from '../models/BiometricDevice.js';
import NotificationRule from '../models/NotificationRule.js';
import SalaryProfile from '../models/SalaryProfile.js';
import AdvanceLedger from '../models/AdvanceLedger.js';
import PayrollRun from '../models/PayrollRun.js';
import Payslip from '../models/Payslip.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import AuditLog from '../models/AuditLog.js';
import { PLATFORM_AUDIT_ACTIONS } from '../services/auditService.js';

export const getOnboardingStatus = async (req, res) => {
  try {
    const [tenant, branding, locationsCount, shiftsCount, employeesCount, leaveTypesCount] =
      await Promise.all([
        Tenant.findById(req.tenantId).lean(),
        TenantBranding.findOne({ tenantId: req.tenantId }).lean(),
        Location.countDocuments({ tenantId: req.tenantId }),
        Shift.countDocuments({ tenantId: req.tenantId }),
        Employee.countDocuments({ tenantId: req.tenantId }),
        LeaveType.countDocuments({ tenantId: req.tenantId }),
      ]);

    res.json({
      success: true,
      data: {
        onboarding: tenant?.onboarding || { completed: false, currentStep: 1, completedSteps: [] },
        readiness: {
          brandingConfigured: Boolean(branding?.appName),
          locationsCount,
          shiftsCount,
          employeesCount,
          leaveTypesCount,
        },
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateOnboardingStatus = async (req, res) => {
  try {
    const { currentStep, completedSteps, completed } = req.body;
    const tenant = await Tenant.findById(req.tenantId);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Company not found.' });
    }

    if (!tenant.onboarding) {
      tenant.onboarding = { completed: false, currentStep: 1, completedSteps: [], completedAt: null };
    }
    if (currentStep !== undefined) {
      tenant.onboarding.currentStep = Math.min(5, Math.max(1, Number(currentStep) || 1));
    }
    if (Array.isArray(completedSteps)) {
      tenant.onboarding.completedSteps = [...new Set(completedSteps.map(Number).filter(Boolean))];
    }
    if (completed !== undefined) {
      tenant.onboarding.completed = Boolean(completed);
      if (completed && !tenant.onboarding.completedAt) {
        tenant.onboarding.completedAt = new Date();
      }
    }

    await tenant.save();
    res.json({ success: true, data: tenant.onboarding });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const bulkImportShifts = async (req, res) => {
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: 'No shift rows provided.' });
    }

    let createdCount = 0;
    let skippedCount = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || {};
      const shiftName = String(row.shiftName || '').trim();
      const shiftCode = String(row.shiftCode || '').trim().toUpperCase();
      const startTime = String(row.startTime || '').trim();
      const endTime = String(row.endTime || '').trim();

      if (!shiftName || !shiftCode || !startTime || !endTime) {
        skippedCount += 1;
        errors.push(`Row ${i + 1}: missing shiftName, shiftCode, startTime, or endTime.`);
        continue;
      }

      const exists = await Shift.findOne({ tenantId: req.tenantId, shiftCode }).lean();
      if (exists) {
        skippedCount += 1;
        errors.push(`Row ${i + 1}: shiftCode ${shiftCode} already exists.`);
        continue;
      }

      await Shift.create({
        tenantId: req.tenantId,
        shiftName,
        shiftCode,
        shiftType: ['GENERAL', 'NIGHT', 'SPLIT'].includes(String(row.shiftType || '').toUpperCase())
          ? String(row.shiftType).toUpperCase()
          : 'GENERAL',
        startTime,
        endTime,
        gracePeriodMinutes: Number(row.gracePeriodMinutes) || 15,
        minWorkingHours: Number(row.minWorkingHours) || 8,
      });
      createdCount += 1;
    }

    res.json({
      success: true,
      message: `Imported ${createdCount} shift(s), skipped ${skippedCount}.`,
      data: { createdCount, skippedCount, errors },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const bulkImportEmployees = async (req, res) => {
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: 'No employee rows provided.' });
    }

    const [tenant, shifts, locations, currentEmpCount] = await Promise.all([
      Tenant.findById(req.tenantId).lean(),
      Shift.find({ tenantId: req.tenantId }).lean(),
      Location.find({ tenantId: req.tenantId }).lean(),
      Employee.countDocuments({ tenantId: req.tenantId }),
    ]);

    const maxEmployees = tenant?.limits?.maxEmployees || 25;
    const shiftByCode = new Map(shifts.map((s) => [String(s.shiftCode).toUpperCase(), s]));
    const defaultShift = shifts[0] || null;
    const locByCode = new Map(locations.map((l) => [String(l.locationCode).toUpperCase(), l]));

    let createdCount = 0;
    let skippedCount = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      if (currentEmpCount + createdCount >= maxEmployees) {
        skippedCount += rows.length - i;
        errors.push(`Employee quota limit (${maxEmployees}) reached.`);
        break;
      }

      const row = rows[i] || {};
      const employeeId = String(row.employeeId || '').trim().toUpperCase();
      const fullName = String(row.fullName || '').trim();
      const email = String(row.email || '').trim().toLowerCase();
      const mobile = String(row.mobile || '').trim();
      const department = String(row.department || 'General').trim();
      const designation = String(row.designation || 'Staff').trim();

      if (!employeeId || !fullName || !email || !mobile) {
        skippedCount += 1;
        errors.push(`Row ${i + 1}: missing employeeId, fullName, email, or mobile.`);
        continue;
      }

      const shift = shiftByCode.get(String(row.shiftCode || '').trim().toUpperCase()) || defaultShift;
      if (!shift) {
        skippedCount += 1;
        errors.push(`Row ${i + 1}: no shift available for ${employeeId}.`);
        continue;
      }

      const dup = await Employee.findOne({
        tenantId: req.tenantId,
        $or: [{ employeeId }, { email }],
      }).lean();
      if (dup) {
        skippedCount += 1;
        errors.push(`Row ${i + 1}: employeeId or email already exists (${employeeId}).`);
        continue;
      }

      const loc = locByCode.get(String(row.locationCode || '').trim().toUpperCase()) || null;
      const tempPass = String(row.password || `GridNest@${employeeId}`).trim();

      const empDoc = await Employee.create({
        tenantId: req.tenantId,
        employeeId,
        fullName,
        email,
        mobile,
        department,
        designation,
        staffType: ['MONTHLY', 'DAILY', 'HOURLY'].includes(String(row.staffType || '').toUpperCase())
          ? String(row.staffType).toUpperCase()
          : 'MONTHLY',
        joiningDate: row.joiningDate ? new Date(row.joiningDate) : new Date(),
        assignedShift: shift._id,
        primaryLocationId: loc?._id || null,
        biometricUserId: String(row.biometricUserId || '').trim(),
      });

      const userDoc = await User.create({
        tenantId: req.tenantId,
        name: fullName,
        email,
        password: tempPass,
        role: 'employee',
        accessRole: 'EMPLOYEE',
        employee: empDoc._id,
        mustChangePassword: true,
        isActive: true,
      });

      empDoc.user = userDoc._id;
      await empDoc.save();
      createdCount += 1;
    }

    res.json({
      success: true,
      message: `Imported ${createdCount} employee(s), skipped ${skippedCount}.`,
      data: { createdCount, skippedCount, errors },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const exportTenantBackup = async (req, res) => {
  try {
    const tenantId = req.tenantId;
    const [
      tenant,
      branding,
      features,
      locations,
      shifts,
      employees,
      leaveTypes,
      leaveBalances,
      leaveRequests,
      biometricDevices,
      notificationRules,
      salaryProfiles,
      advances,
      payrollRuns,
      payslips,
      attendanceSummaries,
      auditLogs,
    ] = await Promise.all([
      Tenant.findById(tenantId).lean(),
      TenantBranding.findOne({ tenantId }).lean(),
      FeatureFlag.findOne({ tenantId }).lean(),
      Location.find({ tenantId }).lean(),
      Shift.find({ tenantId }).lean(),
      Employee.find({ tenantId }).lean(),
      LeaveType.find({ tenantId }).lean(),
      LeaveBalance.find({ tenantId }).lean(),
      LeaveRequest.find({ tenantId }).lean(),
      BiometricDevice.find({ tenantId }).lean(),
      NotificationRule.find({ tenantId }).lean(),
      SalaryProfile.find({ tenantId }).lean(),
      AdvanceLedger.find({ tenantId }).lean(),
      PayrollRun.find({ tenantId }).lean(),
      Payslip.find({ tenantId }).lean(),
      AttendanceSummary.find({ tenantId }).sort({ attendanceDate: -1 }).limit(2000).lean(),
      AuditLog.find({
        tenantId,
        scope: { $ne: 'PLATFORM' },
        action: { $nin: PLATFORM_AUDIT_ACTIONS },
      })
        .sort({ createdAt: -1 })
        .limit(1000)
        .lean(),
    ]);

    const data = {
      tenant,
      branding,
      features,
      locations,
      shifts,
      employees,
      leaveTypes,
      leaveBalances,
      leaveRequests,
      biometricDevices,
      notificationRules,
      salaryProfiles,
      advances,
      payrollRuns,
      payslips,
      attendanceSummaries,
      auditLogs,
    };

    const counts = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, Array.isArray(v) ? v.length : v ? 1 : 0])
    );

    const payload = {
      schemaVersion: '1.0',
      exportedAt: new Date().toISOString(),
      tenantId: String(tenantId),
      companyCode: tenant?.companyCode || '',
      counts,
      data,
    };

    const checksum = crypto
      .createHash('sha256')
      .update(JSON.stringify(payload.data))
      .digest('hex');

    const snapshot = { ...payload, checksum };

    if (req.query.download === 'true') {
      const filename = `gridnest-backup-${tenant?.companyCode || 'tenant'}-${new Date().toISOString().slice(0, 10)}.json`;
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    }

    res.json({ success: true, data: snapshot });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const verifyTenantBackup = async (req, res) => {
  try {
    const snapshot = req.body?.snapshot || req.body;
    if (!snapshot || !snapshot.data || !snapshot.checksum) {
      return res.status(400).json({
        success: false,
        message: 'Invalid backup snapshot: missing data or checksum.',
      });
    }

    const computed = crypto
      .createHash('sha256')
      .update(JSON.stringify(snapshot.data))
      .digest('hex');

    const checksumValid = computed === snapshot.checksum;
    const tenantMatches = String(snapshot.tenantId || '') === String(req.tenantId);

    res.json({
      success: checksumValid && tenantMatches,
      data: {
        checksumValid,
        tenantMatches,
        schemaVersion: snapshot.schemaVersion || 'unknown',
        counts: snapshot.counts || {},
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
