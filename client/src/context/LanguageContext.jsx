import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { TRANSLATIONS } from '../i18n/translations';
import { useAuth } from './AuthContext';
import api from '../api/axios';

const LanguageContext = createContext(null);
const GUEST_LANG_KEY = 'gridnest_ui_lang';

export const LanguageProvider = ({ children }) => {
  const { isAuthenticated, user, tenant, refreshUser } = useAuth();
  const [guestLang, setGuestLang] = useState(() => {
    try {
      const saved = localStorage.getItem(GUEST_LANG_KEY);
      return saved === 'hi' ? 'hi' : 'en';
    } catch {
      return 'en';
    }
  });

  const resolvedLanguage = isAuthenticated
    ? user?.effectiveLanguage === 'hi' ||
      (user?.preferredLanguage === 'auto' && tenant?.defaultLanguage === 'hi')
      ? 'hi'
      : 'en'
    : guestLang;

  useEffect(() => {
    document.documentElement.lang = resolvedLanguage;
  }, [resolvedLanguage]);

  const setLanguage = useCallback(
    async (lang) => {
      const next = lang === 'hi' ? 'hi' : 'en';
      try {
        localStorage.setItem(GUEST_LANG_KEY, next);
      } catch {}
      setGuestLang(next);

      if (isAuthenticated) {
        try {
          await api.patch('/auth/preferences', { preferredLanguage: next });
          await refreshUser();
        } catch (err) {
          console.warn('Language preference sync failed:', err?.message);
        }
      }
    },
    [isAuthenticated, refreshUser]
  );

  const toggleLanguage = useCallback(() => {
    setLanguage(resolvedLanguage === 'en' ? 'hi' : 'en');
  }, [resolvedLanguage, setLanguage]);

  const t = useCallback(
    (key, fallback) => {
      const table = TRANSLATIONS[resolvedLanguage] || TRANSLATIONS.en;
      return table[key] || TRANSLATIONS.en[key] || fallback || key;
    },
    [resolvedLanguage]
  );

  return (
    <LanguageContext.Provider
      value={{
        language: resolvedLanguage,
        setLanguage,
        toggleLanguage,
        t,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
};

export const useLanguage = () => {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
};
