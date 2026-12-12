import express from 'express';
import { protect } from '../middleware/auth.js';
import {
  requireTenantContext,
  requireTenantAdmin,
  requireCompanyOwnerOrHR,
  requireFeature,
} from '../middleware/tenantScope.js';
import {
  getDevices,
  createDevice,
  updateDevice,
  deleteDevice,
  getPunchLogs,
  simulatePunch,
  handleSignedWebhookPush,
} from '../controllers/biometricController.js';

const router = express.Router();

// Signed webhook push from external biometric bridge (authenticated by HMAC/secret)
router.post('/push/:deviceKey', handleSignedWebhookPush);

// Authenticated Tenant Admin endpoints
router.use(protect, requireTenantContext, requireTenantAdmin, requireFeature('biometricSync', 'Biometric Devices'));

router.get('/devices', getDevices);
router.post('/devices', requireCompanyOwnerOrHR, createDevice);
router.put('/devices/:id', requireCompanyOwnerOrHR, updateDevice);
router.delete('/devices/:id', requireCompanyOwnerOrHR, deleteDevice);
router.get('/logs', getPunchLogs);
router.post('/simulate', requireCompanyOwnerOrHR, simulatePunch);

export default router;
