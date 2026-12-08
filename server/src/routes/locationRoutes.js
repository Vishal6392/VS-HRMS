import express from 'express';
import {
  getLocations,
  getLocationById,
  createLocation,
  updateLocation,
  toggleLocationStatus,
  deleteLocation,
  getLocationAssignedEmployees,
  getEmployeeLocations,
  assignLocationToEmployee,
  updateEmployeeLocationAssignment,
  removeEmployeeLocationAssignment,
  toggleAssignmentStatus,
  updateEmployeeLocationPolicy,
  getLocationQrCode,
  rotateLocationQrCode,
  updateLocationQrSettings,
} from '../controllers/locationController.js';
import { protect } from '../middleware/auth.js';
import {
  requireCompanyOwnerOrHR,
  requireFeature,
  requireTenantAdmin,
  requireTenantContext,
} from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect, requireTenantContext);

// Location Master Routes
router.get('/', getLocations);
router.post('/', requireCompanyOwnerOrHR, createLocation);
router.get('/:id', getLocationById);
router.put('/:id', requireCompanyOwnerOrHR, updateLocation);
router.delete('/:id', requireCompanyOwnerOrHR, deleteLocation);
router.patch('/:id/toggle-status', requireCompanyOwnerOrHR, toggleLocationStatus);
router.get('/:id/assigned-employees', requireTenantAdmin, getLocationAssignedEmployees);

// Location QR Code Generation & Rotation (Admin / Area Manager scoped)
router.get('/:id/qr', requireTenantAdmin, requireFeature('locationQrPunch', 'Location QR Punch'), getLocationQrCode);
router.post('/:id/qr/rotate', requireTenantAdmin, requireFeature('locationQrPunch', 'Location QR Punch'), rotateLocationQrCode);
router.patch('/:id/qr-settings', requireCompanyOwnerOrHR, requireFeature('locationQrPunch', 'Location QR Punch'), updateLocationQrSettings);

// Employee Location Assignment Routes
router.get('/employee/:employeeId', requireTenantAdmin, getEmployeeLocations);
router.post('/employee/:employeeId', requireTenantAdmin, assignLocationToEmployee);
router.patch('/employee/:employeeId/policy', requireTenantAdmin, updateEmployeeLocationPolicy);
router.put('/assignment/:assignmentId', requireTenantAdmin, updateEmployeeLocationAssignment);
router.delete('/assignment/:assignmentId', requireTenantAdmin, removeEmployeeLocationAssignment);
router.patch('/assignment/:assignmentId/toggle-status', requireTenantAdmin, toggleAssignmentStatus);

export default router;
