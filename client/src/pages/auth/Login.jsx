import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Lock,
  ArrowRight,
  AlertCircle,
  Building2,
  User,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  X,
  Globe,
  Hash,
  Smartphone,
  Download,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBrand } from '../../context/BrandContext';
import { useLanguage } from '../../context/LanguageContext';
import api from '../../api/axios';
import Button from '../../components/common/Button';
import { APK_DOWNLOAD_URL, getDeviceAppEnvironment } from '../../utils/appInstall';

export const Login = () => {
  const { login } = useAuth();
  const { branding, setGuestBranding, resetGuestBranding } = useBrand();
  const { language, toggleLanguage, t } = useLanguage();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [companyCode, setCompanyCode] = useState(() => (searchParams.get('company') || '').toUpperCase());
  const [requiresCompanyCode, setRequiresCompanyCode] = useState(false);
  const [companyPreviewName, setCompanyPreviewName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [activeSessionPrompt, setActiveSessionPrompt] = useState(null);
  const [expiryWarningPrompt, setExpiryWarningPrompt] = useState(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  const previewCompanyBranding = async (codeValue) => {
    const trimmed = String(codeValue || '').trim().toUpperCase();
    if (!trimmed) {
      setCompanyPreviewName('');
      resetGuestBranding();
      return;
    }
    try {
      const res = await api.get(`/public/branding?companyCode=${encodeURIComponent(trimmed)}`);
      if (res.data?.success && res.data?.found) {
        setGuestBranding(res.data.branding);
        setCompanyPreviewName(res.data.tenant?.name || trimmed);
      } else {
        setCompanyPreviewName('');
        resetGuestBranding();
      }
    } catch {
      setCompanyPreviewName('');
      resetGuestBranding();
    }
  };

  useEffect(() => {
    const initialCode = searchParams.get('company');
    if (initialCode) {
      previewCompanyBranding(initialCode);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Forgot Password Modal State
  const [isForgotModalOpen, setIsForgotModalOpen] = useState(false);
  const [forgotStep, setForgotStep] = useState(1); // 1: Request OTP, 2: Verify OTP, 3: New Password, 4: Success
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotResetToken, setForgotResetToken] = useState('');
  const [forgotInfoMessage, setForgotInfoMessage] = useState('');
  const [verifiedUser, setVerifiedUser] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [isForgotLoading, setIsForgotLoading] = useState(false);
  const [forgotError, setForgotError] = useState(null);
  const [forgotSuccessMessage, setForgotSuccessMessage] = useState(null);

  const submitLogin = async (sessionAction = '') => {
    if (!identifier || !password) {
      setErrorMessage('Please enter both Email/Employee ID and Password.');
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await login(identifier, password, companyCode.trim(), rememberMe, sessionAction);
      if (res.success) {
        setActiveSessionPrompt(null);
        if (res.user.mustChangePassword) {
          navigate('/change-password');
        } else if (res.user.isPlatformSuperAdmin) {
          navigate('/superadmin');
        } else if (res.user.role === 'admin') {
          if (res.subscriptionWarning?.expiringSoon) {
            setExpiryWarningPrompt(res.subscriptionWarning);
          } else {
            navigate('/admin/dashboard');
          }
        } else {
          navigate('/employee/dashboard');
        }
      } else {
        setErrorMessage(res.message || 'Invalid credentials.');
      }
    } catch (err) {
      if (err.response?.data?.code === 'ACTIVE_SESSION_EXISTS') {
        setActiveSessionPrompt({
          count: err.response.data.activeSessionsCount || 1,
          sessions: err.response.data.activeSessions || [],
        });
        return;
      }
      if (err.response?.data?.code === 'COMPANY_CODE_REQUIRED') {
        setRequiresCompanyCode(true);
      }
      setErrorMessage(
        err.response?.data?.message || err.message || 'Login failed. Please check server connection.'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await submitLogin('');
  };

  const openForgotModal = () => {
    setForgotIdentifier(identifier);
    setForgotOtp('');
    setForgotResetToken('');
    setForgotInfoMessage('');
    setVerifiedUser(null);
    setNewPassword('');
    setConfirmPassword('');
    setForgotError(null);
    setForgotSuccessMessage(null);
    setForgotStep(1);
    setIsForgotModalOpen(true);
  };

  const handleForgotRequestOtp = async (e) => {
    e.preventDefault();
    if (!forgotIdentifier.trim()) {
      setForgotError('Please enter your registered Email or Employee ID.');
      return;
    }

    setIsForgotLoading(true);
    setForgotError(null);

    try {
      const res = await api.post('/auth/forgot-password/request', {
        identifier: forgotIdentifier.trim(),
        ...(companyCode.trim() ? { companyCode: companyCode.trim() } : {}),
      });
      setForgotInfoMessage(
        res.data?.message || 'If an eligible account matches, a 6-digit verification code has been issued.'
      );
      setForgotStep(2);
    } catch (err) {
      if (err.response?.data?.code === 'COMPANY_CODE_REQUIRED') {
        setRequiresCompanyCode(true);
      }
      setForgotError(err.response?.data?.message || 'Unable to process request. Please try again.');
    } finally {
      setIsForgotLoading(false);
    }
  };

  const handleForgotVerify = async (e) => {
    e.preventDefault();
    if (!forgotIdentifier.trim() || !forgotOtp.trim()) {
      setForgotError('Please enter your 6-digit verification code.');
      return;
    }

    setIsForgotLoading(true);
    setForgotError(null);

    try {
      const res = await api.post('/auth/forgot-password/verify', {
        identifier: forgotIdentifier.trim(),
        otp: forgotOtp.trim(),
        ...(companyCode.trim() ? { companyCode: companyCode.trim() } : {}),
      });

      if (res.data.success && res.data.resetToken) {
        setForgotResetToken(res.data.resetToken);
        setVerifiedUser(res.data.user);
        setForgotStep(3);
      } else {
        setForgotError(res.data.message || 'Verification failed.');
      }
    } catch (err) {
      setForgotError(err.response?.data?.message || 'Invalid or expired verification code.');
    } finally {
      setIsForgotLoading(false);
    }
  };

  const handleForgotReset = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      setForgotError('Password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setForgotError('Passwords do not match.');
      return;
    }

    setIsForgotLoading(true);
    setForgotError(null);

    try {
      const res = await api.post('/auth/forgot-password/reset', {
        resetToken: forgotResetToken,
        newPassword,
      });

      if (res.data.success) {
        setForgotSuccessMessage(res.data.message || 'Password updated successfully!');
        setForgotStep(4);
        setIdentifier(forgotIdentifier.trim());
        setPassword('');
        setTimeout(() => {
          setIsForgotModalOpen(false);
        }, 1800);
      } else {
        setForgotError(res.data.message || 'Failed to update password.');
      }
    } catch (err) {
      setForgotError(err.response?.data?.message || 'Password reset failed.');
    } finally {
      setIsForgotLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 relative">
      {/* Language Switcher Pill */}
      <button
        type="button"
        onClick={toggleLanguage}
        className="fixed top-4 right-4 px-3 py-1.5 rounded-full bg-white border border-slate-200 shadow-xs text-xs font-semibold text-slate-700 hover:bg-slate-50 flex items-center gap-1.5"
      >
        <Globe className="w-3.5 h-3.5 text-brand-600" />
        <span>{language === 'hi' ? 'हिन्दी (EN)' : 'EN (हिन्दी)'}</span>
      </button>

      <div className="w-full max-w-md">
        {/* Logo and Heading */}
        <div className="text-center mb-7">
          {branding?.logoUrl ? (
            <>
              <img
                src={branding.logoUrl}
                alt={branding.appName}
                className="w-16 h-16 rounded-2xl object-contain bg-white p-1.5 mx-auto shadow-md border border-slate-200 mb-3"
              />
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                {branding?.appName || t('brandDefault')}
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                {branding?.loginTagline || t('loginTaglineDefault')}
              </p>
            </>
          ) : companyPreviewName ? (
            <>
              <img
                src="/gridnest-mark.png"
                alt={branding?.appName || t('brandDefault')}
                className="w-16 h-16 rounded-2xl object-contain bg-white p-1.5 mx-auto shadow-md border border-slate-200 mb-3"
              />
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">
                {branding?.appName || t('brandDefault')}
              </h1>
              <p className="text-sm text-slate-500 mt-1">
                {branding?.loginTagline || t('loginTaglineDefault')}
              </p>
            </>
          ) : (
            <img
              src="/gridnest-logo.png"
              alt="GridNest HRMS — Smarter Workforce. Better Management."
              className="h-24 sm:h-28 w-auto max-w-full object-contain mx-auto mb-1"
            />
          )}
          {companyPreviewName && (
            <span className="inline-block mt-2 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-brand-100 text-brand-700">
              {companyPreviewName} ({companyCode})
            </span>
          )}
        </div>

        {/* Login Box */}
        <div className="bg-white rounded-2xl shadow-card border border-slate-200/90 p-6 sm:p-8">
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMessage && (
              <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold uppercase text-slate-600">
                  {t('companyCodeOptional')}
                </label>
                {companyCode && (
                  <button
                    type="button"
                    onClick={() => previewCompanyBranding(companyCode)}
                    className="text-[11px] font-semibold text-brand-600 hover:underline"
                  >
                    Preview Branding
                  </button>
                )}
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Hash className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  value={companyCode}
                  onChange={(e) => setCompanyCode(e.target.value.toUpperCase())}
                  onBlur={() => previewCompanyBranding(companyCode)}
                  placeholder="e.g. ACME (optional)"
                  className={`w-full pl-10 pr-3.5 py-2 bg-slate-50 border rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white transition-all font-mono font-semibold ${
                    requiresCompanyCode ? 'border-amber-400 ring-2 ring-amber-200' : 'border-slate-200'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase text-slate-600 mb-1.5">
                {t('emailOrEmpId')}
              </label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <User className="w-4 h-4" />
                </div>
                <input
                  type="text"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="e.g. EMP101 or name@company.com"
                  className="w-full pl-10 pr-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white transition-all font-medium"
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold uppercase text-slate-600">
                  {t('password')}
                </label>
                <button
                  type="button"
                  onClick={openForgotModal}
                  className="text-xs font-semibold text-brand-600 hover:text-brand-800 transition-colors"
                >
                  {t('forgotPassword')}
                </button>
              </div>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Lock className="w-4 h-4" />
                </div>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full pl-10 pr-10 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-sm text-slate-800 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500 focus:bg-white transition-all"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-slate-600"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={rememberMe}
                onChange={(e) => setRememberMe(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-brand-600 accent-brand-600"
              />
              <span>Keep me signed in on this device</span>
            </label>

            <Button
              type="submit"
              variant="primary"
              size="lg"
              isLoading={isLoading}
              icon={ArrowRight}
              className="w-full mt-2 shadow-brand-500/20 shadow-md"
            >
              {t('signIn')}
            </Button>
          </form>

          {branding?.showPoweredByGridNest !== false && (
            <div className="mt-5 pt-4 border-t border-slate-100 text-center text-[11px] text-slate-400 font-medium">
              {t('poweredByGridNest')}
            </div>
          )}
        </div>

        {(() => {
          const { isStandalone, isIos } = getDeviceAppEnvironment();
          if (isStandalone || isIos) return null;
          return (
            <div className="mt-4 bg-white/80 backdrop-blur rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between gap-3 shadow-xs">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-800 truncate">
                    Android Mobile App (.apk)
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    Allow &quot;Install unknown apps&quot; in Chrome if prompted
                  </div>
                </div>
              </div>
              <a
                href={APK_DOWNLOAD_URL}
                download="GridNest-HRMS.apk"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-brand-600 text-white text-xs font-semibold shrink-0 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                Download APK
              </a>
            </div>
          );
        })()}
      </div>

      {/* Forgot Password Modal */}
      {isForgotModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            {/* Modal Header */}
            <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-brand-50 text-brand-700 flex items-center justify-center font-bold">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-900 text-sm">Reset Password</h3>
                  <p className="text-[11px] text-slate-500">
                    {forgotStep === 1 && 'Step 1 of 3: Request Verification Code'}
                    {forgotStep === 2 && 'Step 2 of 3: Verify 6-Digit OTP'}
                    {forgotStep === 3 && 'Step 3 of 3: Create New Password'}
                    {forgotStep === 4 && 'Password Reset Complete'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsForgotModalOpen(false)}
                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6">
              {forgotError && (
                <div className="mb-4 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{forgotError}</span>
                </div>
              )}

              {/* Step 1: Request OTP */}
              {forgotStep === 1 && (
                <form onSubmit={handleForgotRequestOtp} className="space-y-4 text-xs">
                  <p className="text-slate-600 leading-relaxed">
                    Apna registered <strong>Email Address</strong> ya <strong>Employee ID</strong> (e.g. <code>EMP101</code>) enter karein:
                  </p>

                  <div>
                    <label className="block font-semibold uppercase text-slate-600 mb-1">
                      Email or Employee ID *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <User className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        required
                        value={forgotIdentifier}
                        onChange={(e) => setForgotIdentifier(e.target.value)}
                        placeholder="e.g. EMP101 or name@company.com"
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end gap-2">
                    <Button variant="outline" type="button" onClick={() => setIsForgotModalOpen(false)}>
                      Cancel
                    </Button>
                    <Button variant="primary" type="submit" isLoading={isForgotLoading}>
                      Send Verification Code
                    </Button>
                  </div>
                </form>
              )}

              {/* Step 2: Enter 6-Digit OTP */}
              {forgotStep === 2 && (
                <form onSubmit={handleForgotVerify} className="space-y-4 text-xs">
                  {forgotInfoMessage && (
                    <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-700">
                      {forgotInfoMessage}
                    </div>
                  )}

                  <div>
                    <label className="block font-semibold uppercase text-slate-600 mb-1">
                      6-Digit Verification OTP *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <KeyRound className="w-4 h-4" />
                      </div>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        required
                        value={forgotOtp}
                        onChange={(e) => setForgotOtp(e.target.value)}
                        placeholder="Enter 6-digit OTP"
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 tracking-widest font-mono focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                    <span className="text-[10px] text-slate-400 mt-1 block">
                      Code 10 minutes mein expire ho jayega (dev/staging console mein check karein jab tak email/WhatsApp active ho).
                    </span>
                  </div>

                  <div className="pt-2 flex justify-end gap-2">
                    <Button variant="outline" type="button" onClick={() => setForgotStep(1)}>
                      Back
                    </Button>
                    <Button variant="primary" type="submit" isLoading={isForgotLoading}>
                      Verify OTP
                    </Button>
                  </div>
                </form>
              )}

              {/* Step 3: Set New Password */}
              {forgotStep === 3 && verifiedUser && (
                <form onSubmit={handleForgotReset} className="space-y-4 text-xs">
                  {/* Verified Profile Card */}
                  <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl flex items-center gap-3">
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                    <div>
                      <div className="font-bold text-slate-900 text-xs">{verifiedUser.fullName}</div>
                      <div className="text-[11px] text-slate-500">
                        ID: <span className="font-mono font-semibold">{verifiedUser.employeeId}</span> • {verifiedUser.department}
                      </div>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold uppercase text-slate-600 mb-1">
                      New Password *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="Minimum 8 characters"
                        className="w-full pl-9 pr-10 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowNewPassword(!showNewPassword)}
                        className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-400 hover:text-slate-600"
                      >
                        {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold uppercase text-slate-600 mb-1">
                      Confirm New Password *
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-slate-400">
                        <Lock className="w-4 h-4" />
                      </div>
                      <input
                        type={showNewPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-brand-500"
                      />
                    </div>
                  </div>

                  <div className="pt-2 flex justify-end gap-2">
                    <Button variant="outline" type="button" onClick={() => setForgotStep(2)}>
                      Back
                    </Button>
                    <Button variant="primary" type="submit" isLoading={isForgotLoading}>
                      Set New Password
                    </Button>
                  </div>
                </form>
              )}

              {/* Step 4: Success Screen */}
              {forgotStep === 4 && (
                <div className="py-6 text-center space-y-3">
                  <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-7 h-7" />
                  </div>
                  <h4 className="font-bold text-slate-900 text-sm">Password Reset Successful!</h4>
                  <p className="text-xs text-slate-500">
                    {forgotSuccessMessage}
                  </p>
                  <div className="pt-2">
                    <Button
                      variant="primary"
                      onClick={() => setIsForgotModalOpen(false)}
                      className="w-full"
                    >
                      Continue to Sign In
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Active Session Conflict Modal (Keep Both vs Logout Other Device) */}
      {activeSessionPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <AlertCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">Already Logged In Elsewhere</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  This account currently has {activeSessionPrompt.count} active session(s). Choose how you want to continue:
                </p>
              </div>
            </div>

            {activeSessionPrompt.sessions?.length > 0 && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5 max-h-32 overflow-y-auto">
                {activeSessionPrompt.sessions.map((s, idx) => (
                  <div key={idx} className="text-xs text-slate-700 flex items-center justify-between gap-2">
                    <span className="font-semibold">{s.device}</span>
                    <span className="font-mono text-[11px] text-slate-500">{s.ip}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="space-y-2 pt-1">
              <Button
                type="button"
                variant="danger"
                size="md"
                isLoading={isLoading}
                onClick={() => submitLogin('TAKEOVER')}
                className="w-full"
              >
                Logout Other Device &amp; Login Here
              </Button>
              <Button
                type="button"
                variant="outline"
                size="md"
                isLoading={isLoading}
                onClick={() => submitLogin('KEEP_BOTH')}
                className="w-full"
              >
                Keep Both Devices Logged In
              </Button>
              <button
                type="button"
                onClick={() => setActiveSessionPrompt(null)}
                className="w-full text-center text-xs text-slate-500 hover:text-slate-700 py-1"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7-Day Subscription Expiry Countdown Modal (Owner / HR must acknowledge OK) */}
      {expiryWarningPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/70 backdrop-blur-xs">
          <div className="bg-white rounded-2xl shadow-2xl border border-amber-200 w-full max-w-md overflow-hidden p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0 font-extrabold text-lg">
                {expiryWarningPrompt.daysRemaining}d
              </div>
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Subscription Expiring Soon ({expiryWarningPrompt.daysRemaining} Day
                  {expiryWarningPrompt.daysRemaining === 1 ? '' : 's'} Left)
                </h3>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  {expiryWarningPrompt.message}
                </p>
              </div>
            </div>
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 font-medium">
              Expiry Date: <span className="font-bold">{expiryWarningPrompt.endDateFormatted}</span>. Account will auto-hold after expiry until renewed.
            </div>
            <Button
              type="button"
              variant="primary"
              size="md"
              onClick={() => {
                setExpiryWarningPrompt(null);
                navigate('/admin/dashboard');
              }}
              className="w-full"
            >
              OK, Continue to Dashboard
            </Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Login;
