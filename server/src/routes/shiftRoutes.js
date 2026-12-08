import express from 'express';
import {
  getShifts,
  getShiftById,
  createShift,
  updateShift,
  toggleShiftStatus,
} from '../controllers/shiftController.js';
import { protect } from '../middleware/auth.js';
import { requireCompanyOwnerOrHR, requireTenantContext } from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect, requireTenantContext);

router.get('/', getShifts);
router.get('/:id', getShiftById);

// Company Owner / HR Admin only actions
router.post('/', requireCompanyOwnerOrHR, createShift);
router.put('/:id', requireCompanyOwnerOrHR, updateShift);
router.patch('/:id/toggle-status', requireCompanyOwnerOrHR, toggleShiftStatus);

export default router;
