import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'gridnest_phase1_jwt_secret_minimum_32_characters_alpha';
process.env.REFRESH_TOKEN_SECRET = 'gridnest_phase1_refresh_secret_minimum_32_chars_beta';
process.env.SUPERADMIN_EMAIL = 'platform.super@gridnest.test';
process.env.SUPERADMIN_PASSWORD = 'GridNest#Platform99';
process.env.SUPERADMIN_NAME = 'Platform SuperAdmin';

import { createApp } from '../src/app.js';
import { syncSuperAdminFromEnv } from '../src/utils/syncSuperAdmin.js';
import { getLocalDateYMD } from '../src/services/attendanceEngine.js';

let mongod;
let server;
let baseUrl;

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

test('Phase 1 Multi-Tenant SaaS: provisioning, zero-leak isolation, Area Manager scoping, quotas, white-label & kill-switch', async () => {
  // 1. Platform SuperAdmin login & boundary checks
  const saLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: process.env.SUPERADMIN_EMAIL, password: process.env.SUPERADMIN_PASSWORD },
  });
  assert.equal(saLogin.status, 200);
  assert.equal(saLogin.data.user.isPlatformSuperAdmin, true);
  assert.equal(saLogin.data.tenant, null);
  const saToken = saLogin.data.token;
  const saCookie = extractCookie(saLogin, 'gridnest_refresh_token');
  assert.ok(saCookie);

  // Platform SuperAdmin without impersonation cannot touch tenant-scoped data directly
  const blockedTenantQuery = await apiCall('/employees', { token: saToken });
  assert.equal(blockedTenantQuery.status, 400);
  assert.equal(blockedTenantQuery.data.code, 'TENANT_CONTEXT_REQUIRED');

  // 2. Provision two parallel companies: ALPHA (STARTER, max 2 emp, max 2 loc) and BETA (GROWTH)
  const createAlpha = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Alpha Foods Pvt Ltd',
      companyCode: 'ALPHA',
      planCode: 'STARTER',
      defaultLanguage: 'en',
      limits: { maxEmployees: 2, maxLocations: 2 },
      billingNotes: 'Starter offline invoice #A1',
      ownerName: 'Alpha Owner',
      ownerEmail: 'owner@alpha.test',
      ownerPassword: 'AlphaOwner#2026',
    },
  });
  assert.equal(createAlpha.status, 201);
  const alphaTenant = createAlpha.data.data;
  assert.equal(alphaTenant.features.whatsappAlerts, false);

  const createBeta = await apiCall('/superadmin/tenants', {
    method: 'POST',
    token: saToken,
    body: {
      name: 'Beta Retail Ltd',
      companyCode: 'BETA',
      planCode: 'GROWTH',
      defaultLanguage: 'hi',
      limits: { maxEmployees: 10, maxLocations: 5 },
      ownerName: 'Beta Owner',
      ownerEmail: 'owner@beta.test',
      ownerPassword: 'BetaOwner#2026',
    },
  });
  assert.equal(createBeta.status, 201);
  const betaTenant = createBeta.data.data;
  assert.equal(betaTenant.features.whatsappAlerts, false);

  // Platform overview shows 2 tenants
  const ovRes = await apiCall('/superadmin/overview', { token: saToken });
  assert.equal(ovRes.status, 200);
  assert.equal(ovRes.data.data.totalTenants, 2);

  // Owners log in & complete forced password change
  const alphaOwnerLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@alpha.test', password: 'AlphaOwner#2026' },
  });
  assert.equal(alphaOwnerLogin.status, 200);
  assert.equal(alphaOwnerLogin.data.user.accessRole, 'OWNER');
  assert.equal(alphaOwnerLogin.data.user.mustChangePassword, true);

  const alphaPwUpdate = await apiCall('/auth/change-password', {
    method: 'POST',
    token: alphaOwnerLogin.data.token,
    body: { currentPassword: 'AlphaOwner#2026', newPassword: 'AlphaOwnerStrong#1' },
  });
  assert.equal(alphaPwUpdate.status, 200);
  const alphaOwnerToken = alphaPwUpdate.data.token;
  const alphaCookie = extractCookie(alphaPwUpdate, 'gridnest_refresh_token');

  // Non-superadmin blocked from superadmin APIs
  const forbiddenSa = await apiCall('/superadmin/tenants', { token: alphaOwnerToken });
  assert.equal(forbiddenSa.status, 403);

  const betaOwnerLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@beta.test', password: 'BetaOwner#2026' },
  });
  const betaPwUpdate = await apiCall('/auth/change-password', {
    method: 'POST',
    token: betaOwnerLogin.data.token,
    body: { currentPassword: 'BetaOwner#2026', newPassword: 'BetaOwnerStrong#1' },
  });
  assert.equal(betaPwUpdate.status, 200);
  assert.equal(betaPwUpdate.data.user.effectiveLanguage, 'hi');
  const betaOwnerToken = betaPwUpdate.data.token;

  // Fetch default GEN-01 shift per tenant
  const alphaShifts = await apiCall('/shifts', { token: alphaOwnerToken });
  const betaShifts = await apiCall('/shifts', { token: betaOwnerToken });
  assert.equal(alphaShifts.data.data.length, 1);
  assert.equal(betaShifts.data.data.length, 1);
  const alphaShiftId = alphaShifts.data.data[0]._id;
  const betaShiftId = betaShifts.data.data[0]._id;

  // Both companies can create locations cleanly; Alpha hits maxLocations (2) on 3rd
  const alphaLoc1 = await apiCall('/locations', {
    method: 'POST',
    token: alphaOwnerToken,
    body: {
      locationName: 'Alpha Central',
      locationCode: 'HQ-01',
      locationType: 'OFFICE',
      address: 'Lucknow',
      latitude: 26.8467,
      longitude: 80.9462,
    },
  });
  assert.equal(alphaLoc1.status, 201);

  const alphaLoc2 = await apiCall('/locations', {
    method: 'POST',
    token: alphaOwnerToken,
    body: {
      locationName: 'Alpha East',
      locationCode: 'EST-01',
      locationType: 'OFFICE',
      address: 'Gomti Nagar',
      latitude: 26.855,
      longitude: 80.98,
    },
  });
  assert.equal(alphaLoc2.status, 201);

  const alphaLoc3Blocked = await apiCall('/locations', {
    method: 'POST',
    token: alphaOwnerToken,
    body: {
      locationName: 'Alpha Excess',
      locationCode: 'EXC-01',
      locationType: 'OFFICE',
      address: 'Extra',
      latitude: 26.86,
      longitude: 80.99,
    },
  });
  assert.equal(alphaLoc3Blocked.status, 403);
  assert.equal(alphaLoc3Blocked.data.code, 'TENANT_QUOTA_EXCEEDED');

  const betaLocNorth = await apiCall('/locations', {
    method: 'POST',
    token: betaOwnerToken,
    body: {
      locationName: 'Beta North Store',
      locationCode: 'HQ-01',
      locationType: 'OFFICE',
      address: 'Indiranagar',
      latitude: 26.87,
      longitude: 80.99,
    },
  });
  assert.equal(betaLocNorth.status, 201);
  const betaNorthId = betaLocNorth.data.data._id;

  const betaLocSouth = await apiCall('/locations', {
    method: 'POST',
    token: betaOwnerToken,
    body: {
      locationName: 'Beta South Store',
      locationCode: 'SOU-01',
      locationType: 'OFFICE',
      address: 'Alambagh',
      latitude: 26.81,
      longitude: 80.9,
    },
  });
  assert.equal(betaLocSouth.status, 201);
  const betaSouthId = betaLocSouth.data.data._id;

  // 3. Create identical EMP101, email, and biometricUserId in BOTH companies without collision!
  const sharedEmail = 'shared.staff@commonmail.test';
  const alphaEmp1 = await apiCall('/employees', {
    method: 'POST',
    token: alphaOwnerToken,
    body: {
      employeeId: 'EMP101',
      fullName: 'Aarav Alpha',
      mobile: '9999000011',
      email: sharedEmail,
      department: 'Ops',
      designation: 'Supervisor',
      staffType: 'MONTHLY',
      primaryLocationId: alphaLoc1.data.data._id,
      biometricUserId: 'BIO-100',
      joiningDate: '2026-11-01',
      assignedShift: alphaShiftId,
      attendanceLocationPolicy: 'ANYWHERE',
      password: 'SharedStaff#2026',
    },
  });
  assert.equal(alphaEmp1.status, 201);

  // Duplicate biometricUserId inside same company must fail
  const alphaDupBio = await apiCall('/employees', {
    method: 'POST',
    token: alphaOwnerToken,
    body: {
      employeeId: 'EMP102',
      fullName: 'Second Alpha',
      mobile: '9999000012',
      email: 'second@alpha.test',
      department: 'Ops',
      designation: 'Helper',
      biometricUserId: 'BIO-100',
      joiningDate: '2026-11-01',
      assignedShift: alphaShiftId,
      password: 'AlphaEmp2#2026',
    },
  });
  assert.equal(alphaDupBio.status, 400);

  const alphaEmp2 = await apiCall('/employees', {
    method: 'POST',
    token: alphaOwnerToken,
    body: {
      employeeId: 'EMP102',
      fullName: 'Second Alpha',
      mobile: '9999000012',
      email: 'second@alpha.test',
      department: 'Ops',
      designation: 'Helper',
      joiningDate: '2026-11-01',
      assignedShift: alphaShiftId,
      password: 'AlphaEmp2#2026',
    },
  });
  assert.equal(alphaEmp2.status, 201);

  // 3rd employee hits STARTER quota (maxEmployees: 2)
  const alphaEmp3Blocked = await apiCall('/employees', {
    method: 'POST',
    token: alphaOwnerToken,
    body: {
      employeeId: 'EMP103',
      fullName: 'Third Alpha Blocked',
      mobile: '9999000013',
      email: 'third@alpha.test',
      department: 'Ops',
      designation: 'Helper',
      joiningDate: '2026-11-01',
      assignedShift: alphaShiftId,
      password: 'AlphaEmp3#2026',
    },
  });
  assert.equal(alphaEmp3Blocked.status, 403);
  assert.equal(alphaEmp3Blocked.data.code, 'TENANT_QUOTA_EXCEEDED');

  // Identical EMP101 + email + biometricUserId allowed in BETA
  const betaEmpNorth = await apiCall('/employees', {
    method: 'POST',
    token: betaOwnerToken,
    body: {
      employeeId: 'EMP101',
      fullName: 'Bharat Beta North',
      mobile: '8888000011',
      email: sharedEmail,
      department: 'Retail',
      designation: 'Store Lead',
      staffType: 'DAILY',
      primaryLocationId: betaNorthId,
      biometricUserId: 'BIO-100',
      joiningDate: '2026-11-01',
      assignedShift: betaShiftId,
      attendanceLocationPolicy: 'ANYWHERE',
      password: 'BetaStaff#2026',
    },
  });
  assert.equal(betaEmpNorth.status, 201);

  const betaEmpSouth = await apiCall('/employees', {
    method: 'POST',
    token: betaOwnerToken,
    body: {
      employeeId: 'EMP202',
      fullName: 'Suman Beta South',
      mobile: '8888000022',
      email: 'suman@beta.test',
      department: 'Retail',
      designation: 'Cashier',
      primaryLocationId: betaSouthId,
      joiningDate: '2026-11-01',
      assignedShift: betaShiftId,
      attendanceLocationPolicy: 'ANYWHERE',
      password: 'BetaSouth#2026',
    },
  });
  assert.equal(betaEmpSouth.status, 201);

  // 4. Single Common Link: Company Code Disambiguation + Pre-Login Public Branding
  const publicBrandRes = await apiCall('/public/branding?companyCode=BETA');
  assert.equal(publicBrandRes.status, 200);
  assert.equal(publicBrandRes.data.found, true);
  assert.equal(publicBrandRes.data.tenant.companyCode, 'BETA');

  const ambiguousLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: sharedEmail, password: 'BetaStaff#2026' },
  });
  assert.equal(ambiguousLogin.status, 409);
  assert.equal(ambiguousLogin.data.code, 'COMPANY_CODE_REQUIRED');

  const resolvedBetaStaffLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: sharedEmail, password: 'BetaStaff#2026', companyCode: 'BETA' },
  });
  assert.equal(resolvedBetaStaffLogin.status, 200);
  assert.equal(resolvedBetaStaffLogin.data.tenant.companyCode, 'BETA');
  const betaStaffToken = resolvedBetaStaffLogin.data.token;

  const resolvedAlphaStaffLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'EMP101', password: 'SharedStaff#2026', companyCode: 'ALPHA' },
  });
  assert.equal(resolvedAlphaStaffLogin.status, 200);
  assert.equal(resolvedAlphaStaffLogin.data.tenant.companyCode, 'ALPHA');
  const alphaStaffToken = resolvedAlphaStaffLogin.data.token;

  // User changes language preference to Hindi
  const langPrefRes = await apiCall('/auth/preferences', {
    method: 'PATCH',
    token: alphaStaffToken,
    body: { preferredLanguage: 'hi' },
  });
  assert.equal(langPrefRes.status, 200);
  assert.equal(langPrefRes.data.user.effectiveLanguage, 'hi');

  // 5. Strict Cross-Tenant Isolation & Month Lock Independence
  const alphaList = await apiCall('/employees', { token: alphaOwnerToken });
  assert.equal(alphaList.status, 200);
  assert.equal(alphaList.data.data.length, 2);
  assert.ok(alphaList.data.data.every((e) => e.tenantId === alphaTenant._id));

  // Cross-tenant ID probes fail with 404
  const crossEmpGet = await apiCall(`/employees/${betaEmpNorth.data.data._id}`, { token: alphaOwnerToken });
  assert.equal(crossEmpGet.status, 404);
  const crossShiftPut = await apiCall(`/shifts/${betaShiftId}`, {
    method: 'PUT',
    token: alphaOwnerToken,
    body: { shiftName: 'Hijacked' },
  });
  assert.equal(crossShiftPut.status, 404);
  const crossLocDel = await apiCall(`/locations/${betaNorthId}`, {
    method: 'DELETE',
    token: alphaOwnerToken,
  });
  assert.equal(crossLocDel.status, 404);

  // Lock month in Alpha ONLY -> Beta attendance punch MUST STILL SUCCEED!
  const todayYmd = getLocalDateYMD(new Date());
  const [y, m] = todayYmd.split('-').map(Number);

  const lockAlpha = await apiCall('/reports/month-lock', {
    method: 'POST',
    token: alphaOwnerToken,
    body: { year: y, month: m, action: 'FINALIZE', notes: 'Alpha payroll locked' },
  });
  assert.equal(lockAlpha.status, 200);

  const alphaPunchBlocked = await apiCall('/attendance/punch', {
    method: 'POST',
    token: alphaStaffToken,
    body: { eventType: 'CHECK_IN', latitude: 26.8467, longitude: 80.9462, accuracy: 10, photoUrl: 'data:image/png;base64,abc' },
  });
  assert.equal(alphaPunchBlocked.status, 423);

  const betaPunchAllowed = await apiCall('/attendance/punch', {
    method: 'POST',
    token: betaStaffToken,
    body: { eventType: 'CHECK_IN', latitude: 26.87, longitude: 80.99, accuracy: 10, photoUrl: 'data:image/png;base64,abc' },
  });
  assert.equal(betaPunchAllowed.status, 200);
  const betaSummaryId = betaPunchAllowed.data.data.summary._id;

  const crossSummaryRead = await apiCall(`/attendance/detail/${betaSummaryId}`, { token: alphaOwnerToken });
  assert.equal(crossSummaryRead.status, 404);

  // 6. Role Hierarchy & Area Manager Strict Location Isolation in Beta
  const createAreaMgr = await apiCall('/admin-users', {
    method: 'POST',
    token: betaOwnerToken,
    body: {
      name: 'Beta North Manager',
      email: 'north.mgr@beta.test',
      password: 'AreaMgr#2026',
      accessRole: 'AREA_MANAGER',
      managedLocationIds: [betaNorthId],
    },
  });
  assert.equal(createAreaMgr.status, 201);

  const createHrAdmin = await apiCall('/admin-users', {
    method: 'POST',
    token: betaOwnerToken,
    body: {
      name: 'Beta HR',
      email: 'hr@beta.test',
      password: 'BetaHr#2026',
      accessRole: 'HR_ADMIN',
    },
  });
  assert.equal(createHrAdmin.status, 201);

  const areaMgrLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'north.mgr@beta.test', password: 'AreaMgr#2026' },
  });
  const areaToken = areaMgrLogin.data.token;

  // Area Manager only sees North employees & North location
  const areaEmps = await apiCall('/employees', { token: areaToken });
  assert.equal(areaEmps.status, 200);
  assert.equal(areaEmps.data.data.length, 1);
  assert.equal(areaEmps.data.data[0]._id, betaEmpNorth.data.data._id);

  const areaLocs = await apiCall('/locations', { token: areaToken });
  assert.equal(areaLocs.status, 200);
  assert.equal(areaLocs.data.data.length, 1);
  assert.equal(areaLocs.data.data[0]._id, betaNorthId);

  // Area Manager blocked from South employee, creating employees, company settings, admin-users, month lock
  assert.equal((await apiCall(`/employees/${betaEmpSouth.data.data._id}`, { token: areaToken })).status, 403);
  assert.equal(
    (await apiCall('/employees', { method: 'POST', token: areaToken, body: { employeeId: 'NOPE' } })).status,
    403
  );
  assert.equal(
    (await apiCall('/tenant/settings', { method: 'PUT', token: areaToken, body: { appName: 'Hack' } })).status,
    403
  );
  assert.equal((await apiCall('/admin-users', { token: areaToken })).status, 403);

  // Area Manager CAN edit North employee details (except primaryLocationId)
  const areaEditNorth = await apiCall(`/employees/${betaEmpNorth.data.data._id}`, {
    method: 'PUT',
    token: areaToken,
    body: { designation: 'Senior Store Lead' },
  });
  assert.equal(areaEditNorth.status, 200);

  // HR Admin cannot delete or reset Owner account
  const hrLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'hr@beta.test', password: 'BetaHr#2026' },
  });
  const betaAdmins = await apiCall('/admin-users', { token: hrLogin.data.token });
  const betaOwnerUserRow = betaAdmins.data.data.find((u) => u.accessRole === 'OWNER');
  const hrDelOwner = await apiCall(`/admin-users/${betaOwnerUserRow._id}`, {
    method: 'DELETE',
    token: hrLogin.data.token,
  });
  assert.equal(hrDelOwner.status, 403);

  // 7. White-label Branding Rules & Feature Flags
  const alphaHideBadgeBlocked = await apiCall('/tenant/settings', {
    method: 'PUT',
    token: alphaOwnerToken,
    body: { showPoweredByGridNest: false },
  });
  assert.equal(alphaHideBadgeBlocked.status, 403);
  assert.equal(alphaHideBadgeBlocked.data.code, 'PLAN_UPGRADE_REQUIRED');

  const betaBrandingUpdate = await apiCall('/tenant/settings', {
    method: 'PUT',
    token: betaOwnerToken,
    body: {
      appName: 'Beta Retail Staff Portal',
      primaryColor: '#0EA5E9',
      showPoweredByGridNest: false,
    },
  });
  assert.equal(betaBrandingUpdate.status, 200);
  assert.equal(betaBrandingUpdate.data.branding.appName, 'Beta Retail Staff Portal');
  assert.equal(betaBrandingUpdate.data.branding.showPoweredByGridNest, false);

  // Disable customReports flag on Beta -> blocks reports endpoint
  const toggleFlagRes = await apiCall(`/superadmin/tenants/${betaTenant._id}/features`, {
    method: 'PATCH',
    token: saToken,
    body: { customReports: false },
  });
  assert.equal(toggleFlagRes.status, 200);

  const blockedReport = await apiCall('/reports/daily', { token: betaOwnerToken });
  assert.equal(blockedReport.status, 403);
  assert.equal(blockedReport.data.code, 'FEATURE_DISABLED');

  // 8. Suspend Kill-Switch & Audited Impersonation
  const suspendAlpha = await apiCall(`/superadmin/tenants/${alphaTenant._id}/status`, {
    method: 'PATCH',
    token: saToken,
    body: { status: 'SUSPENDED', reason: 'External invoice overdue' },
  });
  assert.equal(suspendAlpha.status, 200);

  // Existing Alpha owner token & login & refresh immediately rejected with 403 TENANT_SUSPENDED
  const suspendedMe = await apiCall('/auth/me', { token: alphaOwnerToken });
  assert.equal(suspendedMe.status, 403);
  assert.equal(suspendedMe.data.code, 'TENANT_SUSPENDED');

  const suspendedRefresh = await apiCall('/auth/refresh', {
    method: 'POST',
    cookie: alphaCookie,
  });
  assert.equal(suspendedRefresh.status, 401); // Revoked on suspension

  const suspendedLogin = await apiCall('/auth/login', {
    method: 'POST',
    body: { identifier: 'owner@alpha.test', password: 'AlphaOwnerStrong#1', companyCode: 'ALPHA' },
  });
  assert.equal(suspendedLogin.status, 403);
  assert.equal(suspendedLogin.data.code, 'TENANT_SUSPENDED');

  // Reactivate Alpha
  const reactivateAlpha = await apiCall(`/superadmin/tenants/${alphaTenant._id}/status`, {
    method: 'PATCH',
    token: saToken,
    body: { status: 'ACTIVE' },
  });
  assert.equal(reactivateAlpha.status, 200);

  // Audited impersonation requires audit reason >= 5 chars
  const badImp = await apiCall(`/superadmin/tenants/${alphaTenant._id}/impersonate`, {
    method: 'POST',
    token: saToken,
    body: { reason: 'hi' },
  });
  assert.equal(badImp.status, 400);

  const goodImp = await apiCall(`/superadmin/tenants/${alphaTenant._id}/impersonate`, {
    method: 'POST',
    token: saToken,
    body: { reason: 'Ticket #404 verify Alpha employees' },
  });
  assert.equal(goodImp.status, 200);
  assert.equal(goodImp.data.impersonation.active, true);
  assert.equal(goodImp.data.tenant.companyCode, 'ALPHA');
  const impToken = goodImp.data.token;

  const impEmployees = await apiCall('/employees', { token: impToken });
  assert.equal(impEmployees.status, 200);
  assert.equal(impEmployees.data.data.length, 2);

  // Exit support impersonation cleanly
  const exitImp = await apiCall('/auth/impersonation/exit', {
    method: 'POST',
    token: impToken,
  });
  assert.equal(exitImp.status, 200);

  // Verify Platform SuperAdmin refresh cookie still works cleanly
  const saRefresh = await apiCall('/auth/refresh', {
    method: 'POST',
    cookie: saCookie,
  });
  assert.equal(saRefresh.status, 200);
  assert.equal(saRefresh.data.user.isPlatformSuperAdmin, true);
});
