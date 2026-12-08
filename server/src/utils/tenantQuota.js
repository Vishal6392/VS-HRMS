import Employee from '../models/Employee.js';
import Location from '../models/Location.js';
import Tenant from '../models/Tenant.js';

export class TenantPolicyError extends Error {
  constructor(message, { statusCode = 403, code = 'TENANT_POLICY_ERROR', details = {} } = {}) {
    super(message);
    this.name = 'TenantPolicyError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

/**
 * Compute live employee and location seat usage counts for a tenant.
 */
export const getTenantUsageStats = async (tenantId) => {
  const [activeEmployees, totalEmployees, totalLocations, activeLocations] = await Promise.all([
    Employee.countDocuments({ tenantId, employmentStatus: 'ACTIVE' }),
    Employee.countDocuments({ tenantId }),
    Location.countDocuments({ tenantId }),
    Location.countDocuments({ tenantId, status: 'ACTIVE' }),
  ]);

  return {
    activeEmployees,
    totalEmployees,
    totalLocations,
    activeLocations,
  };
};

/**
 * Verify whether a feature toggle is enabled on the resolved tenant feature flags.
 */
export const isFeatureEnabled = (features, featureKey) => {
  if (!features) return true;
  return features[featureKey] !== false;
};

/**
 * Assert that a feature flag is enabled for the active tenant request.
 */
export const assertFeatureEnabled = (features, featureKey, friendlyName = featureKey) => {
  if (!isFeatureEnabled(features, featureKey)) {
    throw new TenantPolicyError(
      `The '${friendlyName}' module is disabled for this company workspace. Contact GridNest support to enable it.`,
      {
        statusCode: 403,
        code: 'FEATURE_DISABLED',
        details: { feature: featureKey },
      }
    );
  }
};

/**
 * Enforce plan limits before creating additional active employees or locations.
 */
export const assertTenantQuota = async (tenantOrId, resource, increment = 1) => {
  const tenant =
    tenantOrId && typeof tenantOrId === 'object' && tenantOrId.limits
      ? tenantOrId
      : await Tenant.findById(tenantOrId).lean();

  if (!tenant) {
    throw new TenantPolicyError('Company workspace not found.', {
      statusCode: 404,
      code: 'TENANT_NOT_FOUND',
    });
  }

  if (resource === 'employees') {
    const limit = Number(tenant.limits?.maxEmployees ?? 25);
    const current = await Employee.countDocuments({
      tenantId: tenant._id,
      employmentStatus: 'ACTIVE',
    });
    if (current + increment > limit) {
      throw new TenantPolicyError(
        `Active employee limit reached (${current}/${limit}) for the ${tenant.planCode} plan. Upgrade or contact support to increase seats.`,
        {
          statusCode: 403,
          code: 'TENANT_QUOTA_EXCEEDED',
          details: { resource: 'employees', current, limit, planCode: tenant.planCode },
        }
      );
    }
    return { current, limit };
  }

  if (resource === 'locations') {
    const limit = Number(tenant.limits?.maxLocations ?? 3);
    const current = await Location.countDocuments({ tenantId: tenant._id });
    if (current + increment > limit) {
      throw new TenantPolicyError(
        `Work location limit reached (${current}/${limit}) for the ${tenant.planCode} plan. Upgrade or contact support to add more areas.`,
        {
          statusCode: 403,
          code: 'TENANT_QUOTA_EXCEEDED',
          details: { resource: 'locations', current, limit, planCode: tenant.planCode },
        }
      );
    }
    return { current, limit };
  }

  return null;
};
