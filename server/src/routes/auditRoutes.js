import express from 'express';
import { getAuditLogs } from '../controllers/auditController.js';
import { protect } from '../middleware/auth.js';
import { requireCompanyOwnerOrHR } from '../middleware/tenantScope.js';

const router = express.Router();

router.use(protect, requireCompanyOwnerOrHR);

router.get('/', getAuditLogs);

export default router;
