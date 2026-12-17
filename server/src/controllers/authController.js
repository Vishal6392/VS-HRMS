import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Employee from '../models/Employee.js';
import Tenant from '../models/Tenant.js';
import RefreshToken from '../models/RefreshToken.js';
import PasswordResetOtp from '../models/PasswordResetOtp.js';
import { logAudit } from '../services/auditService.js';
import {
  ensureTenantSidecars,
  evaluateTenantSubscription,
  getSubscriptionWarning,
  normalizeCompanyCode,
} from '../utils/tenantBootstrap.js';
import { sendSubscriptionWarningEmailIfNeeded } from '../services/dailyDigestScheduler.js';
import { resolveAccessRole, ROLES } from '../middleware/tenantScope.js';
import { sendTemplatedEmail } from '../services/emailService.js';
import {
  getJwtSecret,
  getRefreshTokenSecret,
  isProduction,
  isPasswordAcceptable,
  sha256Hex,
  timingSafeHashEqual,
} from '../config/securityConfig.js';

export const REFRESH_COOKIE_NAME = 'gridnest_refresh_token';
const ACCESS_TOKEN_TTL = process.env.ACCESS_TOKEN_EXPIRES_IN || '15m';
const REFRESH_TOKEN_DAYS = Number(process.env.REFRESH_TOKEN_DAYS || 7);
const SESSION_ONLY_HOURS = Number(process.env.SESSION_ONLY_HOURS || 12);
const MAX_FAILED_ATTEMPTS = 5;
const LOCK_DURATION_MS = 15 * 60 * 1000;
const OTP_TTL_MS = 10 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;

const isUserSuperAdmin = (user) => resolveAccessRole(user) === ROLES.PLATFORM_SUPERADMIN;

export const serializeTenantSummary = (tenant) => {
  if (!tenant) return null;
  return {
    _id: tenant._id,
    name: tenant.name,
    slug: tenant.slug,
    companyCode: tenant.companyCode,
    status: tenant.status,
    planCode: tenant.planCode,
    limits: tenant.limits,
    subscription: tenant.subscription || null,
    defaultLanguage: tenant.defaultLanguage || 'en',
  };
};

export const serializeBrandingSummary = (branding, features = null) => {
  if (!branding) {
    return {
      appName: 'GridNest HRMS',
      logoUrl: '',
      primaryColor: '#0269D9',
      accentColor: '#0F172A',
      loginTagline: 'Smarter Workforce. Better Management.',
      emailHeaderText: 'GridNest HRMS',
      showPoweredByGridNest: true,
    };
  }
  const whiteLabelAllowed = features ? features.allowWhiteLabel === true : true;
  return {
    appName: branding.appName,
    logoUrl: branding.logoUrl || '',
    primaryColor: branding.primaryColor || '#4F46E5',
    accentColor: branding.accentColor || '#0F172A',
    loginTagline: branding.loginTagline || '',
    emailHeaderText: branding.emailHeaderText || '',
    showPoweredByGridNest: !whiteLabelAllowed ? true : branding.showPoweredByGridNest !== false,
  };
};

export const serializeFeaturesSummary = (features) => {
  if (!features) return null;
  return {
    leaveManagement: features.leaveManagement !== false,
    mobilePunch: features.mobilePunch !== false,
    payroll: features.payroll !== false,
    whatsappAlerts: features.whatsappAlerts === true,
    biometricSync: features.biometricSync !== false,
    selfieVerification: features.selfieVerification !== false,
    faceRecognition: features.faceRecognition === true,
    geofenceVerification: features.geofenceVerification !== false,
    locationQrPunch: features.locationQrPunch !== false,
    bilingualUi: features.bilingualUi !== false,
    customReports: features.customReports !== false,
    allowWhiteLabel: features.allowWhiteLabel === true,
  };
};

export const formatUserResponse = (user, { tenant = null, impersonation = null } = {}) => {
  const actualRole = resolveAccessRole(user);
  const isPlatform = actualRole === ROLES.PLATFORM_SUPERADMIN;
  const effectiveRole = impersonation?.active ? ROLES.OWNER : actualRole;
  const preferredLang = user.preferredLanguage || 'auto';
  const effectiveLanguage =
    preferredLang === 'en' || preferredLang === 'hi'
      ? preferredLang
      : tenant?.defaultLanguage || 'en';

  const fullName =
    isPlatform && !impersonation?.active
      ? process.env.SUPERADMIN_NAME || user.name || 'Platform Super Admin'
      : user.name || (user.employee ? user.employee.fullName : user.email);

  return {
    _id: user._id,
    email: user.email,
    role: user.role,
    accessRole: effectiveRole,
    actualAccessRole: actualRole,
    isSuperAdmin: isPlatform,
    isPlatformSuperAdmin: isPlatform,
    adminType: isPlatform
      ? 'superadmin'
      : user.adminType === 'superadmin'
      ? 'superadmin'
      : user.role === 'admin'
      ? 'admin'
      : null,
    tenantId: tenant?._id || user.tenantId || null,
    managedLocationIds: user.managedLocationIds || [],
    preferredLanguage: preferredLang,
    effectiveLanguage,
    mustChangePassword: Boolean(user.mustChangePassword),
    fullName,
    employee: user.employee,
  };
};

export const generateAccessToken = (userId, extraClaims = {}, expiresIn = ACCESS_TOKEN_TTL) => {
  return jwt.sign(
    { id: userId, sidIssuedAt: Date.now(), ...extraClaims },
    getJwtSecret(),
    { expiresIn }
  );
};

const summarizeUserAgent = (ua = '') => {
  const s = String(ua || '');
  if (!s) return 'Unknown Device';
  const browser = s.includes('Edg')
    ? 'Edge'
    : s.includes('Chrome')
    ? 'Chrome'
    : s.includes('Firefox')
    ? 'Firefox'
    : s.includes('Safari')
    ? 'Safari'
    : 'Browser';
  const os = s.includes('Windows')
    ? 'Windows'
    : s.includes('Android')
    ? 'Android'
    : s.includes('iPhone') || s.includes('iPad')
    ? 'iOS'
    : s.includes('Mac')
    ? 'macOS'
    : 'Device';
  return `${browser} on ${os}`;
};

/**
 * Shared credential lookup helper supporting optional companyCode disambiguation.
 */
const resolveUserByCredentialsIdentifier = async (identifier, companyCode = '') => {
  const cleanId = String(identifier || '').trim();
  const lowerEmail = cleanId.toLowerCase();
  const upperEmpId = cleanId.toUpperCase();
  const normalizedCode = normalizeCompanyCode(companyCode);

  if (normalizedCode) {
    const tenant = await Tenant.findOne({ companyCode: normalizedCode });
    if (!tenant) {
      return { user: null, tenant: null, reason: 'TENANT_CODE_NOT_FOUND' };
    }

    let user = await User.findOne({ tenantId: tenant._id, email: lowerEmail }).populate({
      path: 'employee',
      populate: { path: 'assignedShift' },
    });

    if (!user) {
      const emp = await Employee.findOne({ tenantId: tenant._id, employeeId: upperEmpId });
      if (emp?.user) {
        user = await User.findOne({ _id: emp.user, tenantId: tenant._id }).populate({
          path: 'employee',
          populate: { path: 'assignedShift' },
        });
      }
    }

    return { user, tenant };
  }

  // Without companyCode: check email across users, or employeeId across employees
  let candidates = await User.find({ email: lowerEmail }).populate({
    path: 'employee',
    populate: { path: 'assignedShift' },
  });

  if (candidates.length === 0) {
    const empMatches = await Employee.find({ employeeId: upperEmpId }).select('user').lean();
    const userIds = empMatches.map((e) => e.user).filter(Boolean);
    if (userIds.length > 0) {
      candidates = await User.find({ _id: { $in: userIds } }).populate({
        path: 'employee',
        populate: { path: 'assignedShift' },
      });
    }
  }

  if (candidates.length === 0) {
    return { user: null, tenant: null };
  }

  if (candidates.length > 1) {
    return { user: null, ambiguous: true };
  }

  const resolvedUser = candidates[0];
  const resolvedTenant = resolvedUser.tenantId ? await Tenant.findById(resolvedUser.tenantId) : null;
  return { user: resolvedUser, tenant: resolvedTenant };
};

const loadTenantPayloadForUser = async (user, prefetchedTenant = null) => {
  if (!user || isUserSuperAdmin(user) || !user.tenantId) {
    return { tenant: null, branding: null, features: null };
  }
  const tenant = prefetchedTenant || (await Tenant.findById(user.tenantId));
  if (!tenant) {
    return { tenant: null, branding: null, features: null };
  }
  const { branding, features } = await ensureTenantSidecars(tenant);
  return { tenant, branding, features };
};

const getRefreshCookieOptions = (includeMaxAge = true, rememberMe = false) => {
  const opts = {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction(),
    path: '/api/auth',
  };
  // Only persist cookie on disk if user explicitly opted into Remember Me; otherwise use a browser-session cookie
  if (includeMaxAge && rememberMe) {
    opts.maxAge = REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000;
  }
  return opts;
};

const issueRefreshToken = async (userId, req, rememberMe = false) => {
  const jti = crypto.randomBytes(24).toString('hex');
  const ttlMs = rememberMe
    ? REFRESH_TOKEN_DAYS * 24 * 60 * 60 * 1000
    : SESSION_ONLY_HOURS * 60 * 60 * 1000;
  const rawToken = jwt.sign({ id: userId, jti, rm: Boolean(rememberMe) }, getRefreshTokenSecret(), {
    expiresIn: rememberMe ? `${REFRESH_TOKEN_DAYS}d` : `${SESSION_ONLY_HOURS}h`,
  });
  const tokenHash = sha256Hex(rawToken);
  const expiresAt = new Date(Date.now() + ttlMs);

  await RefreshToken.create({
    user: userId,
    tokenHash,
    expiresAt,
    createdByIp: req.ip || '',
    userAgent: (req.headers['user-agent'] || '').slice(0, 200),
  });

  return { rawToken, tokenHash };
};

export const login = async (req, res) => {
  try {
    const {
      email,
      password,
      identifier,
      companyCode,
      rememberMe = false,
      sessionAction = '',
    } = req.body;
    const loginQuery = (identifier || email || '').trim();

    if (!loginQuery || !password) {
      return res.status(400).json({ success: false, message: 'Please provide both email/employee ID and password.' });
    }

    const lookup = await resolveUserByCredentialsIdentifier(loginQuery, companyCode);

    if (lookup.ambiguous) {
      return res.status(409).json({
        success: false,
        code: 'COMPANY_CODE_REQUIRED',
        message: 'Multiple companies match this login ID. Please enter your Company Code.',
      });
    }

    const user = lookup.user;
    if (!user) {
      return res.status(401).json({ success: false, message: 'Invalid email/employee ID or password.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Your account is currently deactivated.' });
    }

    if (user.isLocked()) {
      const minsLeft = Math.ceil((user.lockUntil.getTime() - Date.now()) / 60000);
      return res.status(423).json({
        success: false,
        message: `Account temporarily locked after repeated failed attempts. Try again in ${minsLeft} minute(s).`,
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (user.failedLoginAttempts >= MAX_FAILED_ATTEMPTS) {
        user.lockUntil = new Date(Date.now() + LOCK_DURATION_MS);
      }
      await user.save();

      return res.status(401).json({ success: false, message: 'Invalid email/employee ID or password.' });
    }

    const { tenant, branding, features } = await loadTenantPayloadForUser(user, lookup.tenant);

    if (!isUserSuperAdmin(user)) {
      if (!tenant) {
        return res.status(403).json({
          success: false,
          code: 'NO_TENANT_ASSIGNED',
          message: 'Account is not linked to an active company workspace.',
        });
      }
      if (tenant.status === 'SUSPENDED') {
        return res.status(403).json({
          success: false,
          code: 'TENANT_SUSPENDED',
          message: tenant.suspendedReason || 'Company workspace is suspended. Contact platform administrator.',
        });
      }
      const subCheck = await evaluateTenantSubscription(tenant);
      if (subCheck.expired) {
        return res.status(403).json({
          success: false,
          code: 'SUBSCRIPTION_EXPIRED',
          message: subCheck.message,
        });
      }
    }

    const nowMs = Date.now();
    const isSuper = isUserSuperAdmin(user);

    if (isSuper) {
      // Platform SuperAdmin is strictly single-session: auto-revoke prior sessions
      await RefreshToken.updateMany(
        { user: user._id, revokedAt: null },
        { $set: { revokedAt: new Date(nowMs) } }
      );
      user.sessionInvalidatedBefore = new Date(nowMs - 1);
    } else {
      const normalizedAction = String(sessionAction || '').toUpperCase().trim();
      if (normalizedAction !== 'KEEP_BOTH' && normalizedAction !== 'TAKEOVER') {
        const activeSessions = await RefreshToken.find({
          user: user._id,
          revokedAt: null,
          expiresAt: { $gt: new Date(nowMs) },
        })
          .select('createdByIp userAgent createdAt')
          .sort({ createdAt: -1 })
          .limit(5)
          .lean();

        if (activeSessions.length > 0) {
          return res.status(409).json({
            success: false,
            code: 'ACTIVE_SESSION_EXISTS',
            message: 'This account is already logged in on another device.',
            activeSessionsCount: activeSessions.length,
            activeSessions: activeSessions.map((s) => ({
              ip: s.createdByIp || 'Unknown IP',
              device: summarizeUserAgent(s.userAgent),
              startedAt: s.createdAt,
            })),
          });
        }
      } else if (normalizedAction === 'TAKEOVER') {
        await RefreshToken.updateMany(
          { user: user._id, revokedAt: null },
          { $set: { revokedAt: new Date(nowMs) } }
        );
        user.sessionInvalidatedBefore = new Date(nowMs - 1);
      }
    }

    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    user.lastLogin = new Date(nowMs);
    await user.save();

    const allowRemember = Boolean(rememberMe) && !isSuper;
    const token = generateAccessToken(user._id, { sidIssuedAt: nowMs });
    const { rawToken: refreshToken } = await issueRefreshToken(user._id, req, allowRemember);
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions(true, allowRemember));

    if (user.role === 'admin') {
      await logAudit({
        req,
        tenantId: tenant?._id || null,
        performedBy: user._id,
        performedByName: user.employee ? user.employee.fullName : user.email,
        action: 'ADMIN_LOGIN',
        details: `Admin logged in from IP: ${req.ip || 'unknown'}`,
      });
    }

    const subscriptionWarning =
      !isSuper && tenant && ['OWNER', 'HR_ADMIN'].includes(resolveAccessRole(user))
        ? getSubscriptionWarning(tenant)
        : null;

    if (subscriptionWarning && process.env.NODE_ENV !== 'test') {
      sendSubscriptionWarningEmailIfNeeded(tenant).catch(() => {});
    }

    res.json({
      success: true,
      message: 'Login successful',
      token,
      user: formatUserResponse(user, { tenant }),
      tenant: serializeTenantSummary(tenant),
      branding: tenant ? serializeBrandingSummary(branding, features) : serializeBrandingSummary(null),
      features: serializeFeaturesSummary(features),
      subscriptionWarning,
      impersonation: null,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const refreshAccessToken = async (req, res) => {
  try {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawRefresh) {
      return res.status(401).json({ success: false, message: 'No refresh session found.' });
    }

    let decoded;
    try {
      decoded = jwt.verify(rawRefresh, getRefreshTokenSecret());
    } catch {
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      return res.status(401).json({ success: false, message: 'Invalid or expired refresh session.' });
    }

    const tokenHash = sha256Hex(rawRefresh);
    const stored = await RefreshToken.findOne({ tokenHash });

    if (!stored) {
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      return res.status(401).json({ success: false, message: 'Refresh session not recognized.' });
    }

    // Reuse detection: if an already-revoked token is replayed, revoke all tokens for this user
    if (stored.revokedAt) {
      await RefreshToken.updateMany({ user: stored.user, revokedAt: null }, { $set: { revokedAt: new Date() } });
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      return res.status(401).json({ success: false, message: 'Refresh session revoked for security. Please log in again.' });
    }

    if (stored.expiresAt.getTime() <= Date.now()) {
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      return res.status(401).json({ success: false, message: 'Refresh session expired.' });
    }

    const user = await User.findById(decoded.id).populate({
      path: 'employee',
      populate: { path: 'assignedShift' },
    });

    if (!user || !user.isActive) {
      await RefreshToken.updateMany({ user: stored.user, revokedAt: null }, { $set: { revokedAt: new Date() } });
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      return res.status(401).json({ success: false, message: 'Account unavailable.' });
    }

    if (user.passwordChangedAt && decoded.iat && decoded.iat * 1000 < user.passwordChangedAt.getTime() - 1000) {
      stored.revokedAt = new Date();
      await stored.save();
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      return res.status(401).json({ success: false, message: 'Session invalidated after password update.' });
    }

    const { tenant, branding, features } = await loadTenantPayloadForUser(user);
    if (!isUserSuperAdmin(user) && tenant?.status === 'SUSPENDED') {
      await RefreshToken.updateMany({ user: stored.user, revokedAt: null }, { $set: { revokedAt: new Date() } });
      res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
      return res.status(403).json({
        success: false,
        code: 'TENANT_SUSPENDED',
        message: tenant.suspendedReason || 'Company workspace is suspended.',
      });
    }
    if (!isUserSuperAdmin(user) && tenant) {
      const subCheck = await evaluateTenantSubscription(tenant);
      if (subCheck.expired) {
        await RefreshToken.updateMany({ user: stored.user, revokedAt: null }, { $set: { revokedAt: new Date() } });
        res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
        return res.status(403).json({
          success: false,
          code: 'SUBSCRIPTION_EXPIRED',
          message: subCheck.message,
        });
      }
    }

    // Rotate refresh token preserving session-only vs remember-me mode
    const allowRemember = Boolean(decoded.rm) && !isUserSuperAdmin(user);
    const { rawToken: nextRefresh, tokenHash: nextHash } = await issueRefreshToken(
      user._id,
      req,
      allowRemember
    );
    stored.revokedAt = new Date();
    stored.replacedByTokenHash = nextHash;
    await stored.save();

    const accessToken = generateAccessToken(user._id);
    res.cookie(REFRESH_COOKIE_NAME, nextRefresh, getRefreshCookieOptions(true, allowRemember));

    const subscriptionWarning =
      !isUserSuperAdmin(user) && tenant && ['OWNER', 'HR_ADMIN'].includes(resolveAccessRole(user))
        ? getSubscriptionWarning(tenant)
        : null;

    res.json({
      success: true,
      token: accessToken,
      user: formatUserResponse(user, { tenant }),
      tenant: serializeTenantSummary(tenant),
      branding: tenant ? serializeBrandingSummary(branding, features) : serializeBrandingSummary(null),
      features: serializeFeaturesSummary(features),
      subscriptionWarning,
      impersonation: null,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const logout = async (req, res) => {
  try {
    const rawRefresh = req.cookies?.[REFRESH_COOKIE_NAME];
    if (rawRefresh) {
      await RefreshToken.findOneAndUpdate(
        { tokenHash: sha256Hex(rawRefresh), revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }
    res.clearCookie(REFRESH_COOKIE_NAME, getRefreshCookieOptions(false));
    res.json({ success: true, message: 'Logged out successfully.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const GENERIC_OTP_RESPONSE =
  'If an eligible account matches this Email or Employee ID, a 6-digit verification code has been issued (valid for 10 minutes).';

export const requestForgotPasswordOtp = async (req, res) => {
  try {
    const cleanId = String(req.body.identifier || '').trim();
    const companyCode = req.body.companyCode || '';
    if (!cleanId) {
      return res.status(400).json({ success: false, message: 'Please provide your Email or Employee ID.' });
    }

    const lookup = await resolveUserByCredentialsIdentifier(cleanId, companyCode);
    if (lookup.ambiguous) {
      return res.status(409).json({
        success: false,
        code: 'COMPANY_CODE_REQUIRED',
        message: 'Multiple companies match this login ID. Please enter your Company Code.',
      });
    }

    const user = lookup.user;
    const tenant = lookup.tenant;

    // Do not leak existence or role; Platform SuperAdmin is managed via env vars
    if (
      !user ||
      !user.isActive ||
      isUserSuperAdmin(user) ||
      (tenant && tenant.status === 'SUSPENDED')
    ) {
      return res.json({ success: true, message: GENERIC_OTP_RESPONSE });
    }

    // Invalidate prior unused OTPs for this user
    await PasswordResetOtp.updateMany(
      { user: user._id, usedAt: null },
      { $set: { usedAt: new Date() } }
    );

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpHash = sha256Hex(`${getJwtSecret()}:${user._id}:${otp}`);

    await PasswordResetOtp.create({
      user: user._id,
      otpHash,
      expiresAt: new Date(Date.now() + OTP_TTL_MS),
      requestedByIp: req.ip || '',
    });

    if (!isProduction()) {
      console.log(`🔑 [DEV/TEST OTP] Password reset code for ${user.email}: ${otp}`);
    }
    if (process.env.NODE_ENV === 'test') {
      globalThis.__gridnestTestLastOtp = { userId: String(user._id), email: user.email, otp };
    }

    // Dispatch transactional OTP email (EN/HI based on user/tenant preference)
    let branding = null;
    if (tenant) {
      const sidecars = await ensureTenantSidecars(tenant);
      branding = sidecars.branding;
    }
    const lang =
      user.preferredLanguage === 'hi' || (user.preferredLanguage === 'auto' && tenant?.defaultLanguage === 'hi')
        ? 'hi'
        : 'en';

    await sendTemplatedEmail({
      tenantId: user.tenantId || null,
      to: user.email,
      templateKey: 'OTP_RESET',
      language: lang,
      branding,
      companyName: tenant?.name || 'GridNest HRMS',
      data: {
        fullName: user.employee?.fullName || user.name || user.email,
        otp,
      },
      metadata: { userId: String(user._id) },
    });

    return res.json({ success: true, message: GENERIC_OTP_RESPONSE });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const verifyForgotPassword = async (req, res) => {
  try {
    const cleanId = String(req.body.identifier || '').trim();
    const cleanOtp = String(req.body.otp || '').trim();
    const companyCode = req.body.companyCode || '';

    if (!cleanId || !cleanOtp) {
      return res.status(400).json({
        success: false,
        message: 'Please provide your Email/Employee ID and the 6-digit OTP code.',
      });
    }

    const lookup = await resolveUserByCredentialsIdentifier(cleanId, companyCode);
    if (lookup.ambiguous) {
      return res.status(409).json({
        success: false,
        code: 'COMPANY_CODE_REQUIRED',
        message: 'Multiple companies match this login ID. Please enter your Company Code.',
      });
    }

    const user = lookup.user;
    if (!user || !user.isActive || isUserSuperAdmin(user)) {
      return res.status(400).json({ success: false, message: 'Invalid or expired verification code.' });
    }

    const record = await PasswordResetOtp.findOne({
      user: user._id,
      usedAt: null,
      expiresAt: { $gt: new Date() },
    }).sort({ createdAt: -1 });

    if (!record || record.attempts >= record.maxAttempts) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification code. Please request a new code.',
      });
    }

    const expectedHash = sha256Hex(`${getJwtSecret()}:${user._id}:${cleanOtp}`);
    const matched = timingSafeHashEqual(expectedHash, record.otpHash);

    if (!matched) {
      record.attempts += 1;
      await record.save();
      return res.status(400).json({ success: false, message: 'Invalid or expired verification code.' });
    }

    const resetToken = crypto.randomBytes(32).toString('hex');
    record.resetTokenHash = sha256Hex(`${getJwtSecret()}:${resetToken}`);
    record.resetTokenExpiresAt = new Date(Date.now() + RESET_TOKEN_TTL_MS);
    await record.save();

    const emp = user.employee;
    res.json({
      success: true,
      message: 'OTP verified. You may now set a new password.',
      resetToken,
      user: {
        fullName: emp ? emp.fullName : user.email,
        employeeId: emp ? emp.employeeId : 'USER',
        department: emp ? emp.department : 'Staff',
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const resetForgotPassword = async (req, res) => {
  try {
    const { resetToken, newPassword } = req.body;

    if (!resetToken || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'A valid reset token and new password are required.',
      });
    }

    const pwCheck = isPasswordAcceptable(newPassword);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    const tokenHash = sha256Hex(`${getJwtSecret()}:${String(resetToken).trim()}`);
    const record = await PasswordResetOtp.findOne({
      resetTokenHash: tokenHash,
      usedAt: null,
      resetTokenExpiresAt: { $gt: new Date() },
    });

    if (!record) {
      return res.status(401).json({
        success: false,
        message: 'Invalid, expired, or already-used password reset token.',
      });
    }

    const user = await User.findById(record.user);
    if (!user || !user.isActive || user.role === 'admin' || isUserSuperAdmin(user)) {
      return res.status(403).json({
        success: false,
        message: 'Password reset not permitted for this account.',
      });
    }

    // Mark token consumed atomically before saving password
    record.usedAt = new Date();
    await record.save();

    user.password = newPassword;
    user.mustChangePassword = false;
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    await user.save();

    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });

    await logAudit({
      req,
      tenantId: user.tenantId || null,
      performedBy: user._id,
      performedByName: user.email,
      action: 'PASSWORD_RESET',
      details: `OTP-verified password reset completed for ${user.email}`,
    });

    res.json({
      success: true,
      message: 'Password successfully updated! You can now log in with your new password.',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user._id).populate({
      path: 'employee',
      populate: [
        { path: 'assignedShift' },
        { path: 'primaryLocationId', select: 'locationName locationCode locationType' },
        { path: 'reportingManagerId', select: 'fullName employeeId' },
      ],
    });

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    const tenant = req.tenant || null;
    const branding = req.branding || null;
    const features = req.features || null;

    const subscriptionWarning =
      !isUserSuperAdmin(user) && tenant && ['OWNER', 'HR_ADMIN'].includes(resolveAccessRole(user))
        ? getSubscriptionWarning(tenant)
        : null;

    res.json({
      success: true,
      user: formatUserResponse(user, { tenant, impersonation: req.impersonation }),
      tenant: serializeTenantSummary(tenant),
      branding: tenant ? serializeBrandingSummary(branding, features) : serializeBrandingSummary(null),
      features: serializeFeaturesSummary(features),
      subscriptionWarning,
      impersonation: req.impersonation || null,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updatePreferences = async (req, res) => {
  try {
    const { preferredLanguage } = req.body;
    if (!['auto', 'en', 'hi'].includes(preferredLanguage)) {
      return res.status(400).json({
        success: false,
        message: "preferredLanguage must be 'auto', 'en', or 'hi'.",
      });
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      { $set: { preferredLanguage } },
      { new: true }
    ).populate({
      path: 'employee',
      populate: [
        { path: 'assignedShift' },
        { path: 'primaryLocationId', select: 'locationName locationCode locationType' },
      ],
    });

    res.json({
      success: true,
      message: 'Language preference updated.',
      user: formatUserResponse(user, { tenant: req.tenant, impersonation: req.impersonation }),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const exitImpersonation = async (req, res) => {
  try {
    if (!req.impersonation?.active) {
      return res.status(400).json({ success: false, message: 'Not currently in a support impersonation session.' });
    }

    await logAudit({
      req,
      tenantId: req.impersonation.tenantId,
      performedBy: req.user._id,
      performedByName: req.user.email,
      action: 'END_TENANT_IMPERSONATION',
      targetModel: 'Tenant',
      targetId: req.impersonation.tenantId,
      targetIdentifier: req.impersonation.companyCode,
      details: `Platform SuperAdmin exited support impersonation for ${req.impersonation.companyName}`,
    });

    res.json({
      success: true,
      message: 'Exited support impersonation session.',
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ success: false, message: 'Please provide current and new password.' });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from your current password.',
      });
    }

    const pwCheck = isPasswordAcceptable(newPassword);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    if (isUserSuperAdmin(req.user)) {
      return res.status(403).json({
        success: false,
        message: 'SuperAdmin password is managed directly via Environment Variables (SUPERADMIN_PASSWORD).',
      });
    }

    const user = await User.findById(req.user._id).populate({
      path: 'employee',
      populate: { path: 'assignedShift' },
    });
    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(400).json({ success: false, message: 'Current password is incorrect.' });
    }

    user.password = newPassword;
    user.mustChangePassword = false;
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    await user.save();

    // Rotate session so active user stays signed in cleanly after forced password update
    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    const accessToken = generateAccessToken(user._id);
    const { rawToken: nextRefresh } = await issueRefreshToken(user._id, req);
    res.cookie(REFRESH_COOKIE_NAME, nextRefresh, getRefreshCookieOptions());

    const { tenant, branding, features } = await loadTenantPayloadForUser(user, req.tenant);

    res.json({
      success: true,
      message: 'Password updated successfully.',
      token: accessToken,
      user: formatUserResponse(user, { tenant }),
      tenant: serializeTenantSummary(tenant),
      branding: tenant ? serializeBrandingSummary(branding, features) : serializeBrandingSummary(null),
      features: serializeFeaturesSummary(features),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
