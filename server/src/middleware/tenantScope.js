import Tenant from '../models/Tenant.js';
import Employee from '../models/Employee.js';
import EmployeeLocationAssignment from '../models/EmployeeLocationAssignment.js';
import { ensureTenantSidecars, evaluateTenantSubscription } from '../utils/tenantBootstrap.js';

export const ROLES = {
  PLATFORM_SUPERADMIN: 'PLATFORM_SUPERADMIN',
  OWNER: 'OWNER',
  HR_ADMIN: 'HR_ADMIN',
  AREA_MANAGER: 'AREA_MANAGER',
  EMPLOYEE: 'EMPLOYEE',
};

export const COMPANY_ADMIN_ROLES = [ROLES.OWNER, ROLES.HR_ADMIN, ROLES.AREA_MANAGER];

/**
 * Resolve the canonical SaaS role for a User document, preserving legacy fallback semantics.
 */
export const resolveAccessRole = (user) => {
  if (!user) return ROLES.EMPLOYEE;
  const superAdminEmail = (process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
  const isPlatformEnvMatch = Boolean(
    superAdminEmail && user.role === 'admin' && user.email?.toLowerCase() === superAdminEmail
  );

  if (user.accessRole === ROLES.PLATFORM_SUPERADMIN || user.isSuperAdmin === true || isPlatformEnvMatch) {
    return ROLES.PLATFORM_SUPERADMIN;
  }

  if (user.accessRole && Object.values(ROLES).includes(user.accessRole)) {
    return user.accessRole;
  }

  return user.role === 'admin' ? ROLES.HR_ADMIN : ROLES.EMPLOYEE;
};

/**
 * Determine whether the current authenticated request is scoped to an Area Manager.
 */
export const isAreaManagerRequest = (req) =>
  req?.effectiveAccessRole === ROLES.AREA_MANAGER && !req?.impersonation?.active;

/**
 * Return normalized ObjectId strings for all locations managed by the current Area Manager.
 */
export const getManagedLocationIds = (req) =>
  (req?.user?.managedLocationIds || []).map((id) => String(id?._id || id)).filter(Boolean);

/**
 * Resolve tenant, branding, feature flags, and effective role onto req inside protect().
 */
export const attachTenantContext = async (req, user, decoded = {}) => {
  const canonicalRole = resolveAccessRole(user);
  req.impersonation = null;
  req.isPlatformSuperAdmin = canonicalRole === ROLES.PLATFORM_SUPERADMIN;

  // Support mode: Platform SuperAdmin holding an audited impersonation token
  if (canonicalRole === ROLES.PLATFORM_SUPERADMIN && decoded?.impersonateTenantId) {
    const targetTenant = await Tenant.findById(decoded.impersonateTenantId);
    if (!targetTenant) {
      const err = new Error('Target company workspace for support session no longer exists.');
      err.statusCode = 404;
      err.code = 'TENANT_NOT_FOUND';
      throw err;
    }

    const { branding, features } = await ensureTenantSidecars(targetTenant);
    req.tenant = targetTenant;
    req.tenantId = targetTenant._id;
    req.branding = branding;
    req.features = features;
    req.effectiveAccessRole = ROLES.OWNER;
    req.impersonation = {
      active: true,
      tenantId: String(targetTenant._id),
      companyCode: targetTenant.companyCode,
      companyName: targetTenant.name,
      impersonatedBy: String(user._id),
      reason: decoded.impersonationReason || 'Platform support session',
    };
    return;
  }

  // Standard Platform SuperAdmin (no active company workspace selected)
  if (canonicalRole === ROLES.PLATFORM_SUPERADMIN) {
    req.tenant = null;
    req.tenantId = null;
    req.branding = null;
    req.features = null;
    req.effectiveAccessRole = ROLES.PLATFORM_SUPERADMIN;
    return;
  }

  // Company-scoped user (OWNER, HR_ADMIN, AREA_MANAGER, EMPLOYEE)
  if (!user.tenantId) {
    const err = new Error('This account is not linked to any company workspace.');
    err.statusCode = 403;
    err.code = 'NO_TENANT_ASSIGNED';
    throw err;
  }

  const tenant = await Tenant.findById(user.tenantId);
  if (!tenant) {
    const err = new Error('Assigned company workspace was not found.');
    err.statusCode = 403;
    err.code = 'TENANT_NOT_FOUND';
    throw err;
  }

  if (tenant.status === 'SUSPENDED') {
    const err = new Error(
      tenant.suspendedReason || 'Company workspace is currently suspended. Contact platform administrator.'
    );
    err.statusCode = 403;
    err.code = 'TENANT_SUSPENDED';
    throw err;
  }

  const subCheck = await evaluateTenantSubscription(tenant);
  if (subCheck.expired) {
    const err = new Error(subCheck.message);
    err.statusCode = 403;
    err.code = 'SUBSCRIPTION_EXPIRED';
    throw err;
  }

  const { branding, features } = await ensureTenantSidecars(tenant);
  req.tenant = tenant;
  req.tenantId = tenant._id;
  req.branding = branding;
  req.features = features;
  req.effectiveAccessRole = canonicalRole;
};

/**
 * Guard ensuring the caller is an authenticated Platform SuperAdmin outside impersonation mode.
 */
export const requirePlatformSuperAdmin = (req, res, next) => {
  if (!req.isPlatformSuperAdmin || req.impersonation?.active) {
    return res.status(403).json({
      success: false,
      code: 'PLATFORM_SUPERADMIN_REQUIRED',
      message: 'Forbidden: Platform SuperAdmin privileges required outside support impersonation.',
    });
  }
  return next();
};

/**
 * Guard ensuring an active tenant context is bound on req.tenantId.
 */
export const requireTenantContext = (req, res, next) => {
  if (!req.tenantId || !req.tenant) {
    return res.status(400).json({
      success: false,
      code: 'TENANT_CONTEXT_REQUIRED',
      message: 'A company workspace context is required for this operation.',
    });
  }
  return next();
};

/**
 * Guard allowing Company Owners, HR Admins, and Area Managers within an active tenant.
 */
export const requireTenantAdmin = (req, res, next) => {
  if (!req.tenantId || !req.tenant) {
    return res.status(400).json({
      success: false,
      code: 'TENANT_CONTEXT_REQUIRED',
      message: 'A company workspace context is required for this operation.',
    });
  }
  if (!COMPANY_ADMIN_ROLES.includes(req.effectiveAccessRole)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Company Admin or Area Manager access required.',
    });
  }
  return next();
};

/**
 * Guard allowing only Company Owners or HR Admins (excludes Area Managers).
 */
export const requireCompanyOwnerOrHR = (req, res, next) => {
  if (!req.tenantId || !req.tenant) {
    return res.status(400).json({
      success: false,
      code: 'TENANT_CONTEXT_REQUIRED',
      message: 'A company workspace context is required for this operation.',
    });
  }
  if (![ROLES.OWNER, ROLES.HR_ADMIN].includes(req.effectiveAccessRole)) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Company Owner or HR Admin access required.',
    });
  }
  return next();
};

/**
 * Guard enforcing a tenant FeatureFlag before allowing route execution.
 */
export const requireFeature = (featureKey, friendlyLabel = featureKey) => (req, res, next) => {
  if (req.features && req.features[featureKey] === false) {
    return res.status(403).json({
      success: false,
      code: 'FEATURE_DISABLED',
      feature: featureKey,
      message: `Feature '${friendlyLabel}' is disabled for this company workspace.`,
    });
  }
  return next();
};

/**
 * Resolve the list of Employee ObjectIds visible to the current request within the active tenant.
 * Returns null when the caller has company-wide visibility (OWNER / HR_ADMIN).
 */
export const getScopedEmployeeIdsForAreaManager = async (req) => {
  if (!isAreaManagerRequest(req)) return null;

  const managedIds = getManagedLocationIds(req);
  if (managedIds.length === 0) return [];

  const [primaryEmps, assignedLinks] = await Promise.all([
    Employee.find({
      tenantId: req.tenantId,
      primaryLocationId: { $in: managedIds },
    })
      .select('_id')
      .lean(),
    EmployeeLocationAssignment.find({
      tenantId: req.tenantId,
      locationId: { $in: managedIds },
      status: 'ACTIVE',
    })
      .select('employeeId')
      .lean(),
  ]);

  const idSet = new Set();
  primaryEmps.forEach((e) => idSet.add(String(e._id)));
  assignedLinks.forEach((a) => idSet.add(String(a.employeeId)));
  return Array.from(idSet);
};

/**
 * Check whether an employee document belongs to req.tenantId and is within Area Manager scope.
 */
export const isEmployeeInScope = async (req, employee) => {
  if (!employee || !req.tenantId) return false;
  if (String(employee.tenantId) !== String(req.tenantId)) return false;
  if (!isAreaManagerRequest(req)) return true;

  const managedIds = getManagedLocationIds(req);
  if (managedIds.length === 0) return false;

  if (employee.primaryLocationId && managedIds.includes(String(employee.primaryLocationId))) {
    return true;
  }

  const assigned = await EmployeeLocationAssignment.exists({
    tenantId: req.tenantId,
    employeeId: employee._id,
    locationId: { $in: managedIds },
    status: 'ACTIVE',
  });
  return Boolean(assigned);
};

/**
 * Check whether a Location document belongs to req.tenantId and is within Area Manager scope.
 */
export const isLocationInScope = (req, locationOrId) => {
  if (!locationOrId || !req.tenantId) return false;
  if (typeof locationOrId === 'object' && locationOrId.tenantId) {
    if (String(locationOrId.tenantId) !== String(req.tenantId)) return false;
  }
  if (!isAreaManagerRequest(req)) return true;
  const locId = String(locationOrId?._id || locationOrId);
  return getManagedLocationIds(req).includes(locId);
};
