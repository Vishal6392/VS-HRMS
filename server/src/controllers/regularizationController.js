import AttendanceRegularizationRequest from '../models/AttendanceRegularizationRequest.js';
import Employee from '../models/Employee.js';
import {
  resolveOperativeShiftForPunch,
  recordValidatedPunch,
} from '../services/attendancePunchService.js';
import {
  createInAppNotifications,
  resolveLeaveApproverUsers,
} from '../services/notificationService.js';
import { logAudit } from '../services/auditService.js';
import { assertMonthOpen } from '../utils/monthLockGuard.js';
import { getManagedLocationIds, isAreaManagerRequest } from '../middleware/tenantScope.js';

const parseDateAndTimeToIst = (dateStr, timeInput) => {
  if (!timeInput) return null;
  const raw = String(timeInput).trim();
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    const hhmmss = raw.length === 5 ? `${raw}:00` : raw;
    return new Date(`${dateStr}T${hhmmss}+05:30`);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

export const createRegularizationRequest = async (req, res) => {
  try {
    const emp = await Employee.findOne({ tenantId: req.tenantId, user: req.user._id });
    if (!emp) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    const { attendanceDate, eventType, requestedTime, reason } = req.body;
    if (!attendanceDate || !/^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)) {
      return res.status(400).json({ success: false, message: 'Valid attendanceDate (YYYY-MM-DD) is required.' });
    }
    if (!['CHECK_IN', 'CHECK_OUT', 'BREAK_START', 'BREAK_END'].includes(eventType)) {
      return res.status(400).json({ success: false, message: 'Valid eventType is required.' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({ success: false, message: 'Reason is required.' });
    }

    const requestedTimestamp = parseDateAndTimeToIst(attendanceDate, requestedTime);
    if (!requestedTimestamp) {
      return res.status(400).json({ success: false, message: 'Valid requestedTime (e.g. 06:00) is required.' });
    }

    await assertMonthOpen(attendanceDate, req.tenantId, 'submit missed-punch regularization');

    const request = await AttendanceRegularizationRequest.create({
      tenantId: req.tenantId,
      employee: emp._id,
      employeeId: emp.employeeId,
      attendanceDate,
      eventType,
      requestedTimestamp,
      reason: String(reason).trim(),
    });

    const approvers = await resolveLeaveApproverUsers(req.tenantId, emp);
    if (approvers.length > 0) {
      await createInAppNotifications({
        tenantId: req.tenantId,
        recipientUserIds: approvers.map((u) => u._id),
        type: 'REGULARIZATION_REQUESTED',
        title: 'Missed Punch Request',
        message: `${emp.fullName} (${emp.employeeId}) requested ${eventType} on ${attendanceDate}.`,
        link: '/admin/attendance',
        metadata: { requestId: String(request._id) },
      });
    }

    res.status(201).json({
      success: true,
      message: 'Missed-punch regularization request submitted for HR approval.',
      data: request,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

export const getMyRegularizations = async (req, res) => {
  try {
    const emp = await Employee.findOne({ tenantId: req.tenantId, user: req.user._id }).lean();
    if (!emp) return res.json({ success: true, data: [] });

    const list = await AttendanceRegularizationRequest.find({
      tenantId: req.tenantId,
      employee: emp._id,
    }).sort({ createdAt: -1 });
    res.json({ success: true, data: list });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getTeamRegularizations = async (req, res) => {
  try {
    const filter = { tenantId: req.tenantId };
    if (req.query.status) filter.status = req.query.status;

    if (isAreaManagerRequest(req)) {
      const managedIds = getManagedLocationIds(req);
      const scopedEmps = await Employee.find({
        tenantId: req.tenantId,
        primaryLocationId: { $in: managedIds },
      })
        .select('_id')
        .lean();
      filter.employee = { $in: scopedEmps.map((e) => e._id) };
    }

    const list = await AttendanceRegularizationRequest.find(filter)
      .populate('employee', 'fullName employeeId department designation')
      .populate('reviewedBy', 'name email')
      .sort({ createdAt: -1 });

    res.json({ success: true, data: list });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const reviewRegularizationRequest = async (req, res) => {
  try {
    const { action, approvedTime, reviewRemarks = '' } = req.body;
    if (!['APPROVED', 'REJECTED'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Action must be APPROVED or REJECTED.' });
    }

    const request = await AttendanceRegularizationRequest.findOne({
      _id: req.params.id,
      tenantId: req.tenantId,
    });
    if (!request) {
      return res.status(404).json({ success: false, message: 'Regularization request not found.' });
    }
    if (request.status !== 'PENDING') {
      return res.status(400).json({ success: false, message: `Request is already ${request.status}.` });
    }

    const employee = await Employee.findOne({ _id: request.employee, tenantId: req.tenantId }).populate(
      'assignedShift'
    );
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    if (isAreaManagerRequest(req)) {
      const managedIds = getManagedLocationIds(req);
      if (!employee.primaryLocationId || !managedIds.includes(String(employee.primaryLocationId))) {
        return res.status(403).json({ success: false, message: 'Outside your managed locations.' });
      }
    }

    let createdEvent = null;
    let finalApprovedTs = request.requestedTimestamp;

    if (action === 'APPROVED') {
      await assertMonthOpen(request.attendanceDate, req.tenantId, 'approve missed-punch regularization');

      if (approvedTime) {
        const parsed = parseDateAndTimeToIst(request.attendanceDate, approvedTime);
        if (!parsed) {
          return res.status(400).json({ success: false, message: 'Invalid approvedTime format.' });
        }
        finalApprovedTs = parsed;
      }

      const { shift } = await resolveOperativeShiftForPunch({
        employee,
        punchDate: finalApprovedTs,
      });

      const punchResult = await recordValidatedPunch({
        req,
        employee,
        shift,
        eventType: request.eventType,
        punchNow: finalApprovedTs,
        latitude: 0,
        longitude: 0,
        accuracy: 0,
        geofenceResult: {
          matchedLocation: null,
          matchedLocationName: 'Manual Regularization',
          distance: 0,
          geofenceStatus: 'NOT_APPLICABLE',
        },
        punchSource: 'MANUAL',
        notes: `Manual Punch (Regularized by HR): ${request.reason}${reviewRemarks ? ` — ${reviewRemarks}` : ''}`,
      });

      createdEvent = punchResult.event;
      request.approvedTimestamp = finalApprovedTs;
      request.createdEventId = createdEvent?._id || null;
    }

    request.status = action;
    request.reviewRemarks = String(reviewRemarks || '').trim();
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    await request.save();

    await logAudit({
      req,
      action:
        action === 'APPROVED'
          ? 'ATTENDANCE_REGULARIZATION_APPROVED'
          : 'ATTENDANCE_REGULARIZATION_REJECTED',
      targetModel: 'AttendanceRegularizationRequest',
      targetId: request._id,
      targetIdentifier: `${employee.employeeId} (${request.attendanceDate} ${request.eventType})`,
      details:
        action === 'APPROVED'
          ? `Approved manual ${request.eventType} punch at ${finalApprovedTs.toISOString()} (requested: ${request.requestedTimestamp.toISOString()})`
          : `Rejected missed-punch request: ${reviewRemarks || 'No remarks'}`,
      beforeValue: {
        requestedTimestamp: request.requestedTimestamp,
        eventType: request.eventType,
      },
      afterValue: {
        status: action,
        approvedTimestamp: request.approvedTimestamp,
        punchSource: action === 'APPROVED' ? 'MANUAL' : null,
      },
    });

    if (employee.user) {
      await createInAppNotifications({
        tenantId: req.tenantId,
        recipientUserIds: [employee.user],
        type: action === 'APPROVED' ? 'REGULARIZATION_APPROVED' : 'REGULARIZATION_REJECTED',
        title: action === 'APPROVED' ? 'Missed Punch Approved' : 'Missed Punch Rejected',
        message:
          action === 'APPROVED'
            ? `Your ${request.eventType} for ${request.attendanceDate} was approved as a Manual Punch.`
            : `Your ${request.eventType} request for ${request.attendanceDate} was rejected.`,
        link: '/employee/attendance',
        metadata: { requestId: String(request._id) },
      });
    }

    res.json({
      success: true,
      message:
        action === 'APPROVED'
          ? 'Regularization approved and Manual Punch recorded.'
          : 'Regularization request rejected.',
      data: { request, event: createdEvent },
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};
