import express from 'express';
import { protect } from '../middleware/auth.js';
import {
  requireTenantContext,
  requireCompanyOwnerOrHR,
  requireFeature,
} from '../middleware/tenantScope.js';
import {
  getSalaryProfiles,
  upsertSalaryProfile,
  bulkImportSalaryProfiles,
  exportSalaryProfilesCsv,
  getAdvances,
  createAdvance,
  updateAdvanceStatus,
  getPayrollRuns,
  generatePayroll,
  finalizeRun,
  markRunPaid,
  getRunPayslips,
  exportRunPayoutCsv,
  emailPayslip,
  requestMyPayslip,
  getMyPayslipRequests,
  getMyUnlockedPayslips,
  getPayslipRequestsAdmin,
  reviewPayslipRequest,
  getPrintablePayslip,
  runSelfieCleanup,
} from '../controllers/payrollController.js';

const router = express.Router();

router.use(protect, requireTenantContext);

// R2 40-day selfie cleanup trigger (Owner/HR)
router.post('/cleanup-selfies', requireCompanyOwnerOrHR, runSelfieCleanup);

// Payroll feature-flagged routes
router.use(requireFeature('payroll', 'Payroll & Payslips'));

// Employee Self-Service Payslip Request & Download
router.post('/my-requests', requestMyPayslip);
router.get('/my-requests', getMyPayslipRequests);
router.get('/my-payslips', getMyUnlockedPayslips);
router.get('/payslips/:id/print', getPrintablePayslip);

// Admin / HR Payroll Management
router.get('/profiles', requireCompanyOwnerOrHR, getSalaryProfiles);
router.get('/profiles/export', requireCompanyOwnerOrHR, exportSalaryProfilesCsv);
router.post('/profiles/bulk-import', requireCompanyOwnerOrHR, bulkImportSalaryProfiles);
router.put('/profiles/:employeeId', requireCompanyOwnerOrHR, upsertSalaryProfile);

router.get('/advances', requireCompanyOwnerOrHR, getAdvances);
router.post('/advances', requireCompanyOwnerOrHR, createAdvance);
router.patch('/advances/:id', requireCompanyOwnerOrHR, updateAdvanceStatus);

router.get('/runs', requireCompanyOwnerOrHR, getPayrollRuns);
router.post('/runs/generate', requireCompanyOwnerOrHR, generatePayroll);
router.patch('/runs/:id/finalize', requireCompanyOwnerOrHR, finalizeRun);
router.patch('/runs/:id/mark-paid', requireCompanyOwnerOrHR, markRunPaid);
router.get('/runs/:id/payslips', requireCompanyOwnerOrHR, getRunPayslips);
router.get('/runs/:id/payout-export', requireCompanyOwnerOrHR, exportRunPayoutCsv);

router.post('/payslips/:id/send-email', requireCompanyOwnerOrHR, emailPayslip);

router.get('/requests', requireCompanyOwnerOrHR, getPayslipRequestsAdmin);
router.patch('/requests/:id/review', requireCompanyOwnerOrHR, reviewPayslipRequest);

export default router;
