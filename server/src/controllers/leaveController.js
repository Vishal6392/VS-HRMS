import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import LeaveType from '../models/LeaveType.js';
import LeaveBalance from '../models/LeaveBalance.js';
import LeaveRequest from '../models/LeaveRequest.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import Tenant from '../models/Tenant.js';
import ShiftRoster from '../models/ShiftRoster.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import { getJwtSecret, sha256Hex } from '../config/securityConfig.js';
import { assertDatesMonthsOpen } from '../utils/monthLockGuard.js';
import { ensureDefaultLeaveTypes, ensureTenantSidecars } from '../utils/tenantBootstrap.js';
import { logAudit } from '../services/auditService.js';
import { sendTemplatedEmail } from '../services/emailService.js';
import {
  createInAppNotifications,
  resolveLeaveApproverUsers,
} from '../services/notificationService.js';
import {
  COMPANY_ADMIN_ROLES,
  getScopedEmployeeIdsForAreaManager,
  isEmployeeInScope,
} from '../middleware/tenantScope.js';

const expandDateRange = (startDate, endDate) => {
  const dates = [];
  const cur = new Date(`${startDate}T00:00:00Z`);
  const end = new Date(`${endDate}T00:00:00Z`);
  if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime()) || cur > end) {
    return [];
  }
  while (cur <= end && dates.length <= 62) {
    dates.push(cur.toISOString().split('T')[0]);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
};

const resolveRequestEmployee = async (req) => {
  const empId = req.user.employee?._id || req.user.employee;
  let emp = empId ? await Employee.findOne({ _id: empId, tenantId: req.tenantId }) : null;
  if (!emp) {
    emp = await Employee.findOne({
      tenantId: req.tenantId,
      $or: [{ user: req.user._id }, { email: req.user.email?.toLowerCase().trim() }],
    });
  }
  return emp;
};

const ensureEmployeeYearBalances = async (tenantId, employeeId, year) => {
  const leaveTypes = await ensureDefaultLeaveTypes(tenantId);
  const activeTypes = leaveTypes.filter((lt) => lt.status === 'ACTIVE');

  await Promise.all(
    activeTypes.map((lt) =>
      LeaveBalance.findOneAndUpdate(
        { tenantId, employee: employeeId, leaveType: lt._id, year },
        {
          $setOnInsert: {
            tenantId,
            employee: employeeId,
            leaveType: lt._id,
            year,
            allocated: lt.annualQuota,
            used: 0,
            pending: 0,
            carriedForward: 0,
          },
        },
        { upsert: true, new: true }
      )
    )
  );

  return LeaveBalance.find({ tenantId, employee: employeeId, year })
    .populate('leaveType')
    .sort({ 'leaveType.code': 1 });
};

const syncShiftRosterForApprovedLeave = async ({ tenantId, employee, dates, leaveRequest, actorId }) => {
  if (!dates.length) return;
  const ops = dates.map((d) => ({
    updateOne: {
      filter: { tenantId, employee: employee._id, date: d },
      update: {
        $set: {
          tenantId,
          employeeId: employee.employeeId,
          shift: null,
          rosterStatus: 'LEAVE',
          weekOffType: 'NONE',
          remarks: `Leave (${leaveRequest.leaveTypeCode}): ${leaveRequest.reason}`,
          updatedBy: actorId || null,
        },
        $setOnInsert: {
          createdBy: actorId || null,
        },
      },
      upsert: true,
    },
  }));
  await ShiftRoster.bulkWrite(ops);
};

const signLeaveEmailActionTokens = ({ leaveRequestId, tenantId, nonce }) => {
  const makeToken = (decision) =>
    jwt.sign(
      {
        purpose: 'LEAVE_EMAIL_ACTION',
        requestId: String(leaveRequestId),
        tenantId: String(tenantId),
        decision,
        nonce,
      },
      getJwtSecret(),
      { expiresIn: '48h' }
    );

  return {
    approveToken: makeToken('APPROVED'),
    rejectToken: makeToken('REJECTED'),
  };
};

const resolveLanguageForUser = (userObj, tenant) => {
  if (userObj?.preferredLanguage === 'hi') return 'hi';
  if (userObj?.preferredLanguage === 'en') return 'en';
  return tenant?.defaultLanguage === 'hi' ? 'hi' : 'en';
};

/**
 * Shared atomic leave decision processor used by both in-app HR/Manager review and signed email actions.
 */
const processLeaveDecision = async ({
  leaveRequest,
  decision,
  actorId = null,
  actorName = 'HR Admin',
  channel = 'APP',
  remarks = '',
  req = null,
}) => {
  if (!['APPROVED', 'REJECTED'].includes(decision)) {
    const err = new Error("Decision must be 'APPROVED' or 'REJECTED'.");
    err.statusCode = 400;
    throw err;
  }

  if (leaveRequest.status !== 'PENDING') {
    const err = new Error(`Leave request has already been ${leaveRequest.status}.`);
    err.statusCode = 409;
    err.code = 'LEAVE_ALREADY_DECIDED';
    throw err;
  }

  const dates = expandDateRange(leaveRequest.startDate, leaveRequest.endDate);
  await assertDatesMonthsOpen(dates, leaveRequest.tenantId, 'approve or reject leave request');

  const leaveType = await LeaveType.findById(leaveRequest.leaveType);
  const employee = await Employee.findOne({
    _id: leaveRequest.employee,
    tenantId: leaveRequest.tenantId,
  });

  if (!employee) {
    const err = new Error('Associated employee record not found.');
    err.statusCode = 404;
    throw err;
  }

  const targetYear = Number(leaveRequest.startDate.slice(0, 4));
  await ensureEmployeeYearBalances(leaveRequest.tenantId, employee._id, targetYear);

  const balance = await LeaveBalance.findOne({
    tenantId: leaveRequest.tenantId,
    employee: employee._id,
    leaveType: leaveRequest.leaveType,
    year: targetYear,
  });

  if (balance) {
    balance.pending = Math.max(0, Number(balance.pending || 0) - leaveRequest.totalDays);
    if (decision === 'APPROVED') {
      balance.used = Number(balance.used || 0) + leaveRequest.totalDays;
    }
    await balance.save();
  }

  if (decision === 'APPROVED') {
    await syncShiftRosterForApprovedLeave({
      tenantId: leaveRequest.tenantId,
      employee,
      dates,
      leaveRequest,
      actorId,
    });
  }

  leaveRequest.status = decision;
  leaveRequest.reviewedBy = actorId;
  leaveRequest.reviewedByName = actorName;
  leaveRequest.reviewedAt = new Date();
  leaveRequest.reviewRemarks = String(remarks || '').trim();
  leaveRequest.emailActionTokenHash = '';
  leaveRequest.statusHistory.push({
    status: decision,
    changedBy: actorId,
    changedByName: actorName,
    channel,
    remarks: leaveRequest.reviewRemarks,
    changedAt: new Date(),
  });

  await leaveRequest.save();

  // Notify employee via In-App Bell & Email
  const [empUser, tenant] = await Promise.all([
    employee.user ? User.findById(employee.user).lean() : null,
    Tenant.findById(leaveRequest.tenantId).lean(),
  ]);

  if (empUser) {
    await createInAppNotifications({
      tenantId: leaveRequest.tenantId,
      recipientUserIds: [empUser._id],
      type: decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
      title: `Leave ${decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
      message: `Your ${leaveRequest.leaveTypeCode} request (${leaveRequest.startDate} to ${leaveRequest.endDate}) was ${decision.toLowerCase()} by ${actorName}.`,
      link: '/employee/leaves',
      metadata: { leaveRequestId: String(leaveRequest._id), status: decision },
    });
  }

  if (employee.email) {
    const { branding } = await ensureTenantSidecars(tenant || leaveRequest.tenantId);
    await sendTemplatedEmail({
      tenantId: leaveRequest.tenantId,
      to: employee.email,
      templateKey: 'LEAVE_DECISION',
      language: resolveLanguageForUser(empUser, tenant),
      branding,
      companyName: tenant?.name || 'GridNest HRMS',
      data: {
        employeeName: employee.fullName,
        leaveTypeName: leaveType?.name || leaveRequest.leaveTypeCode,
        startDate: leaveRequest.startDate,
        endDate: leaveRequest.endDate,
        status: decision,
        reviewerName: actorName,
        remarks: leaveRequest.reviewRemarks,
      },
      metadata: { leaveRequestId: String(leaveRequest._id), channel },
    });
  }

  await logAudit({
    req,
    tenantId: leaveRequest.tenantId,
    performedBy: actorId,
    performedByName: actorName,
    action: decision === 'APPROVED' ? 'LEAVE_APPROVED' : 'LEAVE_REJECTED',
    targetModel: 'LeaveRequest',
    targetId: leaveRequest._id,
    targetIdentifier: `${employee.fullName} (${leaveRequest.startDate} to ${leaveRequest.endDate})`,
    details: `${decision} via ${channel}: ${leaveRequest.leaveTypeCode} (${leaveRequest.totalDays}d)`,
  });

  return leaveRequest;
};

// ==========================================
// 1. LEAVE TYPES & BALANCES
// ==========================================

export const getLeaveTypes = async (req, res) => {
  try {
    await ensureDefaultLeaveTypes(req.tenantId);
    const filter = { tenantId: req.tenantId };
    if (req.query.activeOnly === 'true') filter.status = 'ACTIVE';
    const types = await LeaveType.find(filter).sort({ isPaid: -1, code: 1 });
    res.json({ success: true, count: types.length, data: types });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createLeaveType = async (req, res) => {
  try {
    const { name, code, isPaid = true, annualQuota = 12, allowHalfDay = true, carryForwardMax = 0, color = '#4F46E5' } = req.body;
    if (!name || !code) {
      return res.status(400).json({ success: false, message: 'Leave Type name and code are required.' });
    }
    const cleanCode = String(code).toUpperCase().trim();
    const dup = await LeaveType.findOne({ tenantId: req.tenantId, code: cleanCode });
    if (dup) {
      return res.status(400).json({ success: false, message: `Leave code '${cleanCode}' already exists.` });
    }
    const created = await LeaveType.create({
      tenantId: req.tenantId,
      name: String(name).trim(),
      code: cleanCode,
      isPaid: Boolean(isPaid),
      annualQuota: Math.max(0, Number(annualQuota) || 0),
      allowHalfDay: Boolean(allowHalfDay),
      carryForwardMax: Math.max(0, Number(carryForwardMax) || 0),
      color,
    });
    res.status(201).json({ success: true, message: 'Leave type created.', data: created });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateLeaveType = async (req, res) => {
  try {
    const lt = await LeaveType.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!lt) return res.status(404).json({ success: false, message: 'Leave type not found.' });
    const fields = ['name', 'isPaid', 'annualQuota', 'allowHalfDay', 'carryForwardMax', 'color', 'status'];
    fields.forEach((f) => {
      if (req.body[f] !== undefined) lt[f] = req.body[f];
    });
    await lt.save();
    res.json({ success: true, message: 'Leave type updated.', data: lt });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMyLeaveBalances = async (req, res) => {
  try {
    const employee = await resolveRequestEmployee(req);
    if (!employee) {
      return res.status(400).json({ success: false, message: 'Employee profile not linked to account.' });
    }
    const year = parseInt(req.query.year, 10) || new Date().getFullYear();
    const balances = await ensureEmployeeYearBalances(req.tenantId, employee._id, year);
    res.json({ success: true, year, data: balances });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getEmployeeLeaveBalances = async (req, res) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.employeeId, tenantId: req.tenantId });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });
    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Employee outside your area scope.' });
    }
    const year = parseInt(req.query.year, 10) || new Date().getFullYear();
    const balances = await ensureEmployeeYearBalances(req.tenantId, employee._id, year);
    res.json({ success: true, year, data: balances });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const adjustLeaveBalance = async (req, res) => {
  try {
    const { employeeId, leaveTypeId, year = new Date().getFullYear(), allocated, carriedForward } = req.body;
    const employee = await Employee.findOne({ _id: employeeId, tenantId: req.tenantId });
    if (!employee) return res.status(404).json({ success: false, message: 'Employee not found.' });

    const leaveType = await LeaveType.findOne({ _id: leaveTypeId, tenantId: req.tenantId });
    if (!leaveType) return res.status(404).json({ success: false, message: 'Leave type not found.' });

    await ensureEmployeeYearBalances(req.tenantId, employee._id, Number(year));
    const balance = await LeaveBalance.findOne({
      tenantId: req.tenantId,
      employee: employee._id,
      leaveType: leaveType._id,
      year: Number(year),
    });
    if (allocated !== undefined) balance.allocated = Math.max(0, Number(allocated));
    if (carriedForward !== undefined) balance.carriedForward = Math.max(0, Number(carriedForward));
    await balance.save();

    await logAudit({
      req,
      action: 'LEAVE_BALANCE_ADJUSTED',
      targetModel: 'LeaveBalance',
      targetId: balance._id,
      targetIdentifier: `${employee.fullName} (${leaveType.code} ${year})`,
      details: `Adjusted balance: allocated=${balance.allocated}, carriedForward=${balance.carriedForward}`,
    });

    res.json({ success: true, message: 'Leave balance updated.', data: balance });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// ==========================================
// 2. LEAVE REQUESTS WORKFLOW
// ==========================================

export const applyLeave = async (req, res) => {
  try {
    const {
      employeeId: bodyEmpId,
      leaveTypeId,
      startDate,
      endDate,
      isHalfDay = false,
      halfDaySession = 'NONE',
      reason,
    } = req.body;

    if (!leaveTypeId || !startDate || !endDate || !reason || !String(reason).trim()) {
      return res.status(400).json({
        success: false,
        message: 'Leave type, startDate, endDate, and reason are required.',
      });
    }

    let employee = null;
    if (bodyEmpId && COMPANY_ADMIN_ROLES.includes(req.effectiveAccessRole)) {
      employee = await Employee.findOne({ _id: bodyEmpId, tenantId: req.tenantId });
      if (!employee || !(await isEmployeeInScope(req, employee))) {
        return res.status(403).json({ success: false, message: 'Employee not found or outside area scope.' });
      }
    } else {
      employee = await resolveRequestEmployee(req);
    }

    if (!employee) {
      return res.status(400).json({ success: false, message: 'Employee profile not linked to this account.' });
    }

    const leaveType = await LeaveType.findOne({
      _id: leaveTypeId,
      tenantId: req.tenantId,
      status: 'ACTIVE',
    });
    if (!leaveType) {
      return res.status(404).json({ success: false, message: 'Selected leave type is unavailable.' });
    }

    const dates = expandDateRange(startDate, endDate);
    if (dates.length === 0) {
      return res.status(400).json({ success: false, message: 'Invalid leave date range.' });
    }

    if (isHalfDay) {
      if (dates.length !== 1) {
        return res.status(400).json({ success: false, message: 'Half-day leave must be a single date.' });
      }
      if (!leaveType.allowHalfDay) {
        return res.status(400).json({ success: false, message: `${leaveType.name} does not allow half-day requests.` });
      }
    }

    const totalDays = isHalfDay ? 0.5 : dates.length;
    await assertDatesMonthsOpen(dates, req.tenantId, 'apply leave');

    // Prevent duplicate overlapping PENDING / APPROVED requests
    const conflictingRequest = await LeaveRequest.findOne({
      tenantId: req.tenantId,
      employee: employee._id,
      status: { $in: ['PENDING', 'APPROVED'] },
      startDate: { $lte: endDate },
      endDate: { $gte: startDate },
    }).lean();

    if (conflictingRequest) {
      return res.status(409).json({
        success: false,
        code: 'LEAVE_DATE_OVERLAP',
        message: `Selected dates overlap with an existing ${conflictingRequest.status} leave (${conflictingRequest.startDate} to ${conflictingRequest.endDate}).`,
      });
    }

    // Warn on existing punches or roster holidays/week-offs in range
    const [existingSummaries, existingRosters] = await Promise.all([
      AttendanceSummary.find({
        tenantId: req.tenantId,
        employee: employee._id,
        attendanceDate: { $in: dates },
      })
        .select('attendanceDate')
        .lean(),
      ShiftRoster.find({
        tenantId: req.tenantId,
        employee: employee._id,
        date: { $in: dates },
        rosterStatus: { $in: ['HOLIDAY', 'WEEK_OFF', 'COMP_OFF'] },
      })
        .select('date rosterStatus')
        .lean(),
    ]);

    const overlapSet = new Set();
    existingSummaries.forEach((s) => overlapSet.add(s.attendanceDate));
    existingRosters.forEach((r) => overlapSet.add(r.date));
    const overlapDates = Array.from(overlapSet).sort();
    const overlapWarning =
      overlapDates.length > 0
        ? `Schedule/punch overlap noticed on: ${overlapDates.join(', ')}`
        : '';

    // Balance check & pending reservation
    const targetYear = Number(startDate.slice(0, 4));
    await ensureEmployeeYearBalances(req.tenantId, employee._id, targetYear);
    const balance = await LeaveBalance.findOne({
      tenantId: req.tenantId,
      employee: employee._id,
      leaveType: leaveType._id,
      year: targetYear,
    });

    if (leaveType.isPaid && balance) {
      const available =
        Number(balance.allocated || 0) +
        Number(balance.carriedForward || 0) -
        Number(balance.used || 0) -
        Number(balance.pending || 0);
      if (available < totalDays) {
        return res.status(400).json({
          success: false,
          code: 'INSUFFICIENT_LEAVE_BALANCE',
          message: `Insufficient ${leaveType.code} balance. Available: ${available} day(s), requested: ${totalDays} day(s).`,
        });
      }
    }

    if (balance) {
      balance.pending = Number(balance.pending || 0) + totalDays;
      await balance.save();
    }

    const nonce = crypto.randomBytes(18).toString('hex');
    const requestDoc = await LeaveRequest.create({
      tenantId: req.tenantId,
      employee: employee._id,
      employeeId: employee.employeeId,
      leaveType: leaveType._id,
      leaveTypeCode: leaveType.code,
      startDate,
      endDate,
      isHalfDay: Boolean(isHalfDay),
      halfDaySession: isHalfDay ? (halfDaySession === 'SECOND_HALF' ? 'SECOND_HALF' : 'FIRST_HALF') : 'NONE',
      totalDays,
      reason: String(reason).trim(),
      status: 'PENDING',
      overlapDates,
      emailActionTokenHash: sha256Hex(nonce),
      statusHistory: [
        {
          status: 'PENDING',
          changedBy: req.user._id,
          changedByName: employee.fullName,
          channel: 'APP',
          remarks: overlapWarning || 'Applied by employee',
          changedAt: new Date(),
        },
      ],
    });

    // Notify HR / Owners / Area Managers via Bell + Email with signed 1-click links
    const approvers = await resolveLeaveApproverUsers(req.tenantId, employee);
    if (approvers.length > 0) {
      await createInAppNotifications({
        tenantId: req.tenantId,
        recipientUserIds: approvers.map((a) => a._id),
        type: 'LEAVE_APPLIED',
        title: `Leave Applied: ${employee.fullName}`,
        message: `${employee.fullName} requested ${leaveType.code} (${totalDays}d: ${startDate} to ${endDate}).`,
        link: '/admin/leaves',
        metadata: { leaveRequestId: String(requestDoc._id) },
      });

      const { approveToken, rejectToken } = signLeaveEmailActionTokens({
        leaveRequestId: requestDoc._id,
        tenantId: req.tenantId,
        nonce,
      });
      const apiOrigin = (
        process.env.API_PUBLIC_URL || `${req.protocol}://${req.get('host')}`
      ).replace(/\/$/, '');
      const approveUrl = `${apiOrigin}/api/leaves/email-action?token=${encodeURIComponent(approveToken)}`;
      const rejectUrl = `${apiOrigin}/api/leaves/email-action?token=${encodeURIComponent(rejectToken)}`;

      await Promise.all(
        approvers.map((approver) =>
          sendTemplatedEmail({
            tenantId: req.tenantId,
            to: approver.email,
            templateKey: 'LEAVE_APPLIED',
            language: resolveLanguageForUser(approver, req.tenant),
            branding: req.branding,
            companyName: req.tenant?.name || 'GridNest HRMS',
            data: {
              employeeName: employee.fullName,
              employeeId: employee.employeeId,
              leaveTypeName: `${leaveType.name} (${leaveType.code})`,
              startDate,
              endDate,
              totalDays,
              reason: requestDoc.reason,
              overlapWarning,
              approveUrl,
              rejectUrl,
            },
            metadata: { leaveRequestId: String(requestDoc._id), approverId: String(approver._id) },
          })
        )
      );
    }

    await logAudit({
      req,
      action: 'LEAVE_APPLIED',
      targetModel: 'LeaveRequest',
      targetId: requestDoc._id,
      targetIdentifier: `${employee.fullName} (${startDate} to ${endDate})`,
      details: `Applied ${leaveType.code} (${totalDays}d)${overlapWarning ? ` [${overlapWarning}]` : ''}`,
    });

    const populated = await LeaveRequest.findById(requestDoc._id)
      .populate('leaveType', 'name code color isPaid')
      .populate('employee', 'employeeId fullName department designation');

    res.status(201).json({
      success: true,
      message: overlapWarning
        ? `Leave submitted with notice: ${overlapWarning}`
        : 'Leave application submitted for approval.',
      warning: overlapWarning || null,
      data: populated,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
};

export const getMyLeaveRequests = async (req, res) => {
  try {
    const employee = await resolveRequestEmployee(req);
    if (!employee) {
      return res.status(400).json({ success: false, message: 'Employee profile not linked.' });
    }
    const filter = { tenantId: req.tenantId, employee: employee._id };
    if (req.query.status) filter.status = req.query.status;

    const rows = await LeaveRequest.find(filter)
      .populate('leaveType', 'name code color isPaid')
      .sort({ createdAt: -1 });
    res.json({ success: true, count: rows.length, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getTeamLeaveRequests = async (req, res) => {
  try {
    const { status, employeeId } = req.query;
    const filter = { tenantId: req.tenantId };
    if (status) filter.status = status;

    const scopedIds = await getScopedEmployeeIdsForAreaManager(req);
    if (employeeId) {
      if (scopedIds !== null && !scopedIds.includes(String(employeeId))) {
        return res.json({ success: true, count: 0, data: [] });
      }
      filter.employee = employeeId;
    } else if (scopedIds !== null) {
      filter.employee = { $in: scopedIds };
    }

    const rows = await LeaveRequest.find(filter)
      .populate('employee', 'employeeId fullName department designation primaryLocationId')
      .populate('leaveType', 'name code color isPaid')
      .sort({ createdAt: -1 });

    res.json({ success: true, count: rows.length, data: rows });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const reviewLeaveRequest = async (req, res) => {
  try {
    const { decision, remarks = '' } = req.body;
    const leaveRequest = await LeaveRequest.findOne({
      _id: req.params.id,
      tenantId: req.tenantId,
    }).populate('employee', 'tenantId primaryLocationId employeeId fullName');

    if (!leaveRequest) {
      return res.status(404).json({ success: false, message: 'Leave request not found.' });
    }
    if (!(await isEmployeeInScope(req, leaveRequest.employee))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Employee outside your area scope.' });
    }

    const actorName = req.user.fullName || req.user.name || req.user.email || 'Admin';
    const updated = await processLeaveDecision({
      leaveRequest,
      decision,
      actorId: req.user._id,
      actorName,
      channel: 'APP',
      remarks,
      req,
    });

    res.json({
      success: true,
      message: `Leave request ${updated.status.toLowerCase()} successfully.`,
      data: updated,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
};

export const cancelLeaveRequest = async (req, res) => {
  try {
    const leaveRequest = await LeaveRequest.findOne({
      _id: req.params.id,
      tenantId: req.tenantId,
    }).populate('employee', 'tenantId primaryLocationId employeeId fullName');

    if (!leaveRequest) {
      return res.status(404).json({ success: false, message: 'Leave request not found.' });
    }

    const requesterEmpId = req.user?.employee?._id || req.user?.employee;
    const isSelf = requesterEmpId && String(requesterEmpId) === String(leaveRequest.employee?._id);
    const isAdminInScope =
      COMPANY_ADMIN_ROLES.includes(req.effectiveAccessRole) &&
      (await isEmployeeInScope(req, leaveRequest.employee));

    if (!isSelf && !isAdminInScope) {
      return res.status(403).json({ success: false, message: 'Forbidden: Cannot cancel this leave request.' });
    }

    if (!['PENDING', 'APPROVED'].includes(leaveRequest.status)) {
      return res.status(400).json({
        success: false,
        message: `Cannot cancel a leave request that is already ${leaveRequest.status}.`,
      });
    }

    const dates = expandDateRange(leaveRequest.startDate, leaveRequest.endDate);
    await assertDatesMonthsOpen(dates, req.tenantId, 'cancel leave request');

    const wasApproved = leaveRequest.status === 'APPROVED';
    const targetYear = Number(leaveRequest.startDate.slice(0, 4));
    const balance = await LeaveBalance.findOne({
      tenantId: req.tenantId,
      employee: leaveRequest.employee._id,
      leaveType: leaveRequest.leaveType,
      year: targetYear,
    });

    if (balance) {
      if (wasApproved) {
        balance.used = Math.max(0, Number(balance.used || 0) - leaveRequest.totalDays);
      } else {
        balance.pending = Math.max(0, Number(balance.pending || 0) - leaveRequest.totalDays);
      }
      await balance.save();
    }

    if (wasApproved) {
      await ShiftRoster.deleteMany({
        tenantId: req.tenantId,
        employee: leaveRequest.employee._id,
        date: { $in: dates },
        rosterStatus: 'LEAVE',
      });
    }

    const actorName = req.user.fullName || req.user.name || req.user.email;
    leaveRequest.status = 'CANCELLED';
    leaveRequest.emailActionTokenHash = '';
    leaveRequest.statusHistory.push({
      status: 'CANCELLED',
      changedBy: req.user._id,
      changedByName: actorName,
      channel: 'APP',
      remarks: req.body?.reason || 'Cancelled',
      changedAt: new Date(),
    });
    await leaveRequest.save();

    await logAudit({
      req,
      action: 'LEAVE_CANCELLED',
      targetModel: 'LeaveRequest',
      targetId: leaveRequest._id,
      targetIdentifier: `${leaveRequest.employee?.fullName} (${leaveRequest.startDate} to ${leaveRequest.endDate})`,
      details: `Leave cancelled (${wasApproved ? 'reverted approved roster LEAVE entries' : 'from pending'})`,
    });

    res.json({ success: true, message: 'Leave request cancelled.', data: leaveRequest });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
};

/**
 * Signed expiring email approval link handler (single-use atomic action).
 */
export const handleSignedEmailLeaveAction = async (req, res) => {
  const wantsJson =
    req.query.format === 'json' ||
    String(req.headers.accept || '').includes('application/json');

  const sendResponse = (statusCode, payload) => {
    if (wantsJson) {
      return res.status(statusCode).json(payload);
    }
    const ok = payload.success;
    return res
      .status(statusCode)
      .send(
        `<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;padding:40px;background:#f8fafc;color:#0f172a;"><div style="max-width:480px;margin:0 auto;background:#fff;padding:28px;border-radius:14px;border:1px solid #e2e8f0;"><h2 style="margin-top:0;color:${
          ok ? '#059669' : '#e11d48'
        };">${ok ? 'Action Completed' : 'Action Unavailable'}</h2><p>${String(
          payload.message || ''
        ).replace(/[<>&]/g, '')}</p></div></body></html>`
      );
  };

  try {
    const token = String(req.query.token || req.body?.token || '').trim();
    if (!token) {
      return sendResponse(400, { success: false, message: 'Missing approval token.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, getJwtSecret());
    } catch {
      return sendResponse(401, { success: false, message: 'Approval link is invalid or expired.' });
    }

    if (decoded.purpose !== 'LEAVE_EMAIL_ACTION') {
      return sendResponse(400, { success: false, message: 'Invalid approval token purpose.' });
    }

    const tenant = await Tenant.findById(decoded.tenantId).lean();
    if (!tenant || tenant.status === 'SUSPENDED') {
      return sendResponse(403, { success: false, message: 'Company workspace is unavailable or suspended.' });
    }

    const leaveRequest = await LeaveRequest.findOne({
      _id: decoded.requestId,
      tenantId: decoded.tenantId,
    });

    if (!leaveRequest) {
      return sendResponse(404, { success: false, message: 'Leave request not found.' });
    }

    if (
      !leaveRequest.emailActionTokenHash ||
      leaveRequest.emailActionTokenHash !== sha256Hex(decoded.nonce)
    ) {
      return sendResponse(409, {
        success: false,
        code: 'LEAVE_TOKEN_CONSUMED',
        message: 'This email approval link has already been used or invalidated.',
      });
    }

    const updated = await processLeaveDecision({
      leaveRequest,
      decision: decoded.decision,
      actorId: null,
      actorName: 'Email Approver Link',
      channel: 'EMAIL',
      remarks: `Action via signed email link (${decoded.decision})`,
      req,
    });

    return sendResponse(200, {
      success: true,
      message: `Leave request successfully ${updated.status.toLowerCase()} via email action.`,
      data: { _id: updated._id, status: updated.status },
    });
  } catch (error) {
    return sendResponse(error.statusCode || 500, {
      success: false,
      code: error.code,
      message: error.message,
    });
  }
};
