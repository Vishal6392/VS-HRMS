import InAppNotification from '../models/InAppNotification.js';
import NotificationRule from '../models/NotificationRule.js';
import ChannelConnection from '../models/ChannelConnection.js';
import MessageLog from '../models/MessageLog.js';
import FeatureFlag from '../models/FeatureFlag.js';
import {
  ensureTenantNotificationRules,
  runDailyAttendanceDigest,
} from '../services/notificationRuleEngine.js';

export const getMyNotifications = async (req, res) => {
  try {
    const { unreadOnly, limit = 30 } = req.query;
    const filter = { recipientUser: req.user._id };
    if (req.tenantId) {
      filter.$or = [{ tenantId: req.tenantId }, { tenantId: null }];
    }
    if (unreadOnly === 'true') {
      filter.isRead = false;
    }

    const [items, unreadCount] = await Promise.all([
      InAppNotification.find(filter)
        .sort({ createdAt: -1 })
        .limit(Math.min(100, Number(limit) || 30)),
      InAppNotification.countDocuments({
        recipientUser: req.user._id,
        ...(req.tenantId ? { $or: [{ tenantId: req.tenantId }, { tenantId: null }] } : {}),
        isRead: false,
      }),
    ]);

    res.json({
      success: true,
      unreadCount,
      data: items,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const markNotificationRead = async (req, res) => {
  try {
    const item = await InAppNotification.findOneAndUpdate(
      { _id: req.params.id, recipientUser: req.user._id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    );
    if (!item) {
      return res.status(404).json({ success: false, message: 'Notification not found.' });
    }
    res.json({ success: true, data: item });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const markAllNotificationsRead = async (req, res) => {
  try {
    await InAppNotification.updateMany(
      { recipientUser: req.user._id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({ success: true, message: 'All notifications marked as read.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getNotificationRules = async (req, res) => {
  try {
    const [rules, flags, channels] = await Promise.all([
      ensureTenantNotificationRules(req.tenantId),
      FeatureFlag.findOne({ tenantId: req.tenantId }).lean(),
      ChannelConnection.find({ tenantId: req.tenantId }).lean(),
    ]);

    res.json({
      success: true,
      whatsappAddonEnabled: Boolean(flags?.whatsappAlerts),
      channels,
      data: rules,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateNotificationRule = async (req, res) => {
  try {
    const {
      isEnabled,
      channels,
      recipients,
      quietHoursEnabled,
      quietHoursStart,
      quietHoursEnd,
      thresholdMinutes,
    } = req.body;

    const rule = await NotificationRule.findOne({
      _id: req.params.id,
      tenantId: req.tenantId,
    });

    if (!rule) {
      return res.status(404).json({ success: false, message: 'Notification rule not found.' });
    }

    if (isEnabled !== undefined) rule.isEnabled = Boolean(isEnabled);
    if (channels !== undefined) {
      rule.channels = {
        inApp: Boolean(channels.inApp),
        email: Boolean(channels.email),
        whatsapp: Boolean(channels.whatsapp),
      };
    }
    if (recipients !== undefined) rule.recipients = recipients;
    if (quietHoursEnabled !== undefined) rule.quietHoursEnabled = Boolean(quietHoursEnabled);
    if (quietHoursStart !== undefined) rule.quietHoursStart = quietHoursStart;
    if (quietHoursEnd !== undefined) rule.quietHoursEnd = quietHoursEnd;
    if (thresholdMinutes !== undefined) rule.thresholdMinutes = Math.max(0, Number(thresholdMinutes) || 0);

    await rule.save();
    res.json({ success: true, data: rule });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMessageLogs = async (req, res) => {
  try {
    const limit = Math.min(100, Number(req.query.limit) || 40);
    const logs = await MessageLog.find({ tenantId: req.tenantId })
      .sort({ createdAt: -1 })
      .limit(limit);
    res.json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const triggerDailyDigest = async (req, res) => {
  try {
    const { dateStr } = req.body;
    const summary = await runDailyAttendanceDigest({
      tenantId: req.tenantId,
      ...(dateStr ? { dateStr } : {}),
    });
    res.json({
      success: true,
      message: `Daily digest executed for ${summary.attendanceDate}.`,
      data: summary,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
