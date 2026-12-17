import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Plus,
  Search,
  RefreshCw,
  ShieldCheck,
  Power,
  Sliders,
  Sparkles,
  LogIn,
  Users,
  MapPin,
  History,
  CheckCircle2,
  XCircle,
  LogOut,
  AlertTriangle,
  KeyRound,
  Layers,
  Calendar,
  Copy,
  Check,
  Pencil,
  RotateCcw,
  Lock,
} from 'lucide-react';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { formatDate } from '../../utils/formatters';

const FEATURE_META = [
  { key: 'mobilePunch', label: 'Mobile GPS Check-In / Out' },
  { key: 'geofenceVerification', label: 'GPS Geofence Verification' },
  { key: 'selfieVerification', label: 'Live Selfie Verification' },
  { key: 'faceRecognition', label: 'Mobile Face Lock (AI Anti-Proxy)' },
  { key: 'locationQrPunch', label: 'Location QR Code Punch' },
  { key: 'leaveManagement', label: 'Leave & Comp-Off Management' },
  { key: 'biometricSync', label: 'Biometric Device Sync Structure' },
  { key: 'payroll', label: 'Salary & Payroll Summary' },
  { key: 'customReports', label: 'Custom Reports & Exports' },
  { key: 'bilingualUi', label: 'Bilingual UI (EN / हिं)' },
  { key: 'whatsappAlerts', label: 'WhatsApp Alerts (Phase 6 Add-on)' },
  { key: 'allowWhiteLabel', label: 'White-Label (Hide Powered by GridNest)' },
];

const PLAN_FEATURE_META = FEATURE_META;

const toDateInput = (val) => {
  if (!val) return '';
  const d = new Date(val);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
};

const addMonthsToDateStr = (startStr, months) => {
  const base = startStr ? new Date(`${startStr}T00:00:00`) : new Date();
  base.setMonth(base.getMonth() + months);
  return base.toISOString().slice(0, 10);
};

const getSubscriptionBadge = (tenant) => {
  if (tenant.status === 'EXPIRED') {
    return { label: 'EXPIRED', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  const end = tenant.subscription?.endDate ? new Date(tenant.subscription.endDate) : null;
  if (!end || Number.isNaN(end.getTime())) {
    return { label: 'Lifetime / No End', cls: 'bg-slate-100 text-slate-600 border-slate-200' };
  }
  const diffDays = Math.ceil((end.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) {
    return { label: 'EXPIRED', cls: 'bg-rose-50 text-rose-700 border-rose-200' };
  }
  if (diffDays <= 7) {
    return { label: `${diffDays}d left`, cls: 'bg-amber-50 text-amber-700 border-amber-200' };
  }
  return { label: `${diffDays}d left`, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
};

export const SuperAdminConsole = () => {
  const { user, logout, startImpersonation } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('tenants');
  const [overview, setOverview] = useState(null);
  const [tenants, setTenants] = useState([]);
  const [plans, setPlans] = useState([]);
  const [planSavingCode, setPlanSavingCode] = useState('');
  const [syncExistingOnPlanSave, setSyncExistingOnPlanSave] = useState(true);
  const [auditLogs, setAuditLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [alert, setAlert] = useState(null);

  // Create Tenant Modal
  const [createOpen, setCreateOpen] = useState(false);
  const [createSaving, setCreateSaving] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    companyCode: '',
    planCode: 'STARTER',
    defaultLanguage: 'en',
    maxEmployees: 25,
    maxLocations: 3,
    subscriptionStartDate: new Date().toISOString().slice(0, 10),
    subscriptionEndDate: '',
    billingNotes: '',
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
  });

  // Reset Owner Password Modal
  const [resetPwTarget, setResetPwTarget] = useState(null);
  const [resetPwCustom, setResetPwCustom] = useState('');
  const [resetPwSendEmail, setResetPwSendEmail] = useState(false);
  const [resetPwSaving, setResetPwSaving] = useState(false);
  const [resetPwResult, setResetPwResult] = useState(null);
  const [copiedPw, setCopiedPw] = useState(false);

  // Edit Quotas & Plan Modal
  const [editTenantTarget, setEditTenantTarget] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editSaving, setEditSaving] = useState(false);

  // Features & Quota Overrides Modal
  const [featuresTarget, setFeaturesTarget] = useState(null);
  const [featuresForm, setFeaturesForm] = useState({});
  const [limitsForm, setLimitsForm] = useState({ maxEmployees: 25, maxLocations: 3, whatsappMonthlyQuota: 0 });
  const [featuresEditMode, setFeaturesEditMode] = useState(false);
  const [featuresSaving, setFeaturesSaving] = useState(false);

  // Support Impersonation Modal
  const [impersonateTarget, setImpersonateTarget] = useState(null);
  const [impersonateReason, setImpersonateReason] = useState('');
  const [impersonating, setImpersonating] = useState(false);

  const loadConsoleData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, tRes, pRes] = await Promise.all([
        api.get('/superadmin/overview'),
        api.get('/superadmin/tenants'),
        api.get('/superadmin/plans'),
      ]);
      if (ovRes.data.success) setOverview(ovRes.data.data);
      if (tRes.data.success) setTenants(tRes.data.data);
      if (pRes.data.success) setPlans(pRes.data.data || []);
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to load platform console.' });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadAuditLogs = useCallback(async () => {
    try {
      const res = await api.get('/superadmin/audit-logs?limit=50');
      if (res.data.success) setAuditLogs(res.data.data || []);
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to load platform audit logs.' });
    }
  }, []);

  useEffect(() => {
    loadConsoleData();
  }, [loadConsoleData]);

  useEffect(() => {
    if (activeTab === 'audit') loadAuditLogs();
  }, [activeTab, loadAuditLogs]);

  const handlePlanChangePreset = (planCode) => {
    const matched = plans.find((p) => p.planCode === planCode);
    const presets = {
      STARTER: { maxEmployees: 25, maxLocations: 3 },
      GROWTH: { maxEmployees: 150, maxLocations: 20 },
      PRO: { maxEmployees: 1000, maxLocations: 100 },
    };
    const p = matched?.limits
      ? { maxEmployees: matched.limits.maxEmployees, maxLocations: matched.limits.maxLocations }
      : presets[planCode] || presets.STARTER;
    setCreateForm((prev) => ({ ...prev, planCode, ...p }));
  };

  const handleCreateTenant = async (e) => {
    e.preventDefault();
    setCreateSaving(true);
    setAlert(null);
    try {
      const res = await api.post('/superadmin/tenants', {
        name: createForm.name,
        companyCode: createForm.companyCode,
        planCode: createForm.planCode,
        defaultLanguage: createForm.defaultLanguage,
        billingNotes: createForm.billingNotes,
        limits: {
          maxEmployees: Number(createForm.maxEmployees),
          maxLocations: Number(createForm.maxLocations),
        },
        subscription: {
          startDate: createForm.subscriptionStartDate || null,
          endDate: createForm.subscriptionEndDate || null,
        },
        ownerName: createForm.ownerName,
        ownerEmail: createForm.ownerEmail,
        ownerPassword: createForm.ownerPassword,
      });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setCreateOpen(false);
        setCreateForm({
          name: '',
          companyCode: '',
          planCode: 'STARTER',
          defaultLanguage: 'en',
          maxEmployees: 25,
          maxLocations: 3,
          subscriptionStartDate: new Date().toISOString().slice(0, 10),
          subscriptionEndDate: '',
          billingNotes: '',
          ownerName: '',
          ownerEmail: '',
          ownerPassword: '',
        });
        loadConsoleData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to create company.' });
    } finally {
      setCreateSaving(false);
    }
  };

  const handleToggleStatus = async (tenant) => {
    const nextStatus = tenant.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    let reason = '';
    if (nextStatus === 'SUSPENDED') {
      reason = window.prompt(`Suspend '${tenant.name}' (${tenant.companyCode})? Enter optional reason:`, 'Access paused by administrator') ?? null;
      if (reason === null) return;
    }
    try {
      const res = await api.patch(`/superadmin/tenants/${tenant._id}/status`, { status: nextStatus, reason });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        loadConsoleData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Status update failed.' });
    }
  };

  const openEditModal = (tenant) => {
    setEditTenantTarget(tenant);
    setEditForm({
      name: tenant.name,
      status: tenant.status,
      planCode: tenant.planCode,
      defaultLanguage: tenant.defaultLanguage || 'en',
      maxEmployees: tenant.limits?.maxEmployees ?? 25,
      maxLocations: tenant.limits?.maxLocations ?? 3,
      subscriptionStartDate: toDateInput(tenant.subscription?.startDate || tenant.createdAt),
      subscriptionEndDate: toDateInput(tenant.subscription?.endDate),
      applyPlanFeatures: false,
      billingNotes: tenant.billingNotes || '',
      showPoweredByGridNest: tenant.branding?.showPoweredByGridNest !== false,
    });
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    setEditSaving(true);
    try {
      const res = await api.put(`/superadmin/tenants/${editTenantTarget._id}`, {
        name: editForm.name,
        status: editForm.status,
        planCode: editForm.planCode,
        applyPlanFeatures: Boolean(editForm.applyPlanFeatures),
        defaultLanguage: editForm.defaultLanguage,
        billingNotes: editForm.billingNotes,
        limits: {
          maxEmployees: Number(editForm.maxEmployees),
          maxLocations: Number(editForm.maxLocations),
        },
        subscription: {
          startDate: editForm.subscriptionStartDate || null,
          endDate: editForm.subscriptionEndDate || null,
        },
        branding: {
          showPoweredByGridNest: editForm.showPoweredByGridNest,
        },
      });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setEditTenantTarget(null);
        loadConsoleData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to update company.' });
    } finally {
      setEditSaving(false);
    }
  };

  const openFeaturesModal = (tenant) => {
    setFeaturesTarget(tenant);
    setFeaturesForm({ ...(tenant.features || {}) });
    setLimitsForm({
      maxEmployees: tenant.limits?.maxEmployees ?? 25,
      maxLocations: tenant.limits?.maxLocations ?? 3,
      whatsappMonthlyQuota: tenant.limits?.whatsappMonthlyQuota ?? 0,
    });
    setFeaturesEditMode(false);
  };

  const handleSaveFeatures = async (e) => {
    e.preventDefault();
    setFeaturesSaving(true);
    try {
      const payload = {
        ...featuresForm,
        limits: {
          maxEmployees: Math.max(1, Number(limitsForm.maxEmployees) || 1),
          maxLocations: Math.max(1, Number(limitsForm.maxLocations) || 1),
          whatsappMonthlyQuota: Math.max(0, Number(limitsForm.whatsappMonthlyQuota) || 0),
        },
      };
      const res = await api.patch(`/superadmin/tenants/${featuresTarget._id}/features`, payload);
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setFeaturesTarget(null);
        setFeaturesEditMode(false);
        loadConsoleData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to update module toggles.' });
    } finally {
      setFeaturesSaving(false);
    }
  };

  const handleResetFeaturesToPlan = async () => {
    if (!featuresTarget) return;
    setFeaturesSaving(true);
    try {
      const res = await api.patch(`/superadmin/tenants/${featuresTarget._id}/features`, {
        resetToPlanDefaults: true,
      });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setFeaturesTarget(res.data.data);
        setFeaturesForm({ ...(res.data.data?.features || {}) });
        setLimitsForm({
          maxEmployees: res.data.data?.limits?.maxEmployees ?? 25,
          maxLocations: res.data.data?.limits?.maxLocations ?? 3,
          whatsappMonthlyQuota: res.data.data?.limits?.whatsappMonthlyQuota ?? 0,
        });
        setFeaturesEditMode(false);
        loadConsoleData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to reset to plan defaults.' });
    } finally {
      setFeaturesSaving(false);
    }
  };

  const handleStartImpersonation = async (e) => {
    e.preventDefault();
    if (!impersonateTarget) return;
    setImpersonating(true);
    setAlert(null);
    try {
      const res = await api.post(`/superadmin/tenants/${impersonateTarget._id}/impersonate`, {
        reason: impersonateReason,
      });
      if (res.data.success) {
        startImpersonation(res.data);
        navigate('/admin/dashboard');
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Support login failed.' });
    } finally {
      setImpersonating(false);
    }
  };

  const handleSavePlan = async (plan) => {
    setPlanSavingCode(plan.planCode);
    setAlert(null);
    try {
      const res = await api.put(`/superadmin/plans/${plan.planCode}`, {
        displayName: plan.displayName,
        tagline: plan.tagline,
        monthlyPriceInr: Number(plan.monthlyPriceInr) || 0,
        limits: {
          maxEmployees: Number(plan.limits?.maxEmployees) || 25,
          maxLocations: Number(plan.limits?.maxLocations) || 3,
          whatsappMonthlyQuota: Number(plan.limits?.whatsappMonthlyQuota) || 0,
        },
        features: plan.features,
        syncExistingTenants: syncExistingOnPlanSave,
      });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        loadConsoleData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to save plan.' });
    } finally {
      setPlanSavingCode('');
    }
  };

  const handleResetOwnerPassword = async (e) => {
    e.preventDefault();
    if (!resetPwTarget) return;
    setResetPwSaving(true);
    setResetPwResult(null);
    try {
      const res = await api.post(`/superadmin/tenants/${resetPwTarget._id}/reset-owner-password`, {
        ...(resetPwCustom.trim() ? { newPassword: resetPwCustom.trim() } : {}),
        sendEmail: resetPwSendEmail,
      });
      if (res.data.success) {
        setResetPwResult(res.data.data);
        setAlert({ type: 'success', message: res.data.message });
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Password reset failed.' });
    } finally {
      setResetPwSaving(false);
    }
  };

  const filteredTenants = tenants.filter((t) => {
    const matchesSearch =
      !search ||
      t.name?.toLowerCase().includes(search.toLowerCase()) ||
      t.companyCode?.toLowerCase().includes(search.toLowerCase()) ||
      t.owner?.email?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = !statusFilter || t.status === statusFilter;
    return matchesSearch && matchesStatus;
  });

  return (
    <div className="min-h-screen bg-slate-50">
      {/* Top Bar */}
      <header className="bg-slate-900 text-white border-b border-slate-800 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <img
              src="/gridnest-mark.png"
              alt="GridNest HRMS"
              className="w-10 h-10 rounded-xl object-contain bg-white p-1 shadow-md shrink-0"
            />
            <div>
              <h1 className="text-sm font-bold tracking-wide">GridNest Platform Console</h1>
              <p className="text-[11px] text-slate-400">Smarter Workforce. Better Management.</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline-block text-xs text-slate-300 font-mono">
              {user?.email}
            </span>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/login');
              }}
              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-rose-600/80 text-xs font-medium flex items-center gap-1.5 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 space-y-6">
        {alert && (
          <div
            className={`p-4 rounded-xl text-xs sm:text-sm flex items-center justify-between border ${
              alert.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800'
                : 'bg-emerald-50 border-emerald-200 text-emerald-800'
            }`}
          >
            <div className="flex items-center gap-2">
              {alert.type === 'error' ? <AlertTriangle className="w-4 h-4 shrink-0" /> : <CheckCircle2 className="w-4 h-4 shrink-0" />}
              <span>{alert.message}</span>
            </div>
            <button type="button" onClick={() => setAlert(null)} className="text-xs underline font-semibold">
              Dismiss
            </button>
          </div>
        )}

        {/* KPI Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
              Total Companies <Building2 className="w-4 h-4 text-brand-600" />
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-2">{overview?.totalTenants ?? 0}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">
              {overview?.activeTenants ?? 0} Active · {overview?.trialTenants ?? 0} Trial
            </div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
              Suspended <Power className="w-4 h-4 text-rose-500" />
            </div>
            <div className="text-2xl font-extrabold text-rose-600 mt-2">{overview?.suspendedTenants ?? 0}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Software kill-switch enabled</div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
              Platform Employees <Users className="w-4 h-4 text-emerald-600" />
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-2">{overview?.activeEmployees ?? 0}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Across all tenant companies</div>
          </div>

          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <div className="text-xs font-semibold uppercase text-slate-500 flex items-center justify-between">
              Work Locations <MapPin className="w-4 h-4 text-indigo-600" />
            </div>
            <div className="text-2xl font-extrabold text-slate-900 mt-2">{overview?.totalLocations ?? 0}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Active & configured areas</div>
          </div>
        </div>

        {/* Navigation Tabs + Action Button */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 shadow-xs self-start">
            <button
              type="button"
              onClick={() => setActiveTab('tenants')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'tenants' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Company Workspaces
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('plans')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'plans' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Plans & Modules
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                activeTab === 'audit' ? 'bg-brand-600 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Platform Audit Logs
            </button>
          </div>

          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadConsoleData} disabled={loading}>
              <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4 mr-1" />
              New Company + Owner
            </Button>
          </div>
        </div>

        {/* Tab 1: Tenants Table */}
        {activeTab === 'tenants' ? (
          <div className="bg-white rounded-2xl border border-slate-200 shadow-card overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3 bg-slate-50/50">
              <div className="relative w-full sm:w-72">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search company, code, or owner..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-brand-500"
                />
              </div>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="text-xs bg-white border border-slate-200 rounded-xl px-3 py-2 text-slate-700"
              >
                <option value="">All Statuses</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="TRIAL">TRIAL</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </select>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3.5">Company & Code</th>
                    <th className="px-4 py-3.5">Owner</th>
                    <th className="px-4 py-3.5">Plan & Language</th>
                    <th className="px-4 py-3.5">Seat Quotas</th>
                    <th className="px-4 py-3.5">Access Status</th>
                    <th className="px-5 py-3.5 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredTenants.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="py-12 text-center text-slate-400">
                        {loading ? 'Loading companies...' : 'No company workspaces found.'}
                      </td>
                    </tr>
                  ) : (
                    filteredTenants.map((t) => (
                      <tr key={t._id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-4">
                          <div className="font-bold text-slate-900">{t.name}</div>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="font-mono text-[11px] px-1.5 py-0.5 rounded bg-brand-50 text-brand-700 font-semibold">
                              {t.companyCode}
                            </span>
                            {t.billingNotes && (
                              <span className="text-[10px] text-slate-400 truncate max-w-[160px]" title={t.billingNotes}>
                                {t.billingNotes}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="font-medium text-slate-800">{t.owner?.name || 'Unassigned'}</div>
                          <div className="text-[11px] text-slate-500 font-mono">{t.owner?.email || '—'}</div>
                        </td>
                        <td className="px-4 py-4">
                          <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                            {t.planCode}
                          </span>
                          <span className="ml-1.5 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 uppercase">
                            {t.defaultLanguage || 'en'}
                          </span>
                        </td>
                        <td className="px-4 py-4 font-mono text-[11px] text-slate-700">
                          <div>Emp: {t.usage?.activeEmployees ?? 0} / {t.limits?.maxEmployees ?? 25}</div>
                          <div>Loc: {t.usage?.totalLocations ?? 0} / {t.limits?.maxLocations ?? 3}</div>
                        </td>
                        <td className="px-4 py-4">
                          <div className="flex flex-wrap items-center gap-1">
                            {t.status === 'SUSPENDED' || t.status === 'EXPIRED' ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                                <XCircle className="w-3 h-3" /> {t.status}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" /> {t.status}
                              </span>
                            )}
                            {(() => {
                              const subBadge = getSubscriptionBadge(t);
                              return (
                                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${subBadge.cls}`}>
                                  {subBadge.label}
                                </span>
                              );
                            })()}
                          </div>
                          {t.subscription?.endDate && (
                            <div className="text-[10px] text-slate-400 mt-1 font-mono">
                              Ends: {toDateInput(t.subscription.endDate)}
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(t)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                                t.status === 'SUSPENDED' || t.status === 'EXPIRED'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                              }`}
                            >
                              {t.status === 'SUSPENDED' || t.status === 'EXPIRED' ? 'Activate' : 'Suspend'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetPwTarget(t);
                                setResetPwCustom('');
                                setResetPwSendEmail(false);
                                setResetPwResult(null);
                                setCopiedPw(false);
                              }}
                              title="Regenerate Owner Password"
                              className="p-1.5 rounded-lg border border-slate-200 text-amber-600 hover:bg-amber-50"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditModal(t)}
                              title="Edit Plan & Quotas"
                              className="p-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-100"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => openFeaturesModal(t)}
                              title="Toggle SaaS Modules"
                              className="p-1.5 rounded-lg border border-slate-200 text-indigo-600 hover:bg-indigo-50"
                            >
                              <Sparkles className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setImpersonateTarget(t);
                                setImpersonateReason('');
                              }}
                              title="Support Impersonation (Audited)"
                              className="px-2.5 py-1 rounded-lg bg-slate-900 text-white hover:bg-brand-600 text-[11px] font-semibold flex items-center gap-1"
                            >
                              <LogIn className="w-3 h-3" /> Support
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        ) : activeTab === 'plans' ? (
          /* Tab 2: Enterprise Plan Catalog & Module Matrix */
          <div className="space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">Plan & Module Definitions (STARTER / GROWTH / PRO)</h2>
                <p className="text-xs text-slate-500">
                  Define quotas and module access for each tier. New companies inherit these automatically.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncExistingOnPlanSave}
                  onChange={(e) => setSyncExistingOnPlanSave(e.target.checked)}
                  className="w-4 h-4 accent-brand-600"
                />
                Sync changes to existing companies on that plan
              </label>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {plans.map((plan) => (
                <div key={plan.planCode} className="bg-white rounded-2xl border border-slate-200 p-5 shadow-card space-y-4 text-xs">
                  <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                    <div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                        {plan.planCode}
                      </span>
                      <input
                        type="text"
                        value={plan.displayName || ''}
                        onChange={(e) =>
                          setPlans((prev) =>
                            prev.map((p) => (p.planCode === plan.planCode ? { ...p, displayName: e.target.value } : p))
                          )
                        }
                        className="mt-1.5 block w-full font-bold text-base text-slate-900 border-b border-transparent focus:border-brand-500 outline-none"
                      />
                    </div>
                    <div className="text-right">
                      <label className="text-[10px] text-slate-400 block">₹ / Month</label>
                      <input
                        type="number"
                        min={0}
                        value={plan.monthlyPriceInr ?? 0}
                        onChange={(e) =>
                          setPlans((prev) =>
                            prev.map((p) =>
                              p.planCode === plan.planCode ? { ...p, monthlyPriceInr: e.target.value } : p
                            )
                          )
                        }
                        className="w-20 px-2 py-1 border border-slate-200 rounded-lg text-right font-bold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">Max Employees</label>
                      <input
                        type="number"
                        min={1}
                        value={plan.limits?.maxEmployees ?? 25}
                        onChange={(e) =>
                          setPlans((prev) =>
                            prev.map((p) =>
                              p.planCode === plan.planCode
                                ? { ...p, limits: { ...p.limits, maxEmployees: e.target.value } }
                                : p
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 font-semibold"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-semibold text-slate-500 mb-1">Max Locations</label>
                      <input
                        type="number"
                        min={1}
                        value={plan.limits?.maxLocations ?? 3}
                        onChange={(e) =>
                          setPlans((prev) =>
                            prev.map((p) =>
                              p.planCode === plan.planCode
                                ? { ...p, limits: { ...p.limits, maxLocations: e.target.value } }
                                : p
                            )
                          )
                        }
                        className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 font-semibold"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                    {PLAN_FEATURE_META.map((fm) => (
                      <label
                        key={fm.key}
                        className="flex items-center justify-between py-1.5 px-2 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <span className="text-slate-700 font-medium">{fm.label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(plan.features?.[fm.key])}
                          onChange={(e) =>
                            setPlans((prev) =>
                              prev.map((p) =>
                                p.planCode === plan.planCode
                                  ? { ...p, features: { ...p.features, [fm.key]: e.target.checked } }
                                  : p
                              )
                            )
                          }
                          className="w-4 h-4 accent-brand-600"
                        />
                      </label>
                    ))}
                  </div>

                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="w-full"
                    isLoading={planSavingCode === plan.planCode}
                    onClick={() => handleSavePlan(plan)}
                  >
                    Save {plan.planCode} Plan
                  </Button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          /* Tab 3: Platform Audit Logs */
          <div className="bg-white rounded-2xl border border-slate-200 shadow-card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3">Timestamp</th>
                    <th className="px-4 py-3">Company</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-5 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {auditLogs.map((log) => (
                    <tr key={log._id} className="hover:bg-slate-50/70">
                      <td className="px-5 py-3 font-mono text-[11px] text-slate-500">
                        {formatDate(log.createdAt, 'dd MMM yyyy, HH:mm')}
                      </td>
                      <td className="px-4 py-3 font-mono text-[11px]">
                        {log.tenantId ? `${log.tenantId.name} (${log.tenantId.companyCode})` : 'PLATFORM'}
                      </td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                          {log.action}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-slate-700">{log.performedByName || log.performedBy?.email}</td>
                      <td className="px-5 py-3 text-slate-600">{log.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>

      {/* Modal 1: Create Company + Owner */}
      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Provision Company Workspace"
        subtitle="Create a multi-tenant HRMS workspace with its initial Company Owner."
        maxWidth="max-w-xl"
      >
        <form onSubmit={handleCreateTenant} className="space-y-4 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Company Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Apex Logistics Pvt Ltd"
                value={createForm.name}
                onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Company Code *</label>
              <input
                type="text"
                required
                placeholder="e.g. APEX"
                value={createForm.companyCode}
                onChange={(e) => setCreateForm({ ...createForm, companyCode: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Plan Tier</label>
              <select
                value={createForm.planCode}
                onChange={(e) => handlePlanChangePreset(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              >
                <option value="STARTER">STARTER (Badge locked ON)</option>
                <option value="GROWTH">GROWTH (White-label eligible)</option>
                <option value="PRO">PRO (Full enterprise)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Default UI Language</label>
              <select
                value={createForm.defaultLanguage}
                onChange={(e) => setCreateForm({ ...createForm, defaultLanguage: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              >
                <option value="en">English (EN)</option>
                <option value="hi">Hindi (हिन्दी)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Max Employees</label>
              <input
                type="number"
                min={1}
                value={createForm.maxEmployees}
                onChange={(e) => setCreateForm({ ...createForm, maxEmployees: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Max Locations</label>
              <input
                type="number"
                min={1}
                value={createForm.maxLocations}
                onChange={(e) => setCreateForm({ ...createForm, maxLocations: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1 flex items-center gap-1">
                <Calendar className="w-3.5 h-3.5" /> Subscription Start Date
              </label>
              <input
                type="date"
                value={createForm.subscriptionStartDate || ''}
                onChange={(e) => setCreateForm({ ...createForm, subscriptionStartDate: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold uppercase text-slate-600">Subscription End Date</label>
                <div className="flex gap-1">
                  {[
                    { l: '+1M', m: 1 },
                    { l: '+3M', m: 3 },
                    { l: '+1Y', m: 12 },
                  ].map((b) => (
                    <button
                      key={b.l}
                      type="button"
                      onClick={() =>
                        setCreateForm((prev) => ({
                          ...prev,
                          subscriptionEndDate: addMonthsToDateStr(prev.subscriptionStartDate, b.m),
                        }))
                      }
                      className="px-1.5 py-0.5 text-[10px] font-bold bg-indigo-50 text-indigo-700 rounded hover:bg-indigo-100"
                    >
                      {b.l}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="date"
                value={createForm.subscriptionEndDate || ''}
                onChange={(e) => setCreateForm({ ...createForm, subscriptionEndDate: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">External Billing / Contract Notes</label>
            <input
              type="text"
              placeholder="e.g. Offline invoice #INV-2026-04 paid"
              value={createForm.billingNotes}
              onChange={(e) => setCreateForm({ ...createForm, billingNotes: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
            />
          </div>

          <div className="pt-2 border-t border-slate-200">
            <h4 className="font-bold text-slate-800 mb-2">Initial Company Owner Credentials</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                required
                placeholder="Owner Full Name *"
                value={createForm.ownerName}
                onChange={(e) => setCreateForm({ ...createForm, ownerName: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
              <input
                type="email"
                required
                placeholder="owner@company.com *"
                value={createForm.ownerEmail}
                onChange={(e) => setCreateForm({ ...createForm, ownerEmail: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
              <input
                type="password"
                required
                minLength={8}
                placeholder="Initial Password *"
                value={createForm.ownerPassword}
                onChange={(e) => setCreateForm({ ...createForm, ownerPassword: e.target.value })}
                className="px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={createSaving}>
              Provision Company
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 2: Edit Quotas & Plan */}
      <Modal
        isOpen={Boolean(editTenantTarget)}
        onClose={() => setEditTenantTarget(null)}
        title={`Manage ${editTenantTarget?.name || 'Company'}`}
        subtitle={`Code: ${editTenantTarget?.companyCode || ''}`}
        maxWidth="max-w-lg"
      >
        <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Company Name</label>
              <input
                type="text"
                required
                value={editForm.name || ''}
                onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Plan</label>
              <select
                value={editForm.planCode || 'STARTER'}
                onChange={(e) => setEditForm({ ...editForm, planCode: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              >
                <option value="STARTER">STARTER</option>
                <option value="GROWTH">GROWTH</option>
                <option value="PRO">PRO</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Max Employees</label>
              <input
                type="number"
                min={1}
                value={editForm.maxEmployees ?? 25}
                onChange={(e) => setEditForm({ ...editForm, maxEmployees: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Max Locations</label>
              <input
                type="number"
                min={1}
                value={editForm.maxLocations ?? 3}
                onChange={(e) => setEditForm({ ...editForm, maxLocations: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Status</label>
              <select
                value={editForm.status || 'ACTIVE'}
                onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="TRIAL">TRIAL</option>
                <option value="SUSPENDED">SUSPENDED</option>
                <option value="EXPIRED">EXPIRED</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Default Language</label>
              <select
                value={editForm.defaultLanguage || 'en'}
                onChange={(e) => setEditForm({ ...editForm, defaultLanguage: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              >
                <option value="en">English (EN)</option>
                <option value="hi">Hindi (हिन्दी)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Subscription Start</label>
              <input
                type="date"
                value={editForm.subscriptionStartDate || ''}
                onChange={(e) => setEditForm({ ...editForm, subscriptionStartDate: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="font-semibold uppercase text-slate-600">Subscription End</label>
                <div className="flex gap-1">
                  {[
                    { l: '+1M', m: 1 },
                    { l: '+1Y', m: 12 },
                  ].map((b) => (
                    <button
                      key={b.l}
                      type="button"
                      onClick={() =>
                        setEditForm((prev) => ({
                          ...prev,
                          status: 'ACTIVE',
                          subscriptionEndDate: addMonthsToDateStr(
                            prev.subscriptionEndDate || prev.subscriptionStartDate,
                            b.m
                          ),
                        }))
                      }
                      className="px-1.5 py-0.5 text-[10px] font-bold bg-emerald-50 text-emerald-700 rounded hover:bg-emerald-100"
                    >
                      {b.l}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="date"
                value={editForm.subscriptionEndDate || ''}
                onChange={(e) => setEditForm({ ...editForm, subscriptionEndDate: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(editForm.applyPlanFeatures)}
              onChange={(e) => setEditForm({ ...editForm, applyPlanFeatures: e.target.checked })}
              className="w-4 h-4 accent-brand-600"
            />
            Apply selected Plan&apos;s module defaults to this company
          </label>

          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">Billing / Reference Notes</label>
            <input
              type="text"
              value={editForm.billingNotes || ''}
              onChange={(e) => setEditForm({ ...editForm, billingNotes: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setEditTenantTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={editSaving}>
              Save Changes
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 3: Module Features & Custom Quota Overrides */}
      <Modal
        isOpen={Boolean(featuresTarget)}
        onClose={() => {
          setFeaturesTarget(null);
          setFeaturesEditMode(false);
        }}
        title={`Plan Modules & Add-ons — ${featuresTarget?.name || ''}`}
        subtitle={`Base Plan: ${featuresTarget?.planCode || 'STARTER'} • Click Edit to grant extra employee quota or add-on modules for this company.`}
        maxWidth="max-w-lg"
      >
        {(() => {
          const basePlan =
            plans.find((p) => p.planCode === featuresTarget?.planCode) || plans[0] || {};
          const planLimits = basePlan.limits || {};
          const planFeatures = basePlan.features || {};

          return (
            <form onSubmit={handleSaveFeatures} className="space-y-4 text-xs">
              {/* Top Mode Banner + Edit Toggle */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2">
                  <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                    {featuresTarget?.planCode || 'STARTER'} PLAN
                  </span>
                  {!featuresEditMode ? (
                    <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-medium">
                      <Lock className="w-3 h-3" /> View Mode (Plan + Active Add-ons)
                    </span>
                  ) : (
                    <span className="text-[11px] text-emerald-700 font-semibold">
                      Edit Unlocked — Customize limits & extra modules
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {featuresEditMode ? (
                    <button
                      type="button"
                      disabled={featuresSaving}
                      onClick={handleResetFeaturesToPlan}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 font-semibold"
                      title="Restore all limits and modules back to the base plan defaults"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset to Plan Defaults
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setFeaturesEditMode(true)}
                      className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white font-semibold shadow-xs"
                    >
                      <Pencil className="w-3 h-3" />
                      Edit Add-ons & Quotas
                    </button>
                  )}
                </div>
              </div>

              {/* Quota Overrides (Employees / Locations / WhatsApp) */}
              <div className="p-3 rounded-xl border border-slate-200 bg-white space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800 uppercase tracking-wider text-[11px]">
                    Capacity Limits (Per-Client Override)
                  </span>
                  <span className="text-[11px] text-slate-400">
                    Used: {featuresTarget?.usage?.employeesCount ?? 0} emp ·{' '}
                    {featuresTarget?.usage?.locationsCount ?? 0} loc
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Max Employees
                    </label>
                    <input
                      type="number"
                      min={1}
                      disabled={!featuresEditMode}
                      value={limitsForm.maxEmployees ?? 25}
                      onChange={(e) =>
                        setLimitsForm((prev) => ({ ...prev, maxEmployees: e.target.value }))
                      }
                      className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold ${
                        featuresEditMode
                          ? 'bg-white border-brand-300 text-slate-900'
                          : 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                      }`}
                    />
                    <div className="text-[10px] text-slate-400 mt-0.5 flex items-center justify-between">
                      <span>Plan: {planLimits.maxEmployees ?? 25}</span>
                      {Number(limitsForm.maxEmployees) !== Number(planLimits.maxEmployees ?? 25) && (
                        <span className="text-amber-700 font-bold">Custom</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      Max Locations
                    </label>
                    <input
                      type="number"
                      min={1}
                      disabled={!featuresEditMode}
                      value={limitsForm.maxLocations ?? 3}
                      onChange={(e) =>
                        setLimitsForm((prev) => ({ ...prev, maxLocations: e.target.value }))
                      }
                      className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold ${
                        featuresEditMode
                          ? 'bg-white border-brand-300 text-slate-900'
                          : 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                      }`}
                    />
                    <div className="text-[10px] text-slate-400 mt-0.5 flex items-center justify-between">
                      <span>Plan: {planLimits.maxLocations ?? 3}</span>
                      {Number(limitsForm.maxLocations) !== Number(planLimits.maxLocations ?? 3) && (
                        <span className="text-amber-700 font-bold">Custom</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-semibold text-slate-500 mb-1">
                      WhatsApp Quota
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={!featuresEditMode}
                      value={limitsForm.whatsappMonthlyQuota ?? 0}
                      onChange={(e) =>
                        setLimitsForm((prev) => ({ ...prev, whatsappMonthlyQuota: e.target.value }))
                      }
                      className={`w-full px-2.5 py-1.5 rounded-lg border font-semibold ${
                        featuresEditMode
                          ? 'bg-white border-brand-300 text-slate-900'
                          : 'bg-slate-100 border-slate-200 text-slate-600 cursor-not-allowed'
                      }`}
                    />
                    <div className="text-[10px] text-slate-400 mt-0.5 flex items-center justify-between">
                      <span>Plan: {planLimits.whatsappMonthlyQuota ?? 0}</span>
                      {Number(limitsForm.whatsappMonthlyQuota) !==
                        Number(planLimits.whatsappMonthlyQuota ?? 0) && (
                        <span className="text-amber-700 font-bold">Custom</span>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* All 11 Modules List */}
              <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                {FEATURE_META.map((item) => {
                  const isPlanIncluded = Boolean(planFeatures[item.key]);
                  const isChecked = Boolean(featuresForm[item.key]);
                  const isCustomOverride = isChecked !== isPlanIncluded;

                  return (
                    <label
                      key={item.key}
                      className={`flex items-center justify-between p-2.5 rounded-xl border transition-colors ${
                        featuresEditMode
                          ? 'border-slate-200 hover:bg-slate-50 cursor-pointer'
                          : 'border-slate-100 bg-slate-50/60 cursor-default'
                      }`}
                    >
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium text-slate-800">{item.label}</span>
                        {isPlanIncluded ? (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                            Included in {featuresTarget?.planCode}
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200">
                            Higher Plan / Add-on
                          </span>
                        )}
                        {isCustomOverride && (
                          <span
                            className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${
                              isChecked
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-rose-50 text-rose-700 border-rose-200'
                            }`}
                          >
                            {isChecked ? 'Extra Enabled' : 'Custom Off'}
                          </span>
                        )}
                      </div>
                      <input
                        type="checkbox"
                        disabled={!featuresEditMode}
                        checked={isChecked}
                        onChange={(e) =>
                          setFeaturesForm({ ...featuresForm, [item.key]: e.target.checked })
                        }
                        className={`w-4 h-4 accent-brand-600 ${
                          !featuresEditMode ? 'cursor-not-allowed opacity-75' : ''
                        }`}
                      />
                    </label>
                  );
                })}
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setFeaturesTarget(null);
                    setFeaturesEditMode(false);
                  }}
                >
                  {featuresEditMode ? 'Cancel' : 'Close'}
                </Button>
                {featuresEditMode && (
                  <Button type="submit" variant="primary" size="sm" isLoading={featuresSaving}>
                    Save Custom Modules & Limits
                  </Button>
                )}
              </div>
            </form>
          );
        })()}
      </Modal>

      {/* Modal 4: Audited Support Impersonation */}
      <Modal
        isOpen={Boolean(impersonateTarget)}
        onClose={() => setImpersonateTarget(null)}
        title={`Support Mode — ${impersonateTarget?.name || ''}`}
        subtitle="Starts a 15-minute audited session inside the client workspace."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleStartImpersonation} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">
              Support / Audit Reason * (min 5 chars)
            </label>
            <textarea
              rows={3}
              required
              minLength={5}
              placeholder="e.g. Ticket #104 — Inspect location geofence setup for owner"
              value={impersonateReason}
              onChange={(e) => setImpersonateReason(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setImpersonateTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={impersonating}>
              Enter Support Mode
            </Button>
          </div>
        </form>
      </Modal>

      {/* Modal 5: Regenerate Client Owner Password */}
      <Modal
        isOpen={Boolean(resetPwTarget)}
        onClose={() => setResetPwTarget(null)}
        title={`Regenerate Owner Password — ${resetPwTarget?.name || ''}`}
        subtitle={`Owner: ${resetPwTarget?.owner?.email || ''}`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleResetOwnerPassword} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">
              Custom Temporary Password (leave blank to auto-generate)
            </label>
            <input
              type="text"
              minLength={8}
              placeholder="Auto-generate strong 12-char password"
              value={resetPwCustom}
              onChange={(e) => setResetPwCustom(e.target.value)}
              className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 font-mono"
            />
          </div>

          <label className="flex items-center gap-2 text-slate-700 font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={resetPwSendEmail}
              onChange={(e) => setResetPwSendEmail(e.target.checked)}
              className="w-4 h-4 accent-brand-600"
            />
            Also send temporary password to owner&apos;s email
          </label>

          {resetPwResult && (
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 space-y-2">
              <div className="font-semibold text-emerald-900">
                New Temporary Password (client must change on next login):
              </div>
              <div className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-lg border border-emerald-200">
                <code className="font-mono text-sm font-bold text-slate-900">
                  {resetPwResult.temporaryPassword}
                </code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(resetPwResult.temporaryPassword);
                    setCopiedPw(true);
                    setTimeout(() => setCopiedPw(false), 1800);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded text-[11px] font-semibold"
                >
                  {copiedPw ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedPw ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setResetPwTarget(null)}>
              Close
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={resetPwSaving}>
              Regenerate Password
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default SuperAdminConsole;
