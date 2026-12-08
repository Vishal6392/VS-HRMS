import React, { createContext, useContext, useEffect, useState } from 'react';
import { useAuth } from './AuthContext';

const BrandContext = createContext(null);

const DEFAULT_BRANDING = {
  appName: 'GridNest HRMS',
  logoUrl: '',
  primaryColor: '#4F46E5',
  accentColor: '#0F172A',
  loginTagline: 'Attendance & Workforce Management Portal',
  emailHeaderText: 'GridNest HRMS',
  showPoweredByGridNest: true,
};

const parseHexRgb = (hex = '#4F46E5') => {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9A-Fa-f]{6}$/.test(clean)) return [79, 70, 229];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
};

const mixRgb = ([r, g, b], [tr, tg, tb], ratio) => [
  Math.round(r + (tr - r) * ratio),
  Math.round(g + (tg - g) * ratio),
  Math.round(b + (tb - b) * ratio),
];

const applyBrandThemeVariables = (primaryColor = '#4F46E5') => {
  const base = parseHexRgb(primaryColor);
  const white = [255, 255, 255];
  const black = [15, 23, 42];

  const palette = {
    50: mixRgb(base, white, 0.9),
    100: mixRgb(base, white, 0.8),
    200: mixRgb(base, white, 0.65),
    500: mixRgb(base, white, 0.08),
    600: base,
    700: mixRgb(base, black, 0.2),
    800: mixRgb(base, black, 0.38),
    900: mixRgb(base, black, 0.56),
  };

  const root = document.documentElement;
  Object.entries(palette).forEach(([shade, rgb]) => {
    root.style.setProperty(`--brand-${shade}-rgb`, rgb.join(' '));
  });
};

export const BrandProvider = ({ children }) => {
  const { branding: sessionBranding, isAuthenticated } = useAuth();
  const [guestBranding, setGuestBranding] = useState(null);

  const activeBranding = isAuthenticated
    ? sessionBranding || DEFAULT_BRANDING
    : guestBranding || DEFAULT_BRANDING;

  useEffect(() => {
    applyBrandThemeVariables(activeBranding.primaryColor || '#4F46E5');
    document.title = activeBranding.appName || 'GridNest HRMS';
  }, [activeBranding.primaryColor, activeBranding.appName]);

  return (
    <BrandContext.Provider
      value={{
        branding: activeBranding,
        setGuestBranding,
        resetGuestBranding: () => setGuestBranding(null),
      }}
    >
      {children}
    </BrandContext.Provider>
  );
};

export const useBrand = () => {
  const ctx = useContext(BrandContext);
  if (!ctx) {
    throw new Error('useBrand must be used within a BrandProvider');
  }
  return ctx;
};
