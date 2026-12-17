import express from 'express';
import {
  punchAttendance,
  qrPunchAttendance,
  checkPunchLocation,
  getTodayAttendance,
  getMyAttendanceHistory,
  getAllAttendance,
  getAttendanceDetail,
  adjustAttendance,
  recordAdminManualPunch,
} from '../controllers/attendanceController.js';
import {
  createRegularizationRequest,
  getMyRegularizations,
  getTeamRegularizations,
  reviewRegularizationRequest,
} from '../controllers/regularizationController.js';
import { protect } from '../middleware/auth.js';
import {
  requireFeature,
  requireTenantAdmin,
  requireTenantContext,
} from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect, requireTenantContext);

// Employee attendance actions
router.post('/check-location', checkPunchLocation);
router.post('/punch', punchAttendance);
router.post('/qr-punch', requireFeature('locationQrPunch', 'Location QR Punch'), qrPunchAttendance);
router.get('/today', getTodayAttendance);
router.get('/my-history', getMyAttendanceHistory);

// Admin & Area Manager (scoped) attendance actions
router.get('/all', requireTenantAdmin, getAllAttendance);
router.get('/detail/:id', getAttendanceDetail); // Available to admin (in-scope) or employee owner
router.put('/adjust/:id', requireTenantAdmin, adjustAttendance);
router.post('/manual-punch', requireTenantAdmin, recordAdminManualPunch);

// Missed-Punch Regularization (Employee submit + HR time-edit & approval)
router.post('/regularizations', createRegularizationRequest);
router.get('/regularizations/my', getMyRegularizations);
router.get('/regularizations', requireTenantAdmin, getTeamRegularizations);
router.patch('/regularizations/:id/review', requireTenantAdmin, reviewRegularizationRequest);

export default router;
