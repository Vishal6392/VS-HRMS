import express from 'express';
import {
  getMyNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getNotificationRules,
  updateNotificationRule,
  getMessageLogs,
  triggerDailyDigest,
} from '../controllers/notificationController.js';
import { protect } from '../middleware/auth.js';
import {
  requireTenantContext,
  requireCompanyOwnerOrHR,
} from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect);

router.get('/', getMyNotifications);
router.patch('/read-all', markAllNotificationsRead);
router.patch('/:id/read', markNotificationRead);

// Tenant Admin Notification Rules Engine & Logs
router.get('/rules', requireTenantContext, requireCompanyOwnerOrHR, getNotificationRules);
router.put('/rules/:id', requireTenantContext, requireCompanyOwnerOrHR, updateNotificationRule);
router.get('/logs', requireTenantContext, requireCompanyOwnerOrHR, getMessageLogs);
router.post('/run-daily-digest', requireTenantContext, requireCompanyOwnerOrHR, triggerDailyDigest);

export default router;
