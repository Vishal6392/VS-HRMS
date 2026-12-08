import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

import User from '../models/User.js';
import Employee from '../models/Employee.js';
import Shift from '../models/Shift.js';
import Location from '../models/Location.js';
import Holiday from '../models/Holiday.js';
import WeeklyOffRule from '../models/WeeklyOffRule.js';
import AuditLog from '../models/AuditLog.js';
import { connectDB, closeDB } from '../config/db.js';
import { syncSuperAdminFromEnv } from './syncSuperAdmin.js';
import {
  dropLegacyNonTenantIndexes,
  ensureDefaultTenant,
  migrateLegacyRecordsToTenant,
} from './tenantBootstrap.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const seedDatabase = async (targetTenantId = null) => {
  try {
    console.log('🌱 Checking GridNest HRMS base configuration...');

    await dropLegacyNonTenantIndexes();
    let tenantId = targetTenantId;
    if (!tenantId) {
      const { tenant } = await ensureDefaultTenant();
      tenantId = tenant._id;
      await migrateLegacyRecordsToTenant(tenantId);
    }

    // 1. Ensure Standard Shift Masters exist for this tenant
    let generalShift = await Shift.findOne({ tenantId, shiftCode: 'GEN-01' });
    if (!generalShift) {
      generalShift = await Shift.create({
        tenantId,
        shiftName: 'General Day Shift',
        shiftCode: 'GEN-01',
        shiftType: 'GENERAL',
        startTime: '09:30',
        endTime: '18:30',
        gracePeriodMinutes: 15,
        minWorkingHours: 8,
        breakPolicy: { allowedBreaks: 1, maxBreakMinutes: 60 },
        description: 'Standard 9-hour corporate working schedule with 1-hour lunch break.',
      });
      console.log('✅ Created General Day Shift master.');
    }

    let nightShift = await Shift.findOne({ tenantId, shiftCode: 'NGT-01' });
    if (!nightShift) {
      nightShift = await Shift.create({
        tenantId,
        shiftName: 'Night Operations Shift',
        shiftCode: 'NGT-01',
        shiftType: 'NIGHT',
        startTime: '22:00',
        endTime: '06:00',
        gracePeriodMinutes: 15,
        minWorkingHours: 7.5,
        breakPolicy: { allowedBreaks: 1, maxBreakMinutes: 45 },
        description: 'Overnight shift crossing midnight (10:00 PM to 06:00 AM next day).',
      });
      console.log('✅ Created Night Operations Shift master.');
    }

    let splitShift = await Shift.findOne({ tenantId, shiftCode: 'SPL-01' });
    if (!splitShift) {
      splitShift = await Shift.create({
        tenantId,
        shiftName: 'Hospitality Split Shift',
        shiftCode: 'SPL-01',
        shiftType: 'SPLIT',
        startTime: '06:00',
        endTime: '22:00',
        gracePeriodMinutes: 15,
        minWorkingHours: 8,
        breakPolicy: { allowedBreaks: 2, maxBreakMinutes: 30 },
        splitSegments: [
          { segmentName: 'Morning Service', startTime: '06:00', endTime: '10:00' },
          { segmentName: 'Evening Service', startTime: '18:00', endTime: '22:00' },
        ],
        description: 'Split schedule with two distinct duty segments in a single calendar day.',
      });
      console.log('✅ Created Hospitality Split Shift master.');
    }

    // 2. Ensure default Location Master exists for this tenant
    let headOffice = await Location.findOne({ tenantId, locationName: 'Lucknow Head Office' });
    if (!headOffice) {
      headOffice = await Location.create({
        tenantId,
        locationName: 'Lucknow Head Office',
        locationCode: 'LKO-HQ',
        locationType: 'OFFICE',
        address: 'Hazratganj, Lucknow, Uttar Pradesh 226001',
        latitude: 26.8467,
        longitude: 80.9462,
        allowedRadiusMeters: 100,
        minimumGpsAccuracyMeters: 50,
        status: 'ACTIVE',
        description: 'Corporate Headquarters Office Geo-fence',
      });
      console.log('✅ Created Lucknow Head Office location master.');
    }

    // 3. Ensure Default Weekly Off Pattern exists (IT Support default: Sat + Sun)
    let itRule = await WeeklyOffRule.findOne({ tenantId, department: 'IT Support' });
    if (!itRule) {
      await WeeklyOffRule.create({
        tenantId,
        department: 'IT Support',
        days: [0, 6], // Sunday & Saturday
        description: 'Default IT Support 24x7 weekend off pattern (overridden by roster)',
      });
      console.log('✅ Created default Weekly Off Rule for IT Support (Sat+Sun).');
    }

    let defaultRule = await WeeklyOffRule.findOne({ tenantId, department: 'DEFAULT' });
    if (!defaultRule) {
      await WeeklyOffRule.create({
        tenantId,
        department: 'DEFAULT',
        days: [0, 6], // Sunday & Saturday
        description: 'General corporate default weekly off pattern',
      });
    }

    // 4. Ensure Sample Standard Holidays exist for current year
    const currentYear = new Date().getFullYear();
    const standardHolidays = [
      { holidayName: 'Republic Day', date: `${currentYear}-01-26`, type: 'NATIONAL', description: 'National Holiday' },
      { holidayName: 'Independence Day', date: `${currentYear}-08-15`, type: 'NATIONAL', description: 'National Holiday' },
      { holidayName: 'Gandhi Jayanti', date: `${currentYear}-10-02`, type: 'NATIONAL', description: 'National Holiday' },
    ];

    for (const h of standardHolidays) {
      const existingH = await Holiday.findOne({ tenantId, date: h.date });
      if (!existingH) {
        await Holiday.create({ tenantId, ...h });
      }
    }

    // 5. Synchronize Platform SuperAdmin from Environment Variables
    await syncSuperAdminFromEnv();

    console.log('✨ GridNest HRMS base configuration verified. No dummy employees created.');
    return { tenantId };
  } catch (error) {
    console.error('❌ Error during system base verification:', error);
    throw error;
  }
};

// If run directly via node
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  (async () => {
    await connectDB();
    await seedDatabase();
    await closeDB();
    process.exit(0);
  })();
}
