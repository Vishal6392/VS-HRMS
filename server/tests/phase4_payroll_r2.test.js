import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_phase4_jwt_secret_minimum_32_characters_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_phase4_refresh_secret_minimum_32_chars_beta';
process.env.SUPERADMIN_EMAIL = 'platform.super@gridnest.test';
process.env.SUPERADMIN_PASSWORD = 'GridNest#Platform99';
process.env.SUPERADMIN_NAME = 'Platform SuperAdmin';

import { createApp } from '../src/app.js';
import { syncSuperAdminFromEnv } from '../src/utils/syncSuperAdmin.js';
import { getLocalDateYMD } from '../src/services/attendanceEngine.js';
import AttendanceEvent from '../src/models/AttendanceEvent.js';
import AdvanceLedger from '../src/models/AdvanceLedger.js';
import Employee from '../src/models/Employee.js';
import EmailLog from '../src/models/EmailLog.js';
import InAppNotification from '../src/models/InAppNotification.js';

let mongod;
let server;
let baseUrl;

const apiCall = async (path, { method = 'GET', body, token } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${baseUrl}${path}`, {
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

test('Phase 4: Payroll Engine, Payslip Request/Approval & Email, Week-Off Worked Fix, and R2 40-Day Selfie Cleanup', async () => {
  // 1. Provision Tenant with payroll=true
  const saLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token;

  const provRes = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Zenith Logistics Pvt Ltd',
      companyCode: 'ZENITH',
      planCode: 'PRO',
      ownerName: 'Rajesh Owner',
      ownerEmail: 'rajesh@zenith.test',
      ownerPassword: 'TempOwner#1234',
      defaultLanguage: 'en',
    },
  });
  assert.equal(provRes.status, 201, JSON.stringify(provRes.data));
  const tenantId = provRes.data.data._id;

  const featRes = await apiCall(`/superadmin/tenants/${tenantId}/features`, {
    method: 'PATCH',
    token: saToken,
    body: { payroll: true, customReports: true, geofenceVerification: false },
  });
  assert.equal(featRes.status, 200);

  const ownerAuth = await loginAndCompleteFirstChange(
    'rajesh@zenith.test',
    'TempOwner#1234',
    'RajeshStrong#2026!',
    'ZENITH'
  );
  const ownerToken = ownerAuth.token;

  // 2. Create Shift, Location & 2 Employees (MONTHLY + DAILY)
  const shiftRes = await apiCall('/shifts', {
    method: 'POST',
    token: ownerToken,
    body: {
      shiftName: 'Day Shift',
      shiftCode: 'DAY-ZEN',
      shiftType: 'GENERAL',
      startTime: '09:00',
      endTime: '18:00',
      gracePeriodMinutes: 15,
      minWorkingHours: 8,
    },
  });
  assert.equal(shiftRes.status, 201);
  const shiftId = shiftRes.data.data._id;

  const locRes = await apiCall('/locations', {
    method: 'POST',
    token: ownerToken,
    body: {
      locationName: 'Zenith Hub',
      locationCode: 'ZEN-01',
      locationType: 'OFFICE',
      address: 'Sector 18',
      latitude: 28.57,
      longitude: 77.32,
      allowedRadiusMeters: 250,
    },
  });
  assert.equal(locRes.status, 201);

  const emp1Res = await apiCall('/employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: 'ZEN001',
      fullName: 'Karan Mehta',
      mobile: '9811111111',
      email: 'karan@zenith.test',
      department: 'Operations',
      designation: 'Supervisor',
      staffType: 'MONTHLY',
      attendanceLocationPolicy: 'ANYWHERE',
      joiningDate: '2026-01-01',
      assignedShift: shiftId,
      password: 'TempEmp#001',
    },
  });
  assert.equal(emp1Res.status, 201, JSON.stringify(emp1Res.data));
  const emp1 = emp1Res.data.data;

  const emp2Res = await apiCall('/employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: 'ZEN002',
      fullName: 'Suman Devi',
      mobile: '9822222222',
      email: 'suman@zenith.test',
      department: 'Warehouse',
      designation: 'Loader',
      staffType: 'DAILY',
      attendanceLocationPolicy: 'ANYWHERE',
      joiningDate: '2026-01-01',
      assignedShift: shiftId,
      password: 'TempEmp#002',
    },
  });
  assert.equal(emp2Res.status, 201);
  const emp2 = emp2Res.data.data;

  const emp1Auth = await loginAndCompleteFirstChange(
    'karan@zenith.test',
    'TempEmp#001',
    'KaranStrong#2026!',
    'ZENITH'
  );
  const emp1Token = emp1Auth.token;

  // 3. Employee punches in with base64 selfie -> R2 metadata + 40-day expiry
  const tinyPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const punchRes = await apiCall('/attendance/punch', {
    method: 'POST',
    token: emp1Token,
    body: {
      eventType: 'CHECK_IN',
      latitude: 28.5701,
      longitude: 77.3201,
      accuracy: 12,
      photoUrl: tinyPng,
    },
  });
  assert.equal(punchRes.status, 200, JSON.stringify(punchRes.data));

  const punchEvent = await AttendanceEvent.findOne({ tenantId, employee: emp1._id }).lean();
  assert.ok(punchEvent.photoKey.startsWith(`tenants/${tenantId}/selfies/`));
  assert.ok(punchEvent.photoExpiresAt);

  // 4. Test Week-Off Worked fix in getMonthlySalarySummary
  const todayStr = getLocalDateYMD(new Date());
  const [year, month] = todayStr.split('-').map(Number);
  const dow = new Date(`${todayStr}T12:00:00Z`).getUTCDay();
  await Employee.updateOne({ _id: emp1._id }, { $set: { weeklyOffDays: [dow] } });

  const summaryRes = await apiCall(`/reports/salary-summary?year=${year}&month=${month}`, {
    token: ownerToken,
  });
  assert.equal(summaryRes.status, 200, JSON.stringify(summaryRes.data));
  const karanRow = summaryRes.data.data.find((r) => r.employeeId === 'ZEN001');
  assert.equal(karanRow.weekOffWorkedDays, 1);

  // 5. Configure Salary Profiles + Advance/Udhaar Ledger + Generate & Finalize Payroll
  const prof1 = await apiCall(`/payroll/profiles/${emp1._id}`, {
    method: 'PUT',
    token: ownerToken,
    body: { payType: 'MONTHLY', basePay: 30000, hra: 5000, specialAllowance: 2000 },
  });
  assert.equal(prof1.status, 200);

  const prof2 = await apiCall(`/payroll/profiles/${emp2._id}`, {
    method: 'PUT',
    token: ownerToken,
    body: { payType: 'DAILY', basePay: 800 },
  });
  assert.equal(prof2.status, 200);

  const advRes = await apiCall('/payroll/advances', {
    method: 'POST',
    token: ownerToken,
    body: { employeeId: emp1._id, totalAmount: 5000, monthlyDeduction: 1000, reason: 'Festival Advance' },
  });
  assert.equal(advRes.status, 201);
  const advanceId = advRes.data.data._id;

  const genRes = await apiCall('/payroll/runs/generate', {
    method: 'POST',
    token: ownerToken,
    body: { year, month },
  });
  assert.equal(genRes.status, 200, JSON.stringify(genRes.data));
  const run = genRes.data.data.run;
  const karanSlip = genRes.data.data.payslips.find((s) => s.employeeId === 'ZEN001');
  assert.ok(karanSlip);
  assert.equal(karanSlip.deductions.advanceEmi, 1000);

  const paidRes = await apiCall(`/payroll/runs/${run._id}/mark-paid`, {
    method: 'PATCH',
    token: ownerToken,
  });
  assert.equal(paidRes.status, 200);
  assert.equal(paidRes.data.data.status, 'PAID');

  const updatedAdv = await AdvanceLedger.findById(advanceId).lean();
  assert.equal(updatedAdv.remainingBalance, 4000);

  // 6. Employee Payslip Request -> Locked before approval -> HR Approve & Email -> Unlocked + Emailed
  const lockedSlips = await apiCall('/payroll/my-payslips', { token: emp1Token });
  assert.equal(lockedSlips.status, 200);
  assert.equal(lockedSlips.data.data.length, 0);

  const reqSlip = await apiCall('/payroll/my-requests', {
    method: 'POST',
    token: emp1Token,
    body: { year, month, requestNote: 'Need for bank loan' },
  });
  assert.equal(reqSlip.status, 201, JSON.stringify(reqSlip.data));
  const reqId = reqSlip.data.data._id;

  const hrNotif = await InAppNotification.findOne({ tenantId, type: 'PAYSLIP_REQUESTED' }).lean();
  assert.ok(hrNotif);

  const approveRes = await apiCall(`/payroll/requests/${reqId}/review`, {
    method: 'PATCH',
    token: ownerToken,
    body: { action: 'APPROVED', reviewRemarks: 'Approved', sendEmail: true },
  });
  assert.equal(approveRes.status, 200, JSON.stringify(approveRes.data));

  const unlockedSlips = await apiCall('/payroll/my-payslips', { token: emp1Token });
  assert.equal(unlockedSlips.status, 200);
  assert.equal(unlockedSlips.data.data.length, 1);

  const printRes = await apiCall(`/payroll/payslips/${karanSlip._id}/print`, { token: emp1Token });
  assert.equal(printRes.status, 200);
  assert.ok(printRes.data.raw.includes('Zenith Logistics Pvt Ltd'));

  const payslipEmailLog = await EmailLog.findOne({ tenantId, templateKey: 'PAYSLIP_EMAIL' }).lean();
  assert.ok(payslipEmailLog);

  // 7. 40-Day Selfie Expiry Cleanup preserves GPS & Timestamp permanently
  const futureDate = new Date(Date.now() + 41 * 24 * 60 * 60 * 1000);
  const cleanupRes = await apiCall('/payroll/cleanup-selfies', {
    method: 'POST',
    token: ownerToken,
    body: { asOfDate: futureDate.toISOString() },
  });
  assert.equal(cleanupRes.status, 200);
  assert.ok(cleanupRes.data.data.purgedCount >= 1);

  const purgedEvent = await AttendanceEvent.findById(punchEvent._id).lean();
  assert.equal(purgedEvent.photoUrl, '');
  assert.equal(purgedEvent.photoKey, '');
  assert.ok(purgedEvent.photoPurgedAt);
  assert.equal(purgedEvent.latitude, 28.5701);
  assert.equal(purgedEvent.longitude, 77.3201);
  assert.ok(purgedEvent.timestamp);
});
