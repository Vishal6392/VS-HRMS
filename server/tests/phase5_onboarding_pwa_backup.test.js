import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_phase5_jwt_secret_minimum_32_characters_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_phase5_refresh_secret_minimum_32_chars_beta';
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

test('Phase 5: 5-Step Setup Wizard, Bulk Shift/Employee Import, Tenant Backup Drill & PWA Assets', async () => {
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
      name: 'Pilot Foods Pvt Ltd',
      companyCode: 'PILOT1',
      planCode: 'STARTER',
      ownerName: 'Anita Pilot',
      ownerEmail: 'anita@pilot1.test',
      ownerPassword: 'TempOwner#1234',
      defaultLanguage: 'en',
    },
  });
  assert.equal(provRes.status, 201);

  const ownerAuth = await loginAndCompleteFirstChange(
    'anita@pilot1.test',
    'TempOwner#1234',
    'AnitaStrong#2026!',
    'PILOT1'
  );
  const ownerToken = ownerAuth.token;

  // 1. Initial onboarding status
  const onb1 = await apiCall('/tenant/onboarding', { token: ownerToken });
  assert.equal(onb1.status, 200);
  assert.equal(onb1.data.data.onboarding.completed, false);

  // 2. Bulk Shift Import
  const shiftImp = await apiCall('/tenant/import-shifts', {
    method: 'POST',
    token: ownerToken,
    body: {
      rows: [
        {
          shiftName: 'Morning Shift',
          shiftCode: 'MORN-1',
          shiftType: 'GENERAL',
          startTime: '08:00',
          endTime: '17:00',
        },
        {
          shiftName: 'Duplicate Morning',
          shiftCode: 'MORN-1',
          shiftType: 'GENERAL',
          startTime: '08:00',
          endTime: '17:00',
        },
      ],
    },
  });
  assert.equal(shiftImp.status, 200);
  assert.equal(shiftImp.data.data.createdCount, 1);
  assert.equal(shiftImp.data.data.skippedCount, 1);

  // 3. Bulk Employee Import
  const empImp = await apiCall('/tenant/import-employees', {
    method: 'POST',
    token: ownerToken,
    body: {
      rows: [
        {
          employeeId: 'PLT001',
          fullName: 'Ramesh Kumar',
          email: 'ramesh@pilot1.test',
          mobile: '9800000001',
          department: 'Sales',
          designation: 'Rep',
          staffType: 'MONTHLY',
          shiftCode: 'MORN-1',
        },
        {
          employeeId: 'PLT002',
          fullName: 'Geeta Singh',
          email: 'geeta@pilot1.test',
          mobile: '9800000002',
          department: 'Sales',
          designation: 'Lead',
          staffType: 'DAILY',
          shiftCode: 'MORN-1',
        },
      ],
    },
  });
  assert.equal(empImp.status, 200);
  assert.equal(empImp.data.data.createdCount, 2);

  // 4. Complete Onboarding Wizard
  const onbDone = await apiCall('/tenant/onboarding', {
    method: 'PATCH',
    token: ownerToken,
    body: { completed: true, currentStep: 5, completedSteps: [1, 2, 3, 4, 5] },
  });
  assert.equal(onbDone.status, 200);
  assert.equal(onbDone.data.data.completed, true);

  // 5. Tenant JSON Backup Export & Integrity Verify Drill
  const exportRes = await apiCall('/tenant/backup-export', { token: ownerToken });
  assert.equal(exportRes.status, 200);
  const snapshot = exportRes.data.data;
  assert.equal(snapshot.companyCode, 'PILOT1');
  assert.equal(snapshot.counts.employees, 2);
  assert.equal(snapshot.counts.shifts, 2);
  assert.ok(snapshot.checksum);

  const verifyGood = await apiCall('/tenant/backup-verify', {
    method: 'POST',
    token: ownerToken,
    body: { snapshot },
  });
  assert.equal(verifyGood.status, 200);
  assert.equal(verifyGood.data.success, true);
  assert.equal(verifyGood.data.data.checksumValid, true);
  assert.equal(verifyGood.data.data.tenantMatches, true);

  // Tampered snapshot must fail checksum verification
  const tampered = {
    ...snapshot,
    data: { ...snapshot.data, employees: [] },
  };
  const verifyBad = await apiCall('/tenant/backup-verify', {
    method: 'POST',
    token: ownerToken,
    body: { snapshot: tampered },
  });
  assert.equal(verifyBad.data.success, false);
  assert.equal(verifyBad.data.data.checksumValid, false);

  // 5b. Company Audit Logs must NEVER leak Platform SuperAdmin actions or SuperAdmin email
  const companyLogsRes = await apiCall('/audit-logs', { token: ownerToken });
  assert.equal(companyLogsRes.status, 200);
  const leakedPlatformLogs = (companyLogsRes.data.data || []).filter(
    (l) =>
      l.action === 'TENANT_CREATED' ||
      l.scope === 'PLATFORM' ||
      l.performedBy?.email === process.env.SUPERADMIN_EMAIL
  );
  assert.equal(
    leakedPlatformLogs.length,
    0,
    `Company audit logs leaked platform logs: ${JSON.stringify(leakedPlatformLogs)}`
  );

  // 6. Verify PWA manifest, service worker, brand icons, and APK download endpoint
  const publicDir = path.resolve(process.cwd(), '../client/public');
  assert.ok(fs.existsSync(path.join(publicDir, 'manifest.webmanifest')));
  assert.ok(fs.existsSync(path.join(publicDir, 'sw.js')));
  assert.ok(fs.existsSync(path.join(publicDir, 'icon.svg')));
  assert.ok(fs.existsSync(path.join(publicDir, 'gridnest-logo.png')));
  assert.ok(fs.existsSync(path.join(publicDir, 'icon-192.png')));
  assert.ok(fs.existsSync(path.join(publicDir, 'icon-512.png')));
  assert.ok(fs.existsSync(path.join(publicDir, 'downloads', 'GridNest-HRMS.apk')));

  const rootUrl = baseUrl.replace(/\/api$/, '');
  const apkRes = await fetch(`${rootUrl}/downloads/GridNest-HRMS.apk`);
  assert.equal(apkRes.status, 200);
  assert.match(apkRes.headers.get('content-type') || '', /android\.package-archive/i);
  const apkBuf = await apkRes.arrayBuffer();
  assert.ok(apkBuf.byteLength > 1000000, 'Expected valid non-empty APK binary');
});
