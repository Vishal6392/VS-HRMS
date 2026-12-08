import express from 'express';
import {
  getRosters,
  getMonthlyGrid,
  createOrUpdateRoster,
  bulkCreateRoster,
  copyWeekRoster,
  createCompOff,
  deleteRoster,
  getMyRoster,
  getHolidays,
  createHoliday,
  updateHoliday,
  deleteHoliday,
  getWeeklyOffRules,
  updateWeeklyOffRule,
  updateEmployeeWeeklyOff,
} from '../controllers/rosterController.js';
import { protect } from '../middleware/auth.js';
import {
  requireCompanyOwnerOrHR,
  requireTenantAdmin,
  requireTenantContext,
} from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect, requireTenantContext);

// Employee read-only upcoming roster & today schedule
router.get('/my-roster', getMyRoster);

// Admin Roster Queries & Grid
router.get('/', requireTenantAdmin, getRosters);
router.get('/monthly-grid', requireTenantAdmin, getMonthlyGrid);

// Admin Roster Modifications (Area Manager scoped)
router.post('/', requireTenantAdmin, createOrUpdateRoster);
router.post('/bulk', requireTenantAdmin, bulkCreateRoster);
router.post('/copy-week', requireTenantAdmin, copyWeekRoster);
router.post('/comp-off', requireTenantAdmin, createCompOff);
router.delete('/:id', requireTenantAdmin, deleteRoster);

// Holiday Master (Readable by employees inside tenant; editable by Owner/HR Admin)
router.get('/holidays', getHolidays);
router.post('/holidays', requireCompanyOwnerOrHR, createHoliday);
router.put('/holidays/:id', requireCompanyOwnerOrHR, updateHoliday);
router.delete('/holidays/:id', requireCompanyOwnerOrHR, deleteHoliday);

// Weekly Off Configuration
router.get('/weekly-off-rules', requireTenantAdmin, getWeeklyOffRules);
router.post('/weekly-off-rules', requireCompanyOwnerOrHR, updateWeeklyOffRule);
router.patch('/employee/:employeeId/weekly-off', requireTenantAdmin, updateEmployeeWeeklyOff);

export default router;
