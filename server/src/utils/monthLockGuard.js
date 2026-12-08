import PayrollMonthLock from '../models/PayrollMonthLock.js';
import { getLocalDateYMD } from '../services/attendanceEngine.js';

const parseYearMonth = (dateInput) => {
  if (!dateInput) return null;

  let dateStr = '';
  if (dateInput instanceof Date) {
    dateStr = getLocalDateYMD(dateInput);
  } else if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (/^\d{4}-\d{2}/.test(trimmed)) {
      dateStr = trimmed;
    } else {
      const parsed = new Date(trimmed);
      if (!Number.isNaN(parsed.getTime())) {
        dateStr = getLocalDateYMD(parsed);
      }
    }
  }

  if (!dateStr || !/^\d{4}-\d{2}/.test(dateStr)) {
    return null;
  }

  const [yr, mo] = dateStr.split('-').map(Number);
  if (!yr || !mo || mo < 1 || mo > 12) return null;
  return { year: yr, month: mo };
};

export const buildLockedMonthError = (year, month, actionLabel = 'modify records') => {
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const err = new Error(
    `Payroll month ${ym} is FINALIZED and locked. Cannot ${actionLabel}. Reopen the month in Reports to make changes.`
  );
  err.statusCode = 423;
  err.code = 'MONTH_LOCKED';
  return err;
};

/**
 * Ensures the month corresponding to a given date ('YYYY-MM-DD' or Date) is NOT FINALIZED.
 * Throws HTTP 423 Error when finalized.
 */
export const assertMonthOpen = async (dateInput, tenantId, actionLabel = 'modify attendance/roster') => {
  const ym = parseYearMonth(dateInput);
  if (!ym) return;

  const filter = {
    year: ym.year,
    month: ym.month,
    status: 'FINALIZED',
  };
  if (tenantId) {
    filter.tenantId = tenantId;
  }

  const lock = await PayrollMonthLock.findOne(filter).lean();

  if (lock) {
    throw buildLockedMonthError(ym.year, ym.month, actionLabel);
  }
};

/**
 * Batch guard for multi-date write operations (bulk roster, copy week, multi-day leave).
 * Checks all unique (year, month) pairs in a single DB query scoped by tenantId.
 */
export const assertDatesMonthsOpen = async (dateInputs = [], tenantId, actionLabel = 'modify attendance/roster') => {
  const uniqueMap = new Map();
  for (const input of dateInputs) {
    const ym = parseYearMonth(input);
    if (ym) {
      uniqueMap.set(`${ym.year}-${ym.month}`, ym);
    }
  }
  if (uniqueMap.size === 0) return;

  const filter = {
    status: 'FINALIZED',
    $or: Array.from(uniqueMap.values()),
  };
  if (tenantId) {
    filter.tenantId = tenantId;
  }

  const locked = await PayrollMonthLock.findOne(filter)
    .sort({ year: 1, month: 1 })
    .lean();

  if (locked) {
    throw buildLockedMonthError(locked.year, locked.month, actionLabel);
  }
};
