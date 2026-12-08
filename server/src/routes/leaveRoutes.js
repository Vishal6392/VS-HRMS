import express from 'express';
import {
  getLeaveTypes,
  createLeaveType,
  updateLeaveType,
  getMyLeaveBalances,
  getEmployeeLeaveBalances,
  adjustLeaveBalance,
  applyLeave,
  getMyLeaveRequests,
  getTeamLeaveRequests,
  reviewLeaveRequest,
  cancelLeaveRequest,
  handleSignedEmailLeaveAction,
} from '../controllers/leaveController.js';
import { protect } from '../middleware/auth.js';
import {
  requireCompanyOwnerOrHR,
  requireFeature,
  requireTenantAdmin,
  requireTenantContext,
} from '../middleware/tenantScope.js';

const router = express.Router();

// Signed expiring email approval link (authenticated via HMAC token signature)
router.get('/email-action', handleSignedEmailLeaveAction);
router.post('/email-action', handleSignedEmailLeaveAction);

router.use(protect, requireTenantContext, requireFeature('leaveManagement', 'Leave Management'));

// Leave Types
router.get('/types', getLeaveTypes);
router.post('/types', requireCompanyOwnerOrHR, createLeaveType);
router.put('/types/:id', requireCompanyOwnerOrHR, updateLeaveType);

// Leave Balances
router.get('/my-balances', getMyLeaveBalances);
router.get('/balances/:employeeId', requireTenantAdmin, getEmployeeLeaveBalances);
router.post('/balances/adjust', requireCompanyOwnerOrHR, adjustLeaveBalance);

// Leave Requests
router.post('/', applyLeave);
router.get('/my', getMyLeaveRequests);
router.get('/', requireTenantAdmin, getTeamLeaveRequests);
router.post('/:id/review', requireTenantAdmin, reviewLeaveRequest);
router.post('/:id/cancel', cancelLeaveRequest);

export default router;
