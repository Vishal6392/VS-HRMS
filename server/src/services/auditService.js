import AuditLog from '../models/AuditLog.js';

export const logAudit = async ({
  req,
  tenantId,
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

    await AuditLog.create({
      tenantId: resolvedTenantId,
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
