import AuditLog from '../models/AuditLog.js';

export const PLATFORM_AUDIT_ACTIONS = [
  'TENANT_CREATED',
  'TENANT_UPDATED',
  'TENANT_STATUS_UPDATED',
  'TENANT_FEATURES_UPDATED',
  'START_TENANT_IMPERSONATION',
  'END_TENANT_IMPERSONATION',
  'OWNER_PASSWORD_REGENERATED',
  'PLAN_DEFINITION_UPDATED',
];

const PLATFORM_ACTION_SET = new Set(PLATFORM_AUDIT_ACTIONS);

export const logAudit = async ({
  req,
  tenantId,
  scope,
  performedBy,
  performedByName,
  action,
  targetModel = '',
  targetId = '',
  targetIdentifier = '',
  details = '',
  beforeValue = null,
  afterValue = null,
}) => {
  try {
    const ipAddress = req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || '';
    const userAgent = req?.headers?.['user-agent'] || '';
    const resolvedTenantId =
      tenantId !== undefined ? tenantId : (req?.tenantId || req?.user?.tenantId || null);

    const isPlatformActor =
      scope === 'PLATFORM' ||
      PLATFORM_ACTION_SET.has(action) ||
      Boolean(req?.isPlatformSuperAdmin) ||
      req?.user?.accessRole === 'PLATFORM_SUPERADMIN' ||
      Boolean(req?.impersonation?.active);

    await AuditLog.create({
      tenantId: resolvedTenantId,
      scope: isPlatformActor ? 'PLATFORM' : 'TENANT',
      performedBy: performedBy || req?.user?._id || null,
      performedByName: performedByName || req?.user?.fullName || req?.user?.email || 'Admin',
      action,
      targetRecord: {
        model: targetModel,
        id: targetId ? targetId.toString() : '',
        identifier: targetIdentifier,
      },
      details: req?.impersonation?.active
        ? `[Support Impersonation: ${req.impersonation.reason}] ${details}`
        : details,
      beforeValue,
      afterValue,
      ipAddress,
      userAgent,
    });
  } catch (error) {
    console.error('Audit logging failed:', error.message);
  }
};
