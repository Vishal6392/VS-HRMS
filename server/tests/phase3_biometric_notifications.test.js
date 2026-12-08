import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_phase3_jwt_secret_minimum_32_characters_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_phase3_refresh_secret_minimum_32_chars_beta';
process.env.SUPERADMIN_EMAIL = 'platform.super@gridnest.test';
process.env.SUPERADMIN_PASSWORD = 'GridNest#Platform99';
process.env.SUPERADMIN_NAME = 'Platform SuperAdmin';

import { createApp } from '../src/app.js';
import { syncSuperAdminFromEnv } from '../src/utils/syncSuperAdmin.js';
import { getLocalDateYMD } from '../src/services/attendanceEngine.js';
import AttendanceSummary from '../src/models/AttendanceSummary.js';
import BiometricPunchLog from '../src/models/BiometricPunchLog.js';
import InAppNotification from '../src/models/InAppNotification.js';
import MessageLog from '../src/models/MessageLog.js';
import EmailLog from '../src/models/EmailLog.js';
import Employee from '../src/models/Employee.js';
import PayrollMonthLock from '../src/models/PayrollMonthLock.js';
import { dispatchNotificationEvent } from '../src/services/notificationRuleEngine.js';

let mongod;
let server;
let rootUrl;
let baseUrl;

const apiCall = async (path, { method = 'GET', body, token, headers: extraHeaders = {} } = {}) => {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined,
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

const rawCall = async (fullPath, { method = 'GET', body, headers = {} } = {}) => {
  const res = await fetch(`${rootUrl}${fullPath}`, {
    method,
    headers,
    body,
  });
  const text = await res.text();
  return { status: res.status, text };
};

const loginAndCompleteFirstChange = async (identifier, password, nextPassword, companyCode) => {
  const loginRes = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier, password, ...(companyCode ? { companyCode } : {}) },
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
  return { token, user: loginRes.data.user };
};

before(async () => {
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongod.getUri());
  await syncSuperAdminFromEnv();
  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, () => {
      const { port } = server.address();
      rootUrl = `http://127.0.0.1:${port}`;
      baseUrl = `${rootUrl}/api`;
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

test('Phase 3: Biometric Face/Thumb (Simulator, ADMS, Signed Webhook, Debounce, Month Lock) & Notification Engine', async () => {
  // 1. SuperAdmin login + Provision Tenant with biometricSync=true, whatsappAlerts=false
  const superLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(superLogin.status, 200);
  const superToken = superLogin.data.token;

  const provRes = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: superToken,
    body: {
      name: 'Apex Manufacturing Pvt Ltd',
      companyCode: 'APEXMFG',
      planCode: 'PRO',
      ownerName: 'Vikram Owner',
      ownerEmail: 'vikram@apexmfg.test',
      ownerPassword: 'TempOwner#1234',
      defaultLanguage: 'en',
    },
  });
  assert.equal(provRes.status, 201, JSON.stringify(provRes.data));
  const tenantId = provRes.data.data._id;

  const featRes = await apiCall(`/superadmin/tenants/${tenantId}/features`, {
    method: 'PATCH',
    token: superToken,
    body: { biometricSync: true, whatsappAlerts: false },
  });
  assert.equal(featRes.status, 200, JSON.stringify(featRes.data));

  const ownerAuth = await loginAndCompleteFirstChange(
    'vikram@apexmfg.test',
    'TempOwner#1234',
    'VikramStrong#2026!',
    'APEXMFG'
  );
  const ownerToken = ownerAuth.token;

  // 2. Create Shift + 2 Employees with biometricUserId
  const shiftRes = await apiCall('/shifts', {
    method: 'POST',
    token: ownerToken,
    body: {
      shiftName: 'General Shift',
      shiftCode: 'GEN-BIO',
      shiftType: 'GENERAL',
      startTime: '09:00',
      endTime: '18:00',
      gracePeriodMinutes: 10,
      minWorkingHours: 8,
    },
  });
  assert.equal(shiftRes.status, 201, JSON.stringify(shiftRes.data));
  const shiftId = shiftRes.data.data._id;

  const emp1Res = await apiCall('/employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: 'EMP101',
      fullName: 'Aarav Sharma',
      mobile: '9876543210',
      email: 'aarav@apexmfg.test',
      department: 'Production',
      designation: 'Operator',
      joiningDate: '2026-01-01',
      assignedShift: shiftId,
      biometricUserId: '101',
      password: 'TempEmp#101',
    },
  });
  assert.equal(emp1Res.status, 201, JSON.stringify(emp1Res.data));
  const emp1 = emp1Res.data.data;

  const emp2Res = await apiCall('/employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: 'EMP102',
      fullName: 'Priya Verma',
      mobile: '9876543211',
      email: 'priya@apexmfg.test',
      department: 'QA',
      designation: 'Inspector',
      joiningDate: '2026-01-01',
      assignedShift: shiftId,
      biometricUserId: '102',
      password: 'TempEmp#102',
    },
  });
  assert.equal(emp2Res.status, 201, JSON.stringify(emp2Res.data));
  const emp2 = emp2Res.data.data;

  // 3. Register Biometric Device
  const devRes = await apiCall('/biometric/devices', {
    method: 'POST',
    token: ownerToken,
    body: {
      deviceName: 'Factory Main Gate',
      serialNumber: 'ZK-APEX-001',
      deviceType: 'COMBO',
      protocol: 'ZKTECO_ADMS',
      debounceSeconds: 120,
    },
  });
  assert.equal(devRes.status, 201, JSON.stringify(devRes.data));
  const device = devRes.data.data;
  assert.ok(device.deviceKey);
  assert.ok(device.webhookSecret);

  // 4. Simulated Face Punch (Late check-in at 09:45 IST -> 45m late)
  const todayStr = getLocalDateYMD(new Date());
  const morningLateTs = new Date(`${todayStr}T09:45:00+05:30`);
  const simIn = await apiCall('/biometric/simulate', {
    method: 'POST',
    token: ownerToken,
    body: {
      deviceId: device._id,
      biometricUserId: '101',
      verifyMode: 'FACE',
      punchTimestamp: morningLateTs.toISOString(),
    },
  });
  assert.equal(simIn.status, 200, JSON.stringify(simIn.data));
  assert.equal(simIn.data.debounced, false);
  assert.equal(simIn.data.data.log.resolvedEventType, 'CHECK_IN');
  assert.equal(simIn.data.data.event.punchSource, 'BIOMETRIC');
  assert.ok(simIn.data.data.summary.lateMinutes > 0);

  // 5. Double-scan debounce (30 seconds later)
  const debounceTs = new Date(morningLateTs.getTime() + 30 * 1000);
  const simDebounce = await apiCall('/biometric/simulate', {
    method: 'POST',
    token: ownerToken,
    body: {
      deviceId: device._id,
      biometricUserId: '101',
      verifyMode: 'FACE',
      punchTimestamp: debounceTs.toISOString(),
    },
  });
  assert.equal(simDebounce.status, 200);
  assert.equal(simDebounce.data.debounced, true);
  assert.equal(simDebounce.data.data.log.resolvedEventType, 'DEBOUNCED');

  // 6. Fingerprint Punch 8 hours later -> smart CHECK_OUT
  const eveningTs = new Date(`${todayStr}T17:55:00+05:30`);
  const simOut = await apiCall('/biometric/simulate', {
    method: 'POST',
    token: ownerToken,
    body: {
      deviceId: device._id,
      biometricUserId: '101',
      verifyMode: 'FINGERPRINT',
      punchTimestamp: eveningTs.toISOString(),
    },
  });
  assert.equal(simOut.status, 200, JSON.stringify(simOut.data));
  assert.equal(simOut.data.data.log.resolvedEventType, 'CHECK_OUT');

  const emp1Summary = await AttendanceSummary.findOne({
    tenantId,
    employee: emp1._id,
    attendanceDate: todayStr,
  }).lean();
  assert.ok(emp1Summary.firstCheckIn);
  assert.ok(emp1Summary.lastCheckOut);
  assert.ok(emp1Summary.workingHours > 6);

  // 7. ZKTeco / eSSL ADMS Handshake & ATTLOG Push for EMP102
  const admsGet = await rawCall('/iclock/cdata?SN=ZK-APEX-001');
  assert.equal(admsGet.status, 200);
  assert.ok(admsGet.text.includes('OK'));

  const admsLine = `102\t${todayStr} 09:05:00\t0\t15`;
  const admsPost = await rawCall('/iclock/cdata?SN=ZK-APEX-001&table=ATTLOG', {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain' },
    body: admsLine,
  });
  assert.equal(admsPost.status, 200, admsPost.text);
  assert.ok(admsPost.text.includes('OK: 1'), admsPost.text);

  const emp2Summary = await AttendanceSummary.findOne({
    tenantId,
    employee: emp2._id,
    attendanceDate: todayStr,
  }).lean();
  assert.ok(emp2Summary.firstCheckIn);

  // 8. Signed Webhook Push (invalid signature -> 401; valid HMAC -> 200 CHECK_OUT)
  const webhookPayload = {
    biometricUserId: '102',
    verifyMode: 'FINGERPRINT',
    timestamp: `${todayStr}T18:05:00+05:30`,
  };
  const badWebhook = await apiCall(`/biometric/push/${device.deviceKey}`, {
    method: 'POST',
    body: webhookPayload,
    headers: { 'x-biometric-signature': 'deadbeef' },
  });
  assert.equal(badWebhook.status, 401);

  const validSig = crypto
    .createHmac('sha256', device.webhookSecret)
    .update(JSON.stringify(webhookPayload))
    .digest('hex');

  const goodWebhook = await apiCall(`/biometric/push/${device.deviceKey}`, {
    method: 'POST',
    body: webhookPayload,
    headers: { 'x-biometric-signature': validSig },
  });
  assert.equal(goodWebhook.status, 200, JSON.stringify(goodWebhook.data));
  assert.equal(goodWebhook.data.eventType, 'CHECK_OUT');

  // 9. Month Lock Enforcement on Biometric Punch
  const [lockYear, lockMonth] = todayStr.split('-').map(Number);
  await PayrollMonthLock.create({
    tenantId,
    year: lockYear,
    month: lockMonth,
    status: 'FINALIZED',
    finalizedBy: ownerAuth.user._id,
  });

  const lockedPunch = await apiCall('/biometric/simulate', {
    method: 'POST',
    token: ownerToken,
    body: {
      deviceId: device._id,
      biometricUserId: '101',
      verifyMode: 'FACE',
      punchTimestamp: new Date(`${todayStr}T19:00:00+05:30`).toISOString(),
    },
  });
  assert.ok(lockedPunch.status === 403 || lockedPunch.status === 423, JSON.stringify(lockedPunch));
  await PayrollMonthLock.deleteMany({ tenantId, year: lockYear, month: lockMonth });

  // 10. Core Notification Rules + Daily Digest + Quiet Hours + PlusChat OFF by default
  // Wait briefly for async LATE_ARRIVAL from step 4 to settle
  await new Promise((r) => setTimeout(r, 300));
  const lateNotifs = await InAppNotification.find({ tenantId, type: 'LATE_ARRIVAL' }).lean();
  assert.ok(lateNotifs.length >= 1, 'Expected LATE_ARRIVAL in-app notification');

  const digestRes = await apiCall('/notifications/run-daily-digest', {
    method: 'POST',
    token: ownerToken,
    body: { dateStr: todayStr },
  });
  assert.equal(digestRes.status, 200, JSON.stringify(digestRes.data));
  assert.equal(digestRes.data.data.presentCount, 2);

  const summaryEmails = await EmailLog.find({
    tenantId,
    templateKey: 'DAILY_OWNER_SUMMARY',
  }).lean();
  assert.ok(summaryEmails.length >= 1, 'Expected DAILY_OWNER_SUMMARY email log');

  // Enable whatsapp channel on LATE_ARRIVAL rule -> PlusChat must log SKIPPED_FLAG_OFF
  const rulesRes = await apiCall('/notifications/rules', { token: ownerToken });
  assert.equal(rulesRes.status, 200);
  assert.equal(rulesRes.data.whatsappAddonEnabled, false);

  const lateRule = rulesRes.data.data.find((r) => r.eventKey === 'LATE_ARRIVAL');
  await apiCall(`/notifications/rules/${lateRule._id}`, {
    method: 'PUT',
    token: ownerToken,
    body: {
      channels: { inApp: true, email: true, whatsapp: true },
      quietHoursEnabled: false,
    },
  });

  const emp1Doc = await Employee.findById(emp1._id).lean();
  await dispatchNotificationEvent({
    tenantId,
    eventKey: 'LATE_ARRIVAL',
    employee: emp1Doc,
    data: {
      employeeName: emp1Doc.fullName,
      employeeId: emp1Doc.employeeId,
      attendanceDate: todayStr,
      lateMinutes: 25,
      shiftName: 'General Shift',
    },
  });

  const waSkipped = await MessageLog.findOne({
    tenantId,
    channel: 'WHATSAPP',
    status: 'SKIPPED_FLAG_OFF',
  }).lean();
  assert.ok(waSkipped, 'Expected PlusChat WhatsApp to be skipped with SKIPPED_FLAG_OFF');

  // Test Quiet Hours suppression
  await apiCall(`/notifications/rules/${lateRule._id}`, {
    method: 'PUT',
    token: ownerToken,
    body: {
      quietHoursEnabled: true,
      quietHoursStart: '00:00',
      quietHoursEnd: '23:59',
    },
  });

  const qhResult = await dispatchNotificationEvent({
    tenantId,
    eventKey: 'LATE_ARRIVAL',
    employee: emp1Doc,
    data: {
      employeeName: emp1Doc.fullName,
      employeeId: emp1Doc.employeeId,
      attendanceDate: todayStr,
      lateMinutes: 30,
      shiftName: 'General Shift',
    },
  });
  assert.equal(qhResult.dispatched, false);
  assert.equal(qhResult.reason, 'QUIET_HOURS');

  const qhLog = await MessageLog.findOne({
    tenantId,
    status: 'SKIPPED_QUIET_HOURS',
  }).lean();
  assert.ok(qhLog, 'Expected SKIPPED_QUIET_HOURS message log');

  const bioLogsCount = await BiometricPunchLog.countDocuments({ tenantId });
  assert.ok(bioLogsCount >= 5, `Expected at least 5 biometric punch logs, got ${bioLogsCount}`);
});
