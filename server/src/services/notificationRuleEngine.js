import NotificationRule from '../models/NotificationRule.js';
import MessageLog from '../models/MessageLog.js';
import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import Employee from '../models/Employee.js';
import User from '../models/User.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import LeaveRequest from '../models/LeaveRequest.js';
import { createInAppNotifications, resolveLeaveApproverUsers } from './notificationService.js';
import { sendTemplatedEmail } from './emailService.js';
import { sendPlusChatTemplateMessage } from './plusChatAdapter.js';
import { getLocalDateYMD, getLocalMinutes, timeToMinutes } from './attendanceEngine.js';
import { loadRosterContext, resolveExpectedSchedule } from './rosterEngine.js';

export const DEFAULT_NOTIFICATION_RULES = [
  {
    eventKey: 'LATE_ARRIVAL',
    label: 'Late Arrival Alert',
    isEnabled: true,
    channels: { inApp: true, email: true, whatsapp: false },
    recipients: 'EMPLOYEE_AND_APPROVERS',
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    thresholdMinutes: 15,
  },
  {
    eventKey: 'ABSENT_ALERT',
    label: 'Unplanned Absence Alert',
    isEnabled: true,
    channels: { inApp: true, email: true, whatsapp: false },
    recipients: 'EMPLOYEE_AND_APPROVERS',
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    thresholdMinutes: 0,
  },
  {
    eventKey: 'DAILY_OWNER_SUMMARY',
    label: 'Daily Owner Attendance Summary',
    isEnabled: true,
    channels: { inApp: true, email: true, whatsapp: false },
    recipients: 'OWNER',
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    thresholdMinutes: 0,
  },
  {
    eventKey: 'BIOMETRIC_PUNCH',
    label: 'Biometric Punch Confirmation',
    isEnabled: false,
    channels: { inApp: true, email: false, whatsapp: false },
    recipients: 'EMPLOYEE',
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    thresholdMinutes: 0,
  },
  {
    eventKey: 'LEAVE_UPDATE',
    label: 'Leave Application & Decision Alerts',
    isEnabled: true,
    channels: { inApp: true, email: true, whatsapp: false },
    recipients: 'EMPLOYEE_AND_APPROVERS',
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '07:00',
    thresholdMinutes: 0,
  },
];

export const ensureTenantNotificationRules = async (tenantId) => {
  const existing = await NotificationRule.find({ tenantId }).lean();
  const existingKeys = new Set(existing.map((r) => r.eventKey));
  const missing = DEFAULT_NOTIFICATION_RULES.filter((r) => !existingKeys.has(r.eventKey));
  if (missing.length > 0) {
    await NotificationRule.insertMany(
      missing.map((r) => ({ ...r, tenantId })),
      { ordered: false }
    ).catch(() => {});
  }
  return NotificationRule.find({ tenantId }).sort({ eventKey: 1 });
};

export const isWithinQuietHours = (rule, nowDate = new Date()) => {
  if (!rule?.quietHoursEnabled) return false;
  const nowMin = getLocalMinutes(nowDate);
  const startMin = timeToMinutes(rule.quietHoursStart || '22:00');
  const endMin = timeToMinutes(rule.quietHoursEnd || '07:00');

  if (startMin === endMin) return false;
  if (startMin < endMin) {
    return nowMin >= startMin && nowMin < endMin;
  }
  // Cross-midnight quiet hours (e.g. 22:00 to 07:00)
  return nowMin >= startMin || nowMin < endMin;
};

const buildInAppCopy = (eventKey, data, lang = 'en') => {
  const isHi = lang === 'hi';
  switch (eventKey) {
    case 'LATE_ARRIVAL':
      return {
        title: isHi ? 'देरी से आगमन सूचना' : 'Late Arrival Alert',
        message: isHi
          ? `${data.employeeName} (${data.employeeId}) ${data.lateMinutes} मिनट देरी से आए।`
          : `${data.employeeName} (${data.employeeId}) arrived ${data.lateMinutes}m late on ${data.attendanceDate}.`,
        link: '/admin/attendance',
      };
    case 'ABSENT_ALERT':
      return {
        title: isHi ? 'अनुपस्थिति सूचना' : 'Employee Absence Alert',
        message: isHi
          ? `${data.employeeName} (${data.employeeId}) ${data.attendanceDate} को अनुपस्थित हैं।`
          : `${data.employeeName} (${data.employeeId}) has no punch or approved leave on ${data.attendanceDate}.`,
        link: '/admin/attendance',
      };
    case 'DAILY_OWNER_SUMMARY':
      return {
        title: isHi ? `दैनिक सारांश (${data.attendanceDate})` : `Daily Summary (${data.attendanceDate})`,
        message: isHi
          ? `निर्धारित: ${data.totalScheduled}, उपस्थित: ${data.presentCount}, देरी: ${data.lateCount}, अनुपस्थित: ${data.absentCount}`
          : `Scheduled: ${data.totalScheduled}, Present: ${data.presentCount}, Late: ${data.lateCount}, Absent: ${data.absentCount}`,
        link: '/admin/dashboard',
      };
    case 'BIOMETRIC_PUNCH':
      return {
        title: isHi ? 'बायोमेट्रिक पंच दर्ज' : 'Biometric Punch Recorded',
        message: isHi
          ? `${data.employeeName}: ${data.eventType} (${data.verifyMode})`
          : `${data.employeeName} recorded ${data.eventType} (${data.verifyMode}) at ${data.deviceName}.`,
        link: '/employee/attendance',
      };
    default:
      return {
        title: eventKey,
        message: JSON.stringify(data),
        link: '/admin/dashboard',
      };
  }
};

const resolveTargetRecipients = async ({ tenantId, employee, recipientMode }) => {
  const users = [];
  if ((recipientMode === 'EMPLOYEE' || recipientMode === 'EMPLOYEE_AND_APPROVERS') && employee?.user) {
    const empUser = await User.findById(employee.user)
      .select('_id email name accessRole preferredLanguage isActive')
      .lean();
    if (empUser && empUser.isActive !== false) {
      users.push(empUser);
    }
  }
  if (recipientMode === 'APPROVERS' || recipientMode === 'EMPLOYEE_AND_APPROVERS') {
    const approvers = await resolveLeaveApproverUsers(tenantId, employee);
    users.push(...approvers);
  }
  if (recipientMode === 'OWNER') {
    const owners = await User.find({
      tenantId,
      isActive: true,
      accessRole: { $in: ['OWNER', 'HR_ADMIN'] },
    })
      .select('_id email name accessRole preferredLanguage')
      .lean();
    users.push(...owners);
  }

  const dedup = new Map();
  for (const u of users) {
    if (u?._id) dedup.set(String(u._id), u);
  }
  return [...dedup.values()];
};

/**
 * Execute a notification rule for a tenant event (In-App + Email + PlusChat scaffold).
 */
export const dispatchNotificationEvent = async ({
  tenantId,
  eventKey,
  employee = null,
  data = {},
  nowDate = new Date(),
}) => {
  await ensureTenantNotificationRules(tenantId);
  const rule = await NotificationRule.findOne({ tenantId, eventKey }).lean();
  if (!rule || !rule.isEnabled) {
    return { dispatched: false, reason: 'RULE_DISABLED' };
  }

  if (eventKey === 'LATE_ARRIVAL' && Number(data.lateMinutes || 0) < Number(rule.thresholdMinutes || 0)) {
    return { dispatched: false, reason: 'BELOW_THRESHOLD' };
  }

  if (isWithinQuietHours(rule, nowDate)) {
    await MessageLog.create({
      tenantId,
      channel: 'EMAIL',
      eventKey,
      templateKey: eventKey,
      recipient: employee?.email || 'TENANT_RECIPIENTS',
      status: 'SKIPPED_QUIET_HOURS',
      error: `Suppressed by quiet hours (${rule.quietHoursStart}–${rule.quietHoursEnd})`,
    });
    return { dispatched: false, reason: 'QUIET_HOURS' };
  }

  const [tenant, branding, targetUsers] = await Promise.all([
    Tenant.findById(tenantId).lean(),
    TenantBranding.findOne({ tenantId }).lean(),
    resolveTargetRecipients({ tenantId, employee, recipientMode: rule.recipients }),
  ]);

  const companyName = branding?.appName || tenant?.companyName || 'GridNest HRMS';
  const defaultLang = tenant?.defaultLanguage || 'en';
  const results = { inAppCount: 0, emailCount: 0, whatsappSkippedOrSent: 0 };

  // 1. In-App Notifications
  if (rule.channels?.inApp && targetUsers.length > 0) {
    for (const u of targetUsers) {
      const lang = u.preferredLanguage || defaultLang;
      const copy = buildInAppCopy(eventKey, data, lang);
      await createInAppNotifications({
        tenantId,
        recipientUserIds: [u._id],
        type: eventKey,
        title: copy.title,
        message: copy.message,
        link: copy.link,
        metadata: data,
      });
      await MessageLog.create({
        tenantId,
        channel: 'IN_APP',
        eventKey,
        templateKey: eventKey,
        recipient: String(u._id),
        language: lang,
        status: 'SENT',
        provider: 'in-app',
      });
      results.inAppCount += 1;
    }
  }

  // 2. Email Notifications
  if (rule.channels?.email && targetUsers.length > 0) {
    for (const u of targetUsers) {
      if (!u.email) continue;
      const lang = u.preferredLanguage || defaultLang;
      const emailRes = await sendTemplatedEmail({
        tenantId,
        to: u.email,
        templateKey: eventKey,
        language: lang,
        data,
        branding,
        companyName,
        metadata: { eventKey },
      });
      await MessageLog.create({
        tenantId,
        channel: 'EMAIL',
        eventKey,
        templateKey: eventKey,
        recipient: u.email,
        language: lang,
        status: emailRes.sent ? 'SENT' : 'FAILED',
        provider: emailRes.provider || 'smtp',
        externalId: emailRes.messageId || '',
        error: emailRes.reason || '',
      });
      if (emailRes.sent) results.emailCount += 1;
    }
  }

  // 3. WhatsApp via PlusChat Adapter (OFF by default unless FeatureFlag.whatsappAlerts === true)
  if (rule.channels?.whatsapp && employee) {
    await sendPlusChatTemplateMessage({
      tenantId,
      employee,
      toPhone: employee.whatsappNumber || employee.mobile,
      templateKey: eventKey,
      eventKey,
      language: defaultLang,
      variables: Object.values(data).map((v) => String(v ?? '')),
    });
    results.whatsappSkippedOrSent += 1;
  }

  return { dispatched: true, ...results };
};

/**
 * Evaluate ABSENT_ALERT and DAILY_OWNER_SUMMARY for a tenant on a given YYYY-MM-DD date.
 */
export const runDailyAttendanceDigest = async ({ tenantId, dateStr = getLocalDateYMD(new Date()) }) => {
  const employees = await Employee.find({
    tenantId,
    employmentStatus: 'ACTIVE',
  })
    .populate('assignedShift')
    .lean();

  if (employees.length === 0) {
    return {
      attendanceDate: dateStr,
      totalScheduled: 0,
      presentCount: 0,
      lateCount: 0,
      absentCount: 0,
      onLeaveCount: 0,
    };
  }

  const empIds = employees.map((e) => e._id);
  const [rosterCtx, summaries, approvedLeaves] = await Promise.all([
    loadRosterContext({
      startDate: dateStr,
      endDate: dateStr,
      employeeIds: empIds,
      tenantId,
    }),
    AttendanceSummary.find({
      tenantId,
      attendanceDate: dateStr,
      employee: { $in: empIds },
    }).lean(),
    LeaveRequest.find({
      tenantId,
      employee: { $in: empIds },
      status: 'APPROVED',
      startDate: { $lte: dateStr },
      endDate: { $gte: dateStr },
    }).lean(),
  ]);

  const summaryMap = new Map(summaries.map((s) => [String(s.employee), s]));
  const leaveSet = new Set(approvedLeaves.map((l) => String(l.employee)));

  let totalScheduled = 0;
  let presentCount = 0;
  let lateCount = 0;
  let absentCount = 0;
  let onLeaveCount = 0;
  const absentEmployees = [];

  for (const emp of employees) {
    const expected = resolveExpectedSchedule({
      employee: emp,
      dateStr,
      rostersMap: rosterCtx.rostersMap,
      holidaysMap: rosterCtx.holidaysMap,
      departmentRuleMap: rosterCtx.departmentRuleMap,
    });

    const isWorkingDay = !expected.isWeekOff && !expected.isHoliday && expected.status !== 'OFF';
    if (!isWorkingDay) continue;

    totalScheduled += 1;
    const summary = summaryMap.get(String(emp._id));
    if (summary && summary.firstCheckIn) {
      presentCount += 1;
      if (summary.lateMinutes > 0) lateCount += 1;
    } else if (leaveSet.has(String(emp._id)) || expected.status === 'LEAVE') {
      onLeaveCount += 1;
    } else {
      absentCount += 1;
      absentEmployees.push({ emp, shiftName: expected.shift?.name || emp.assignedShift?.name || 'Default' });
    }
  }

  for (const item of absentEmployees) {
    await dispatchNotificationEvent({
      tenantId,
      eventKey: 'ABSENT_ALERT',
      employee: item.emp,
      data: {
        employeeName: item.emp.fullName,
        employeeId: item.emp.employeeId,
        attendanceDate: dateStr,
        shiftName: item.shiftName,
      },
    });
  }

  const summaryPayload = {
    attendanceDate: dateStr,
    totalScheduled,
    presentCount,
    lateCount,
    absentCount,
    onLeaveCount,
  };

  await dispatchNotificationEvent({
    tenantId,
    eventKey: 'DAILY_OWNER_SUMMARY',
    data: summaryPayload,
  });

  return summaryPayload;
};
