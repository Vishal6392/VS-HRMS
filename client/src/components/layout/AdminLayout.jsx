import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Clock,
  CalendarDays,
  CalendarCheck,
  FileBarChart,
  History,
  LogOut,
  Building2,
  Menu,
  X,
  MapPin,
  Shield,
  UserCog,
  Palette,
  Globe,
  AlertTriangle,
  ClipboardCheck,
  Fingerprint,
  BellRing,
  IndianRupee,
  Rocket,
  Download,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBrand } from '../../context/BrandContext';
import { useLanguage } from '../../context/LanguageContext';
import NotificationBell from '../common/NotificationBell';
import { APK_DOWNLOAD_URL, getDeviceAppEnvironment } from '../../utils/appInstall';

export const AdminLayout = () => {
  const {
    user,
    tenant,
    features,
    accessRole,
    isOwnerOrHR,
    impersonation,
    subscriptionWarning,
    exitImpersonation,
    logout,
  } = useAuth();
  const { branding } = useBrand();
  const { language, toggleLanguage, t } = useLanguage();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const handleExitImpersonation = async () => {
    const ok = await exitImpersonation();
    navigate(ok ? '/superadmin' : '/login');
  };

  const roleBadgeLabel =
    accessRole === 'OWNER'
      ? t('roleOwner')
      : accessRole === 'AREA_MANAGER'
      ? t('roleAreaManager')
      : t('roleHrAdmin');

  const navLinks = [
    { label: t('overviewDashboard'), to: '/admin/dashboard', icon: LayoutDashboard },
    { label: t('employeesMaster'), to: '/admin/employees', icon: Users },
    { label: t('shiftMaster'), to: '/admin/shifts', icon: Clock },
    { label: t('shiftRoster'), to: '/admin/roster', icon: CalendarDays },
    { label: t('locationsGeofence'), to: '/admin/locations', icon: MapPin },
    { label: t('attendanceLive'), to: '/admin/attendance', icon: CalendarCheck },
    ...(features?.leaveManagement !== false
      ? [{ label: t('leaveApprovals'), to: '/admin/leaves', icon: ClipboardCheck }]
      : []),
    ...(features?.biometricSync
      ? [{ label: t('biometricDevices'), to: '/admin/biometrics', icon: Fingerprint }]
      : []),
    ...(isOwnerOrHR && features?.payroll
      ? [{ label: t('payrollMenu'), to: '/admin/payroll', icon: IndianRupee }]
      : []),
    ...(features?.customReports !== false
      ? [{ label: t('reportsExport'), to: '/admin/reports', icon: FileBarChart }]
      : []),
    ...(isOwnerOrHR
      ? [
          { label: t('setupWizard'), to: '/admin/setup-wizard', icon: Rocket },
          { label: t('notificationRules'), to: '/admin/notifications', icon: BellRing },
          { label: t('companySettings'), to: '/admin/company-settings', icon: Palette },
          { label: t('adminTeam'), to: '/admin/admins', icon: UserCog },
          { label: t('auditLogs'), to: '/admin/audit-logs', icon: History },
        ]
      : []),
  ];

  const portalTitle = branding?.appName || t('brandDefault');

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Mobile Top Bar */}
      <div className="md:hidden bg-slate-900 text-white px-4 h-16 flex items-center justify-between sticky top-0 z-40">
        <div className="flex items-center gap-2.5 truncate">
          {branding?.logoUrl ? (
            <img src={branding.logoUrl} alt={portalTitle} className="w-8 h-8 rounded-lg object-contain bg-white p-0.5" />
          ) : (
            <img src="/gridnest-mark.png" alt={portalTitle} className="w-8 h-8 rounded-lg object-contain bg-white p-0.5 shrink-0" />
          )}
          <span className="font-bold text-sm tracking-wide truncate">{portalTitle}</span>
        </div>
        <div className="flex items-center gap-2">
          <NotificationBell />
          <button
            type="button"
            onClick={toggleLanguage}
            className="px-2 py-1 rounded bg-slate-800 text-[11px] font-semibold text-slate-200"
          >
            {language === 'hi' ? 'हिं' : 'EN'}
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="p-2 text-slate-300 hover:text-white"
          >
            {mobileMenuOpen ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>
      </div>

      {/* Sidebar */}
      <aside
        className={`fixed md:sticky top-0 inset-y-0 left-0 z-40 w-64 bg-slate-900 text-slate-300 flex flex-col transition-transform duration-200 ease-in-out md:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-800">
          {branding?.logoUrl ? (
            <img src={branding.logoUrl} alt={portalTitle} className="w-9 h-9 rounded-xl object-contain bg-white p-1 shrink-0" />
          ) : (
            <img src="/gridnest-mark.png" alt={portalTitle} className="w-9 h-9 rounded-xl object-contain bg-white p-1 shrink-0 shadow-md" />
          )}
          <div className="truncate">
            <h1 className="text-sm font-bold text-white tracking-wide truncate">{portalTitle}</h1>
            <p className="text-[10px] text-slate-400 font-medium truncate">
              {tenant?.name || 'Workspace'} ({tenant?.companyCode || 'ADMIN'})
            </p>
          </div>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
          {navLinks.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-all ${
                    isActive
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'text-slate-400 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 bg-slate-950/40 space-y-2">
          <div className="flex items-center justify-between">
            <div className="truncate">
              <div className="text-xs font-semibold text-white truncate">
                {user?.fullName || user?.employee?.fullName || user?.email || 'Admin'}
              </div>
              <div className="text-[11px] text-emerald-400 flex items-center gap-1 mt-0.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {roleBadgeLabel}
              </div>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition-colors"
              title={t('logout')}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
          {(() => {
            const { isStandalone, isIos } = getDeviceAppEnvironment();
            if (isStandalone || isIos) return null;
            return (
              <a
                href={APK_DOWNLOAD_URL}
                download="GridNest-HRMS.apk"
                className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-slate-800 hover:bg-brand-600 text-slate-200 hover:text-white text-xs font-semibold transition-colors border border-slate-700"
              >
                <Download className="w-3.5 h-3.5" />
                Download Android App (.apk)
              </a>
            );
          })()}
          {branding?.showPoweredByGridNest !== false && (
            <div className="text-[10px] text-slate-500 pt-1 border-t border-slate-800/80 text-center">
              {t('poweredByGridNest')}
            </div>
          )}
        </div>
      </aside>

      {mobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-30 md:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Main Content Viewport */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {impersonation?.active && (
          <div className="bg-amber-500 text-slate-950 px-4 sm:px-8 py-2 text-xs font-semibold flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {t('supportModeBanner')}: <strong>{impersonation.companyName}</strong> ({impersonation.companyCode}) — {impersonation.reason}
              </span>
            </div>
            <button
              type="button"
              onClick={handleExitImpersonation}
              className="px-3 py-1 rounded-lg bg-slate-900 text-white hover:bg-slate-800 text-[11px] font-bold"
            >
              {t('exitSupportMode')}
            </button>
          </div>
        )}
        {subscriptionWarning?.expiringSoon && isOwnerOrHR && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 sm:px-8 py-2 text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              <strong>{subscriptionWarning.daysRemaining} day(s) left:</strong> {subscriptionWarning.message}
            </span>
          </div>
        )}

        <header className="hidden md:flex h-16 bg-white border-b border-slate-200 px-8 items-center justify-between shadow-xs">
          <div className="flex items-center gap-2.5">
            <h2 className="text-sm font-semibold text-slate-700">
              {tenant?.name || portalTitle}
            </h2>
            {tenant?.companyCode && (
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-semibold">
                {tenant.companyCode}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            <NotificationBell />
            <button
              type="button"
              onClick={toggleLanguage}
              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-xs font-semibold text-slate-700 flex items-center gap-1"
            >
              <Globe className="w-3.5 h-3.5 text-brand-600" />
              {language === 'hi' ? 'हिन्दी | EN' : 'EN | हिं'}
            </button>
            <span className="text-xs font-medium bg-slate-100 text-slate-600 px-3 py-1 rounded-full border border-slate-200">
              {roleBadgeLabel}
            </span>
            <button
              type="button"
              onClick={handleLogout}
              className="text-xs font-medium text-slate-500 hover:text-rose-600 flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t('signOut')}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export default AdminLayout;
