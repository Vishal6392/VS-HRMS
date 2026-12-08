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

export const DEFAULT_TENANT_CODE = (process.env.DEFAULT_TENANT_CODE || 'GRIDNEST').trim().toUpperCase();
export const DEFAULT_TENANT_NAME = process.env.DEFAULT_TENANT_NAME || 'GridNest Demo Company';

export const PLAN_DEFAULTS = {
  STARTER: { maxEmployees: 25, maxLocations: 3, whatsappMonthlyQuota: 0 },
  GROWTH: { maxEmployees: 150, maxLocations: 20, whatsappMonthlyQuota: 1000 },
  PRO: { maxEmployees: 1000, maxLocations: 100, whatsappMonthlyQuota: 10000 },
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

  const branding = await TenantBranding.findOneAndUpdate(
    { tenantId },
    {
      $setOnInsert: {
        tenantId,
        appName: brandingInput.appName || tenant.name || 'GridNest HRMS',
        logoUrl: brandingInput.logoUrl || '',
        primaryColor: brandingInput.primaryColor || '#4F46E5',
        accentColor: brandingInput.accentColor || '#0F172A',
        loginTagline: brandingInput.loginTagline || 'Attendance & Workforce Management Portal',
        emailHeaderText: brandingInput.emailHeaderText || tenant.name || 'GridNest HRMS',
        showPoweredByGridNest:
          planCode === 'STARTER' ? true : brandingInput.showPoweredByGridNest ?? true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const features = await FeatureFlag.findOneAndUpdate(
    { tenantId },
    {
      $setOnInsert: {
        tenantId,
        leaveManagement: featuresInput.leaveManagement ?? true,
        payroll: featuresInput.payroll ?? true,
        whatsappAlerts: featuresInput.whatsappAlerts ?? false,
        biometricSync: featuresInput.biometricSync ?? true,
        selfieVerification: featuresInput.selfieVerification ?? true,
        geofenceVerification: featuresInput.geofenceVerification ?? true,
        locationQrPunch: featuresInput.locationQrPunch ?? true,
        bilingualUi: featuresInput.bilingualUi ?? true,
        customReports: featuresInput.customReports ?? true,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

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
  defaultLanguage = 'en',
  billingNotes = '',
  ownerUserId = null,
  branding = {},
  features = {},
}) => {
  const cleanName = String(name || '').trim();
  const normalizedCode = normalizeCompanyCode(companyCode || cleanName.slice(0, 8));
  const resolvedSlug = slugifyCompany(slug || `${cleanName}-${normalizedCode}`);

  const tenant = await Tenant.create({
    name: cleanName,
    slug: resolvedSlug,
    companyCode: normalizedCode,
    status,
    planCode,
    limits: resolvePlanLimits(planCode, limits),
    defaultLanguage: defaultLanguage === 'hi' ? 'hi' : 'en',
    billingNotes,
    ownerUserId,
  });

  const sidecars = await ensureTenantSidecars(tenant, branding, features);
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
        loginTagline: 'Attendance & Workforce Management Portal',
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
