import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_phase7_jwt_secret_minimum_32_characters_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_phase7_refresh_secret_minimum_32_chars_beta';
process.env.SUPERADMIN_EMAIL = 'platform.super@gridnest.test';
process.env.SUPERADMIN_PASSWORD = 'GridNest#Platform99';
process.env.SUPERADMIN_NAME = 'Platform SuperAdmin';

import { createApp } from '../src/app.js';
import { syncSuperAdminFromEnv } from '../src/utils/syncSuperAdmin.js';
import { getLocalDateYMD } from '../src/services/attendanceEngine.js';
import {
  runScheduledDailyJobs,
  sendSubscriptionWarningEmailIfNeeded,
} from '../src/services/dailyDigestScheduler.js';
import Tenant from '../src/models/Tenant.js';
import EmailLog from '../src/models/EmailLog.js';
import AttendanceEvent from '../src/models/AttendanceEvent.js';
import AuditLog from '../src/models/AuditLog.js';

let mongod;
let server;
let baseUrl;

const apiCall = async (reqPath, { method = 'GET', body, token } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${reqPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, data: json };
};

const loginAndCompleteFirstChange = async (identifier, password, nextPassword, companyCode) => {
  const loginRes = await apiCall('/auth/login', {
    method: 'POST',
    body: {
      identifier,
      password,
      sessionAction: 'TAKEOVER',
      ...(companyCode ? { companyCode } : {}),
    },
  });
  assert.equal(loginRes.status, 200, `Login failed for ${identifier}: ${JSON.stringify(loginRes.data)}`);
  let token = loginRes.data.token;
  if (loginRes.data.user?.mustChangePassword) {
    const chg = await apiCall('/auth/change-password', {
      method: 'POST',
      token,
      body: { currentPassword: password, newPassword: nextPassword },
    });
    assert.equal(chg.status, 200);
    token = chg.data.token;
  }
  return { token, user: loginRes.data.user, subscriptionWarning: loginRes.data.subscriptionWarning };
};

before(async () => {
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongod.getUri());
  await syncSuperAdminFromEnv();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      baseUrl = `http://127.0.0.1:${port}/api`;
      resolve();
    });
  });
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  await mongoose.connection?.db?.admin().command({ shutdown: 1, force: true, timeoutSecs: 1 }).catch(() => {});
  await mongoose.disconnect().catch(() => {});
  if (mongod) {
    await mongod.stop({ doCleanup: true, force: true }).catch(() => {});
  }
});

test('Phase 7 Improvements: 10PM Digest, 7-Day Expiry Warning, CSV Import/Export, and Missed-Punch Regularization with HR Time Edit', async () => {
  const saLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token;

  // 1. Provision PRO tenant expiring in 4 days
  const fourDaysLater = new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString();
  const provRes = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Omega Retail Pvt Ltd',
      companyCode: 'OMEGA1',
      planCode: 'PRO',
      subscription: { startDate: new Date().toISOString(), endDate: fourDaysLater },
      ownerName: 'Meera Owner',
      ownerEmail: 'meera@omega1.test',
      ownerPassword: 'TempOwner#1234',
    },
  });
  assert.equal(provRes.status, 201);
  const tenantId = provRes.data.data._id;

  // 2. Owner login returns 7-day subscriptionWarning & sends warning email once per day
  const ownerAuth = await loginAndCompleteFirstChange(
    'meera@omega1.test',
    'TempOwner#1234',
    'MeeraStrong#2026!',
    'OMEGA1'
  );
  let ownerToken = ownerAuth.token;

  const ownerReLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: {
      identifier: 'meera@omega1.test',
      password: 'MeeraStrong#2026!',
      companyCode: 'OMEGA1',
      sessionAction: 'TAKEOVER',
    },
  });
  assert.equal(ownerReLogin.status, 200);
  assert.equal(ownerReLogin.data.subscriptionWarning?.expiringSoon, true);
  assert.ok(ownerReLogin.data.subscriptionWarning.daysRemaining <= 7);
  ownerToken = ownerReLogin.data.token;

  const tenantDoc = await Tenant.findById(tenantId);
  const warn1 = await sendSubscriptionWarningEmailIfNeeded(tenantDoc);
  assert.equal(warn1.sent, true);
  const warn2 = await sendSubscriptionWarningEmailIfNeeded(tenantDoc);
  assert.equal(warn2.sent, false);
  assert.equal(warn2.reason, 'ALREADY_SENT_TODAY');

  // 3. Create Employee, Bulk Import Salary Profiles, Export Employees/Salaries/Payout CSV
  const shiftsRes = await apiCall('/shifts', { token: ownerToken });
  const shiftId = shiftsRes.data.data[0]._id;

  const empRes = await apiCall('/employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: 'OMG001',
      fullName: 'Suresh Kumar',
      mobile: '9876500001',
      email: 'suresh@omega1.test',
      department: 'Logistics',
      designation: 'Driver',
      joiningDate: '2026-01-01',
      assignedShift: shiftId,
      password: 'TempEmp#001',
    },
  });
  assert.equal(empRes.status, 201);

  const empExport = await apiCall('/employees/export', { token: ownerToken });
  assert.equal(empExport.status, 200);
  assert.ok(empExport.data.raw.includes('OMG001'));

  const salImport = await apiCall('/payroll/profiles/bulk-import', {
    method: 'POST',
    token: ownerToken,
    body: {
      rows: [
        {
          employeeId: 'OMG001',
          payType: 'MONTHLY',
          basePay: 24000,
          hra: 4000,
          bankAccountNumber: '9988776655',
          ifscCode: 'HDFC0001234',
          upiId: 'suresh@hdfc',
        },
      ],
    },
  });
  assert.equal(salImport.status, 200);
  assert.equal(salImport.data.data.importedCount, 1);

  const salExport = await apiCall('/payroll/profiles/export', { token: ownerToken });
  assert.equal(salExport.status, 200);
  assert.ok(salExport.data.raw.includes('9988776655'));

  const todayStr = getLocalDateYMD(new Date());
  const [yr, mo] = todayStr.split('-').map(Number);
  const genRun = await apiCall('/payroll/runs/generate', {
    method: 'POST',
    token: ownerToken,
    body: { year: yr, month: mo },
  });
  assert.equal(genRun.status, 200);
  const runId = genRun.data.data.run._id;

  const payoutExport = await apiCall(`/payroll/runs/${runId}/payout-export`, { token: ownerToken });
  assert.equal(payoutExport.status, 200);
  assert.ok(payoutExport.data.raw.includes('HDFC0001234'));

  // 4. Missed-Punch Regularization: Employee requests 06:00, HR edits to 06:30 & approves as MANUAL punch
  const empAuth = await loginAndCompleteFirstChange(
    'suresh@omega1.test',
    'TempEmp#001',
    'SureshStrong#2026!',
    'OMEGA1'
  );

  const regReq = await apiCall('/attendance/regularizations', {
    method: 'POST',
    token: empAuth.token,
    body: {
      attendanceDate: todayStr,
      eventType: 'CHECK_IN',
      requestedTime: '06:00',
      reason: 'Forgot to punch in at gate',
    },
  });
  assert.equal(regReq.status, 201, JSON.stringify(regReq.data));
  const regId = regReq.data.data._id;

  const regApprove = await apiCall(`/attendance/regularizations/${regId}/review`, {
    method: 'PATCH',
    token: ownerToken,
    body: {
      action: 'APPROVED',
      approvedTime: '06:30',
      reviewRemarks: 'Verified gate CCTV at 6:30 AM',
    },
  });
  assert.equal(regApprove.status, 200, JSON.stringify(regApprove.data));
  assert.equal(regApprove.data.data.event.punchSource, 'MANUAL');

  const manualEvent = await AttendanceEvent.findById(regApprove.data.data.event._id).lean();
  assert.equal(manualEvent.punchSource, 'MANUAL');
  assert.equal(
    new Date(manualEvent.timestamp).toISOString(),
    new Date(`${todayStr}T06:30:00+05:30`).toISOString()
  );

  const regAudit = await AuditLog.findOne({
    tenantId,
    action: 'ATTENDANCE_REGULARIZATION_APPROVED',
  }).lean();
  assert.ok(regAudit);
  assert.equal(regAudit.afterValue?.punchSource, 'MANUAL');

  // 5. 10:00 PM IST Daily Digest Scheduler runs automatically
  const tenPmIst = new Date(`${todayStr}T22:05:00+05:30`);
  await runScheduledDailyJobs(tenPmIst);

  const digestEmail = await EmailLog.findOne({
    tenantId,
    templateKey: 'DAILY_OWNER_SUMMARY',
  }).lean();
  assert.ok(digestEmail, 'Expected 10PM scheduled daily owner summary email');
});

test('White-label Plan Sync & Per-Tenant Quota/Module Overrides', async () => {
  const saLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token;

  // 1. Provision PRO tenant (allowWhiteLabel=true by default) & hide Powered by GridNest
  const proRes = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Nova Pro Corp',
      companyCode: 'NOVAPRO',
      planCode: 'PRO',
      ownerName: 'Riya Owner',
      ownerEmail: 'riya@novapro.test',
      ownerPassword: 'TempOwner#1234',
    },
  });
  assert.equal(proRes.status, 201);
  const proTenantId = proRes.data.data._id;

  const riyaAuth = await loginAndCompleteFirstChange(
    'riya@novapro.test',
    'TempOwner#1234',
    'RiyaStrong#2026!',
    'NOVAPRO'
  );

  const hideOk = await apiCall('/tenant/settings', {
    method: 'PUT',
    token: riyaAuth.token,
    body: { showPoweredByGridNest: false },
  });
  assert.equal(hideOk.status, 200);
  assert.equal(hideOk.data.branding.showPoweredByGridNest, false);

  // 2. SuperAdmin unticks allowWhiteLabel on PRO plan -> auto-syncs & forces badge visible
  const proPlanUpd = await apiCall('/superadmin/plans/PRO', {
    method: 'PUT',
    token: saToken,
    body: { features: { allowWhiteLabel: false } },
  });
  assert.equal(proPlanUpd.status, 200);

  const riyaSettingsAfterSync = await apiCall('/tenant/settings', { token: riyaAuth.token });
  assert.equal(riyaSettingsAfterSync.status, 200);
  assert.equal(riyaSettingsAfterSync.data.features.allowWhiteLabel, false);
  assert.equal(riyaSettingsAfterSync.data.branding.showPoweredByGridNest, true);

  const hideBlocked = await apiCall('/tenant/settings', {
    method: 'PUT',
    token: riyaAuth.token,
    body: { showPoweredByGridNest: false },
  });
  assert.equal(hideBlocked.status, 403);
  assert.equal(hideBlocked.data.code, 'PLAN_UPGRADE_REQUIRED');

  // 3. Provision STARTER tenant, grant +1 employee quota & Pro add-on modules via overrides
  const stRes = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Kiran Foods',
      companyCode: 'KIRAN1',
      planCode: 'STARTER',
      ownerName: 'Kiran Owner',
      ownerEmail: 'kiran@kiran1.test',
      ownerPassword: 'TempOwner#1234',
    },
  });
  assert.equal(stRes.status, 201);
  const stTenantId = stRes.data.data._id;

  const overrideRes = await apiCall(`/superadmin/tenants/${stTenantId}/features`, {
    method: 'PATCH',
    token: saToken,
    body: {
      limits: { maxEmployees: 26 },
      biometricSync: true,
      allowWhiteLabel: true,
    },
  });
  assert.equal(overrideRes.status, 200);
  assert.equal(overrideRes.data.data.limits.maxEmployees, 26);
  assert.equal(overrideRes.data.data.features.biometricSync, true);
  assert.equal(overrideRes.data.data.features.allowWhiteLabel, true);

  // Syncing STARTER plan updates non-overridden modules while keeping custom quota/add-ons
  const starterPlanUpd = await apiCall('/superadmin/plans/STARTER', {
    method: 'PUT',
    token: saToken,
    body: { features: { locationQrPunch: true } },
  });
  assert.equal(starterPlanUpd.status, 200);

  const kiranAuth = await loginAndCompleteFirstChange(
    'kiran@kiran1.test',
    'TempOwner#1234',
    'KiranStrong#2026!',
    'KIRAN1'
  );
  const kiranSettings = await apiCall('/tenant/settings', { token: kiranAuth.token });
  assert.equal(kiranSettings.data.tenant.limits.maxEmployees, 26);
  assert.equal(kiranSettings.data.features.biometricSync, true);
  assert.equal(kiranSettings.data.features.locationQrPunch, true);

  // Resetting overrides restores STARTER plan defaults cleanly
  const resetRes = await apiCall(`/superadmin/tenants/${stTenantId}/features`, {
    method: 'PATCH',
    token: saToken,
    body: { resetToPlanDefaults: true },
  });
  assert.equal(resetRes.status, 200);
  assert.equal(resetRes.data.data.limits.maxEmployees, 25);
  assert.equal(resetRes.data.data.features.biometricSync, false);
  assert.equal(resetRes.data.data.features.allowWhiteLabel, false);
});

test('Mobile Face Lock: First-Time Lock, Proxy Blocking & Admin Face Reset/Enroll Control', async () => {
  const saLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token;

  const tenantRes = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'FaceGuard Logistics',
      companyCode: 'FACE1',
      planCode: 'PRO',
      ownerName: 'Anita Owner',
      ownerEmail: 'anita@face1.test',
      ownerPassword: 'TempOwner#1234',
      features: {
        faceRecognition: true,
        geofenceVerification: false,
        selfieVerification: true,
      },
    },
  });
  assert.equal(tenantRes.status, 201);
  assert.equal(tenantRes.data.data.features.faceRecognition, true);

  const ownerAuth = await loginAndCompleteFirstChange(
    'anita@face1.test',
    'TempOwner#1234',
    'AnitaStrong#2026!',
    'FACE1'
  );
  const ownerToken = ownerAuth.token;

  const shiftsRes = await apiCall('/shifts', { token: ownerToken });
  const shiftId = shiftsRes.data.data[0]._id;

  const empCreate = await apiCall('/employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: 'FG001',
      fullName: 'Vikram Field',
      mobile: '9876543210',
      email: 'vikram@face1.test',
      department: 'Field Sales',
      designation: 'Executive',
      joiningDate: '2026-01-01',
      assignedShift: shiftId,
      password: 'TempEmp#001',
    },
  });
  assert.equal(empCreate.status, 201);
  const empMongoId = empCreate.data.data._id;

  const empAuth = await loginAndCompleteFirstChange(
    'vikram@face1.test',
    'TempEmp#001',
    'VikramStrong#2026!',
    'FACE1'
  );

  const personAVec = Array.from({ length: 128 }, (_, i) => Number((0.15 + (i % 5) * 0.02).toFixed(4)));
  const personASlightlyNoisy = personAVec.map((v, i) => Number((v + (i % 2 === 0 ? 0.01 : -0.01)).toFixed(4)));
  const personBVec = Array.from({ length: 128 }, (_, i) => Number((0.45 - (i % 4) * 0.04).toFixed(4)));
  const dummyPhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';

  // 1. Punch without face vector must fail
  const missingFacePunch = await apiCall('/attendance/punch', {
    method: 'POST',
    token: empAuth.token,
    body: {
      eventType: 'CHECK_IN',
      latitude: 28.6139,
      longitude: 77.209,
      accuracy: 10,
      photoUrl: dummyPhoto,
    },
  });
  assert.equal(missingFacePunch.status, 400);
  assert.equal(missingFacePunch.data.code, 'FACE_VERIFICATION_REQUIRED');

  // 2. First punch with valid vector + liveness locks face automatically
  const firstEnrollPunch = await apiCall('/attendance/punch', {
    method: 'POST',
    token: empAuth.token,
    body: {
      eventType: 'CHECK_IN',
      latitude: 28.6139,
      longitude: 77.209,
      accuracy: 10,
      photoUrl: dummyPhoto,
      faceDescriptor: personAVec,
      livenessVerified: true,
    },
  });
  assert.equal(firstEnrollPunch.status, 200, JSON.stringify(firstEnrollPunch.data));

  const profAfter = await apiCall('/employees/me/face-profile', { token: empAuth.token });
  assert.equal(profAfter.data.data.faceEnrolled, true);
  assert.equal(profAfter.data.data.faceLockStatus, 'ENROLLED');

  // 3. Employee cannot overwrite locked face by themselves
  const selfOverwrite = await apiCall('/employees/me/face-enroll', {
    method: 'POST',
    token: empAuth.token,
    body: { descriptor: personBVec },
  });
  assert.equal(selfOverwrite.status, 403);
  assert.equal(selfOverwrite.data.code, 'FACE_ALREADY_LOCKED');

  // 4. Proxy punch with different person's vector must be blocked (403 FACE_MISMATCH)
  const proxyPunch = await apiCall('/attendance/punch', {
    method: 'POST',
    token: empAuth.token,
    body: {
      eventType: 'CHECK_OUT',
      latitude: 28.6139,
      longitude: 77.209,
      accuracy: 10,
      photoUrl: dummyPhoto,
      faceDescriptor: personBVec,
      livenessVerified: true,
    },
  });
  assert.equal(proxyPunch.status, 403);
  assert.equal(proxyPunch.data.code, 'FACE_MISMATCH');

  // 5. Same employee with slight lighting variation checks out cleanly
  const validCheckout = await apiCall('/attendance/punch', {
    method: 'POST',
    token: empAuth.token,
    body: {
      eventType: 'CHECK_OUT',
      latitude: 28.6139,
      longitude: 77.209,
      accuracy: 10,
      photoUrl: dummyPhoto,
      faceDescriptor: personASlightlyNoisy,
      livenessVerified: true,
    },
  });
  assert.equal(validCheckout.status, 200, JSON.stringify(validCheckout.data));

  // 6. Admin resets employee face lock, then enrolls new face vector cleanly
  const resetFaceRes = await apiCall(`/employees/${empMongoId}/face-reset`, {
    method: 'POST',
    token: ownerToken,
  });
  assert.equal(resetFaceRes.status, 200);
  assert.equal(resetFaceRes.data.data.faceEnrolled, false);
  assert.equal(resetFaceRes.data.data.faceLockStatus, 'RESET_REQUIRED');

  const adminEnrollRes = await apiCall(`/employees/${empMongoId}/face-enroll`, {
    method: 'POST',
    token: ownerToken,
    body: { descriptor: personBVec, samplePhoto: dummyPhoto },
  });
  assert.equal(adminEnrollRes.status, 200);
  assert.equal(adminEnrollRes.data.data.faceEnrolled, true);
  assert.equal(adminEnrollRes.data.data.faceLockStatus, 'ENROLLED');

  // 7. Admin/HR Manual Punch (Full Check-In + Check-Out Pair) + Area Manager Scoping
  const manDate = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0];

  const missingReason = await apiCall('/attendance/manual-punch', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: empMongoId,
      attendanceDate: manDate,
      mode: 'CHECK_IN_OUT',
      checkInTime: '09:15',
      checkOutTime: '18:15',
    },
  });
  assert.equal(missingReason.status, 400);

  const manualPair = await apiCall('/attendance/manual-punch', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: empMongoId,
      attendanceDate: manDate,
      mode: 'CHECK_IN_OUT',
      checkInTime: '09:15',
      checkOutTime: '18:15',
      reason: 'Employee phone crashed at field site',
    },
  });
  assert.equal(manualPair.status, 201, JSON.stringify(manualPair.data));
  assert.equal(manualPair.data.data.events.length, 2);
  assert.equal(manualPair.data.data.events[0].punchSource, 'MANUAL');
  assert.equal(manualPair.data.data.events[1].punchSource, 'MANUAL');
  assert.equal(manualPair.data.data.summary.workingHours, 9);

  const manualAudit = await AuditLog.findOne({
    action: 'ADMIN_MANUAL_PUNCH',
    'targetRecord.id': String(manualPair.data.data.events[0]._id),
  }).lean();
  assert.ok(manualAudit, 'Expected ADMIN_MANUAL_PUNCH audit log');

  // Area Manager scoping test: create two locations, assign Area Manager ONLY to locA, employee to locB
  const locARes = await apiCall('/locations', {
    method: 'POST',
    token: ownerToken,
    body: {
      locationName: 'North Hub',
      locationCode: 'NORTH',
      address: '12 North Ring Road, Delhi',
      latitude: 28.61,
      longitude: 77.21,
      allowedRadiusMeters: 200,
    },
  });
  const locBRes = await apiCall('/locations', {
    method: 'POST',
    token: ownerToken,
    body: {
      locationName: 'South Hub',
      locationCode: 'SOUTH',
      address: '45 South Extension, Delhi',
      latitude: 28.5,
      longitude: 77.15,
      allowedRadiusMeters: 200,
    },
  });
  assert.equal(locARes.status, 201);
  assert.equal(locBRes.status, 201);

  await apiCall(`/employees/${empMongoId}`, {
    method: 'PUT',
    token: ownerToken,
    body: { primaryLocationId: locBRes.data.data._id },
  });

  const mgrRes = await apiCall('/admin-users', {
    method: 'POST',
    token: ownerToken,
    body: {
      name: 'North Area Mgr',
      email: 'northmgr@face1.test',
      password: 'NorthMgrStrong#2026!',
      accessRole: 'AREA_MANAGER',
      managedLocationIds: [locARes.data.data._id],
    },
  });
  assert.equal(mgrRes.status, 201, JSON.stringify(mgrRes.data));

  const mgrAuth = await loginAndCompleteFirstChange(
    'northmgr@face1.test',
    'NorthMgrStrong#2026!',
    'NorthMgrNext#2026!',
    'FACE1'
  );

  // Out-of-scope employee manual punch must be blocked with 403
  const outScopePunch = await apiCall('/attendance/manual-punch', {
    method: 'POST',
    token: mgrAuth.token,
    body: {
      employeeId: empMongoId,
      attendanceDate: manDate,
      mode: 'SINGLE',
      eventType: 'CHECK_IN',
      punchTime: '09:00',
      reason: 'Cross-area test',
    },
  });
  assert.equal(outScopePunch.status, 403);

  // Reassign employee into Area Manager's managed location -> allowed!
  await apiCall(`/employees/${empMongoId}`, {
    method: 'PUT',
    token: ownerToken,
    body: { primaryLocationId: locARes.data.data._id },
  });
  const manDate2 = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];
  const inScopePunch = await apiCall('/attendance/manual-punch', {
    method: 'POST',
    token: mgrAuth.token,
    body: {
      employeeId: empMongoId,
      attendanceDate: manDate2,
      mode: 'SINGLE',
      eventType: 'CHECK_IN',
      punchTime: '09:05',
      reason: 'Verified arrival at North Hub',
    },
  });
  assert.equal(inScopePunch.status, 201, JSON.stringify(inScopePunch.data));
  assert.equal(inScopePunch.data.data.events[0].punchSource, 'MANUAL');
});
