import axios from 'axios';

const isDemoMockEnabled = import.meta.env.VITE_ENABLE_DEMO_MOCK === 'true';

// Short-lived access token lives ONLY in memory (never in localStorage).
let inMemoryAccessToken = null;
let refreshPromise = null;

export const setAccessToken = (token) => {
  inMemoryAccessToken = token || null;
};

export const getAccessToken = () => inMemoryAccessToken;

export const clearLegacyStorage = () => {
  try {
    localStorage.removeItem('hrms_token');
    localStorage.removeItem('hrms_user');
    localStorage.removeItem('gridnest_token');
  } catch {}
};

const api = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api',
  withCredentials: true,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use(
  async (config) => {
    if (inMemoryAccessToken) {
      config.headers.Authorization = `Bearer ${inMemoryAccessToken}`;
    }

    // Explicit opt-in demo mock adapter ONLY (never active in production builds by default)
    if (isDemoMockEnabled) {
      const { mockHandleRequest } = await import('./mockService');
      config.adapter = async (cfg) => {
        const mockRes = await mockHandleRequest(cfg);
        if (mockRes.status >= 200 && mockRes.status < 300) {
          return {
            data: mockRes.data,
            status: mockRes.status,
            statusText: 'OK',
            headers: {},
            config: cfg,
          };
        }
        const err = new Error(mockRes.data?.message || 'Demo Mock Error');
        err.response = { data: mockRes.data, status: mockRes.status };
        throw err;
      };
    }

    return config;
  },
  (error) => Promise.reject(error)
);

export const refreshSessionToken = async () => {
  if (!refreshPromise) {
    refreshPromise = axios
      .post('/api/auth/refresh', {}, { withCredentials: true })
      .then((res) => {
        if (res.data?.success && res.data?.token) {
          setAccessToken(res.data.token);
          return res.data;
        }
        setAccessToken(null);
        return null;
      })
      .catch(() => {
        setAccessToken(null);
        return null;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
};

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config || {};
    const status = error.response?.status;
    const reqUrl = String(originalRequest.url || '');

    const isAuthRoute =
      reqUrl.includes('/auth/login') ||
      reqUrl.includes('/auth/refresh') ||
      reqUrl.includes('/auth/logout');

    if (status === 401 && !originalRequest._retry && !isAuthRoute && !isDemoMockEnabled) {
      originalRequest._retry = true;
      const refreshed = await refreshSessionToken();
      if (refreshed?.token) {
        originalRequest.headers = originalRequest.headers || {};
        originalRequest.headers.Authorization = `Bearer ${refreshed.token}`;
        return api(originalRequest);
      }
      clearLegacyStorage();
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.href = '/login';
      }
    }

    return Promise.reject(error);
  }
);

export default api;
