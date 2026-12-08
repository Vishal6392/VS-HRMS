import InAppNotification from '../models/InAppNotification.js';
import User from '../models/User.js';

/**
 * Create in-app bell notifications for one or more users cleanly.
 */
export const createInAppNotifications = async ({
  tenantId = null,
  recipientUserIds = [],
  type = 'SYSTEM',
  title,
  message,
  link = '',
  metadata = {},
}) => {
  const uniqueIds = [
    ...new Set(recipientUserIds.map((id) => (id ? String(id) : '')).filter(Boolean)),
  ];
  if (uniqueIds.length === 0) return [];

  const docs = uniqueIds.map((uid) => ({
    tenantId,
    recipientUser: uid,
    type,
    title,
    message,
    link,
    metadata,
  }));

  return InAppNotification.insertMany(docs);
};

/**
 * Resolve all approver User records inside a tenant for a given employee
 * (Company OWNER + HR_ADMIN + any AREA_MANAGER assigned to employee's primaryLocationId).
 */
export const resolveLeaveApproverUsers = async (tenantId, employee) => {
  const approvers = await User.find({
    tenantId,
    isActive: true,
    accessRole: { $in: ['OWNER', 'HR_ADMIN', 'AREA_MANAGER'] },
  })
    .select('_id email name accessRole managedLocationIds preferredLanguage')
    .lean();

  const empLocId = employee?.primaryLocationId ? String(employee.primaryLocationId) : null;

  return approvers.filter((u) => {
    if (u.accessRole === 'OWNER' || u.accessRole === 'HR_ADMIN') return true;
    if (u.accessRole === 'AREA_MANAGER' && empLocId) {
      return (u.managedLocationIds || []).some((loc) => String(loc) === empLocId);
    }
    return false;
  });
};
