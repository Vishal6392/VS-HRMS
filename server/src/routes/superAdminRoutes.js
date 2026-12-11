import express from 'express';
import {
  getPlatformOverview,
  listTenants,
  createTenant,
  updateTenant,
  updateTenantStatus,
  updateTenantFeatures,
  impersonateTenant,
  getPlatformAuditLogs,
  getPlanDefinitions,
  updatePlanDefinition,
  resetTenantOwnerPassword,
} from '../controllers/superAdminController.js';
import { protect } from '../middleware/auth.js';
import { requirePlatformSuperAdmin } from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect, requirePlatformSuperAdmin);

router.get('/overview', getPlatformOverview);
router.get('/tenants', listTenants);
router.post('/tenants', createTenant);
router.put('/tenants/:id', updateTenant);
router.patch('/tenants/:id/status', updateTenantStatus);
router.patch('/tenants/:id/features', updateTenantFeatures);
router.post('/tenants/:id/impersonate', impersonateTenant);
router.post('/tenants/:id/reset-owner-password', resetTenantOwnerPassword);
router.get('/plans', getPlanDefinitions);
router.put('/plans/:planCode', updatePlanDefinition);
router.get('/audit-logs', getPlatformAuditLogs);

export default router;
