import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_phase6_jwt_secret_minimum_32_characters_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_phase6_refresh_secret_minimum_32_chars_beta';
process.env.SUPERADMIN_EMAIL = 'platform.super@gridnest.test';
process.env.SUPERADMIN_PASSWORD = 'GridNest#Platform99';
process.env.SUPERADMIN_NAME = 'Platform SuperAdmin';

import { createApp } from '../src/app.js';
import { syncSuperAdminFromEnv } from '../src/utils/syncSuperAdmin.js';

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

test('Enterprise SuperAdmin: Plan Catalog, Subscription Auto-Expiry, and Owner Password Regenerate', async () => {
  const saLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saLogin.status, 200);
  const saToken = saLogin.data.token;

  // 1. Load & customize STARTER plan (disable mobilePunch)
  const plansRes = await apiCall('/superadmin/plans', { token: saToken });
  assert.equal(plansRes.status, 200);
  assert.equal(plansRes.data.data.length, 3);

  const updPlan = await apiCall('/superadmin/plans/STARTER', {
    method: 'PUT',
    token: saToken,
    body: {
      limits: { maxEmployees: 15, maxLocations: 2 },
      features: { mobilePunch: false, geofenceVerification: true },
    },
  });
  assert.equal(updPlan.status, 200);
  assert.equal(updPlan.data.data.limits.maxEmployees, 15);
  assert.equal(updPlan.data.data.features.mobilePunch, false);

  // 2. Provision STARTER company with future subscription endDate
  const futureEnd = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  const provRes = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Starter Corp',
      companyCode: 'START1',
      planCode: 'STARTER',
      subscription: {
        startDate: new Date().toISOString(),
        endDate: futureEnd,
      },
      ownerName: 'Starter Owner',
      ownerEmail: 'owner@start1.test',
      ownerPassword: 'TempOwner#1234',
    },
  });
  assert.equal(provRes.status, 201, JSON.stringify(provRes.data));
  const tenantId = provRes.data.data._id;
  assert.equal(provRes.data.data.limits.maxEmployees, 15);
  assert.equal(provRes.data.data.features.mobilePunch, false);

  // 3. Owner logs in, creates employee, and verifies mobilePunch=false blocks /attendance/punch
  const ownerAuth = await loginAndCompleteFirstChange(
    'owner@start1.test',
    'TempOwner#1234',
    'OwnerStrong#2026!',
    'START1'
  );
  const ownerToken = ownerAuth.token;

  const shiftsRes = await apiCall('/shifts', { token: ownerToken });
  const shiftId = shiftsRes.data.data[0]._id;

  const empRes = await apiCall('/employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      employeeId: 'ST001',
      fullName: 'Starter Emp',
      mobile: '9800000011',
      email: 'emp@start1.test',
      department: 'Ops',
      designation: 'Staff',
      joiningDate: '2026-01-01',
      assignedShift: shiftId,
      password: 'TempEmp#1234',
    },
  });
  assert.equal(empRes.status, 201);

  const empAuth = await loginAndCompleteFirstChange(
    'emp@start1.test',
    'TempEmp#1234',
    'EmpStrong#2026!',
    'START1'
  );

  const blockedPunch = await apiCall('/attendance/punch', {
    method: 'POST',
    token: empAuth.token,
    body: {
      eventType: 'CHECK_IN',
      latitude: 28.6,
      longitude: 77.2,
      photoUrl: 'data:image/png;base64,abc',
    },
  });
  assert.equal(blockedPunch.status, 403);
  assert.equal(blockedPunch.data.code, 'FEATURE_DISABLED');

  // 4. SuperAdmin regenerates Owner Password -> old fails, new works with mustChangePassword=true
  const resetRes = await apiCall(`/superadmin/tenants/${tenantId}/reset-owner-password`, {
    method: 'POST',
    token: saToken,
    body: {},
  });
  assert.equal(resetRes.status, 200, JSON.stringify(resetRes.data));
  const tempPw = resetRes.data.data.temporaryPassword;
  assert.ok(tempPw && tempPw.length >= 8);

  const oldLoginFail = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@start1.test', password: 'OwnerStrong#2026!', companyCode: 'START1' },
  });
  assert.equal(oldLoginFail.status, 401);

  const newLoginOk = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@start1.test', password: tempPw, companyCode: 'START1' },
  });
  assert.equal(newLoginOk.status, 200);
  assert.equal(newLoginOk.data.user.mustChangePassword, true);

  const activeOwner = await loginAndCompleteFirstChange(
    'owner@start1.test',
    tempPw,
    'OwnerNewStrong#2027!',
    'START1'
  );

  // Verify OWNER_PASSWORD_REGENERATED is NOT leaked in company audit logs
  const companyAudit = await apiCall('/audit-logs', { token: activeOwner.token });
  assert.equal(companyAudit.status, 200);
  assert.equal(
    (companyAudit.data.data || []).some((l) => l.action === 'OWNER_PASSWORD_REGENERATED'),
    false
  );

  // 5. Subscription Expiry Auto-Hold: set endDate in the past -> active session & login both blocked with SUBSCRIPTION_EXPIRED
  const pastEnd = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();
  const expUpd = await apiCall(`/superadmin/tenants/${tenantId}`, {
    method: 'PUT',
    token: saToken,
    body: { subscription: { endDate: pastEnd } },
  });
  assert.equal(expUpd.status, 200);

  const activeBlocked = await apiCall('/employees', { token: activeOwner.token });
  assert.equal(activeBlocked.status, 403);
  assert.equal(activeBlocked.data.code, 'SUBSCRIPTION_EXPIRED');

  const expiredLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@start1.test', password: 'OwnerNewStrong#2027!', companyCode: 'START1' },
  });
  assert.equal(expiredLogin.status, 403);
  assert.equal(expiredLogin.data.code, 'SUBSCRIPTION_EXPIRED');
  assert.ok(expiredLogin.data.message.toLowerCase().includes('expired'));

  // 6. SuperAdmin renews subscription & reactivates -> login succeeds again
  const renewRes = await apiCall(`/superadmin/tenants/${tenantId}`, {
    method: 'PUT',
    token: saToken,
    body: { status: 'ACTIVE', subscription: { endDate: futureEnd } },
  });
  assert.equal(renewRes.status, 200);

  const renewedLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: {
      identifier: 'owner@start1.test',
      password: 'OwnerNewStrong#2027!',
      companyCode: 'START1',
      sessionAction: 'TAKEOVER',
    },
  });
  assert.equal(renewedLogin.status, 200);

  // 7. Single-Session SuperAdmin + 2-Option Active Session Prompt (KEEP_BOTH vs TAKEOVER) for Clients/Employees
  const saSession1 = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saSession1.status, 200);
  const saSession2 = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saSession2.status, 200);

  const saOldBlocked = await apiCall('/superadmin/overview', { token: saSession1.data.token });
  assert.equal(saOldBlocked.status, 401);
  assert.equal(saOldBlocked.data.code, 'SESSION_TAKEN_OVER');

  const saNewOk = await apiCall('/superadmin/overview', { token: saSession2.data.token });
  assert.equal(saNewOk.status, 200);

  // Employee already has active session from step 3 -> next login triggers 409 ACTIVE_SESSION_EXISTS
  const empConflict = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'emp@start1.test', password: 'EmpStrong#2026!', companyCode: 'START1' },
  });
  assert.equal(empConflict.status, 409);
  assert.equal(empConflict.data.code, 'ACTIVE_SESSION_EXISTS');
  assert.ok(empConflict.data.activeSessionsCount >= 1);

  // Option 1: KEEP_BOTH allows both devices
  const empKeepBoth = await apiCall('/auth/login', {
    method: 'POST',
    body: {
      identifier: 'emp@start1.test',
      password: 'EmpStrong#2026!',
      companyCode: 'START1',
      sessionAction: 'KEEP_BOTH',
    },
  });
  assert.equal(empKeepBoth.status, 200);
  const empMe1 = await apiCall('/auth/me', { token: empAuth.token });
  const empMe2 = await apiCall('/auth/me', { token: empKeepBoth.data.token });
  assert.equal(empMe1.status, 200);
  assert.equal(empMe2.status, 200);

  // Option 2: TAKEOVER logs out prior devices immediately
  const empTakeover = await apiCall('/auth/login', {
    method: 'POST',
    body: {
      identifier: 'emp@start1.test',
      password: 'EmpStrong#2026!',
      companyCode: 'START1',
      sessionAction: 'TAKEOVER',
    },
  });
  assert.equal(empTakeover.status, 200);

  const kicked1 = await apiCall('/auth/me', { token: empAuth.token });
  const kicked2 = await apiCall('/auth/me', { token: empKeepBoth.data.token });
  assert.equal(kicked1.status, 401);
  assert.equal(kicked1.data.code, 'SESSION_TAKEN_OVER');
  assert.equal(kicked2.status, 401);

  const active3 = await apiCall('/auth/me', { token: empTakeover.data.token });
  assert.equal(active3.status, 200);
});
