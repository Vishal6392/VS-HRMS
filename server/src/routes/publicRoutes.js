import express from 'express';
import { getPublicBranding } from '../controllers/tenantController.js';

const router = express.Router();

router.get('/branding', getPublicBranding);

export default router;
