import User from '../models/User.js';
import Employee from '../models/Employee.js';
import { isProduction, isPasswordAcceptable } from '../config/securityConfig.js';

/**
 * Synchronizes SuperAdmin credentials from Environment Variables (SUPERADMIN_EMAIL / SUPERADMIN_PASSWORD).
 * Never ships default/hardcoded passwords in production or runtime code.
 */
export const syncSuperAdminFromEnv = async () => {
  const adminEmail = (process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
  const adminPassword = (process.env.SUPERADMIN_PASSWORD || '').trim();
  const adminName = (process.env.SUPERADMIN_NAME || 'Super Admin').trim();

  if (!adminEmail || !adminPassword) {
    if (isProduction()) {
      throw new Error(
        'FATAL CONFIG ERROR: SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD must be configured in production.'
      );
    }
    console.warn(
      '⚠️ SUPERADMIN_EMAIL or SUPERADMIN_PASSWORD not set — skipping env SuperAdmin sync (no default password created).'
    );
    return null;
  }

  const pwCheck = isPasswordAcceptable(adminPassword);
  if (!pwCheck.valid) {
    if (isProduction()) {
      throw new Error(`FATAL CONFIG ERROR: Weak SUPERADMIN_PASSWORD rejected (${pwCheck.message})`);
    }
    console.warn(`⚠️ Weak SUPERADMIN_PASSWORD in non-production: ${pwCheck.message}`);
  }

  console.log(`🔐 Verifying SuperAdmin credentials from environment for: ${adminEmail}`);

  let adminUser = await User.findOne({
    $or: [
      { accessRole: 'PLATFORM_SUPERADMIN' },
      { isSuperAdmin: true },
      { email: adminEmail, tenantId: null },
    ],
  });

  if (!adminUser) {
    adminUser = new User({
      tenantId: null,
      email: adminEmail,
      password: adminPassword,
      role: 'admin',
      accessRole: 'PLATFORM_SUPERADMIN',
      name: adminName,
      isSuperAdmin: true,
      adminType: 'superadmin',
      employee: null,
      isActive: true,
      mustChangePassword: false,
    });
    await adminUser.save();
    console.log(`✅ Platform SuperAdmin account created from environment variables (${adminEmail}).`);
  } else {
    adminUser.tenantId = null;
    adminUser.email = adminEmail;
    adminUser.role = 'admin';
    adminUser.accessRole = 'PLATFORM_SUPERADMIN';
    adminUser.name = adminName;
    adminUser.isSuperAdmin = true;
    adminUser.adminType = 'superadmin';
    adminUser.employee = null;
    adminUser.isActive = true;
    adminUser.mustChangePassword = false;

    const isSamePassword = await adminUser.comparePassword(adminPassword);
    if (!isSamePassword) {
      adminUser.password = adminPassword;
      console.log('🔄 Platform SuperAdmin password updated to match environment variable.');
    }

    await adminUser.save();
    console.log(`✅ Platform SuperAdmin account synced with environment variables (${adminEmail}).`);
  }

  return adminUser;
};
