import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import api, {
  setAccessToken,
  refreshSessionToken,
  clearLegacyStorage,
} from '../api/axios';

const AuthContext = createContext(null);

const SESSION_ACTIVE_KEY = 'gridnest_session_active';
const REMEMBER_ME_KEY = 'gridnest_remember_me';

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [branding, setBranding] = useState(null);
  const [features, setFeatures] = useState(null);
  const [impersonation, setImpersonation] = useState(null);
  const [subscriptionWarning, setSubscriptionWarning] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const applySessionPayload = useCallback((payload = {}) => {
    setUser(payload.user || null);
    setTenant(payload.tenant || null);
    setBranding(payload.branding || null);
    setFeatures(payload.features || null);
    setImpersonation(payload.impersonation || null);
    setSubscriptionWarning(payload.subscriptionWarning || null);
  }, []);

  const clearSessionState = useCallback(() => {
    setAccessToken(null);
    setUser(null);
    setTenant(null);
    setBranding(null);
    setFeatures(null);
    setImpersonation(null);
    setSubscriptionWarning(null);
    try {
      sessionStorage.removeItem(SESSION_ACTIVE_KEY);
      localStorage.removeItem(REMEMBER_ME_KEY);
    } catch {}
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

      // Only restore session on page reload within the same tab, or if Remember Me was explicitly checked.
      let hasTabSession = false;
      let hasRememberMe = false;
      try {
        hasTabSession = sessionStorage.getItem(SESSION_ACTIVE_KEY) === '1';
        hasRememberMe = localStorage.getItem(REMEMBER_ME_KEY) === '1';
      } catch {}

      if (!hasTabSession && !hasRememberMe) {
        clearSessionState();
        setIsLoading(false);
        return;
      }

      const session = await refreshSessionToken();
      if (session?.user) {
        // Never persist Platform SuperAdmin across closed browser/tabs
        if (session.user.isPlatformSuperAdmin && !hasTabSession) {
          clearSessionState();
        } else {
          try {
            sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
          } catch {}
          applySessionPayload(session);
        }
      } else {
        clearSessionState();
      }
      setIsLoading(false);
    };

    initAuth();
  }, [applySessionPayload, clearSessionState]);

  const login = async (
    identifierOrEmail,
    password,
    companyCode = '',
    rememberMe = false,
    sessionAction = ''
  ) => {
    const res = await api.post('/auth/login', {
      email: identifierOrEmail,
      identifier: identifierOrEmail,
      password,
      rememberMe: Boolean(rememberMe),
      ...(sessionAction ? { sessionAction } : {}),
      ...(companyCode ? { companyCode } : {}),
    });
    if (res.data.success) {
      setAccessToken(res.data.token);
      applySessionPayload(res.data);
      try {
        sessionStorage.setItem(SESSION_ACTIVE_KEY, '1');
        if (rememberMe && !res.data.user?.isPlatformSuperAdmin) {
          localStorage.setItem(REMEMBER_ME_KEY, '1');
        } else {
          localStorage.removeItem(REMEMBER_ME_KEY);
        }
      } catch {}
      clearLegacyStorage();
      return {
        success: true,
        user: res.data.user,
        tenant: res.data.tenant,
        subscriptionWarning: res.data.subscriptionWarning || null,
      };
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
        subscriptionWarning,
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
