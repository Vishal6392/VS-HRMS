import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_phase2_jwt_secret_minimum_32_characters_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_phase2_refresh_secret_minimum_32_chars_beta';
process.env.SUPERADMIN_EMAIL = 'platform.super@gridnest.test';
process.env.SUPERADMIN_PASSWORD = 'GridNest#Platform99';
process.env.SUPERADMIN_NAME = 'Platform SuperAdmin';

import { createApp } from '../src/app.js';
import { syncSuperAdminFromEnv } from '../src/utils/syncSuperAdmin.js';
import { getLocalDateYMD } from '../src/services/attendanceEngine.js';
import ShiftRoster from '../src/models/ShiftRoster.js';
import EmailLog from '../src/models/EmailLog.js';
import EmailSuppression from '../src/models/EmailSuppression.js';
import Employee from '../src/models/Employee.js';

let mongod;
let server;
let baseUrl;

const apiCall = async (path, { method = 'GET', body, token, cookie } = {}) => {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;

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
    assert.equal(chg.status, 200, `Password change failed for ${identifier}: ${JSON.stringify(chg.data)}`);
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

test('Phase 2: Leave Management, EN/HI Emails & Notifications, and Location QR Attendance', async () => {
  // 1. Login Platform SuperAdmin and provision two PRO companies (Acme & Orbit)
  const saLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token;

  const acmeProv = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Acme Foods Pvt Ltd',
      companyCode: 'ACME',
      planCode: 'PRO',
      ownerName: 'Acme Owner',
      ownerEmail: 'owner@acme.test',
      ownerPassword: 'AcmeOwner#2026',
    },
  });
  assert.equal(acmeProv.status, 201);
  const acmeTenant = acmeProv.data.data;

  const orbitProv = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Orbit Retail Ltd',
      companyCode: 'ORBIT',
      planCode: 'PRO',
      ownerName: 'Orbit Owner',
      ownerEmail: 'owner@orbit.test',
      ownerPassword: 'OrbitOwner#2026',
    },
  });
  assert.equal(orbitProv.status, 201);

  const acmeOwnerLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@acme.test', password: 'AcmeOwner#2026', companyCode: 'ACME' },
  });
  assert.equal(acmeOwnerLogin.status, 200);
  const acmeOwnerToken = acmeOwnerLogin.data.token;

  const orbitOwnerLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@orbit.test', password: 'OrbitOwner#2026', companyCode: 'ORBIT' },
  });
  assert.equal(orbitOwnerLogin.status, 200);
  const orbitOwnerToken = orbitOwnerLogin.data.token;

  // Create Shift & Locations in Acme and Orbit
  const acmeShiftRes = await apiCall('/shifts', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      shiftName: 'General Day Shift',
      shiftCode: 'DAY-01',
      shiftType: 'GENERAL',
      startTime: '09:30',
      endTime: '18:30',
      gracePeriodMinutes: 15,
      minWorkingHours: 8,
    },
  });
  assert.equal(acmeShiftRes.status, 201);
  const acmeShiftId = acmeShiftRes.data.data._id;

  const northLocRes = await apiCall('/locations', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      locationName: 'North Kitchen',
      locationCode: 'NTH-01',
      locationType: 'OFFICE',
      address: 'Gomti Nagar',
      latitude: 26.86,
      longitude: 81.0,
      allowedRadiusMeters: 200,
    },
  });
  assert.equal(northLocRes.status, 201);
  const northLocId = northLocRes.data.data._id;

  const southLocRes = await apiCall('/locations', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      locationName: 'South Hub',
      locationCode: 'STH-01',
      locationType: 'OFFICE',
      address: 'Alambagh',
      latitude: 26.81,
      longitude: 80.9,
      allowedRadiusMeters: 200,
    },
  });
  assert.equal(southLocRes.status, 201);
  const southLocId = southLocRes.data.data._id;

  const orbitShiftRes = await apiCall('/shifts', {
    method: 'POST',
    token: orbitOwnerToken,
    body: {
      shiftName: 'Orbit Shift',
      shiftCode: 'ORB-01',
      shiftType: 'GENERAL',
      startTime: '09:00',
      endTime: '18:00',
    },
  });
  assert.equal(orbitShiftRes.status, 201);

  const orbitLocRes = await apiCall('/locations', {
    method: 'POST',
    token: orbitOwnerToken,
    body: {
      locationName: 'Orbit HQ',
      locationCode: 'ORB-HQ',
      locationType: 'OFFICE',
      address: 'MG Road',
      latitude: 26.85,
      longitude: 80.95,
    },
  });
  assert.equal(orbitLocRes.status, 201);
  const orbitLocId = orbitLocRes.data.data._id;

  // Create HR Admin (Hindi email preference) & Area Manager (North Kitchen)
  const hrCreate = await apiCall('/admin-users', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      name: 'Priya HR',
      email: 'hr@acme.test',
      password: 'AcmeHr#2026',
      accessRole: 'HR_ADMIN',
    },
  });
  assert.equal(hrCreate.status, 201);

  const northMgrCreate = await apiCall('/admin-users', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      name: 'Vikram North Mgr',
      email: 'mgr.north@acme.test',
      password: 'NorthMgr#2026',
      accessRole: 'AREA_MANAGER',
      managedLocationIds: [northLocId],
    },
  });
  assert.equal(northMgrCreate.status, 201);

  const hrLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'hr@acme.test', password: 'AcmeHr#2026', companyCode: 'ACME' },
  });
  const hrToken = hrLogin.data.token;
  const hrPref = await apiCall('/auth/preferences', {
    method: 'PATCH',
    token: hrToken,
    body: { preferredLanguage: 'hi' },
  });
  assert.equal(hrPref.status, 200);

  const northMgrLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'mgr.north@acme.test', password: 'NorthMgr#2026', companyCode: 'ACME' },
  });
  const northMgrToken = northMgrLogin.data.token;

  // Create Employees: ACM101 (North Kitchen) & ACM102 (South Hub) & ORB101 (Orbit)
  const emp1Create = await apiCall('/employees', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      employeeId: 'ACM101',
      fullName: 'Rohan North',
      mobile: '9888000101',
      email: 'rohan@acme.test',
      department: 'Kitchen',
      designation: 'Chef',
      primaryLocationId: northLocId,
      joiningDate: '2026-01-10',
      assignedShift: acmeShiftId,
      attendanceLocationPolicy: 'ASSIGNED_LOCATIONS',
      password: 'RohanStart#2026',
    },
  });
  assert.equal(emp1Create.status, 201);
  const emp1Id = emp1Create.data.data._id;

  const emp2Create = await apiCall('/employees', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      employeeId: 'ACM102',
      fullName: 'Meera South',
      mobile: '9888000102',
      email: 'meera@acme.test',
      department: 'Ops',
      designation: 'Cashier',
      primaryLocationId: southLocId,
      joiningDate: '2026-01-10',
      assignedShift: acmeShiftId,
      attendanceLocationPolicy: 'ASSIGNED_LOCATIONS',
      password: 'MeeraStart#2026',
    },
  });
  assert.equal(emp2Create.status, 201);
  const emp2Id = emp2Create.data.data._id;

  const orbitEmpCreate = await apiCall('/employees', {
    method: 'POST',
    token: orbitOwnerToken,
    body: {
      employeeId: 'ORB101',
      fullName: 'Kabir Orbit',
      mobile: '9888000201',
      email: 'kabir@orbit.test',
      department: 'Retail',
      designation: 'Associate',
      primaryLocationId: orbitLocId,
      joiningDate: '2026-01-10',
      assignedShift: orbitShiftRes.data.data._id,
      attendanceLocationPolicy: 'ASSIGNED_LOCATIONS',
      password: 'KabirStart#2026',
    },
  });
  assert.equal(orbitEmpCreate.status, 201);

  const emp1Auth = await loginAndCompleteFirstChange('ACM101', 'RohanStart#2026', 'RohanStrong#2026', 'ACME');
  const emp2Auth = await loginAndCompleteFirstChange('ACM102', 'MeeraStart#2026', 'MeeraStrong#2026', 'ACME');
  const orbitEmpAuth = await loginAndCompleteFirstChange('ORB101', 'KabirStart#2026', 'KabirStrong#2026', 'ORBIT');

  // Ensure Location assignments exist cleanly for ASSIGNED_LOCATIONS policy
  await apiCall(`/locations/employee/${emp1Id}`, {
    method: 'POST',
    token: acmeOwnerToken,
    body: { locationId: northLocId, isPrimary: true },
  });
  await apiCall(`/locations/employee/${emp2Id}`, {
    method: 'POST',
    token: acmeOwnerToken,
    body: { locationId: southLocId, isPrimary: true },
  });

  // 2. Leave Type seeding, custom Leave Type & Balance adjust
  const seededTypes = await apiCall('/leaves/types?activeOnly=true', { token: emp1Auth.token });
  assert.equal(seededTypes.status, 200);
  const codes = seededTypes.data.data.map((t) => t.code);
  for (const requiredCode of ['CL', 'SL', 'EL', 'LOP']) {
    assert.ok(codes.includes(requiredCode), `Missing default LeaveType ${requiredCode}`);
  }
  const clType = seededTypes.data.data.find((t) => t.code === 'CL');

  const customTypeRes = await apiCall('/leaves/types', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      name: 'Paternity Leave',
      code: 'PAT',
      isPaid: true,
      annualQuota: 5,
      allowHalfDay: false,
    },
  });
  assert.equal(customTypeRes.status, 201);

  const myBal1 = await apiCall('/leaves/my-balances', { token: emp1Auth.token });
  assert.equal(myBal1.status, 200);
  const clBalInitial = myBal1.data.data.find((b) => b.leaveType?.code === 'CL');
  assert.ok(clBalInitial, 'Expected CL leave balance row');

  const adjBal = await apiCall('/leaves/balances/adjust', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      employeeId: emp1Id,
      leaveTypeId: clType._id,
      year: new Date().getFullYear(),
      allocated: clBalInitial.allocated + 2,
      carriedForward: 1,
    },
  });
  assert.equal(adjBal.status, 200);
  assert.equal(adjBal.data.data.carriedForward, 1);

  // Pick 2 open dates in current month/year that do NOT collide with todayYmd
  const todayYmd = getLocalDateYMD(new Date());
  const todayDay = Number(todayYmd.slice(8, 10));
  const ymPrefix = todayYmd.slice(0, 7);
  const [d1, d2, d3] = todayDay >= 10 && todayDay <= 14 ? ['20', '21', '22'] : ['10', '11', '12'];
  const leaveStart = `${ymPrefix}-${d1}`;
  const leaveEnd = `${ymPrefix}-${d2}`;
  const leaveExtra = `${ymPrefix}-${d3}`;

  // Seed a HOLIDAY roster entry on leaveStart to verify overlap warning detection
  await apiCall('/rosters', {
    method: 'POST',
    token: acmeOwnerToken,
    body: {
      employeeId: emp1Id,
      date: leaveStart,
      rosterStatus: 'HOLIDAY',
      remarks: 'Regional Holiday',
    },
  });

  // 3. Apply Leave -> overlap warning, balance pending, Bell notifications & EN/HI Emails
  globalThis.__gridnestTestEmails = [];
  const applyRes = await apiCall('/leaves', {
    method: 'POST',
    token: emp1Auth.token,
    body: {
      leaveTypeId: clType._id,
      startDate: leaveStart,
      endDate: leaveEnd,
      reason: 'Family wedding ceremony',
    },
  });
  assert.equal(applyRes.status, 201);
  const leaveReqId = applyRes.data.data._id;
  assert.equal(applyRes.data.data.status, 'PENDING');
  assert.equal(applyRes.data.data.totalDays, 2);
  assert.ok(applyRes.data.data.overlapDates.includes(leaveStart), 'Expected holiday overlap date flagged');
  assert.ok(applyRes.data.warning, 'Expected schedule/punch overlap warning');

  const balPending = await apiCall('/leaves/my-balances', { token: emp1Auth.token });
  assert.equal(balPending.data.data.find((b) => b.leaveType?.code === 'CL').pending, 2);

  // Overlapping leave request rejected (409)
  const overlapRes = await apiCall('/leaves', {
    method: 'POST',
    token: emp1Auth.token,
    body: {
      leaveTypeId: clType._id,
      startDate: leaveEnd,
      endDate: leaveExtra,
      reason: 'Overlap attempt',
    },
  });
  assert.equal(overlapRes.status, 409);
  assert.equal(overlapRes.data.code, 'LEAVE_DATE_OVERLAP');

  // Verify Approvers received InAppNotifications & EN/HI Leave Applied Emails
  const mgrNotifs = await apiCall('/notifications', { token: northMgrToken });
  assert.equal(mgrNotifs.status, 200);
  assert.ok(mgrNotifs.data.unreadCount >= 1);
  const firstNotifId = mgrNotifs.data.data[0]._id;

  const markRead = await apiCall(`/notifications/${firstNotifId}/read`, {
    method: 'PATCH',
    token: northMgrToken,
  });
  assert.equal(markRead.status, 200);

  const markAllRead = await apiCall('/notifications/read-all', {
    method: 'PATCH',
    token: hrToken,
  });
  assert.equal(markAllRead.status, 200);

  const hrAfterAllRead = await apiCall('/notifications', { token: hrToken });
  assert.equal(hrAfterAllRead.data.unreadCount, 0);

  const emailToOwner = globalThis.__gridnestTestEmails.find(
    (e) => e.to === 'owner@acme.test' && e.templateKey === 'LEAVE_APPLIED'
  );
  const emailToHr = globalThis.__gridnestTestEmails.find(
    (e) => e.to === 'hr@acme.test' && e.templateKey === 'LEAVE_APPLIED'
  );
  assert.ok(emailToOwner && emailToOwner.language === 'en');
  assert.ok(emailToHr && emailToHr.language === 'hi', 'Expected Hindi email template for HR preference hi');
  assert.ok(emailToOwner.data.approveUrl && emailToOwner.data.rejectUrl);

  // Area Manager leave scoping: can see ACM101, cannot see/approve ACM102 (South Hub)
  const emp2Apply = await apiCall('/leaves', {
    method: 'POST',
    token: emp2Auth.token,
    body: {
      leaveTypeId: clType._id,
      startDate: leaveStart,
      endDate: leaveStart,
      reason: 'South employee personal day',
    },
  });
  assert.equal(emp2Apply.status, 201);
  const emp2LeaveId = emp2Apply.data.data._id;

  const mgrTeamList = await apiCall('/leaves', { token: northMgrToken });
  assert.equal(mgrTeamList.status, 200);
  assert.ok(mgrTeamList.data.data.some((r) => r._id === leaveReqId));
  assert.ok(!mgrTeamList.data.data.some((r) => r._id === emp2LeaveId));

  const mgrOutOfScopeReview = await apiCall(`/leaves/${emp2LeaveId}/review`, {
    method: 'POST',
    token: northMgrToken,
    body: { decision: 'APPROVED', remarks: 'Trying cross-area approval' },
  });
  assert.equal(mgrOutOfScopeReview.status, 403);

  // 4. Signed expiring single-use email approval link -> Roster LEAVE sync + Decision notification + replay blocked
  globalThis.__gridnestTestEmails = [];
  const approveClickRaw = await fetch(`${emailToOwner.data.approveUrl}&format=json`);
  const approveClickJson = await approveClickRaw.json();
  assert.equal(approveClickRaw.status, 200, JSON.stringify(approveClickJson));
  assert.equal(approveClickJson.data.status, 'APPROVED');

  // Replay exact same email approval link or reject link -> 409 LEAVE_TOKEN_CONSUMED
  const replayApproveRaw = await fetch(`${emailToOwner.data.approveUrl}&format=json`);
  const replayApproveJson = await replayApproveRaw.json();
  assert.equal(replayApproveRaw.status, 409);
  assert.equal(replayApproveJson.code, 'LEAVE_TOKEN_CONSUMED');

  const balApproved = await apiCall('/leaves/my-balances', { token: emp1Auth.token });
  const clAfterApprove = balApproved.data.data.find((b) => b.leaveType?.code === 'CL');
  assert.equal(clAfterApprove.pending, 0);
  assert.equal(clAfterApprove.used, 2);

  // ShiftRoster synced to LEAVE
  const syncedRosters = await ShiftRoster.find({
    tenantId: acmeTenant._id,
    employee: emp1Id,
    date: { $in: [leaveStart, leaveEnd] },
  }).lean();
  assert.equal(syncedRosters.length, 2);
  assert.ok(syncedRosters.every((r) => r.rosterStatus === 'LEAVE'));

  // Employee received Bell notification + Decision Email
  const empNotifs = await apiCall('/notifications', { token: emp1Auth.token });
  assert.ok(empNotifs.data.data.some((n) => n.type === 'LEAVE_APPROVED'));
  assert.ok(
    globalThis.__gridnestTestEmails.some(
      (e) => e.to === 'rohan@acme.test' && e.templateKey === 'LEAVE_DECISION'
    )
  );

  // 5. Month Lock blocks Leave Cancel & Apply (423 MONTH_LOCKED); Reopen allows Cancel -> balance refund & roster revert
  const [lockYear, lockMonth] = ymPrefix.split('-').map(Number);
  const lockRes = await apiCall('/reports/month-lock', {
    method: 'POST',
    token: acmeOwnerToken,
    body: { year: lockYear, month: lockMonth, action: 'FINALIZE', notes: 'Lock for payroll' },
  });
  assert.equal(lockRes.status, 200);

  const lockedCancel = await apiCall(`/leaves/${leaveReqId}/cancel`, {
    method: 'POST',
    token: emp1Auth.token,
  });
  assert.equal(lockedCancel.status, 423);
  assert.equal(lockedCancel.data.code, 'MONTH_LOCKED');

  const lockedApply = await apiCall('/leaves', {
    method: 'POST',
    token: emp1Auth.token,
    body: {
      leaveTypeId: clType._id,
      startDate: leaveExtra,
      endDate: leaveExtra,
      reason: 'Locked month apply',
    },
  });
  assert.equal(lockedApply.status, 423);
  assert.equal(lockedApply.data.code, 'MONTH_LOCKED');

  // Reopen month
  const reopenRes = await apiCall('/reports/month-lock', {
    method: 'POST',
    token: acmeOwnerToken,
    body: { year: lockYear, month: lockMonth, action: 'REOPEN' },
  });
  assert.equal(reopenRes.status, 200);

  const cancelRes = await apiCall(`/leaves/${leaveReqId}/cancel`, {
    method: 'POST',
    token: emp1Auth.token,
  });
  assert.equal(cancelRes.status, 200);
  assert.equal(cancelRes.data.data.status, 'CANCELLED');

  const balRefunded = await apiCall('/leaves/my-balances', { token: emp1Auth.token });
  const clRefunded = balRefunded.data.data.find((b) => b.leaveType?.code === 'CL');
  assert.equal(clRefunded.used, 0);

  const revertedRosters = await ShiftRoster.find({
    tenantId: acmeTenant._id,
    employee: emp1Id,
    date: { $in: [leaveStart, leaveEnd] },
    rosterStatus: 'LEAVE',
  }).lean();
  assert.equal(revertedRosters.length, 0);

  // 6. Forgot Password OTP email dispatch & EmailSuppression respect
  globalThis.__gridnestTestEmails = [];
  const otpReq1 = await apiCall('/auth/forgot-password/request', {
    method: 'POST',
    body: { identifier: 'rohan@acme.test', companyCode: 'ACME' },
  });
  assert.equal(otpReq1.status, 200);
  assert.ok(
    globalThis.__gridnestTestEmails.some(
      (e) => e.to === 'rohan@acme.test' && e.templateKey === 'OTP_RESET'
    )
  );

  await EmailSuppression.create({
    email: 'meera@acme.test',
    reason: 'BOUNCE',
    active: true,
  });
  globalThis.__gridnestTestEmails = [];
  const otpReqSuppressed = await apiCall('/auth/forgot-password/request', {
    method: 'POST',
    body: { identifier: 'meera@acme.test', companyCode: 'ACME' },
  });
  assert.equal(otpReqSuppressed.status, 200);
  assert.equal(
    globalThis.__gridnestTestEmails.filter((e) => e.to === 'meera@acme.test').length,
    0
  );
  const suppressedLog = await EmailLog.findOne({
    to: 'meera@acme.test',
    templateKey: 'OTP_RESET',
  }).sort({ createdAt: -1 });
  assert.equal(suppressedLog?.status, 'SKIPPED_SUPPRESSED');

  // 7. Location QR Code generation, Selfie check, Cross-Tenant/Area isolation, Rotation & Month Lock
  const northQrRes = await apiCall(`/locations/${northLocId}/qr`, { token: northMgrToken });
  assert.equal(northQrRes.status, 200);
  assert.ok(northQrRes.data.data.qrToken);
  assert.ok(northQrRes.data.data.qrDataUrl.startsWith('data:image/png;base64,'));
  const qrTokenV1 = northQrRes.data.data.qrToken;

  // Area Manager blocked from South Hub QR
  const southQrBlocked = await apiCall(`/locations/${southLocId}/qr`, { token: northMgrToken });
  assert.equal(southQrBlocked.status, 403);

  // Orbit employee scanning Acme North Kitchen QR -> 403 QR_CROSS_TENANT
  const crossTenantQr = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: orbitEmpAuth.token,
    body: { qrToken: qrTokenV1, eventType: 'CHECK_IN' },
  });
  assert.equal(crossTenantQr.status, 403);
  assert.equal(crossTenantQr.data.code, 'QR_CROSS_TENANT');

  // Meera (South Hub only) scanning North Kitchen QR -> 403 QR_LOCATION_NOT_ASSIGNED
  const unassignedQr = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: emp2Auth.token,
    body: { qrToken: qrTokenV1, eventType: 'CHECK_IN' },
  });
  assert.equal(unassignedQr.status, 403);
  assert.equal(unassignedQr.data.code, 'QR_LOCATION_NOT_ASSIGNED');

  // Require selfie on North Kitchen QR -> punching without photo fails 400 QR_SELFIE_REQUIRED
  const selfieToggle = await apiCall(`/locations/${northLocId}/qr-settings`, {
    method: 'PATCH',
    token: acmeOwnerToken,
    body: { requireSelfie: true },
  });
  assert.equal(selfieToggle.status, 200);

  const missingSelfieQr = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: emp1Auth.token,
    body: { qrToken: qrTokenV1, eventType: 'CHECK_IN' },
  });
  assert.equal(missingSelfieQr.status, 400);
  assert.equal(missingSelfieQr.data.code, 'QR_SELFIE_REQUIRED');

  // Rohan checks in with Location QR + selfie -> 200 LOCATION_QR
  const qrCheckIn = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: emp1Auth.token,
    body: {
      qrToken: qrTokenV1,
      eventType: 'CHECK_IN',
      photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
  });
  assert.equal(qrCheckIn.status, 200, JSON.stringify(qrCheckIn.data));
  assert.equal(qrCheckIn.data.data.event.punchSource, 'LOCATION_QR');
  assert.equal(qrCheckIn.data.data.event.eventType, 'CHECK_IN');

  // Rotate QR -> old qrTokenV1 immediately fails 401 QR_EXPIRED_OR_ROTATED
  const rotateRes = await apiCall(`/locations/${northLocId}/qr/rotate`, {
    method: 'POST',
    token: northMgrToken,
  });
  assert.equal(rotateRes.status, 200);

  const staleQrCheckout = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: emp1Auth.token,
    body: {
      qrToken: qrTokenV1,
      eventType: 'CHECK_OUT',
      photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
  });
  assert.equal(staleQrCheckout.status, 401);
  assert.equal(staleQrCheckout.data.code, 'QR_EXPIRED_OR_ROTATED');

  const northQrV2 = await apiCall(`/locations/${northLocId}/qr`, { token: northMgrToken });
  assert.equal(northQrV2.status, 200);
  const qrTokenV2 = northQrV2.data.data.qrToken;
  assert.notEqual(qrTokenV2, qrTokenV1);

  // Month Lock blocks QR punch with 423 MONTH_LOCKED
  const [curY, curM] = todayYmd.split('-').map(Number);
  await apiCall('/reports/month-lock', {
    method: 'POST',
    token: acmeOwnerToken,
    body: { year: curY, month: curM, action: 'FINALIZE' },
  });
  const lockedQrCheckout = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: emp1Auth.token,
    body: {
      qrToken: qrTokenV2,
      eventType: 'CHECK_OUT',
      photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
  });
  assert.equal(lockedQrCheckout.status, 423);
  assert.equal(lockedQrCheckout.data.code, 'MONTH_LOCKED');

  await apiCall('/reports/month-lock', {
    method: 'POST',
    token: acmeOwnerToken,
    body: { year: curY, month: curM, action: 'REOPEN' },
  });

  const qrCheckOut = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: emp1Auth.token,
    body: {
      qrToken: qrTokenV2,
      eventType: 'CHECK_OUT',
      photoUrl: 'data:image/png;base64,iVBORw0KGgo=',
    },
  });
  assert.equal(qrCheckOut.status, 200);
  assert.equal(qrCheckOut.data.data.event.punchSource, 'LOCATION_QR');
  assert.equal(qrCheckOut.data.data.event.eventType, 'CHECK_OUT');

  // 8. Feature Flags disable Leave Management & Location QR cleanly (403 FEATURE_DISABLED)
  const disableFlags = await apiCall(`/superadmin/tenants/${acmeTenant._id}/features`, {
    method: 'PATCH',
    token: saToken,
    body: { leaveManagement: false, locationQrPunch: false },
  });
  assert.equal(disableFlags.status, 200);

  const disabledLeaves = await apiCall('/leaves/types', { token: emp1Auth.token });
  assert.equal(disabledLeaves.status, 403);
  assert.equal(disabledLeaves.data.code, 'FEATURE_DISABLED');

  const disabledQrGet = await apiCall(`/locations/${northLocId}/qr`, { token: acmeOwnerToken });
  assert.equal(disabledQrGet.status, 403);
  assert.equal(disabledQrGet.data.code, 'FEATURE_DISABLED');

  const disabledQrPunch = await apiCall('/attendance/qr-punch', {
    method: 'POST',
    token: emp1Auth.token,
    body: { qrToken: qrTokenV2, eventType: 'CHECK_IN' },
  });
  assert.equal(disabledQrPunch.status, 403);
  assert.equal(disabledQrPunch.data.code, 'FEATURE_DISABLED');

  // Re-verify employee exists untouched in DB
  assert.ok(await Employee.exists({ _id: emp1Id }));
});
