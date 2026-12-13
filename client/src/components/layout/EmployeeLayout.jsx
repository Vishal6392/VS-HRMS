import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  CalendarCheck,
  Coffee,
  User,
  LogOut,
  Building2,
  Globe,
  CalendarOff,
  FileText,
  Smartphone,
  Download,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBrand } from '../../context/BrandContext';
import { useLanguage } from '../../context/LanguageContext';
import NotificationBell from '../common/NotificationBell';
import { APK_DOWNLOAD_URL, getDeviceAppEnvironment } from '../../utils/appInstall';

export const EmployeeLayout = () => {
  const { user, tenant, features, logout } = useAuth();
  const { branding } = useBrand();
  const { language, toggleLanguage, t } = useLanguage();
  const navigate = useNavigate();

  const [installPrompt, setInstallPrompt] = useState(null);
  const [showIosHint, setShowIosHint] = useState(false);
  const [showApkBanner, setShowApkBanner] = useState(false);
  const [dismissedInstall, setDismissedInstall] = useState(() => {
    try {
      return localStorage.getItem('gridnest_install_dismissed') === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    const { isStandalone, isIos } = getDeviceAppEnvironment();
    if (isStandalone) return;

    if (isIos) {
      setShowIosHint(true);
    } else {
      setShowApkBanner(true);
    }

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    return () => window.removeEventListener('beforeinstallprompt', onBeforeInstall);
  }, []);

  const handleInstallApp = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res?.outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const dismissInstallBanner = () => {
    setDismissedInstall(true);
    try {
      localStorage.setItem('gridnest_install_dismissed', '1');
    } catch {}
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const navItems = [
    { label: t('dashboard'), to: '/employee/dashboard', icon: LayoutDashboard },
    { label: t('attendance'), to: '/employee/attendance', icon: CalendarCheck },
    { label: t('breaks'), to: '/employee/breaks', icon: Coffee },
    ...(features?.leaveManagement !== false
      ? [{ label: t('leaves'), to: '/employee/leaves', icon: CalendarOff }]
      : []),
    ...(features?.payroll
      ? [{ label: t('payslips'), to: '/employee/payslips', icon: FileText }]
      : []),
    { label: t('profile'), to: '/employee/profile', icon: User },
  ];

  const portalTitle = branding?.appName || t('brandDefault');

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col pb-20 sm:pb-0">
      {/* Top Header */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-xs">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {branding?.logoUrl ? (
              <img
                src={branding.logoUrl}
                alt={portalTitle}
                className="w-10 h-10 rounded-xl object-contain bg-white p-1 border border-slate-200 shadow-xs"
              />
            ) : (
              <img
                src="/gridnest-mark.png"
                alt={portalTitle}
                className="w-10 h-10 rounded-xl object-contain bg-white p-1 border border-slate-200 shadow-xs"
              />
            )}
            <div>
              <div className="text-xs font-semibold uppercase tracking-wider text-brand-600">
                {portalTitle} {tenant?.companyCode ? `· ${tenant.companyCode}` : ''}
              </div>
              <h1 className="text-sm font-bold text-slate-900 leading-tight">
                {user?.employee?.fullName || t('employeePortal')}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <NotificationBell />
            <button
              type="button"
              onClick={toggleLanguage}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1"
            >
              <Globe className="w-3.5 h-3.5 text-brand-600" />
              {language === 'hi' ? 'हिं' : 'EN'}
            </button>

            <div className="text-right hidden sm:block">
              <div className="text-xs font-medium text-slate-800">
                {user?.employee?.department || 'Staff'}
              </div>
              <div className="text-[11px] text-slate-400">
                ID: {user?.employee?.employeeId || 'EMP'}
              </div>
            </div>

            <button
              type="button"
              onClick={handleLogout}
              className="p-2 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
              title={t('logout')}
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>
        {/* Navigation Pills (Mobile + Desktop) */}
        <div className="border-t border-slate-100 bg-slate-50/60">
          <nav className="max-w-5xl mx-auto px-3 sm:px-6 flex items-center gap-1 py-1.5 overflow-x-auto no-scrollbar">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                      isActive
                        ? 'bg-brand-600 text-white shadow-xs'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/70'
                    }`
                  }
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{item.label}</span>
                </NavLink>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Main Screen Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6">
        {!dismissedInstall && (installPrompt || showIosHint || showApkBanner) && (
          <div className="mb-4 bg-indigo-50 border border-indigo-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
            <div className="flex items-center gap-2.5 text-indigo-950">
              <Smartphone className="w-4 h-4 text-indigo-600 shrink-0" />
              {showIosHint ? (
                <span>
                  On iPhone/iPad: tap <strong>Share</strong> then <strong>&quot;Add to Home Screen&quot;</strong> to install.
                </span>
              ) : (
                <span>
                  Use <strong>{portalTitle}</strong> Android App on your phone for 1-tap attendance punch.
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {showApkBanner && (
                <a
                  href={APK_DOWNLOAD_URL}
                  download="GridNest-HRMS.apk"
                  className="inline-flex items-center gap-1 px-3 py-1 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download APK
                </a>
              )}
              {installPrompt && (
                <button
                  type="button"
                  onClick={handleInstallApp}
                  className="px-3 py-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold rounded-lg"
                >
                  Quick Install
                </button>
              )}
              <button
                type="button"
                onClick={dismissInstallBanner}
                className="p-1 text-indigo-400 hover:text-indigo-700"
                aria-label="Dismiss"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
        <Outlet />
      </main>

      {branding?.showPoweredByGridNest !== false && (
        <footer className="hidden sm:block text-center py-3 text-[11px] text-slate-400">
          {t('poweredByGridNest')}
        </footer>
      )}

      {/* Mobile Bottom Navigation Bar */}
      <nav className="fixed bottom-0 left-0 right-0 bg-white border-t border-slate-200 z-40 sm:hidden shadow-lg safe-bottom">
        <div className="flex items-center h-16 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex-1 min-w-[64px] flex flex-col items-center justify-center gap-1 px-1 text-[10px] font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'text-brand-600 font-semibold'
                      : 'text-slate-400 hover:text-slate-600'
                  }`
                }
              >
                <Icon className="w-5 h-5 shrink-0" />
                <span className="truncate max-w-[68px]">{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </nav>
    </div>
  );
};

export default EmployeeLayout;
