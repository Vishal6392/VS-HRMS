import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api, {
  setAccessToken,
  refreshSessionToken,
  clearLegacyStorage,
} from '../api/axios';

const AuthContext = createContext(null);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [branding, setBranding] = useState(null);
  const [features, setFeatures] = useState(null);
  const [impersonation, setImpersonation] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySessionPayload = useCallback((payload = {}) => {
    setUser(payload.user || null);
    setTenant(payload.tenant || null);
    setBranding(payload.branding || null);
    setFeatures(payload.features || null);
    setImpersonation(payload.impersonation || null);
  }, []);

  const clearSessionState = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setTenant(null);
    setBranding(null);
    setFeatures(null);
    setImpersonation(null);
    clearLegacyStorage();
  }, []);

  useEffect(() => {
    const initAuth = async () => {
      clearLegacyStorage();

      if (import.meta.env.VITE_ENABLE_DEMO_MOCK === 'true') {
        try {
          const demoRes = await api.get('/auth/me');
          if (demoRes.data?.success) {
            applySessionPayload(demoRes.data);
          }
        } catch {}
        setIsLoading(false);
        return;
      }

      const session = await refreshSessionToken();
      if (session?.user) {
        applySessionPayload(session);
      } else {
        clearSessionState();
      }
      setIsLoading(false);
    };

    initAuth();
  }, [applySessionPayload, clearSessionState]);

  const login = async (identifierOrEmail, password, companyCode = '') => {
    const res = await api.post('/auth/login', {
      email: identifierOrEmail,
      identifier: identifierOrEmail,
      password,
      ...(companyCode ? { companyCode } : {}),
    });
    if (res.data.success) {
      setAccessToken(res.data.token);
      applySessionPayload(res.data);
      clearLegacyStorage();
      return { success: true, user: res.data.user, tenant: res.data.tenant };
    }
    return { success: false, message: res.data.message };
  };

  const logout = async () => {
    try {
      await api.post('/auth/logout');
    } catch {}
    clearSessionState();
  };

  const refreshUser = useCallback(async () => {
    try {
      const res = await api.get('/auth/me');
      if (res.data.success) {
        applySessionPayload(res.data);
        return res.data.user;
      }
    } catch (err) {
      console.error('Failed to refresh user:', err.message);
    }
    return null;
  }, [applySessionPayload]);

  const completeForcedPasswordChange = (payload) => {
    if (payload?.token) setAccessToken(payload.token);
    if (payload?.user) {
      setUser(payload.user);
      if (payload.tenant !== undefined) setTenant(payload.tenant);
      if (payload.branding !== undefined) setBranding(payload.branding);
      if (payload.features !== undefined) setFeatures(payload.features);
    }
  };

  const startImpersonation = (payload) => {
    if (payload?.token) setAccessToken(payload.token);
    applySessionPayload(payload);
  };

  const exitImpersonation = async () => {
    try {
      await api.post('/auth/impersonation/exit');
    } catch {}
    const restored = await refreshSessionToken();
    if (restored?.user) {
      applySessionPayload(restored);
      return true;
    }
    clearSessionState();
    return false;
  };

  const updateTenantSession = (payload = {}) => {
    if (payload.tenant) setTenant(payload.tenant);
    if (payload.branding) setBranding(payload.branding);
    if (payload.features) setFeatures(payload.features);
  };

  const accessRole =
    user?.accessRole ||
    (user?.isSuperAdmin ? 'PLATFORM_SUPERADMIN' : user?.role === 'admin' ? 'HR_ADMIN' : 'EMPLOYEE');
  const isPlatformSuperAdmin = Boolean(
    (user?.isPlatformSuperAdmin || accessRole === 'PLATFORM_SUPERADMIN') && !impersonation?.active
  );
  const isCompanyAdmin = ['OWNER', 'HR_ADMIN', 'AREA_MANAGER'].includes(accessRole);
  const isOwnerOrHR = ['OWNER', 'HR_ADMIN'].includes(accessRole);

  return (
    <AuthContext.Provider
      value={{
        user,
        tenant,
        branding,
        features,
        impersonation,
        accessRole,
        isAuthenticated: !!user,
        isPlatformSuperAdmin,
        isOwner: accessRole === 'OWNER',
        isHRAdmin: accessRole === 'HR_ADMIN',
        isAreaManager: accessRole === 'AREA_MANAGER',
        isOwnerOrHR,
        isCompanyAdmin,
        isAdmin: isCompanyAdmin,
        isSuperAdmin: isOwnerOrHR || isPlatformSuperAdmin,
        isEmployee: accessRole === 'EMPLOYEE',
        mustChangePassword: Boolean(user?.mustChangePassword),
        isLoading,
        login,
        logout,
        refreshUser,
        completeForcedPasswordChange,
        startImpersonation,
        exitImpersonation,
        updateTenantSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
};
