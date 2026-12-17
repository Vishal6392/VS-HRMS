import AttendanceEvent from '../models/AttendanceEvent.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import BiometricPunchLog from '../models/BiometricPunchLog.js';
import {
  getShiftDateForPunch,
  calculateAttendanceSummary,
  getLocalDateYMD,
} from './attendanceEngine.js';
import { loadRosterContext, resolveExpectedSchedule } from './rosterEngine.js';
import { assertMonthOpen } from '../utils/monthLockGuard.js';
import { dispatchNotificationEvent } from './notificationRuleEngine.js';
import { storeAttendanceSelfie } from './r2StorageService.js';

/**
 * Resolve active shift (Roster override or employee default) and validate state-machine transitions
 * before creating an AttendanceEvent and updating AttendanceSummary.
 * Shared across Mobile GPS, Location QR, and future Biometric punch sources.
 */
export const resolveOperativeShiftForPunch = async ({ employee, punchDate = new Date() }) => {
  const punchDateStr = getLocalDateYMD(punchDate);
  const rosterCtx = await loadRosterContext({
    startDate: punchDateStr,
    endDate: punchDateStr,
    employeeIds: [employee._id],
    tenantId: employee.tenantId,
  });

  const expected = resolveExpectedSchedule({
    employee,
    dateStr: punchDateStr,
    rostersMap: rosterCtx.rostersMap,
    holidaysMap: rosterCtx.holidaysMap,
    departmentRuleMap: rosterCtx.departmentRuleMap,
  });

  return {
    expected,
    shift: expected.shift || employee.assignedShift,
  };
};

export const recordValidatedPunch = async ({
  req,
  employee,
  shift,
  eventType,
  punchNow = new Date(),
  latitude = 0,
  longitude = 0,
  accuracy = 0,
  photoUrl = '',
  breakType = 'LUNCH',
  notes = '',
  geofenceResult = {
    matchedLocation: null,
    matchedLocationName: '',
    distance: 0,
    geofenceStatus: 'ALLOWED',
  },
  punchSource = 'MOBILE_GPS',
  qrLocationId = null,
}) => {
  const attendanceDate = getShiftDateForPunch(punchNow, shift);
  await assertMonthOpen(attendanceDate, employee.tenantId, 'record attendance punch');

  let summary = await AttendanceSummary.findOne({
    tenantId: employee.tenantId,
    employee: employee._id,
    attendanceDate,
  }).populate('events');

  const existingEvents = summary?.events || [];
  const sortedEvents = [...existingEvents].sort(
    (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
  );
  const punchMs = new Date(punchNow).getTime();
  const contextEvents =
    punchSource === 'MANUAL'
      ? sortedEvents.filter((e) => new Date(e.timestamp).getTime() <= punchMs)
      : sortedEvents;
  const lastEvent = contextEvents.length > 0 ? contextEvents[contextEvents.length - 1] : null;

  if (eventType === 'CHECK_IN') {
    if (lastEvent) {
      if (lastEvent.eventType === 'CHECK_IN' || lastEvent.eventType === 'BREAK_END') {
        const err = new Error('You have already checked in for this shift.');
        err.statusCode = 400;
        throw err;
      }
      if (lastEvent.eventType === 'BREAK_START') {
        const err = new Error('You are currently on a break. Please end break first.');
        err.statusCode = 400;
        throw err;
      }
      if (lastEvent.eventType === 'CHECK_OUT') {
        if (shift.shiftType === 'SPLIT') {
          const checkInCount = sortedEvents.filter((e) => e.eventType === 'CHECK_IN').length;
          if (checkInCount >= 2) {
            const err = new Error('Both split shift segments have already been completed.');
            err.statusCode = 400;
            throw err;
          }
        } else {
          const err = new Error('You have already checked out for this shift.');
          err.statusCode = 400;
          throw err;
        }
      }
    }
  } else if (eventType === 'BREAK_START') {
    if (!lastEvent || (lastEvent.eventType !== 'CHECK_IN' && lastEvent.eventType !== 'BREAK_END')) {
      const err = new Error('You must check in before starting a break.');
      err.statusCode = 400;
      throw err;
    }
  } else if (eventType === 'BREAK_END') {
    if (!lastEvent || lastEvent.eventType !== 'BREAK_START') {
      const err = new Error('You are not currently on an active break.');
      err.statusCode = 400;
      throw err;
    }
  } else if (eventType === 'CHECK_OUT') {
    if (!lastEvent) {
      const err = new Error('You must check in before checking out.');
      err.statusCode = 400;
      throw err;
    }
    if (lastEvent.eventType === 'BREAK_START') {
      const err = new Error('Please end your active break before checking out.');
      err.statusCode = 400;
      throw err;
    }
    if (lastEvent.eventType === 'CHECK_OUT') {
      const err = new Error('You have already checked out for this shift.');
      err.statusCode = 400;
      throw err;
    }
  }

  let segmentIndex = 0;
  if (shift.shiftType === 'SPLIT') {
    const priorCheckIns = sortedEvents.filter((e) => e.eventType === 'CHECK_IN').length;
    segmentIndex = eventType === 'CHECK_IN' ? priorCheckIns : Math.max(0, priorCheckIns - 1);
  }

  const storedPhoto = await storeAttendanceSelfie({
    tenantId: employee.tenantId,
    employeeId: employee.employeeId,
    attendanceDate,
    photoUrl,
    punchNow,
  });

  const newEvent = await AttendanceEvent.create({
    tenantId: employee.tenantId,
    employee: employee._id,
    employeeId: employee.employeeId,
    attendanceDate,
    eventType,
    timestamp: punchNow,
    latitude: Number(latitude) || 0,
    longitude: Number(longitude) || 0,
    accuracy: Number(accuracy) || 0,
    photoUrl: storedPhoto.photoUrl,
    photoKey: storedPhoto.photoKey,
    photoStorageProvider: storedPhoto.photoStorageProvider,
    photoExpiresAt: storedPhoto.photoExpiresAt,
    breakType,
    segmentIndex,
    matchedLocation: geofenceResult.matchedLocation?._id || qrLocationId || null,
    matchedLocationName: geofenceResult.matchedLocationName || '',
    distanceFromLocation: geofenceResult.distance || 0,
    geofenceStatus: geofenceResult.geofenceStatus || 'ALLOWED',
    punchSource,
    qrLocationId,
    deviceMetadata: {
      userAgent: req?.headers?.['user-agent'] || '',
      ip: req?.ip || '',
    },
    notes,
  });

  const allEvents = [...existingEvents, newEvent].sort(
    (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
  );
  const calculations = calculateAttendanceSummary(allEvents, shift, attendanceDate);

  if (!summary) {
    summary = new AttendanceSummary({
      tenantId: employee.tenantId,
      employee: employee._id,
      employeeId: employee.employeeId,
      attendanceDate,
      shift: shift._id,
      events: [newEvent._id],
      ...calculations,
    });
  } else {
    summary.events.push(newEvent._id);
    Object.assign(summary, calculations);
  }

  await summary.save();

  const populatedSummary = await AttendanceSummary.findById(summary._id)
    .populate('shift')
    .populate('events');

  if (eventType === 'CHECK_IN' && populatedSummary?.lateMinutes > 0) {
    dispatchNotificationEvent({
      tenantId: employee.tenantId,
      eventKey: 'LATE_ARRIVAL',
      employee,
      data: {
        employeeName: employee.fullName,
        employeeId: employee.employeeId,
        attendanceDate,
        lateMinutes: populatedSummary.lateMinutes,
        shiftName: shift?.name || 'Default',
      },
      nowDate: punchNow,
    }).catch((err) => {
      console.error('Late arrival notification error:', err.message);
    });
  }

  return { summary: populatedSummary, event: newEvent };
};

/**
 * Process a biometric punch (Face or Fingerprint) through the shared attendance engine
 * with double-scan debounce, smart IN/OUT sequence detection, and Month Lock enforcement.
 */
export const recordBiometricPunch = async ({
  req = null,
  device,
  employee,
  punchTimestamp = new Date(),
  verifyMode = 'FINGERPRINT',
  sourceProtocol = 'SIMULATOR',
  rawPayload = null,
}) => {
  const ts = new Date(punchTimestamp);
  if (Number.isNaN(ts.getTime())) {
    const err = new Error('Invalid biometric punch timestamp.');
    err.statusCode = 400;
    throw err;
  }

  if (!employee || employee.employmentStatus !== 'ACTIVE') {
    const log = await BiometricPunchLog.create({
      tenantId: device.tenantId,
      device: device._id,
      serialNumber: device.serialNumber,
      biometricUserId: employee?.biometricUserId || 'UNKNOWN',
      employee: employee?._id || null,
      employeeId: employee?.employeeId || '',
      punchTimestamp: ts,
      verifyMode,
      sourceProtocol,
      resolvedEventType: 'FAILED',
      statusMessage: 'Employee not found or inactive.',
      rawPayload,
    });
    const err = new Error('Employee not found or inactive.');
    err.statusCode = 404;
    err.punchLog = log;
    throw err;
  }

  // 1. Double-scan debounce check
  const debounceMs = Math.max(0, Number(device.debounceSeconds ?? 120)) * 1000;
  if (debounceMs > 0) {
    const windowStart = new Date(ts.getTime() - debounceMs);
    const windowEnd = new Date(ts.getTime() + debounceMs);
    const recentEvent = await AttendanceEvent.findOne({
      tenantId: employee.tenantId,
      employee: employee._id,
      timestamp: { $gte: windowStart, $lte: windowEnd },
    })
      .sort({ timestamp: -1 })
      .lean();

    if (recentEvent) {
      const log = await BiometricPunchLog.create({
        tenantId: employee.tenantId,
        device: device._id,
        serialNumber: device.serialNumber,
        biometricUserId: employee.biometricUserId || employee.employeeId,
        employee: employee._id,
        employeeId: employee.employeeId,
        punchTimestamp: ts,
        attendanceDate: recentEvent.attendanceDate,
        verifyMode,
        sourceProtocol,
        resolvedEventType: 'DEBOUNCED',
        statusMessage: `Duplicate scan ignored within ${device.debounceSeconds}s debounce window.`,
        rawPayload,
      });
      return { debounced: true, log, summary: null, event: null };
    }
  }

  // 2. Resolve operative shift & attendance date
  const { shift } = await resolveOperativeShiftForPunch({
    employee,
    punchDate: ts,
  });

  if (!shift) {
    const log = await BiometricPunchLog.create({
      tenantId: employee.tenantId,
      device: device._id,
      serialNumber: device.serialNumber,
      biometricUserId: employee.biometricUserId || employee.employeeId,
      employee: employee._id,
      employeeId: employee.employeeId,
      punchTimestamp: ts,
      verifyMode,
      sourceProtocol,
      resolvedEventType: 'FAILED',
      statusMessage: 'No assigned shift found for employee.',
      rawPayload,
    });
    const err = new Error('No assigned shift found for employee.');
    err.statusCode = 400;
    err.punchLog = log;
    throw err;
  }

  const attendanceDate = getShiftDateForPunch(ts, shift);
  try {
    await assertMonthOpen(attendanceDate, employee.tenantId, 'record biometric punch');
  } catch (err) {
    await BiometricPunchLog.create({
      tenantId: employee.tenantId,
      device: device._id,
      serialNumber: device.serialNumber,
      biometricUserId: employee.biometricUserId || employee.employeeId,
      employee: employee._id,
      employeeId: employee.employeeId,
      punchTimestamp: ts,
      attendanceDate,
      verifyMode,
      sourceProtocol,
      resolvedEventType: 'FAILED',
      statusMessage: err.message,
      rawPayload,
    });
    throw err;
  }

  // 3. Smart IN / OUT sequence detection
  const existingSummary = await AttendanceSummary.findOne({
    tenantId: employee.tenantId,
    employee: employee._id,
    attendanceDate,
  })
    .populate('events')
    .lean();

  const sortedEvents = [...(existingSummary?.events || [])].sort(
    (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
  );
  const lastEvent = sortedEvents.length > 0 ? sortedEvents[sortedEvents.length - 1] : null;

  let resolvedEventType = 'CHECK_IN';
  if (lastEvent) {
    if (lastEvent.eventType === 'CHECK_IN' || lastEvent.eventType === 'BREAK_END') {
      resolvedEventType = 'CHECK_OUT';
    } else if (lastEvent.eventType === 'CHECK_OUT') {
      const checkInCount = sortedEvents.filter((e) => e.eventType === 'CHECK_IN').length;
      if (shift.shiftType === 'SPLIT' && checkInCount < 2) {
        resolvedEventType = 'CHECK_IN';
      } else {
        const log = await BiometricPunchLog.create({
          tenantId: employee.tenantId,
          device: device._id,
          serialNumber: device.serialNumber,
          biometricUserId: employee.biometricUserId || employee.employeeId,
          employee: employee._id,
          employeeId: employee.employeeId,
          punchTimestamp: ts,
          attendanceDate,
          verifyMode,
          sourceProtocol,
          resolvedEventType: 'IGNORED',
          statusMessage: 'Shift already checked out for this date.',
          rawPayload,
        });
        return { ignored: true, log, summary: null, event: null };
      }
    } else if (lastEvent.eventType === 'BREAK_START') {
      const log = await BiometricPunchLog.create({
        tenantId: employee.tenantId,
        device: device._id,
        serialNumber: device.serialNumber,
        biometricUserId: employee.biometricUserId || employee.employeeId,
        employee: employee._id,
        employeeId: employee.employeeId,
        punchTimestamp: ts,
        attendanceDate,
        verifyMode,
        sourceProtocol,
        resolvedEventType: 'FAILED',
        statusMessage: 'Employee is currently on an active break.',
        rawPayload,
      });
      const err = new Error('Employee is currently on an active break.');
      err.statusCode = 400;
      err.punchLog = log;
      throw err;
    }
  }

  // 4. Record validated punch (enforces Month Lock + calculates AttendanceSummary)
  try {
    const { summary, event } = await recordValidatedPunch({
      req,
      employee,
      shift,
      eventType: resolvedEventType,
      punchNow: ts,
      geofenceResult: {
        matchedLocation: device.locationId ? { _id: device.locationId } : null,
        matchedLocationName: device.deviceName,
        distance: 0,
        geofenceStatus: 'NOT_APPLICABLE',
      },
      punchSource: 'BIOMETRIC',
      notes: `Biometric ${verifyMode} via ${device.serialNumber}`,
    });

    device.lastPunchAt = new Date();
    device.punchCount = (device.punchCount || 0) + 1;
    await device.save();

    const log = await BiometricPunchLog.create({
      tenantId: employee.tenantId,
      device: device._id,
      serialNumber: device.serialNumber,
      biometricUserId: employee.biometricUserId || employee.employeeId,
      employee: employee._id,
      employeeId: employee.employeeId,
      punchTimestamp: ts,
      attendanceDate,
      verifyMode,
      sourceProtocol,
      resolvedEventType,
      statusMessage: `Recorded ${resolvedEventType} (${verifyMode})`,
      rawPayload,
    });

    dispatchNotificationEvent({
      tenantId: employee.tenantId,
      eventKey: 'BIOMETRIC_PUNCH',
      employee,
      data: {
        employeeName: employee.fullName,
        employeeId: employee.employeeId,
        eventType: resolvedEventType,
        verifyMode,
        deviceName: device.deviceName,
        punchTime: ts.toISOString(),
      },
      nowDate: ts,
    }).catch(() => {});

    return { debounced: false, ignored: false, log, summary, event };
  } catch (err) {
    await BiometricPunchLog.create({
      tenantId: employee.tenantId,
      device: device._id,
      serialNumber: device.serialNumber,
      biometricUserId: employee.biometricUserId || employee.employeeId,
      employee: employee._id,
      employeeId: employee.employeeId,
      punchTimestamp: ts,
      attendanceDate,
      verifyMode,
      sourceProtocol,
      resolvedEventType: 'FAILED',
      statusMessage: err.message,
      rawPayload,
    });
    throw err;
  }
};
