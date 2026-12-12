import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Enforce Indian Standard Time (IST) for operational shift calculations
process.env.TZ = process.env.TIMEZONE || 'Asia/Kolkata';

// Load .env before validating security configuration
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import { connectDB } from './config/db.js';
import { validateSecurityEnv } from './config/securityConfig.js';
import { seedDatabase } from './utils/seed.js';
import { startPhotoCleanupJob } from './services/photoCleanupService.js';
import { startDailyDigestScheduler } from './services/dailyDigestScheduler.js';
import { syncSuperAdminFromEnv } from './utils/syncSuperAdmin.js';
import {
  dropLegacyNonTenantIndexes,
  ensureDefaultTenant,
  migrateLegacyRecordsToTenant,
} from './utils/tenantBootstrap.js';
import User from './models/User.js';
import { createApp } from './app.js';

try {
  validateSecurityEnv();
} catch (err) {
  console.error(`❌ ${err.message}`);
  process.exit(1);
}

const PORT = process.env.PORT || 5000;

await connectDB();
await dropLegacyNonTenantIndexes();
await syncSuperAdminFromEnv();
startPhotoCleanupJob();
startDailyDigestScheduler();

// Migrate any pre-Phase-1 records or auto-seed default tenant workspace
try {
  const { tenant } = await ensureDefaultTenant();
  await migrateLegacyRecordsToTenant(tenant._id);
  const nonPlatformCount = await User.countDocuments({ accessRole: { $ne: 'PLATFORM_SUPERADMIN' } });
  if (nonPlatformCount === 0) {
    await seedDatabase(tenant._id);
  }
} catch (seedErr) {
  console.error('Warning during multi-tenant bootstrap/seed check:', seedErr.message);
}

const app = createApp();

app.listen(PORT, () => {
  console.log(`🚀 GridNest HRMS Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
});

export default app;
