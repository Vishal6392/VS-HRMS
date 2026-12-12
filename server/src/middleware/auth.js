import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { getJwtSecret } from '../config/securityConfig.js';
import { attachTenantContext, COMPANY_ADMIN_ROLES, ROLES } from './tenantScope.js';

export const protect = async (req, res, next) => {
  let token = null;

  if (req.headers.authorization && req.headers.authorization.startsWith('Bearer')) {
    token = req.headers.authorization.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ success: false, message: 'Not authorized. No access token provided.' });
  }

  try {
    const decoded = jwt.verify(token, getJwtSecret());
    const user = await User.findById(decoded.id).populate('employee');

    if (!user) {
      return res.status(401).json({ success: false, message: 'User belonging to this token no longer exists.' });
    }

    if (!user.isActive) {
      return res.status(403).json({ success: false, message: 'Your account has been deactivated. Please contact HR.' });
    }

    if (
      user.passwordChangedAt &&
      decoded.iat &&
      decoded.iat * 1000 < user.passwordChangedAt.getTime() - 1000
    ) {
      return res.status(401).json({
        success: false,
        message: 'Session invalidated after password change. Please log in again.',
      });
    }

    if (user.sessionInvalidatedBefore) {
      const issuedAtMs = decoded.sidIssuedAt || (decoded.iat ? decoded.iat * 1000 : 0);
      if (issuedAtMs && issuedAtMs < user.sessionInvalidatedBefore.getTime()) {
        return res.status(401).json({
          success: false,
          code: 'SESSION_TAKEN_OVER',
          message: 'Logged out because your account signed in on another device.',
        });
      }
    }

    try {
      await attachTenantContext(req, user, decoded);
    } catch (tenantErr) {
      return res.status(tenantErr.statusCode || 403).json({
        success: false,
        code: tenantErr.code || 'TENANT_ACCESS_DENIED',
        message: tenantErr.message,
      });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ success: false, message: 'Invalid or expired token.' });
  }
};

export const requireRole = (...roles) => {
  return (req, res, next) => {
    const effectiveRole = req.effectiveAccessRole || req.user?.accessRole || req.user?.role;
    const isAdminAliasMatch =
      roles.includes('admin') &&
      (req.user?.role === 'admin' ||
        COMPANY_ADMIN_ROLES.includes(effectiveRole) ||
        effectiveRole === ROLES.PLATFORM_SUPERADMIN);
    const directMatch = req.user && (roles.includes(req.user.role) || roles.includes(effectiveRole));

    if (!req.user || (!directMatch && !isAdminAliasMatch)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden: Access restricted to [${roles.join(', ')}] role(s).`,
      });
    }
    next();
  };
};

export const requireSuperAdmin = (req, res, next) => {
  const superAdminEmail = (process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
  const isSuper =
    req.isPlatformSuperAdmin === true ||
    req.user?.accessRole === ROLES.PLATFORM_SUPERADMIN ||
    req.user?.isSuperAdmin === true ||
    Boolean(
      superAdminEmail &&
        req.user?.role === 'admin' &&
        req.user?.email?.toLowerCase() === superAdminEmail
    );

  if (!isSuper) {
    return res.status(403).json({
      success: false,
      message: 'Forbidden: Access restricted to Super Admin only. Admins cannot access this resource.',
    });
  }
  next();
};
