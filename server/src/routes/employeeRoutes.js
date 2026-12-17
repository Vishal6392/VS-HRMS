import express from 'express';
import {
  getEmployees,
  exportEmployeesCsv,
  getEmployeeById,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  toggleEmployeeStatus,
  adminResetEmployeePassword,
  getMyFaceProfile,
  enrollMyFace,
  getEmployeeFaceProfile,
  adminEnrollEmployeeFace,
  adminResetEmployeeFace,
} from '../controllers/employeeController.js';
import { protect } from '../middleware/auth.js';
import {
  requireCompanyOwnerOrHR,
  requireTenantAdmin,
  requireTenantContext,
} from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect, requireTenantContext);

router.get('/me/face-profile', getMyFaceProfile);
router.post('/me/face-enroll', enrollMyFace);

router.get('/', requireTenantAdmin, getEmployees);
router.get('/export', requireTenantAdmin, exportEmployeesCsv);
router.get('/:id', getEmployeeById);

// Company Owner / HR Admin lifecycle actions
router.post('/', requireCompanyOwnerOrHR, createEmployee);
router.delete('/:id', requireCompanyOwnerOrHR, deleteEmployee);

// Admin & Area Manager (scoped) actions
router.put('/:id', requireTenantAdmin, updateEmployee);
router.patch('/:id/toggle-status', requireTenantAdmin, toggleEmployeeStatus);
router.post('/:id/reset-password', requireTenantAdmin, adminResetEmployeePassword);
router.get('/:id/face-profile', requireTenantAdmin, getEmployeeFaceProfile);
router.post('/:id/face-enroll', requireTenantAdmin, adminEnrollEmployeeFace);
router.post('/:id/face-reset', requireTenantAdmin, adminResetEmployeeFace);

export default router;
