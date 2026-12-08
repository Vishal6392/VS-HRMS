import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  login,
  refreshAccessToken,
  logout,
  getMe,
  updatePreferences,
  exitImpersonation,
  changePassword,
  requestForgotPasswordOtp,
  verifyForgotPassword,
  resetForgotPassword,
} from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

const isTestEnv = process.env.NODE_ENV === 'test';

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 50 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many login requests. Please wait a few minutes and try again.' },
});

const otpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTestEnv ? 50 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many password reset requests. Please try again later.' },
});

router.post('/login', loginLimiter, login);
router.post('/refresh', refreshAccessToken);
router.post('/logout', logout);
router.post('/forgot-password/request', otpLimiter, requestForgotPasswordOtp);
router.post('/forgot-password/verify', otpLimiter, verifyForgotPassword);
router.post('/forgot-password/reset', otpLimiter, resetForgotPassword);
router.get('/me', protect, getMe);
router.patch('/preferences', protect, updatePreferences);
router.post('/impersonation/exit', protect, exitImpersonation);
router.post('/change-password', protect, changePassword);

export default router;
