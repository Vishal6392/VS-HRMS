import jwt from 'jsonwebtoken';
import AttendanceEvent from '../models/AttendanceEvent.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import Employee from '../models/Employee.js';
import Shift from '../models/Shift.js';
import Location from '../models/Location.js';
import EmployeeLocationAssignment from '../models/EmployeeLocationAssignment.js';
import { getJwtSecret } from '../config/securityConfig.js';
import {
  FACE_MATCH_THRESHOLD,
  computeFaceDistance,
  isValidFaceDescriptor,
  normalizeFaceDescriptor,
} from '../utils/faceMath.js';
import {
  getShiftDateForPunch,
  getLocalDateYMD,
  parseDateAndTimeToIst,
} from '../services/attendanceEngine.js';
import { logAudit } from '../services/auditService.js';
import { calculateDistanceInMeters, validateEmployeeGeofence } from '../utils/geofence.js';
import { assertMonthOpen } from '../utils/monthLockGuard.js';
import {
  loadRosterContext,
  resolveExpectedSchedule,
} from '../services/rosterEngine.js';
import {
  resolveOperativeShiftForPunch,
  recordValidatedPunch,
} from '../services/attendancePunchService.js';
import {
  COMPANY_ADMIN_ROLES,
  getScopedEmployeeIdsForAreaManager,
  isEmployeeInScope,
} from '../middleware/tenantScope.js';

const resolveRequestEmployee = async (req, { populateShift = false, includeFaceDescriptor = false } = {}) => {
  const empId = req.user.employee?._id || req.user.employee;
  let query = empId
    ? Employee.findOne({ _id: empId, tenantId: req.tenantId })
    : null;

  if (query && populateShift) query = query.populate('assignedShift');
  if (query && includeFaceDescriptor) query = query.select('+faceDescriptor +faceSamplePhoto');
  let employee = query ? await query : null;

  if (!employee) {
    let fallbackQuery = Employee.findOne({
      tenantId: req.tenantId,
      $or: [{ user: req.user._id }, { email: req.user.email?.toLowerCase().trim() }],
    });
    if (populateShift) fallbackQuery = fallbackQuery.populate('assignedShift');
    if (includeFaceDescriptor) fallbackQuery = fallbackQuery.select('+faceDescriptor +faceSamplePhoto');
    employee = await fallbackQuery;
  }

  return employee;
};

const verifyAndLockEmployeeFace = async ({
  req,
  employee,
  eventType,
  faceDescriptor,
  photoUrl = '',
  livenessVerified = false,
}) => {
  if (!req.features?.faceRecognition || (eventType !== 'CHECK_IN' && eventType !== 'CHECK_OUT')) {
    return { allowed: true, mode: 'SKIPPED' };
  }

  if (!isValidFaceDescriptor(faceDescriptor)) {
    return {
      allowed: false,
      status: 400,
      body: {
        success: false,
        code: 'FACE_VERIFICATION_REQUIRED',
        message: 'Live face verification is required. Ensure camera is clear and your face is visible.',
      },
    };
  }

  if (!employee.faceEnrolled || !Array.isArray(employee.faceDescriptor) || employee.faceDescriptor.length !== 128) {
    if (livenessVerified !== true) {
      return {
        allowed: false,
        status: 400,
        body: {
          success: false,
          code: 'LIVENESS_REQUIRED',
          message: 'Please blink or look directly at the camera to complete first-time face lock setup.',
        },
      };
    }

    employee.faceEnrolled = true;
    employee.faceDescriptor = normalizeFaceDescriptor(faceDescriptor);
    employee.faceSamplePhoto = photoUrl ? String(photoUrl).slice(0, 120000) : '';
    employee.faceEnrolledAt = new Date();
    employee.faceEnrolledBy = req.user._id;
    employee.faceLockStatus = 'ENROLLED';
    await employee.save();

    await logAudit({
      req,
      action: 'EMPLOYEE_FACE_ENROLLED',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `First-time face lock captured automatically during ${eventType}`,
    });

    return { allowed: true, mode: 'FIRST_ENROLL', distance: 0 };
  }

  const distance = computeFaceDistance(employee.faceDescriptor, faceDescriptor);
  if (distance > FACE_MATCH_THRESHOLD) {
    await logAudit({
      req,
      action: 'FACE_MISMATCH_BLOCKED',
      targetModel: 'AttendanceEvent',
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Blocked ${eventType}: live face did not match enrolled profile (distance ${distance} > ${FACE_MATCH_THRESHOLD})`,
      afterValue: {
        employeeId: employee.employeeId,
        eventType,
        distance,
        threshold: FACE_MATCH_THRESHOLD,
        livePhotoCaptured: Boolean(photoUrl),
      },
    });

    return {
      allowed: false,
      status: 403,
      body: {
        success: false,
        faceMismatch: true,
        code: 'FACE_MISMATCH',
        distance,
        threshold: FACE_MATCH_THRESHOLD,
        message:
          'Face verification failed: Face does not match your enrolled profile. Proxy punch blocked — ask HR to reset if needed.',
      },
    };
  }

  return { allowed: true, mode: 'MATCHED', distance };
};

export const checkPunchLocation = async (req, res) => {
  try {
    const { latitude, longitude, accuracy } = req.body;
    const employee = await resolveRequestEmployee(req);

    if (!employee) {
      return res.status(400).json({
        success: false,
        message: 'Employee profile not associated with this account.',
      });
    }

    const geofenceResult = await validateEmployeeGeofence({
      employee,
      latitude: Number(latitude),
      longitude: Number(longitude),
      accuracy: Number(accuracy) || 0,
      punchDate: new Date(),
    });

    res.json({
      success: true,
      data: geofenceResult,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const punchAttendance = async (req, res) => {
  try {
    if (req.features?.mobilePunch === false) {
      return res.status(403).json({
        success: false,
        code: 'FEATURE_DISABLED',
        message: 'Mobile GPS attendance is not enabled in your company plan.',
      });
    }

    const {
      eventType,
      latitude,
      longitude,
      accuracy,
      photoUrl = '',
      breakType = 'LUNCH',
      notes = '',
      faceDescriptor = null,
      livenessVerified = false,
    } = req.body;

    if (!eventType || !['CHECK_IN', 'BREAK_START', 'BREAK_END', 'CHECK_OUT'].includes(eventType)) {
      return res.status(400).json({ success: false, message: 'Invalid or missing attendance event type.' });
    }

    if (latitude === undefined || longitude === undefined) {
      return res.status(400).json({
        success: false,
        message: 'Location coordinates (GPS) are required to verify attendance.',
      });
    }

    const requiresPhoto =
      (eventType === 'CHECK_IN' || eventType === 'CHECK_OUT') &&
      req.features?.selfieVerification !== false;
    if (requiresPhoto && (!photoUrl || photoUrl.trim() === '')) {
      return res.status(400).json({
        success: false,
        message: 'Live photo verification is required for Check In and Check Out.',
      });
    }

    const employee = await resolveRequestEmployee(req, {
      populateShift: true,
      includeFaceDescriptor: req.features?.faceRecognition === true,
    });

    if (!employee) {
      return res.status(400).json({ success: false, message: 'Employee profile not associated with this user.' });
    }

    if (employee.employmentStatus !== 'ACTIVE') {
      return res.status(403).json({ success: false, message: 'Your employment status is inactive. Cannot mark attendance.' });
    }

    const punchNow = new Date();
    const { shift } = await resolveOperativeShiftForPunch({ employee, punchDate: punchNow });
    if (!shift) {
      return res.status(400).json({ success: false, message: 'No shift assigned to employee. Contact HR.' });
    }

    let geofenceResult = {
      allowed: true,
      geofenceStatus: 'BYPASSED',
      distance: 0,
      matchedLocation: null,
      matchedLocationName: '',
    };

    if (req.features?.geofenceVerification !== false) {
      geofenceResult = await validateEmployeeGeofence({
        employee,
        latitude: Number(latitude),
        longitude: Number(longitude),
        accuracy: Number(accuracy) || 0,
        punchDate: punchNow,
      });

      if (!geofenceResult.allowed) {
        await logAudit({
          req,
          action: 'GEOFENCE_ATTENDANCE_BLOCKED',
          targetModel: 'AttendanceEvent',
          targetIdentifier: `${employee.fullName} (${eventType})`,
          details: `Blocked ${eventType} attempt: ${geofenceResult.message}`,
          afterValue: {
            employeeId: employee.employeeId,
            eventType,
            latitude: Number(latitude),
            longitude: Number(longitude),
            accuracy: Number(accuracy) || 0,
            reason: geofenceResult.reason,
            nearestLocation: geofenceResult.nearestLocation?.locationName || null,
            distance: geofenceResult.distance || null,
            allowedRadius: geofenceResult.allowedRadius || null,
            outsideMeters: geofenceResult.outsideMeters || null,
          },
        });

        return res.status(400).json({
          success: false,
          geofenceBlocked: true,
          reason: geofenceResult.reason,
          message: geofenceResult.message,
          details: geofenceResult,
        });
      }
    }

    const faceCheck = await verifyAndLockEmployeeFace({
      req,
      employee,
      eventType,
      faceDescriptor,
      photoUrl,
      livenessVerified,
    });
    if (!faceCheck.allowed) {
      return res.status(faceCheck.status).json(faceCheck.body);
    }

    const data = await recordValidatedPunch({
      req,
      employee,
      shift,
      eventType,
      punchNow,
      latitude: Number(latitude),
      longitude: Number(longitude),
      accuracy: Number(accuracy) || 0,
      photoUrl,
      breakType,
      notes,
      geofenceResult,
      punchSource: 'MOBILE_GPS',
    });

    res.json({
      success: true,
      message: `${eventType.replace('_', ' ')} recorded successfully!`,
      data,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message, code: error.code });
  }
};

export const qrPunchAttendance = async (req, res) => {
  try {
    const {
      qrToken,
      eventType = 'CHECK_IN',
      latitude,
      longitude,
      accuracy = 0,
      photoUrl = '',
      breakType = 'LUNCH',
      notes = '',
      faceDescriptor = null,
      livenessVerified = false,
    } = req.body;

    if (!qrToken || !String(qrToken).trim()) {
      return res.status(400).json({ success: false, message: 'Location QR token is required.' });
    }

    if (!['CHECK_IN', 'BREAK_START', 'BREAK_END', 'CHECK_OUT'].includes(eventType)) {
      return res.status(400).json({ success: false, message: 'Invalid attendance event type.' });
    }

    let rawToken = String(qrToken).trim();
    if (rawToken.startsWith('{')) {
      try {
        const parsed = JSON.parse(rawToken);
        if (parsed?.qrToken || parsed?.token) rawToken = String(parsed.qrToken || parsed.token);
      } catch {}
    }

    let decoded;
    try {
      decoded = jwt.verify(rawToken, getJwtSecret());
    } catch {
      return res.status(401).json({
        success: false,
        code: 'INVALID_LOCATION_QR',
        message: 'Invalid or tampered Location QR code.',
      });
    }

    if (decoded.typ !== 'GRIDNEST_LOC_QR' || !decoded.tid || !decoded.lid || !decoded.n) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_LOCATION_QR',
        message: 'Unrecognized Location QR payload.',
      });
    }

    if (String(decoded.tid) !== String(req.tenantId)) {
      return res.status(403).json({
        success: false,
        code: 'QR_CROSS_TENANT',
        message: 'This Location QR code belongs to a different company workspace.',
      });
    }

    const location = await Location.findOne({ _id: decoded.lid, tenantId: req.tenantId });
    if (!location || location.status !== 'ACTIVE' || location.qrConfig?.enabled === false) {
      return res.status(403).json({
        success: false,
        code: 'QR_LOCATION_DISABLED',
        message: 'Location QR punch is currently inactive or disabled for this site.',
      });
    }

    if (!location.qrConfig?.qrNonce || location.qrConfig.qrNonce !== decoded.n) {
      return res.status(401).json({
        success: false,
        code: 'QR_EXPIRED_OR_ROTATED',
        message: 'This Location QR code has been rotated. Please scan the latest printed Location QR.',
      });
    }

    const employee = await resolveRequestEmployee(req, {
      populateShift: true,
      includeFaceDescriptor: req.features?.faceRecognition === true,
    });
    if (!employee) {
      return res.status(400).json({ success: false, message: 'Employee profile not associated with this user.' });
    }
    if (employee.employmentStatus !== 'ACTIVE') {
      return res.status(403).json({ success: false, message: 'Your employment status is inactive.' });
    }

    const punchNow = new Date();

    // Check employee authorization for this location
    let isLocationAuthorized =
      employee.attendanceLocationPolicy === 'ANYWHERE' ||
      (employee.primaryLocationId && String(employee.primaryLocationId) === String(location._id));

    if (!isLocationAuthorized) {
      const asg = await EmployeeLocationAssignment.findOne({
        tenantId: req.tenantId,
        employeeId: employee._id,
        locationId: location._id,
        status: 'ACTIVE',
      }).lean();

      if (asg) {
        const nowTs = punchNow.getTime();
        const fromOk = !asg.validFrom || nowTs >= new Date(asg.validFrom).setHours(0, 0, 0, 0);
        const tillOk = !asg.validTill || nowTs <= new Date(asg.validTill).setHours(23, 59, 59, 999);
        isLocationAuthorized = fromOk && tillOk;
      }
    }

    if (!isLocationAuthorized) {
      return res.status(403).json({
        success: false,
        code: 'QR_LOCATION_NOT_ASSIGNED',
        message: `You are not assigned to punch via QR at '${location.locationName}'.`,
      });
    }

    const requiresSelfie =
      (eventType === 'CHECK_IN' || eventType === 'CHECK_OUT') &&
      Boolean(location.qrConfig?.requireSelfie);
    if (requiresSelfie && (!photoUrl || !String(photoUrl).trim())) {
      return res.status(400).json({
        success: false,
        code: 'QR_SELFIE_REQUIRED',
        message: `A live selfie photo is required for Location QR punches at '${location.locationName}'.`,
      });
    }

    let distance = 0;
    const hasCoords = latitude !== undefined && longitude !== undefined && latitude !== null && longitude !== null;
    if (hasCoords) {
      distance = Math.round(
        calculateDistanceInMeters(
          Number(latitude),
          Number(longitude),
          location.latitude,
          location.longitude
        )
      );
    }

    if (location.qrConfig?.requireGpsWithinRadius) {
      if (!hasCoords) {
        return res.status(400).json({
          success: false,
          code: 'GPS_REQUIRED_WITH_QR',
          message: `GPS location is required alongside QR scan at '${location.locationName}'.`,
        });
      }
      if (distance > location.allowedRadiusMeters) {
        return res.status(400).json({
          success: false,
          geofenceBlocked: true,
          code: 'OUTSIDE_QR_LOCATION_RADIUS',
          message: `You are ${distance}m away from '${location.locationName}' (allowed: ${location.allowedRadiusMeters}m).`,
        });
      }
    }

    const { shift } = await resolveOperativeShiftForPunch({ employee, punchDate: punchNow });
    if (!shift) {
      return res.status(400).json({ success: false, message: 'No shift assigned to employee. Contact HR.' });
    }

    if (req.features?.faceRecognition && Array.isArray(faceDescriptor) && faceDescriptor.length > 0) {
      const qrFaceCheck = await verifyAndLockEmployeeFace({
        req,
        employee,
        eventType,
        faceDescriptor,
        photoUrl,
        livenessVerified,
      });
      if (!qrFaceCheck.allowed) {
        return res.status(qrFaceCheck.status).json(qrFaceCheck.body);
      }
    }

    const data = await recordValidatedPunch({
      req,
      employee,
      shift,
      eventType,
      punchNow,
      latitude: hasCoords ? Number(latitude) : location.latitude,
      longitude: hasCoords ? Number(longitude) : location.longitude,
      accuracy: Number(accuracy) || 0,
      photoUrl,
      breakType,
      notes: notes ? `${notes} [Location QR]` : 'Location QR Punch',
      geofenceResult: {
        matchedLocation: location,
        matchedLocationName: location.locationName,
        distance,
        geofenceStatus: 'ALLOWED',
      },
      punchSource: 'LOCATION_QR',
      qrLocationId: location._id,
    });

    await logAudit({
      req,
      action: 'LOCATION_QR_PUNCH',
      targetModel: 'AttendanceEvent',
      targetId: data.event?._id,
      targetIdentifier: `${employee.fullName} @ ${location.locationName}`,
      details: `${eventType} recorded via Location QR at ${location.locationName}`,
    });

    res.json({
      success: true,
      message: `${eventType.replace('_', ' ')} recorded via Location QR at ${location.locationName}!`,
      data,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message, code: error.code });
  }
};

export const getTodayAttendance = async (req, res) => {
  try {
    const employee = await resolveRequestEmployee(req, { populateShift: true });

    if (!employee) {
      return res.status(400).json({ success: false, message: 'Employee profile not found.' });
    }

    const now = new Date();
    const todayDate = getShiftDateForPunch(now, employee.assignedShift);

    // Resolve roster schedule for todayDate inside tenant
    const rosterCtx = await loadRosterContext({
      startDate: todayDate,
      endDate: todayDate,
      employeeIds: [employee._id],
      tenantId: req.tenantId,
    });

    const expected = resolveExpectedSchedule({
      employee,
      dateStr: todayDate,
      rostersMap: rosterCtx.rostersMap,
      holidaysMap: rosterCtx.holidaysMap,
      departmentRuleMap: rosterCtx.departmentRuleMap,
    });

    const operativeShift = expected.shift || employee.assignedShift;

    let summary = await AttendanceSummary.findOne({
      tenantId: req.tenantId,
      employee: employee._id,
      attendanceDate: todayDate,
    })
      .populate('shift')
      .populate({
        path: 'events',
        options: { sort: { timestamp: 1 } },
      });

    res.json({
      success: true,
      attendanceDate: todayDate,
      shift: operativeShift,
      todaySchedule: {
        expectedStatus: expected.expectedStatus,
        shift: operativeShift,
        isWorkRequired: expected.isWorkRequired,
        isWeeklyOff: expected.expectedStatus === 'WEEK_OFF',
        isCompOff: expected.expectedStatus === 'COMP_OFF',
        isHoliday: expected.expectedStatus === 'HOLIDAY',
        compOffForDate: expected.compOffForDate || null,
        holidayName: expected.holiday?.holidayName || null,
        remarks: expected.remarks || '',
      },
      employee: {
        _id: employee._id,
        employeeId: employee.employeeId,
        fullName: employee.fullName,
        department: employee.department,
        designation: employee.designation,
      },
      summary: summary || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMyAttendanceHistory = async (req, res) => {
  try {
    const { startDate, endDate, month, year } = req.query;
    const empId = req.user.employee?._id || req.user.employee;
    const empCode = req.user.employee?.employeeId;

    const filter = {
      tenantId: req.tenantId,
      $or: [
        ...(empId ? [{ employee: empId }] : []),
        ...(empCode ? [{ employeeId: empCode }] : []),
      ],
    };

    if (filter.$or.length === 0) {
      return res.status(400).json({ success: false, message: 'Employee profile not associated with this account.' });
    }

    // Handle Month & Year or explicit startDate & endDate
    let queryStartDate = startDate;
    let queryEndDate = endDate;

    if (month && year) {
      const m = Number(month);
      const y = Number(year);
      const daysInMonth = new Date(y, m, 0).getDate();
      queryStartDate = `${y}-${String(m).padStart(2, '0')}-01`;
      queryEndDate = `${y}-${String(m).padStart(2, '0')}-${String(daysInMonth).padStart(2, '0')}`;
    }

    if (queryStartDate && queryEndDate) {
      filter.attendanceDate = { $gte: queryStartDate, $lte: queryEndDate };
    }

    const summaries = await AttendanceSummary.find(filter)
      .populate('shift')
      .populate({
        path: 'events',
        options: { sort: { timestamp: 1 } },
      })
      .sort({ attendanceDate: -1 });

    // Calculate aggregated KPIs for the employee
    let presentDays = 0;
    let absentDays = 0;
    let lateDays = 0;
    let halfDays = 0;
    let totalWorkingHours = 0;
    let totalOvertimeMinutes = 0;
    let totalLateMinutes = 0;
    let totalBreakMinutes = 0;

    summaries.forEach((s) => {
      if (['PRESENT', 'WORKING', 'CHECKED_OUT', 'LATE', 'HALF_DAY'].includes(s.status)) {
        presentDays++;
      } else if (s.status === 'ABSENT') {
        absentDays++;
      }
      if (s.status === 'HALF_DAY') halfDays++;
      if (s.lateMinutes > 0) {
        lateDays++;
        totalLateMinutes += s.lateMinutes;
      }
      totalWorkingHours += s.workingHours || 0;
      totalOvertimeMinutes += s.overtimeMinutes || 0;
      totalBreakMinutes += s.breakDurationMinutes || 0;
    });

    const onTimePercentage = presentDays > 0 ? Math.max(0, Math.round(((presentDays - lateDays) / presentDays) * 100)) : 100;

    res.json({
      success: true,
      count: summaries.length,
      kpis: {
        presentDays,
        absentDays,
        lateDays,
        halfDays,
        totalWorkingHours: Number(totalWorkingHours.toFixed(1)),
        totalOvertimeHours: Number((totalOvertimeMinutes / 60).toFixed(1)),
        totalLateMinutes,
        totalBreakMinutes,
        onTimePercentage,
      },
      data: summaries,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAllAttendance = async (req, res) => {
  try {
    const { date, department, shift, status, search } = req.query;
    const targetDate = date || new Date().toISOString().split('T')[0];

    const matchQuery = { tenantId: req.tenantId, attendanceDate: targetDate };
    if (shift) matchQuery.shift = shift;
    if (status) matchQuery.status = status;

    const scopedIds = await getScopedEmployeeIdsForAreaManager(req);
    if (scopedIds !== null) {
      matchQuery.employee = { $in: scopedIds };
    }

    // Fetch summaries for targetDate inside tenant
    let summaries = await AttendanceSummary.find(matchQuery)
      .populate({
        path: 'employee',
        select: 'employeeId fullName email department designation profilePhoto assignedShift employmentStatus primaryLocationId',
      })
      .populate('shift')
      .populate('events')
      .sort({ 'employee.fullName': 1 });

    // Filter by department or search string on employee
    if (department) {
      summaries = summaries.filter((s) => s.employee?.department === department);
    }
    if (search) {
      const q = search.toLowerCase();
      summaries = summaries.filter(
        (s) =>
          s.employee?.fullName?.toLowerCase().includes(q) ||
          s.employee?.employeeId?.toLowerCase().includes(q)
      );
    }

    // Also get list of all active employees in scope to know who is absent
    const adminEmail = (process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
    const empQuery = {
      tenantId: req.tenantId,
      employmentStatus: 'ACTIVE',
      employeeId: { $ne: 'ADM001' },
      ...(adminEmail ? { email: { $ne: adminEmail } } : {}),
    };
    if (scopedIds !== null) {
      empQuery._id = { $in: scopedIds };
    }
    const allEmployees = await Employee.find(empQuery).populate('assignedShift');

    // Filter out any legacy admin summary records
    const cleanSummaries = summaries.filter(
      (s) => s.employeeId !== 'ADM001' && (!adminEmail || s.employee?.email !== adminEmail)
    );

    const totalActive = allEmployees.length;
    const presentCount = cleanSummaries.filter((s) => ['PRESENT', 'LATE', 'WORKING', 'ON_BREAK', 'CHECKED_OUT', 'HALF_DAY'].includes(s.status)).length;
    const lateCount = cleanSummaries.filter((s) => s.lateMinutes > 0).length;
    const onBreakCount = cleanSummaries.filter((s) => s.status === 'ON_BREAK').length;
    const missingPunchCount = cleanSummaries.filter((s) => s.status === 'MISSING_PUNCH').length;
    const overtimeCount = cleanSummaries.filter((s) => s.overtimeMinutes > 0).length;
    const absentCount = Math.max(0, totalActive - presentCount);

    res.json({
      success: true,
      date: targetDate,
      kpis: {
        totalEmployees: totalActive,
        presentToday: presentCount,
        absentToday: absentCount,
        lateToday: lateCount,
        onBreak: onBreakCount,
        missingPunch: missingPunchCount,
        overtime: overtimeCount,
      },
      data: cleanSummaries,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAttendanceDetail = async (req, res) => {
  try {
    const summary = await AttendanceSummary.findOne({ _id: req.params.id, tenantId: req.tenantId })
      .populate({
        path: 'employee',
        populate: { path: 'assignedShift' },
      })
      .populate('shift')
      .populate({
        path: 'events',
        options: { sort: { timestamp: 1 } },
      });

    if (!summary) {
      return res.status(404).json({ success: false, message: 'Attendance record not found.' });
    }

    const requesterEmpId = req.user?.employee?._id || req.user?.employee;
    const summaryEmpId = summary.employee?._id || summary.employee;
    const isOwner = requesterEmpId && summaryEmpId && String(requesterEmpId) === String(summaryEmpId);
    const isCompanyAdmin = COMPANY_ADMIN_ROLES.includes(req.effectiveAccessRole);

    if (!isOwner && (!isCompanyAdmin || !(await isEmployeeInScope(req, summary.employee)))) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You do not have permission to view another employee attendance detail.',
      });
    }

    res.json({ success: true, data: summary });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const adjustAttendance = async (req, res) => {
  try {
    const { status, workingHours, reason } = req.body;
    if (!reason || reason.trim() === '') {
      return res.status(400).json({ success: false, message: 'A reason is required to adjust attendance.' });
    }

    const summary = await AttendanceSummary.findOne({
      _id: req.params.id,
      tenantId: req.tenantId,
    }).populate('employee');
    if (!summary) {
      return res.status(404).json({ success: false, message: 'Attendance record not found.' });
    }

    if (!(await isEmployeeInScope(req, summary.employee))) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Employee attendance record is outside your assigned location area.',
      });
    }

    await assertMonthOpen(summary.attendanceDate, req.tenantId, 'adjust attendance');

    const beforeValue = {
      status: summary.status,
      workingHours: summary.workingHours,
    };

    if (status) summary.status = status;
    if (workingHours !== undefined) summary.workingHours = Number(workingHours);
    summary.isManualAdjustment = true;
    summary.adjustmentReason = reason.trim();

    await summary.save();

    await logAudit({
      req,
      action: 'ATTENDANCE_ADJUSTED',
      targetModel: 'AttendanceSummary',
      targetId: summary._id,
      targetIdentifier: `${summary.employee?.fullName} (${summary.attendanceDate})`,
      details: `Manual attendance adjustment: ${reason}`,
      beforeValue,
      afterValue: { status: summary.status, workingHours: summary.workingHours, reason: summary.adjustmentReason },
    });

    res.json({ success: true, message: 'Attendance record adjusted successfully.', data: summary });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message, code: error.code });
  }
};

export const recordAdminManualPunch = async (req, res) => {
  try {
    const {
      employeeId,
      attendanceDate,
      mode = 'SINGLE',
      eventType = 'CHECK_IN',
      punchTime,
      checkInTime,
      checkOutTime,
      reason = '',
    } = req.body;

    if (!employeeId) {
      return res.status(400).json({ success: false, message: 'Please select an employee.' });
    }
    if (!reason || !String(reason).trim()) {
      return res.status(400).json({
        success: false,
        message: 'A reason is required when recording a manual attendance punch.',
      });
    }

    const cleanDate = attendanceDate && /^\d{4}-\d{2}-\d{2}$/.test(attendanceDate)
      ? attendanceDate
      : getLocalDateYMD(new Date());

    const empFilter = { tenantId: req.tenantId };
    if (String(employeeId).match(/^[0-9a-fA-F]{24}$/)) {
      empFilter._id = employeeId;
    } else {
      empFilter.employeeId = String(employeeId).trim().toUpperCase();
    }

    const employee = await Employee.findOne(empFilter).populate('assignedShift');
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found in this company.' });
    }

    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Employee is outside your assigned location area.',
      });
    }

    if (employee.employmentStatus !== 'ACTIVE') {
      return res.status(400).json({
        success: false,
        message: 'Cannot record manual punch for an inactive employee.',
      });
    }

    await assertMonthOpen(cleanDate, req.tenantId, 'record manual attendance punch');

    const cleanReason = String(reason).trim();
    const manualGeofence = {
      matchedLocation: null,
      matchedLocationName: 'Manual Punch (Admin / HR)',
      distance: 0,
      geofenceStatus: 'EXEMPT',
    };

    const recordedEvents = [];
    let latestSummary = null;

    if (mode === 'CHECK_IN_OUT') {
      if (!checkInTime || !checkOutTime) {
        return res.status(400).json({
          success: false,
          message: 'Both Check-In time and Check-Out time are required for Full Shift mode.',
        });
      }
      const inTs = parseDateAndTimeToIst(cleanDate, checkInTime);
      let outTs = parseDateAndTimeToIst(cleanDate, checkOutTime);
      if (!inTs || !outTs) {
        return res.status(400).json({ success: false, message: 'Invalid Check-In or Check-Out time format.' });
      }

      const { shift } = await resolveOperativeShiftForPunch({ employee, punchDate: inTs });
      if (!shift) {
        return res.status(400).json({ success: false, message: 'No shift assigned to employee.' });
      }

      if (outTs <= inTs) {
        if (shift.shiftType === 'NIGHT') {
          outTs = new Date(outTs.getTime() + 24 * 60 * 60 * 1000);
        } else {
          return res.status(400).json({
            success: false,
            message: 'Check-Out time must be after Check-In time.',
          });
        }
      }

      const inResult = await recordValidatedPunch({
        req,
        employee,
        shift,
        eventType: 'CHECK_IN',
        punchNow: inTs,
        latitude: 0,
        longitude: 0,
        accuracy: 0,
        photoUrl: '',
        notes: `[Manual Punch] ${cleanReason}`,
        geofenceResult: manualGeofence,
        punchSource: 'MANUAL',
      });
      recordedEvents.push(inResult.event);

      const outResult = await recordValidatedPunch({
        req,
        employee,
        shift,
        eventType: 'CHECK_OUT',
        punchNow: outTs,
        latitude: 0,
        longitude: 0,
        accuracy: 0,
        photoUrl: '',
        notes: `[Manual Punch] ${cleanReason}`,
        geofenceResult: manualGeofence,
        punchSource: 'MANUAL',
      });
      recordedEvents.push(outResult.event);
      latestSummary = outResult.summary;
    } else {
      if (!['CHECK_IN', 'CHECK_OUT', 'BREAK_START', 'BREAK_END'].includes(eventType)) {
        return res.status(400).json({ success: false, message: 'Invalid punch event type.' });
      }
      const punchTs = parseDateAndTimeToIst(cleanDate, punchTime);
      if (!punchTs) {
        return res.status(400).json({ success: false, message: 'Valid punch time (e.g. 09:30) is required.' });
      }

      const { shift } = await resolveOperativeShiftForPunch({ employee, punchDate: punchTs });
      if (!shift) {
        return res.status(400).json({ success: false, message: 'No shift assigned to employee.' });
      }

      const singleResult = await recordValidatedPunch({
        req,
        employee,
        shift,
        eventType,
        punchNow: punchTs,
        latitude: 0,
        longitude: 0,
        accuracy: 0,
        photoUrl: '',
        notes: `[Manual Punch] ${cleanReason}`,
        geofenceResult: manualGeofence,
        punchSource: 'MANUAL',
      });
      recordedEvents.push(singleResult.event);
      latestSummary = singleResult.summary;
    }

    await logAudit({
      req,
      action: 'ADMIN_MANUAL_PUNCH',
      targetModel: 'AttendanceEvent',
      targetId: recordedEvents[0]?._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Manual ${mode === 'CHECK_IN_OUT' ? 'CHECK_IN + CHECK_OUT' : eventType} recorded for ${employee.fullName} on ${cleanDate}: ${cleanReason}`,
      afterValue: {
        employeeId: employee.employeeId,
        attendanceDate: cleanDate,
        mode,
        eventTypes: recordedEvents.map((e) => e.eventType),
        timestamps: recordedEvents.map((e) => e.timestamp),
        punchSource: 'MANUAL',
        reason: cleanReason,
      },
    });

    res.status(201).json({
      success: true,
      message: `Manual punch recorded for ${employee.fullName} (${cleanDate}).`,
      data: {
        summary: latestSummary,
        events: recordedEvents,
      },
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message, code: error.code });
  }
};
