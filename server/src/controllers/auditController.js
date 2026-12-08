import AuditLog from '../models/AuditLog.js';
import User from '../models/User.js';
import { PLATFORM_AUDIT_ACTIONS } from '../services/auditService.js';

export const getAuditLogs = async (req, res) => {
  try {
    const { action, startDate, endDate, page = 1, limit = 50 } = req.query;

    if (action && PLATFORM_AUDIT_ACTIONS.includes(action)) {
      return res.json({
        success: true,
        total: 0,
        page: Number(page),
        pages: 0,
        data: [],
      });
    }

    // Never expose Platform SuperAdmin actions or SuperAdmin identities to company admins
    const platformAdmins = await User.find({
      $or: [{ accessRole: 'PLATFORM_SUPERADMIN' }, { isSuperAdmin: true, tenantId: null }],
    })
      .select('_id')
      .lean();
    const platformAdminIds = platformAdmins.map((u) => u._id);

    const query = {
      tenantId: req.tenantId,
      scope: { $ne: 'PLATFORM' },
      action: action || { $nin: PLATFORM_AUDIT_ACTIONS },
      ...(platformAdminIds.length > 0 ? { performedBy: { $nin: platformAdminIds } } : {}),
    };

    if (startDate && endDate) {
      query.createdAt = {
        $gte: new Date(startDate),
        $lte: new Date(new Date(endDate).setHours(23, 59, 59, 999)),
      };
    }

    const total = await AuditLog.countDocuments(query);
    const logs = await AuditLog.find(query)
      .populate('performedBy', 'email role')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.json({
      success: true,
      total,
      page: Number(page),
      pages: Math.ceil(total / limit),
      data: logs,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
