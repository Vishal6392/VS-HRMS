import crypto from 'crypto';

const LEGACY_LEAKED_JWT_SECRET = 'vs_hrms_jwt_secret_production_key_2026_987654321';
const WEAK_PASSWORDS = new Set([
  'admin@123',
  'password@123',
  'emp@123',
  '123456',
  '12345678',
  'password',
  'qwerty',
]);

export const isProduction = () =>
  process.env.NODE_ENV === 'production' || Boolean(process.env.RENDER);

export const getJwtSecret = () => {
  const secret = (process.env.JWT_SECRET || '').trim();
  if (!secret || secret.length < 32 || secret === LEGACY_LEAKED_JWT_SECRET) {
    throw new Error(
      'FATAL CONFIG ERROR: JWT_SECRET must be set to a unique random secret of at least 32 characters (fallback secrets are disabled).'
    );
  }
  return secret;
};

export const getRefreshTokenSecret = () => {
  const secret = (process.env.REFRESH_TOKEN_SECRET || '').trim();
  if (!secret || secret.length < 32 || secret === getJwtSecret()) {
    throw new Error(
      'FATAL CONFIG ERROR: REFRESH_TOKEN_SECRET must be set to a unique random secret of at least 32 characters and differ from JWT_SECRET.'
    );
  }
  return secret;
};

export const isPasswordAcceptable = (password = '') => {
  const trimmed = String(password).trim();
  if (trimmed.length < 8) {
    return { valid: false, message: 'Password must be at least 8 characters long.' };
  }
  if (WEAK_PASSWORDS.has(trimmed.toLowerCase())) {
    return {
      valid: false,
      message: 'Please choose a stronger password instead of a common default password.',
    };
  }
  return { valid: true };
};

export const validateSecurityEnv = () => {
  getJwtSecret();
  getRefreshTokenSecret();

  if (isProduction()) {
    if (!process.env.MONGODB_URI || !process.env.MONGODB_URI.trim()) {
      throw new Error('FATAL CONFIG ERROR: MONGODB_URI is required in production.');
    }
    const adminEmail = (process.env.SUPERADMIN_EMAIL || '').trim();
    const adminPassword = (process.env.SUPERADMIN_PASSWORD || '').trim();
    if (!adminEmail || !adminPassword) {
      throw new Error(
        'FATAL CONFIG ERROR: SUPERADMIN_EMAIL and SUPERADMIN_PASSWORD must be configured explicitly in production.'
      );
    }
    const pwCheck = isPasswordAcceptable(adminPassword);
    if (!pwCheck.valid) {
      throw new Error(`FATAL CONFIG ERROR: SUPERADMIN_PASSWORD rejected (${pwCheck.message})`);
    }
  }
};

export const sha256Hex = (value) =>
  crypto.createHash('sha256').update(String(value)).digest('hex');

export const timingSafeHashEqual = (aHex, bHex) => {
  const aBuf = Buffer.from(String(aHex || ''), 'hex');
  const bBuf = Buffer.from(String(bHex || ''), 'hex');
  if (aBuf.length === 0 || aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
};
