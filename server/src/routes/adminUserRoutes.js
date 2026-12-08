import express from 'express';
import {
  getAdminUsers,
  createAdminUser,
  updateAdminUser,
  toggleAdminStatus,
  resetAdminPassword,
  deleteAdminUser,
} from '../controllers/adminUserController.js';
import { protect } from '../middleware/auth.js';
import { requireCompanyOwnerOrHR } from '../middleware/tenantScope.js';

const router = express.Router();

// Company-scoped Admin & Area Manager management (OWNER or HR_ADMIN only)
router.use(protect, requireCompanyOwnerOrHR);

router.get('/', getAdminUsers);
router.post('/', createAdminUser);
router.put('/:id', updateAdminUser);
router.put('/:id/status', toggleAdminStatus);
router.put('/:id/password', resetAdminPassword);
router.delete('/:id', deleteAdminUser);

export default router;
