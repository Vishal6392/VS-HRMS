import express from 'express';
import { getTenantSettings, updateTenantSettings } from '../controllers/tenantController.js';
import {
  getOnboardingStatus,
  updateOnboardingStatus,
  bulkImportShifts,
  bulkImportEmployees,
  exportTenantBackup,
  verifyTenantBackup,
} from '../controllers/onboardingBackupController.js';
import { protect } from '../middleware/auth.js';
import { requireCompanyOwnerOrHR, requireTenantAdmin } from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect);

router.get('/settings', requireTenantAdmin, getTenantSettings);
router.put('/settings', requireCompanyOwnerOrHR, updateTenantSettings);

// Phase 5: Onboarding Wizard, Bulk CSV/Excel Import & Tenant Backup Drill
router.get('/onboarding', requireTenantAdmin, getOnboardingStatus);
router.patch('/onboarding', requireCompanyOwnerOrHR, updateOnboardingStatus);
router.post('/import-shifts', requireCompanyOwnerOrHR, bulkImportShifts);
router.post('/import-employees', requireCompanyOwnerOrHR, bulkImportEmployees);
router.get('/backup-export', requireCompanyOwnerOrHR, exportTenantBackup);
router.post('/backup-verify', requireCompanyOwnerOrHR, verifyTenantBackup);

export default router;
