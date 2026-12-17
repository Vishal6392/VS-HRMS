import mongoose from 'mongoose';
import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import FeatureFlag from '../models/FeatureFlag.js';
import User from '../models/User.js';
import Employee from '../models/Employee.js';
import Location from '../models/Location.js';
import Shift from '../models/Shift.js';
import ShiftRoster from '../models/ShiftRoster.js';
import Holiday from '../models/Holiday.js';
import WeeklyOffRule from '../models/WeeklyOffRule.js';
import EmployeeLocationAssignment from '../models/EmployeeLocationAssignment.js';
import AttendanceEvent from '../models/AttendanceEvent.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import AttendanceAdjustment from '../models/AttendanceAdjustment.js';
import PayrollMonthLock from '../models/PayrollMonthLock.js';
import SalaryAttendancePolicy from '../models/SalaryAttendancePolicy.js';
import LeaveType from '../models/LeaveType.js';
import PlanDefinition from '../models/PlanDefinition.js';

export const DEFAULT_TENANT_CODE = (process.env.DEFAULT_TENANT_CODE || 'GRIDNEST').trim().toUpperCase();
export const DEFAULT_TENANT_NAME = process.env.DEFAULT_TENANT_NAME || 'GridNest Demo Company';

export const PLAN_DEFAULTS = {
  STARTER: { maxEmployees: 25, maxLocations: 3, whatsappMonthlyQuota: 0 },
  GROWTH: { maxEmployees: 150, maxLocations: 20, whatsappMonthlyQuota: 1000 },
  PRO: { maxEmployees: 1000, maxLocations: 100, whatsappMonthlyQuota: 10000 },
};

export const DEFAULT_PLAN_DEFINITIONS = [
  {
    planCode: 'STARTER',
    displayName: 'Starter',
    tagline: 'Essential GPS attendance & leave tracking for small teams',
    monthlyPriceInr: 999,
    limits: { maxEmployees: 25, maxLocations: 3, whatsappMonthlyQuota: 0 },
    features: {
      mobilePunch: true,
      geofenceVerification: true,
      selfieVerification: true,
      locationQrPunch: false,
      leaveManagement: true,
      biometricSync: false,
      faceRecognition: false,
      payroll: false,
      customReports: true,
      bilingualUi: true,
      whatsappAlerts: false,
      allowWhiteLabel: false,
    },
  },
  {
    planCode: 'GROWTH',
    displayName: 'Growth',
    tagline: 'Multi-location QR, biometric devices & payroll for growing businesses',
    monthlyPriceInr: 2499,
    limits: { maxEmployees: 150, maxLocations: 20, whatsappMonthlyQuota: 1000 },
    features: {
      mobilePunch: true,
      geofenceVerification: true,
      selfieVerification: true,
      locationQrPunch: true,
      leaveManagement: true,
      biometricSync: true,
      faceRecognition: false,
      payroll: true,
      customReports: true,
      bilingualUi: true,
      whatsappAlerts: false,
      allowWhiteLabel: true,
    },
  },
  {
    planCode: 'PRO',
    displayName: 'Pro Enterprise',
    tagline: 'Full workforce suite, white-label branding & priority scale',
    monthlyPriceInr: 4999,
    limits: { maxEmployees: 1000, maxLocations: 100, whatsappMonthlyQuota: 10000 },
    features: {
      mobilePunch: true,
      geofenceVerification: true,
      selfieVerification: true,
      locationQrPunch: true,
      leaveManagement: true,
      biometricSync: true,
      faceRecognition: false,
      payroll: true,
      customReports: true,
      bilingualUi: true,
      whatsappAlerts: false,
      allowWhiteLabel: true,
    },
  },
];

export const ensureDefaultPlans = async () => {
  for (const plan of DEFAULT_PLAN_DEFINITIONS) {
    await PlanDefinition.findOneAndUpdate(
      { planCode: plan.planCode },
      { $setOnInsert: plan },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
  }
  return PlanDefinition.find().sort({ monthlyPriceInr: 1, planCode: 1 });
};

export const resolvePlanConfig = async (planCode = 'STARTER') => {
  await ensureDefaultPlans();
  const code = String(planCode || 'STARTER').toUpperCase();
  const doc = await PlanDefinition.findOne({ planCode: code }).lean();
  if (doc) return doc;
  return DEFAULT_PLAN_DEFINITIONS.find((p) => p.planCode === code) || DEFAULT_PLAN_DEFINITIONS[0];
};

/**
 * Evaluate whether a tenant's subscription has expired.
 * If expired and autoHoldOnExpiry is enabled, transitions tenant.status to EXPIRED.
 */
export const evaluateTenantSubscription = async (tenant, now = new Date()) => {
  if (!tenant) return { expired: false, message: '' };

  if (tenant.status === 'EXPIRED') {
    const endStr = tenant.subscription?.endDate
      ? new Date(tenant.subscription.endDate).toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : null;
    return {
      expired: true,
      message: endStr
        ? `Your company subscription expired on ${endStr}. Please contact administrator to renew.`
        : 'Your company subscription has expired. Please contact administrator to renew.',
    };
  }

  const endDate = tenant.subscription?.endDate ? new Date(tenant.subscription.endDate) : null;
  if (!endDate || Number.isNaN(endDate.getTime())) {
    return { expired: false, message: '' };
  }

  const graceDays = Math.max(0, Number(tenant.subscription?.graceDays || 0));
  const cutoff = new Date(endDate);
  cutoff.setHours(23, 59, 59, 999);
  cutoff.setDate(cutoff.getDate() + graceDays);

  if (now > cutoff) {
    if (tenant.subscription?.autoHoldOnExpiry !== false && typeof tenant.save === 'function') {
      tenant.status = 'EXPIRED';
      tenant.subscription.expiredAt = now;
      await tenant.save();
    }
    const endStr = endDate.toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
    return {
      expired: true,
      message: `Your company subscription expired on ${endStr}. Please contact administrator to renew.`,
    };
  }

  return { expired: false, message: '' };
};

/**
 * Compute 7-day subscription expiry warning metadata for Company Owners & HR Admins.
 */
export const getSubscriptionWarning = (tenant, now = new Date()) => {
  if (!tenant || tenant.status === 'EXPIRED' || tenant.status === 'SUSPENDED') return null;
  const endDate = tenant.subscription?.endDate ? new Date(tenant.subscription.endDate) : null;
  if (!endDate || Number.isNaN(endDate.getTime())) return null;

  const endCutoff = new Date(endDate);
  endCutoff.setHours(23, 59, 59, 999);
  const diffMs = endCutoff.getTime() - now.getTime();
  if (diffMs < 0) return null;

  const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));
  if (daysRemaining > 7) return null;

  const endDateFormatted = endDate.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  return {
    expiringSoon: true,
    daysRemaining,
    endDate: endDate.toISOString(),
    endDateFormatted,
    message:
      daysRemaining <= 1
        ? `Your company subscription expires today (${endDateFormatted}). Please renew to avoid service interruption.`
        : `Your company subscription expires in ${daysRemaining} days (${endDateFormatted}). Please renew soon.`,
  };
};

/**
 * Normalize a company name or string into a URL-safe lowercase slug.
 */
export const slugifyCompany = (value = '') =>
  String(value)
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || `company-${Date.now()}`;

/**
 * Normalize a Company Code to uppercase alphanumeric, underscore, or hyphen.
 */
export const normalizeCompanyCode = (value = '') =>
  String(value)
    .toUpperCase()
    .trim()
    .replace(/[^A-Z0-9_-]/g, '');

/**
 * Resolve default quota limits for a plan code, allowing selective overrides.
 */
export const resolvePlanLimits = (planCode = 'STARTER', customLimits = {}) => {
  const base = PLAN_DEFAULTS[planCode] || PLAN_DEFAULTS.STARTER;
  return {
    maxEmployees: Number(customLimits.maxEmployees ?? base.maxEmployees),
    maxLocations: Number(customLimits.maxLocations ?? base.maxLocations),
    whatsappMonthlyQuota: Number(customLimits.whatsappMonthlyQuota ?? base.whatsappMonthlyQuota),
  };
};

/**
 * Ensure TenantBranding and FeatureFlag sidecar documents exist for a tenant.
 */
export const ensureTenantSidecars = async (tenant, brandingInput = {}, featuresInput = {}) => {
  const tenantId = tenant._id || tenant;
  const planCode = tenant.planCode || 'STARTER';
  const planConfig = await resolvePlanConfig(planCode);
  const planFeatures = planConfig.features || {};
  const allowWhiteLabelDefault = Boolean(
    featuresInput.allowWhiteLabel ?? planFeatures.allowWhiteLabel ?? false
  );

  const branding = await TenantBranding.findOneAndUpdate(
    { tenantId },
    {
      $setOnInsert: {
        tenantId,
        appName: brandingInput.appName || tenant.name || 'GridNest HRMS',
        logoUrl: brandingInput.logoUrl || '',
        primaryColor: brandingInput.primaryColor || '#0269D9',
        accentColor: brandingInput.accentColor || '#0F172A',
        loginTagline: brandingInput.loginTagline || 'Smarter Workforce. Better Management.',
        emailHeaderText: brandingInput.emailHeaderText || tenant.name || 'GridNest HRMS',
        showPoweredByGridNest: !allowWhiteLabelDefault
          ? true
          : brandingInput.showPoweredByGridNest ?? true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const features = await FeatureFlag.findOneAndUpdate(
    { tenantId },
    {
      $setOnInsert: {
        tenantId,
        leaveManagement: featuresInput.leaveManagement ?? planFeatures.leaveManagement ?? true,
        mobilePunch: featuresInput.mobilePunch ?? planFeatures.mobilePunch ?? true,
        payroll: featuresInput.payroll ?? planFeatures.payroll ?? true,
        whatsappAlerts: featuresInput.whatsappAlerts ?? planFeatures.whatsappAlerts ?? false,
        biometricSync: featuresInput.biometricSync ?? planFeatures.biometricSync ?? true,
        selfieVerification: featuresInput.selfieVerification ?? planFeatures.selfieVerification ?? true,
        faceRecognition: featuresInput.faceRecognition ?? planFeatures.faceRecognition ?? false,
        geofenceVerification: featuresInput.geofenceVerification ?? planFeatures.geofenceVerification ?? true,
        locationQrPunch: featuresInput.locationQrPunch ?? planFeatures.locationQrPunch ?? true,
        bilingualUi: featuresInput.bilingualUi ?? planFeatures.bilingualUi ?? true,
        customReports: featuresInput.customReports ?? planFeatures.customReports ?? true,
        allowWhiteLabel: allowWhiteLabelDefault,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  // Backfill legacy FeatureFlag docs created before allowWhiteLabel existed
  if (features.get('allowWhiteLabel') === undefined) {
    features.allowWhiteLabel = Boolean(planFeatures.allowWhiteLabel);
    await features.save();
  }

  // Enforce white-label lock on branding whenever allowWhiteLabel is disabled
  if (!features.allowWhiteLabel && branding.showPoweredByGridNest === false) {
    branding.showPoweredByGridNest = true;
    await branding.save();
  }

  return { branding, features };
};

export const DEFAULT_LEAVE_TYPES = [
  { name: 'Casual Leave', code: 'CL', isPaid: true, annualQuota: 12, allowHalfDay: true, carryForwardMax: 0, color: '#4F46E5' },
  { name: 'Sick Leave', code: 'SL', isPaid: true, annualQuota: 7, allowHalfDay: true, carryForwardMax: 0, color: '#059669' },
  { name: 'Earned Leave', code: 'EL', isPaid: true, annualQuota: 15, allowHalfDay: false, carryForwardMax: 15, color: '#0284C7' },
  { name: 'Loss of Pay', code: 'LOP', isPaid: false, annualQuota: 0, allowHalfDay: true, carryForwardMax: 0, color: '#DC2626' },
];

/**
 * Lazily seed standard LeaveTypes for a tenant workspace if none exist yet.
 */
export const ensureDefaultLeaveTypes = async (tenantId) => {
  if (!tenantId) return [];
  const count = await LeaveType.countDocuments({ tenantId });
  if (count > 0) {
    return LeaveType.find({ tenantId }).sort({ code: 1 });
  }
  return LeaveType.insertMany(DEFAULT_LEAVE_TYPES.map((lt) => ({ ...lt, tenantId })));
};

/**
 * Create a Tenant along with its TenantBranding and FeatureFlag sidecar records.
 */
export const provisionTenantWorkspace = async ({
  name,
  companyCode,
  slug,
  status = 'ACTIVE',
  planCode = 'STARTER',
  limits = {},
  subscription = {},
  defaultLanguage = 'en',
  billingNotes = '',
  ownerUserId = null,
  branding = {},
  features = {},
}) => {
  const cleanName = String(name || '').trim();
  const normalizedCode = normalizeCompanyCode(companyCode || cleanName.slice(0, 8));
  const resolvedSlug = slugifyCompany(slug || `${cleanName}-${normalizedCode}`);
  const planConfig = await resolvePlanConfig(planCode);

  const mergedLimits = {
    maxEmployees: Number(limits.maxEmployees ?? planConfig.limits?.maxEmployees ?? 25),
    maxLocations: Number(limits.maxLocations ?? planConfig.limits?.maxLocations ?? 3),
    whatsappMonthlyQuota: Number(
      limits.whatsappMonthlyQuota ?? planConfig.limits?.whatsappMonthlyQuota ?? 0
    ),
  };

  const mergedFeatures = {
    ...(planConfig.features || {}),
    ...(features || {}),
  };

  const startDate = subscription.startDate ? new Date(subscription.startDate) : new Date();
  const endDate = subscription.endDate ? new Date(subscription.endDate) : null;

  const tenant = await Tenant.create({
    name: cleanName,
    slug: resolvedSlug,
    companyCode: normalizedCode,
    status,
    planCode,
    limits: mergedLimits,
    subscription: {
      startDate,
      endDate,
      graceDays: Number(subscription.graceDays || 0),
      autoHoldOnExpiry: subscription.autoHoldOnExpiry !== false,
      expiredAt: null,
    },
    defaultLanguage: defaultLanguage === 'hi' ? 'hi' : 'en',
    billingNotes,
    ownerUserId,
  });

  const sidecars = await ensureTenantSidecars(tenant, branding, mergedFeatures);
  await ensureDefaultLeaveTypes(tenant._id);
  return { tenant, ...sidecars };
};

/**
 * Drop legacy pre-Phase-1 single-column unique indexes so multi-tenant compound indexes succeed.
 */
export const dropLegacyNonTenantIndexes = async () => {
  const db = mongoose.connection?.db;
  if (!db) return;

  const collections = [
    'users',
    'employees',
    'shifts',
    'holidays',
    'weeklyoffrules',
    'shiftrosters',
    'attendancesummaries',
    'attendanceadjustments',
    'payrollmonthlocks',
  ];

  const existingCols = new Set((await db.listCollections().toArray()).map((c) => c.name));

  for (const colName of collections) {
    if (!existingCols.has(colName)) continue;
    try {
      const col = db.collection(colName);
      const indexes = await col.indexes();
      for (const idx of indexes) {
        if (idx.name === '_id_') continue;
        const keyFields = Object.keys(idx.key || {});
        if (idx.unique && !keyFields.includes('tenantId')) {
          await col.dropIndex(idx.name).catch(() => {});
        }
      }
    } catch {
      // Ignore collection/index inspection errors on fresh clusters
    }
  }
};

/**
 * Ensure a default company tenant exists for single-tenant upgrades or seeding.
 */
export const ensureDefaultTenant = async () => {
  let tenant = await Tenant.findOne({ companyCode: DEFAULT_TENANT_CODE });
  if (!tenant) {
    tenant = await Tenant.findOne().sort({ createdAt: 1 });
  }

  if (!tenant) {
    return provisionTenantWorkspace({
      name: DEFAULT_TENANT_NAME,
      companyCode: DEFAULT_TENANT_CODE,
      slug: 'gridnest-default',
      status: 'ACTIVE',
      planCode: 'PRO',
      limits: { maxEmployees: 500, maxLocations: 100, whatsappMonthlyQuota: 0 },
      defaultLanguage: 'en',
      branding: {
        appName: 'GridNest HRMS',
        loginTagline: 'Smarter Workforce. Better Management.',
        showPoweredByGridNest: true,
      },
      features: { whatsappAlerts: false },
    });
  }

  const sidecars = await ensureTenantSidecars(tenant);
  return { tenant, ...sidecars };
};

/**
 * Backfill existing operational documents without a tenantId into the provided tenant.
 */
export const migrateLegacyRecordsToTenant = async (tenantId) => {
  if (!tenantId) return;

  const missingTenantFilter = { $or: [{ tenantId: { $exists: false } }, { tenantId: null }] };
  const models = [
    Employee,
    Location,
    Shift,
    ShiftRoster,
    Holiday,
    WeeklyOffRule,
    EmployeeLocationAssignment,
    AttendanceEvent,
    AttendanceSummary,
    AttendanceAdjustment,
    PayrollMonthLock,
    SalaryAttendancePolicy,
  ];

  await Promise.all(models.map((Model) => Model.updateMany(missingTenantFilter, { $set: { tenantId } })));

  // Migrate legacy non-platform users to the target tenant and normalize accessRole
  const legacyUsers = await User.find({
    isSuperAdmin: { $ne: true },
    accessRole: { $ne: 'PLATFORM_SUPERADMIN' },
    $or: [{ tenantId: { $exists: false } }, { tenantId: null }, { accessRole: { $exists: false } }],
  });

  for (const user of legacyUsers) {
    let dirty = false;
    if (!user.tenantId) {
      user.tenantId = tenantId;
      dirty = true;
    }
    if (!user.accessRole) {
      user.accessRole = user.role === 'admin' ? 'HR_ADMIN' : 'EMPLOYEE';
      dirty = true;
    }
    if (dirty) {
      await user.save();
    }
  }
};
