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
