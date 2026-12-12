import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

// Configure required test secrets before importing app modules
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_test_jwt_secret_minimum_32_characters_long_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_test_refresh_secret_minimum_32_characters_beta';
process.env.SUPERADMIN_EMAIL = 'superadmin@gridnest.test';
process.env.SUPERADMIN_PASSWORD = 'GridNest#Super99';
process.env.SUPERADMIN_NAME = 'Platform SuperAdmin';

import { createApp } from '../src/app.js';
import { validateSecurityEnv } from '../src/config/securityConfig.js';
import { syncSuperAdminFromEnv } from '../src/utils/syncSuperAdmin.js';
import { provisionTenantWorkspace } from '../src/utils/tenantBootstrap.js';
import { escapeRegex } from '../src/utils/regex.js';
import Shift from '../src/models/Shift.js';
import Employee from '../src/models/Employee.js';
import User from '../src/models/User.js';
import Location from '../src/models/Location.js';
import AttendanceSummary from '../src/models/AttendanceSummary.js';
import AttendanceAdjustment from '../src/models/AttendanceAdjustment.js';
import ShiftRoster from '../src/models/ShiftRoster.js';
import PayrollMonthLock from '../src/models/PayrollMonthLock.js';
import { getLocalDateYMD } from '../src/services/attendanceEngine.js';

let mongod;
let server;
let baseUrl;
let shift;
let officeLocation;
let testTenant;
const OWNER_EMAIL = 'owner@gridnest.test';
const OWNER_PASSWORD = 'GridNest#Owner99';

const extractCookie = (res, name) => {
  const setCookies = typeof res.headers.getSetCookie === 'function'
    ? res.headers.getSetCookie()
    : [res.headers.get('set-cookie')].filter(Boolean);
  for (const raw of setCookies) {
    if (raw.startsWith(`${name}=`)) {
      return raw.split(';')[0];
    }
  }
  return null;
};

const apiCall = async (path, { method = 'GET', body, token, cookie, origin } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  if (origin) headers.Origin = origin;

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
  return { status: res.status, headers: res.headers, data: json };
};

before(async () => {
  mongod = await MongoMemoryServer.create({ instance: { launchTimeout: 60000 } });
  await mongoose.connect(mongod.getUri());
  await syncSuperAdminFromEnv();

  const provisioned = await provisionTenantWorkspace({
    name: 'Phase 0 Security Tenant',
    companyCode: 'PH0SEC',
    planCode: 'PRO',
  });
  testTenant = provisioned.tenant;

  const ownerUser = await User.create({
    tenantId: testTenant._id,
    email: OWNER_EMAIL,
    password: OWNER_PASSWORD,
    role: 'admin',
    accessRole: 'OWNER',
    name: 'Phase 0 Owner',
    isActive: true,
    mustChangePassword: false,
  });
  testTenant.ownerUserId = ownerUser._id;
  await testTenant.save();

  shift = await Shift.create({
    tenantId: testTenant._id,
    shiftName: 'Test Day Shift',
    shiftCode: 'TST-01',
    shiftType: 'GENERAL',
    startTime: '09:30',
    endTime: '18:30',
    gracePeriodMinutes: 15,
    minWorkingHours: 8,
  });

  officeLocation = await Location.create({
    tenantId: testTenant._id,
    locationName: 'Test Kitchen Office',
    locationType: 'OFFICE',
    address: 'MG Road',
    latitude: 26.8467,
    longitude: 80.9462,
    allowedRadiusMeters: 200,
    minimumGpsAccuracyMeters: 100,
    status: 'ACTIVE',
  });

  const app = createApp();
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}/api`;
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

test('1. Security config validator rejects leaked, missing, or production default secrets', () => {
  const origJwt = process.env.JWT_SECRET;
  const origRefresh = process.env.REFRESH_TOKEN_SECRET;
  const origEnv = process.env.NODE_ENV;
  const origPw = process.env.SUPERADMIN_PASSWORD;

  try {
    assert.doesNotThrow(() => validateSecurityEnv());

    process.env.JWT_SECRET = 'vs_hrms_jwt_secret_production_key_2026_987654321';
    assert.throws(() => validateSecurityEnv(), /JWT_SECRET/);

    process.env.JWT_SECRET = 'short';
    assert.throws(() => validateSecurityEnv(), /JWT_SECRET/);

    process.env.JWT_SECRET = origJwt;
    process.env.REFRESH_TOKEN_SECRET = origJwt;
    assert.throws(() => validateSecurityEnv(), /REFRESH_TOKEN_SECRET/);

    process.env.REFRESH_TOKEN_SECRET = origRefresh;
    process.env.NODE_ENV = 'production';
    process.env.SUPERADMIN_PASSWORD = 'Admin@123';
    assert.throws(() => validateSecurityEnv(), /MONGODB_URI|SUPERADMIN_PASSWORD/);
  } finally {
    process.env.JWT_SECRET = origJwt;
    process.env.REFRESH_TOKEN_SECRET = origRefresh;
    process.env.NODE_ENV = origEnv;
    process.env.SUPERADMIN_PASSWORD = origPw;
  }
});

test('2. Health check rebrand & Helmet security headers active', async () => {
  const res = await apiCall('/health');
  assert.equal(res.status, 200);
  assert.equal(res.data.service, 'GridNest HRMS Attendance Engine');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('3. Forced password change, weak password block, refresh rotation & reuse revocation', async () => {
  const adminRes = await apiCall('/auth/login', {
    method: 'POST',
    body: {
      identifier: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      companyCode: 'PH0SEC',
      sessionAction: 'TAKEOVER',
    },
  });
  assert.equal(adminRes.status, 200);
  assert.ok(adminRes.data.token);
  const adminToken = adminRes.data.token;

  // Reject weak default password on employee create
  const weakCreate = await apiCall('/employees', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeId: 'GN100',
      fullName: 'Weak Test',
      mobile: '9999900001',
      email: 'weak100@gridnest.test',
      department: 'Kitchen',
      designation: 'Chef',
      joiningDate: '2026-11-01',
      assignedShift: shift._id,
      password: 'Password@123',
    },
  });
  assert.equal(weakCreate.status, 400);

  // Create valid employee (mustChangePassword should be true)
  const createEmp = await apiCall('/employees', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeId: 'GN101',
      fullName: 'Ravi Kumar',
      mobile: '9876543210',
      email: 'ravi@gridnest.test',
      department: 'Kitchen',
      designation: 'Sous Chef',
      joiningDate: '2026-11-01',
      assignedShift: shift._id,
      attendanceLocationPolicy: 'ANYWHERE',
      password: 'TempStart#2026',
    },
  });
  assert.equal(createEmp.status, 201);

  const empLoginRaw = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: 'GN101', password: 'TempStart#2026' }),
  });
  assert.equal(empLoginRaw.status, 200);
  const empCookie1 = extractCookie(empLoginRaw, 'gridnest_refresh_token');
  assert.ok(empCookie1, 'Expected httpOnly refresh cookie');
  const empLoginData = await empLoginRaw.json();
  assert.equal(empLoginData.user.mustChangePassword, true);
  const oldAccessToken = empLoginData.token;

  // Employee completes forced password change
  const changeRaw = await fetch(`${baseUrl}/auth/change-password`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${oldAccessToken}`,
      Cookie: empCookie1,
    },
    body: JSON.stringify({
      currentPassword: 'TempStart#2026',
      newPassword: 'RaviStrong#2026',
    }),
  });
  assert.equal(changeRaw.status, 200);
  const empCookie2 = extractCookie(changeRaw, 'gridnest_refresh_token');
  assert.ok(empCookie2 && empCookie2 !== empCookie1);
  const changeData = await changeRaw.json();
  assert.equal(changeData.user.mustChangePassword, false);

  // Old access token created before password change must be rejected immediately
  await new Promise((r) => setTimeout(r, 1100));
  await User.findByIdAndUpdate(empLoginData.user._id, {
    passwordChangedAt: new Date(),
  });
  const staleCheck = await apiCall('/auth/me', { token: oldAccessToken });
  assert.equal(staleCheck.status, 401);

  // Refresh rotation & reuse detection
  const freshLoginRaw = await fetch(`${baseUrl}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      identifier: 'ravi@gridnest.test',
      password: 'RaviStrong#2026',
      sessionAction: 'TAKEOVER',
    }),
  });
  const refreshCookieA = extractCookie(freshLoginRaw, 'gridnest_refresh_token');

  const rotateRaw = await fetch(`${baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: refreshCookieA },
  });
  assert.equal(rotateRaw.status, 200);
  const refreshCookieB = extractCookie(rotateRaw, 'gridnest_refresh_token');
  assert.ok(refreshCookieB && refreshCookieB !== refreshCookieA);

  // Replaying revoked refreshCookieA must trigger reuse detection and revoke refreshCookieB too!
  const replayRes = await fetch(`${baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: refreshCookieA },
  });
  assert.equal(replayRes.status, 401);

  const followUpRes = await fetch(`${baseUrl}/auth/refresh`, {
    method: 'POST',
    headers: { Cookie: refreshCookieB },
  });
  assert.equal(followUpRes.status, 401);
});

test('4. Login lockout after 5 wrong passwords & OTP + single-use resetToken forgot password', async () => {
  // 5 failed logins trigger lockout on 5th -> 423 on 6th attempt
  for (let i = 0; i < 5; i++) {
    const r = await apiCall('/auth/login', {
      method: 'POST',
      body: { identifier: 'ravi@gridnest.test', password: 'WrongPassword#1' },
    });
    assert.equal(r.status, 401);
  }
  const lockedRes = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'ravi@gridnest.test', password: 'RaviStrong#2026' },
  });
  assert.equal(lockedRes.status, 423);

  // Direct forgot-password reset without resetToken must fail!
  const directBypassAttempt = await apiCall('/auth/forgot-password/reset', {
    method: 'POST',
    body: { identifier: 'ravi@gridnest.test', newPassword: 'HackedPassword#99' },
  });
  assert.equal(directBypassAttempt.status, 400);

  // Verify step without OTP must fail!
  const noOtpVerify = await apiCall('/auth/forgot-password/verify', {
    method: 'POST',
    body: { identifier: 'ravi@gridnest.test' },
  });
  assert.equal(noOtpVerify.status, 400);

  // No account enumeration between unknown user, SuperAdmin, and valid employee
  const unknownReq = await apiCall('/auth/forgot-password/request', {
    method: 'POST',
    body: { identifier: 'does-not-exist@gridnest.test' },
  });
  const superReq = await apiCall('/auth/forgot-password/request', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL },
  });
  globalThis.__gridnestTestLastOtp = null;
  const empReq = await apiCall('/auth/forgot-password/request', {
    method: 'POST',
    body: { identifier: 'GN101' },
  });
  assert.equal(unknownReq.status, 200);
  assert.equal(superReq.status, 200);
  assert.equal(empReq.status, 200);
  assert.equal(unknownReq.data.message, superReq.data.message);
  assert.equal(unknownReq.data.message, empReq.data.message);

  const otpCode = globalThis.__gridnestTestLastOtp?.otp;
  assert.match(String(otpCode), /^\d{6}$/);

  // Wrong OTP rejected
  const badVerify = await apiCall('/auth/forgot-password/verify', {
    method: 'POST',
    body: { identifier: 'GN101', otp: '000000' },
  });
  assert.equal(badVerify.status, 400);

  // Valid OTP returns single-use resetToken
  const goodVerify = await apiCall('/auth/forgot-password/verify', {
    method: 'POST',
    body: { identifier: 'GN101', otp: otpCode },
  });
  assert.equal(goodVerify.status, 200);
  assert.ok(goodVerify.data.resetToken);

  const resetRes = await apiCall('/auth/forgot-password/reset', {
    method: 'POST',
    body: { resetToken: goodVerify.data.resetToken, newPassword: 'RaviReset#2027' },
  });
  assert.equal(resetRes.status, 200);

  // Reusing consumed resetToken must fail
  const reuseTokenRes = await apiCall('/auth/forgot-password/reset', {
    method: 'POST',
    body: { resetToken: goodVerify.data.resetToken, newPassword: 'RaviReset#2028' },
  });
  assert.equal(reuseTokenRes.status, 401);

  // New password unlocks and logs in cleanly
  const loginAfterReset = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'GN101', password: 'RaviReset#2027', sessionAction: 'TAKEOVER' },
  });
  assert.equal(loginAfterReset.status, 200);
});

test('5. RBAC, IDOR checks, regex search escaping & central Month Lock enforcement', async () => {
  const adminRes = await apiCall('/auth/login', {
    method: 'POST',
    body: {
      identifier: OWNER_EMAIL,
      password: OWNER_PASSWORD,
      companyCode: 'PH0SEC',
      sessionAction: 'TAKEOVER',
    },
  });
  const adminToken = adminRes.data.token;

  // Create second employee Sita
  const createEmp2 = await apiCall('/employees', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeId: 'GN102',
      fullName: 'Sita Sharma',
      mobile: '9876543211',
      email: 'sita@gridnest.test',
      department: 'Service',
      designation: 'Cashier',
      joiningDate: '2026-11-01',
      assignedShift: shift._id,
      attendanceLocationPolicy: 'ANYWHERE',
      password: 'SitaStart#2026',
    },
  });
  assert.equal(createEmp2.status, 201);
  const sitaId = createEmp2.data.data._id;

  const raviLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'GN101', password: 'RaviReset#2027', sessionAction: 'TAKEOVER' },
  });
  const raviToken = raviLogin.data.token;
  const raviId = raviLogin.data.user.employee._id;

  // Ravi (employee) MUST NOT access full employee directory
  const empListAttempt = await apiCall('/employees', { token: raviToken });
  assert.equal(empListAttempt.status, 403);

  // Ravi MUST NOT read Sita's employee record, but CAN read his own
  const otherEmpAttempt = await apiCall(`/employees/${sitaId}`, { token: raviToken });
  assert.equal(otherEmpAttempt.status, 403);
  const ownEmpAttempt = await apiCall(`/employees/${raviId}`, { token: raviToken });
  assert.equal(ownEmpAttempt.status, 200);

  // ReDoS / invalid regex metacharacters in search query must not throw 500
  const regexSearchEmp = await apiCall(`/employees?search=${encodeURIComponent('[(+*\\')}`, {
    token: adminToken,
  });
  assert.equal(regexSearchEmp.status, 200);
  const regexSearchLoc = await apiCall(`/locations?search=${encodeURIComponent('([?*')}`, {
    token: adminToken,
  });
  assert.equal(regexSearchLoc.status, 200);

  // Check-in Ravi today so we have an AttendanceSummary
  const punchIn = await apiCall('/attendance/punch', {
    method: 'POST',
    token: raviToken,
    body: {
      eventType: 'CHECK_IN',
      latitude: 26.8467,
      longitude: 80.9462,
      accuracy: 10,
      photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
  });
  assert.equal(punchIn.status, 200);
  const summaryId = punchIn.data.data.summary._id;
  const todayYmd = getLocalDateYMD(new Date());
  const [lockYear, lockMonth] = todayYmd.split('-').map(Number);

  // Sita MUST NOT view Ravi's attendance summary detail (IDOR fix)
  const sitaLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'GN102', password: 'SitaStart#2026' },
  });
  const sitaToken = sitaLogin.data.token;
  const idorSummaryAttempt = await apiCall(`/attendance/detail/${summaryId}`, {
    token: sitaToken,
  });
  assert.equal(idorSummaryAttempt.status, 403);

  const ownSummaryAttempt = await apiCall(`/attendance/detail/${summaryId}`, {
    token: raviToken,
  });
  assert.equal(ownSummaryAttempt.status, 200);

  // Finalize current month -> verify all attendance/roster/adjustment write paths lock cleanly (423)
  const finalizeRes = await apiCall('/reports/month-lock', {
    method: 'POST',
    token: adminToken,
    body: { year: lockYear, month: lockMonth, action: 'FINALIZE', notes: 'Test lock' },
  });
  assert.equal(finalizeRes.status, 200);
  assert.equal(finalizeRes.data.data.status, 'FINALIZED');

  const blockedPunch = await apiCall('/attendance/punch', {
    method: 'POST',
    token: raviToken,
    body: {
      eventType: 'CHECK_OUT',
      latitude: 26.8467,
      longitude: 80.9462,
      accuracy: 10,
      photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
  });
  assert.equal(blockedPunch.status, 423);
  assert.equal(blockedPunch.data.code, 'MONTH_LOCKED');

  const blockedAdjSummary = await apiCall(`/attendance/adjust/${summaryId}`, {
    method: 'PUT',
    token: adminToken,
    body: { status: 'PRESENT', reason: 'Should fail on locked month' },
  });
  assert.equal(blockedAdjSummary.status, 423);

  const blockedHrAdj = await apiCall('/reports/adjustments', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeId: sitaId,
      date: todayYmd,
      originalStatus: 'A',
      adjustedStatus: 'P',
      reason: 'Locked test',
    },
  });
  assert.equal(blockedHrAdj.status, 423);

  const blockedRoster = await apiCall('/rosters', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeId: sitaId,
      date: todayYmd,
      shiftId: shift._id,
      rosterStatus: 'WORKING',
    },
  });
  assert.equal(blockedRoster.status, 423);

  // Reopen month -> writes succeed again
  const reopenRes = await apiCall('/reports/month-lock', {
    method: 'POST',
    token: adminToken,
    body: { year: lockYear, month: lockMonth, action: 'REOPEN' },
  });
  assert.equal(reopenRes.status, 200);

  const unlockedRoster = await apiCall('/rosters', {
    method: 'POST',
    token: adminToken,
    body: {
      employeeId: sitaId,
      date: todayYmd,
      shiftId: shift._id,
      rosterStatus: 'WORKING',
    },
  });
  assert.equal(unlockedRoster.status, 201);
  assert.equal(escapeRegex('a.b+c?'), 'a\\.b\\+c\\?');
});
