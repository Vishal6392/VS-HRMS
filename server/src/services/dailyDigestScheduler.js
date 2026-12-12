import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import User from '../models/User.js';
import EmailLog from '../models/EmailLog.js';
import { runDailyAttendanceDigest } from './notificationRuleEngine.js';
import { getLocalDateYMD, getLocalMinutes } from './attendanceEngine.js';
import { getSubscriptionWarning } from '../utils/tenantBootstrap.js';
import { sendTemplatedEmail } from './emailService.js';

const DIGEST_HOUR = Number(process.env.DAILY_DIGEST_HOUR || 22); // 10:00 PM IST default
const sentDigestDates = new Set();

export const sendSubscriptionWarningEmailIfNeeded = async (tenant, now = new Date()) => {
  const warning = getSubscriptionWarning(tenant, now);
  if (!warning) return { sent: false, reason: 'NOT_EXPIRING' };

  const todayStr = getLocalDateYMD(now);
  const startOfDay = new Date(`${todayStr}T00:00:00+05:30`);
  const alreadySentToday = await EmailLog.findOne({
    tenantId: tenant._id,
    templateKey: 'SUBSCRIPTION_EXPIRING',
    status: 'SENT',
    createdAt: { $gte: startOfDay },
  }).lean();

  if (alreadySentToday) return { sent: false, reason: 'ALREADY_SENT_TODAY' };

  const owner = tenant.ownerUserId
    ? await User.findById(tenant.ownerUserId).select('name email preferredLanguage').lean()
    : await User.findOne({ tenantId: tenant._id, accessRole: 'OWNER', isActive: true })
        .select('name email preferredLanguage')
        .lean();

  if (!owner?.email) return { sent: false, reason: 'NO_OWNER_EMAIL' };

  const branding = await TenantBranding.findOne({ tenantId: tenant._id }).lean();
  const lang = owner.preferredLanguage === 'hi' || tenant.defaultLanguage === 'hi' ? 'hi' : 'en';

  return sendTemplatedEmail({
    tenantId: tenant._id,
    to: owner.email,
    templateKey: 'SUBSCRIPTION_EXPIRING',
    language: lang,
    branding,
    companyName: tenant.name,
    data: {
      ownerName: owner.name || owner.email,
      companyName: tenant.name,
      companyCode: tenant.companyCode,
      daysRemaining: warning.daysRemaining,
      endDateFormatted: warning.endDateFormatted,
    },
    metadata: { daysRemaining: warning.daysRemaining },
  });
};

export const runScheduledDailyJobs = async (now = new Date()) => {
  const localMins = getLocalMinutes(now);
  const currentHour = Math.floor(localMins / 60);
  if (currentHour < DIGEST_HOUR) return;

  const todayStr = getLocalDateYMD(now);
  const tenants = await Tenant.find({ status: { $in: ['ACTIVE', 'TRIAL'] } }).lean();

  for (const tenant of tenants) {
    const key = `${String(tenant._id)}_${todayStr}`;
    if (sentDigestDates.has(key)) continue;

    try {
      const startOfDay = new Date(`${todayStr}T00:00:00+05:30`);
      const alreadySent = await EmailLog.findOne({
        tenantId: tenant._id,
        templateKey: 'DAILY_OWNER_SUMMARY',
        createdAt: { $gte: startOfDay },
      }).lean();

      if (!alreadySent) {
        await runDailyAttendanceDigest({ tenantId: tenant._id, dateStr: todayStr });
      }
      await sendSubscriptionWarningEmailIfNeeded(tenant, now);
      sentDigestDates.add(key);
    } catch (err) {
      console.error(`⏰ Daily digest scheduler error for ${tenant.companyCode}:`, err.message);
    }
  }
};

let schedulerHandle = null;

export const startDailyDigestScheduler = () => {
  if (process.env.NODE_ENV === 'test' || schedulerHandle) return;
  schedulerHandle = setInterval(() => {
    runScheduledDailyJobs(new Date()).catch(() => {});
  }, 5 * 60 * 1000); // Check every 5 minutes
  if (typeof schedulerHandle.unref === 'function') schedulerHandle.unref();
  console.log(`⏰ Daily Attendance Digest & Expiry Reminder scheduler active (${DIGEST_HOUR}:00 IST).`);
};
