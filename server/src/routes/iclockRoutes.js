import express from 'express';
import { handleAdmsHandshake, handleAdmsPush } from '../controllers/biometricController.js';

const router = express.Router();

// ZKTeco / eSSL ADMS endpoints send plain-text tab-separated payloads
router.get('/cdata', handleAdmsHandshake);
router.post(
  '/cdata',
  express.text({ type: ['text/plain', 'application/octet-stream', '*/*'], limit: '2mb' }),
  handleAdmsPush
);

export default router;
