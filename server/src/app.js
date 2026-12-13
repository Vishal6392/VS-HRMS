import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import morgan from 'morgan';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import { notFound, errorHandler } from './middleware/errorHandler.js';
import { isProduction } from './config/securityConfig.js';

import authRoutes from './routes/authRoutes.js';
import shiftRoutes from './routes/shiftRoutes.js';
import employeeRoutes from './routes/employeeRoutes.js';
import attendanceRoutes from './routes/attendanceRoutes.js';
import reportRoutes from './routes/reportRoutes.js';
import auditRoutes from './routes/auditRoutes.js';
import adminUserRoutes from './routes/adminUserRoutes.js';
import locationRoutes from './routes/locationRoutes.js';
import rosterRoutes from './routes/rosterRoutes.js';
import publicRoutes from './routes/publicRoutes.js';
import tenantRoutes from './routes/tenantRoutes.js';
import superAdminRoutes from './routes/superAdminRoutes.js';
import leaveRoutes from './routes/leaveRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import biometricRoutes from './routes/biometricRoutes.js';
import iclockRoutes from './routes/iclockRoutes.js';
import payrollRoutes from './routes/payrollRoutes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const buildAllowedOrigins = () => {
  const configured = [
    process.env.CLIENT_URL,
    process.env.RENDER_EXTERNAL_URL,
    ...(process.env.CORS_ORIGINS ? process.env.CORS_ORIGINS.split(',') : []),
  ]
    .map((o) => (o || '').trim())
    .filter(Boolean);

  if (!isProduction()) {
    configured.push(
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:5000',
      'http://127.0.0.1:5000'
    );
  }

  return new Set(configured);
};

export const createApp = () => {
  const app = express();
  const allowedOrigins = buildAllowedOrigins();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin) return callback(null, true);
        if (allowedOrigins.has(origin)) return callback(null, true);
        return callback(new Error(`CORS policy blocked origin: ${origin}`), false);
      },
      credentials: true,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '15mb' }));
  app.use(express.urlencoded({ extended: true, limit: '15mb' }));

  if (process.env.NODE_ENV !== 'test') {
    app.use(morgan('dev'));
  }

  const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: process.env.NODE_ENV === 'test' ? 2000 : 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many API requests. Please slow down.' },
  });
  app.use('/api', apiLimiter);

  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'healthy',
      timestamp: new Date().toISOString(),
      service: 'GridNest HRMS Attendance Engine',
    });
  });

  // API Routes
  app.use('/api/public', publicRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/tenant', tenantRoutes);
  app.use('/api/superadmin', superAdminRoutes);
  app.use('/api/shifts', shiftRoutes);
  app.use('/api/employees', employeeRoutes);
  app.use('/api/attendance', attendanceRoutes);
  app.use('/api/reports', reportRoutes);
  app.use('/api/audit-logs', auditRoutes);
  app.use('/api/admin-users', adminUserRoutes);
  app.use('/api/locations', locationRoutes);
  app.use('/api/rosters', rosterRoutes);
  app.use('/api/leaves', leaveRoutes);
  app.use('/api/notifications', notificationRoutes);
  app.use('/api/biometric', biometricRoutes);
  app.use('/iclock', iclockRoutes);
  app.use('/api/payroll', payrollRoutes);

  // Android TWA Digital Asset Links verification (supports env override or static file)
  app.get('/.well-known/assetlinks.json', (req, res, next) => {
    const pkg = (process.env.ANDROID_APP_PACKAGE || '').trim();
    const shaRaw = (process.env.ANDROID_APP_SHA256 || '').trim();
    if (pkg && shaRaw) {
      const fingerprints = shaRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      return res.json([
        {
          relation: ['delegate_permission/common.handle_all_urls'],
          target: {
            namespace: 'android_app',
            package_name: pkg,
            sha256_cert_fingerprints: fingerprints,
          },
        },
      ]);
    }
    return next();
  });

  // Direct Android APK download (redirects to ANDROID_APK_URL if configured, else serves bundled APK)
  const clientDistPath = path.resolve(__dirname, '../../client/dist');
  const clientPublicPath = path.resolve(__dirname, '../../client/public');

  app.get('/downloads/GridNest-HRMS.apk', (req, res) => {
    const externalUrl = (process.env.ANDROID_APK_URL || '').trim();
    if (externalUrl) {
      return res.redirect(302, externalUrl);
    }
    const distApk = path.join(clientDistPath, 'downloads', 'GridNest-HRMS.apk');
    const pubApk = path.join(clientPublicPath, 'downloads', 'GridNest-HRMS.apk');
    const apkPath = fs.existsSync(distApk) ? distApk : pubApk;
    if (!fs.existsSync(apkPath)) {
      return res.status(404).json({ success: false, message: 'Android APK package not found.' });
    }
    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    return res.download(apkPath, 'GridNest-HRMS.apk');
  });

  // Serve Vite client build from client/dist
  const assetsDistPath = path.resolve(clientDistPath, 'assets');

  app.use('/assets', express.static(assetsDistPath));
  app.use('*/assets', express.static(assetsDistPath));
  app.use(express.static(clientDistPath, { dotfiles: 'allow' }));

  app.get('*', (req, res, next) => {
    if (req.originalUrl.startsWith('/api')) {
      return next();
    }
    if (/\.(js|css|png|jpg|jpeg|gif|svg|ico|json|apk|woff2?|map)$/i.test(req.path)) {
      return res.status(404).end();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'), (err) => {
      if (err) {
        res.json({
          message: 'GridNest HRMS API Server is operational. Run Vite dev server for frontend UI.',
        });
      }
    });
  });

  app.use(notFound);
  app.use(errorHandler);

  return app;
};

export default createApp;
