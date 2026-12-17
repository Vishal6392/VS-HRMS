/**
 * Attendance Status & Shift Calculation Engine
 * Handles General, Night, and Split shift calculations.
 */

// Helper to parse "HH:mm" into minutes from start of day
export const timeToMinutes = (timeStr) => {
  if (!timeStr) return 0;
  const [hours, minutes] = timeStr.split(':').map(Number);
  return hours * 60 + minutes;
};

/**
 * Parse a YYYY-MM-DD date and HH:mm[:ss] (IST) or ISO timestamp cleanly into a Date.
 */
export const parseDateAndTimeToIst = (dateStr, timeInput) => {
  if (!timeInput) return null;
  const raw = String(timeInput).trim();
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(raw)) {
    const hhmmss = raw.length === 5 ? `${raw}:00` : raw;
    return new Date(`${dateStr}T${hhmmss}+05:30`);
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

// Helper to format minutes into "Xh Ym"
export const formatMinutes = (totalMinutes) => {
  if (!totalMinutes || totalMinutes <= 0) return '0h 0m';
  const hrs = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  return `${hrs}h ${mins}m`;
};

/**
 * Calculates scheduled duration of a shift in minutes
 */
export const getShiftScheduledMinutes = (shift) => {
  if (!shift) return 480; // default 8h

  if (shift.shiftType === 'SPLIT' && shift.splitSegments && shift.splitSegments.length > 0) {
    let total = 0;
    for (const seg of shift.splitSegments) {
      const start = timeToMinutes(seg.startTime);
      const end = timeToMinutes(seg.endTime);
      if (end >= start) {
        total += end - start;
      } else {
        // Cross midnight segment
        total += (1440 - start) + end;
      }
    }
    return total;
  }

  const start = timeToMinutes(shift.startTime);
  const end = timeToMinutes(shift.endTime);

  if (shift.shiftType === 'NIGHT' || end < start) {
    // Crosses midnight, e.g. 22:00 (1320m) to 06:00 (360m)
    return (1440 - start) + end;
  }

  return end - start;
};

// Timezone-aware minute extractor (defaults to Asia/Kolkata)
export const getLocalMinutes = (dateInput, timeZone = process.env.TIMEZONE || 'Asia/Kolkata') => {
  if (!dateInput) return 0;
  const d = new Date(dateInput);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hour: 'numeric',
      minute: 'numeric',
      hourCycle: 'h23',
    }).formatToParts(d);
    const hour = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10);
    const minute = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
    return hour * 60 + minute;
  } catch (e) {
    return d.getHours() * 60 + d.getMinutes();
  }
};

// Timezone-aware date string extractor (YYYY-MM-DD)
export const getLocalDateYMD = (dateInput, timeZone = process.env.TIMEZONE || 'Asia/Kolkata') => {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(d);
    const yr = parts.find((p) => p.type === 'year')?.value;
    const mo = parts.find((p) => p.type === 'month')?.value;
    const da = parts.find((p) => p.type === 'day')?.value;
    return `${yr}-${mo}-${da}`;
  } catch (e) {
    return d.toISOString().split('T')[0];
  }
};

/**
 * Determines whether a punch at a given Date belongs to today's shift
 * or yesterday's night shift.
 */
export const getShiftDateForPunch = (punchDate, shift) => {
  const punchMinutes = getLocalMinutes(punchDate);
  const localYMD = getLocalDateYMD(punchDate);

  if (!shift || shift.shiftType !== 'NIGHT') {
    return localYMD;
  }

  // For night shift (e.g. 22:00 to 06:00):
  // If punch happens in early morning (e.g. before 12:00 noon), it belongs to yesterday's shift start!
  const shiftEndMinutes = timeToMinutes(shift.endTime);
  if (punchMinutes <= shiftEndMinutes + 240) {
    const yesterday = new Date(punchDate);
    yesterday.setDate(yesterday.getDate() - 1);
    return getLocalDateYMD(yesterday);
  }

  return localYMD;
};

/**
 * Calculates late minutes based on first check-in and shift start
 */
export const calculateLateMinutes = (firstCheckIn, shift, attendanceDateStr) => {
  if (!firstCheckIn || !shift) return 0;

  const checkInMinutes = getLocalMinutes(firstCheckIn);

  let shiftStartMinutes = timeToMinutes(shift.startTime);
  const grace = shift.gracePeriodMinutes || 0;

  if (shift.shiftType === 'SPLIT' && shift.splitSegments && shift.splitSegments.length > 0) {
    shiftStartMinutes = timeToMinutes(shift.splitSegments[0].startTime);
  }

  // Handle Night Shift (e.g. 22:00 to 06:00)
  if (shift.shiftType === 'NIGHT') {
    let effectiveCheckIn = checkInMinutes;
    if (checkInMinutes < shiftStartMinutes - 300) {
      // Past midnight check-in
      effectiveCheckIn += 1440;
    }
    const allowed = shiftStartMinutes + grace;
    if (effectiveCheckIn > allowed) {
      return effectiveCheckIn - shiftStartMinutes;
    }
    return 0;
  }

  // General Day Shift (e.g. 09:30 to 18:30)
  const allowedStartMinutes = shiftStartMinutes + grace;
  const shiftEndMinutes = timeToMinutes(shift.endTime);

  if (checkInMinutes > allowedStartMinutes) {
    // If check-in happened after shift ended, cap late minutes at full shift scheduled duration
    if (checkInMinutes > shiftEndMinutes) {
      return Math.min(checkInMinutes - shiftStartMinutes, shiftEndMinutes - shiftStartMinutes);
    }
    return checkInMinutes - shiftStartMinutes;
  }
  return 0;
};

/**
 * Calculates full attendance summary from raw events
 */
export const calculateAttendanceSummary = (events, shift, attendanceDateStr) => {
  const scheduledMinutes = getShiftScheduledMinutes(shift);
  const scheduledHours = Number((scheduledMinutes / 60).toFixed(2));

  if (!events || events.length === 0) {
    return {
      scheduledHours,
      workingHours: 0,
      breakDurationMinutes: 0,
      lateMinutes: 0,
      earlyLeavingMinutes: 0,
      overtimeMinutes: 0,
      shortHoursMinutes: 0,
      status: 'ABSENT',
      firstCheckIn: null,
      lastCheckOut: null,
      activeBreakStart: null,
      lastEventType: null,
    };
  }

  // Sort chronologically
  const sorted = [...events].sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

  let firstCheckIn = null;
  let lastCheckOut = null;
  let activeBreakStart = null;
  let totalBreakMinutes = 0;
  let totalWorkMinutes = 0;
  let currentCheckIn = null;
  let currentBreakStart = null;

  for (let i = 0; i < sorted.length; i++) {
    const ev = sorted[i];
    const ts = new Date(ev.timestamp);

    if (ev.eventType === 'CHECK_IN') {
      if (!firstCheckIn) firstCheckIn = ts;
      currentCheckIn = ts;
    } else if (ev.eventType === 'BREAK_START') {
      currentBreakStart = ts;
      activeBreakStart = ts;
    } else if (ev.eventType === 'BREAK_END') {
      if (currentBreakStart) {
        const breakMins = Math.max(0, (ts - currentBreakStart) / (1000 * 60));
        totalBreakMinutes += breakMins;
        currentBreakStart = null;
        activeBreakStart = null;
      }
    } else if (ev.eventType === 'CHECK_OUT') {
      lastCheckOut = ts;
      if (currentCheckIn) {
        const workSpanMins = Math.max(0, (ts - currentCheckIn) / (1000 * 60));
        totalWorkMinutes += workSpanMins;
        currentCheckIn = null;
      }
    }
  }

  // Deduct breaks from work minutes if workSpan included break span
  // In our flow, totalWorkMinutes is the sum of checkin-to-checkout spans minus breaks
  const netWorkMinutes = Math.max(0, totalWorkMinutes - totalBreakMinutes);
  const workingHours = Number((netWorkMinutes / 60).toFixed(2));

  const lateMinutes = calculateLateMinutes(firstCheckIn, shift, attendanceDateStr);

  // Calculate early leaving and overtime if checkout is done
  let earlyLeavingMinutes = 0;
  let overtimeMinutes = 0;
  let shortHoursMinutes = 0;

  const minWorkMins = (shift?.minWorkingHours || 8) * 60;
  if (lastCheckOut) {
    if (netWorkMinutes < minWorkMins) {
      shortHoursMinutes = Math.round(minWorkMins - netWorkMinutes);
    }
    if (netWorkMinutes > scheduledMinutes) {
      overtimeMinutes = Math.round(netWorkMinutes - scheduledMinutes);
    }

    // Check early departure relative to shift end time
    if (shift) {
      const checkOutMinutes = lastCheckOut.getHours() * 60 + lastCheckOut.getMinutes();
      let shiftEndMinutes = timeToMinutes(shift.endTime);
      if (shift.shiftType === 'SPLIT' && shift.splitSegments && shift.splitSegments.length > 0) {
        shiftEndMinutes = timeToMinutes(shift.splitSegments[shift.splitSegments.length - 1].endTime);
      }
      if (shift.shiftType === 'NIGHT') {
        // If night shift checkout was before morning end time
        if (checkOutMinutes < shiftEndMinutes) {
          earlyLeavingMinutes = shiftEndMinutes - checkOutMinutes;
        }
      } else {
        if (checkOutMinutes < shiftEndMinutes) {
          earlyLeavingMinutes = shiftEndMinutes - checkOutMinutes;
        }
      }
    }
  }

  // Determine attendance status
  const lastEvent = sorted[sorted.length - 1];
  const lastEventType = lastEvent.eventType;
  let status = 'PRESENT';

  if (lastEventType === 'BREAK_START') {
    status = 'ON_BREAK';
  } else if (lastEventType === 'CHECK_IN' || lastEventType === 'BREAK_END') {
    status = 'WORKING';
  } else if (lastEventType === 'CHECK_OUT') {
    // If working hours < half day threshold
    const halfDayThresholdMins = (minWorkMins / 2);
    if (netWorkMinutes < halfDayThresholdMins) {
      status = 'HALF_DAY';
    } else if (lateMinutes > 0) {
      status = 'LATE';
    } else {
      status = 'CHECKED_OUT'; // or PRESENT
    }
  }

  return {
    scheduledHours,
    workingHours,
    breakDurationMinutes: Math.round(totalBreakMinutes),
    lateMinutes: Math.round(lateMinutes),
    earlyLeavingMinutes: Math.round(earlyLeavingMinutes),
    overtimeMinutes: Math.round(overtimeMinutes),
    shortHoursMinutes: Math.round(shortHoursMinutes),
    status,
    firstCheckIn,
    lastCheckOut,
    activeBreakStart,
    lastEventType,
  };
};
