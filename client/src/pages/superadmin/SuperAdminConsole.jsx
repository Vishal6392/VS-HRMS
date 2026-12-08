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
} from 'lucide-react';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { formatDate } from '../../utils/formatters';

const FEATURE_META = [
  { key: 'leaveManagement', label: 'Leave & Comp-Off Management' },
  { key: 'payroll', label: 'Salary & Payroll Summary' },
  { key: 'whatsappAlerts', label: 'WhatsApp Alerts (Phase 6 Add-on)' },
  { key: 'biometricSync', label: 'Biometric Device Sync Structure' },
  { key: 'selfieVerification', label: 'Live Selfie Verification' },
  { key: 'geofenceVerification', label: 'GPS Geofence Verification' },
  { key: 'locationQrPunch', label: 'Location QR Code Punch' },
  { key: 'bilingualUi', label: 'Bilingual UI (EN / हिं)' },
  { key: 'customReports', label: 'Custom Reports & Exports' },
];

export const SuperAdminConsole = () => {
  const { user, logout, startImpersonation } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('tenants');
  const [overview, setOverview] = useState(null);
  const [tenants, setTenants] = useState([]);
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
    billingNotes: '',
    ownerName: '',
    ownerEmail: '',
    ownerPassword: '',
  });

  // Edit Quotas & Plan Modal
  const [editTenantTarget, setEditTenantTarget] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [editSaving, setEditSaving] = useState(false);

  // Features Modal
  const [featuresTarget, setFeaturesTarget] = useState(null);
  const [featuresForm, setFeaturesForm] = useState({});
  const [featuresSaving, setFeaturesSaving] = useState(false);

  // Support Impersonation Modal
  const [impersonateTarget, setImpersonateTarget] = useState(null);
  const [impersonateReason, setImpersonateReason] = useState('');
  const [impersonating, setImpersonating] = useState(false);

  const loadConsoleData = useCallback(async () => {
    setLoading(true);
    try {
      const [ovRes, tRes] = await Promise.all([
        api.get('/superadmin/overview'),
        api.get('/superadmin/tenants'),
      ]);
      if (ovRes.data.success) setOverview(ovRes.data.data);
      if (tRes.data.success) setTenants(tRes.data.data);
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
    const presets = {
      STARTER: { maxEmployees: 25, maxLocations: 3 },
      GROWTH: { maxEmployees: 150, maxLocations: 20 },
      PRO: { maxEmployees: 1000, maxLocations: 100 },
    };
    const p = presets[planCode] || presets.STARTER;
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
        defaultLanguage: editForm.defaultLanguage,
        billingNotes: editForm.billingNotes,
        limits: {
          maxEmployees: Number(editForm.maxEmployees),
          maxLocations: Number(editForm.maxLocations),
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
  };

  const handleSaveFeatures = async (e) => {
    e.preventDefault();
    setFeaturesSaving(true);
    try {
      const res = await api.patch(`/superadmin/tenants/${featuresTarget._id}/features`, featuresForm);
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setFeaturesTarget(null);
        loadConsoleData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to update module toggles.' });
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
            <div className="w-9 h-9 rounded-xl bg-brand-600 flex items-center justify-center shadow-md">
              <ShieldCheck className="w-5 h-5 text-white" />
            </div>
            <div>
              <h1 className="text-sm font-bold tracking-wide">GridNest Platform Console</h1>
              <p className="text-[11px] text-slate-400">Multi-Tenant SaaS Control Plane</p>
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
                          {t.status === 'SUSPENDED' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700 border border-rose-200">
                              <XCircle className="w-3 h-3" /> SUSPENDED
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <CheckCircle2 className="w-3 h-3" /> {t.status}
                            </span>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(t)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                                t.status === 'SUSPENDED'
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                  : 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
                              }`}
                            >
                              {t.status === 'SUSPENDED' ? 'Activate' : 'Suspend'}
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
        ) : (
          /* Tab 2: Platform Audit Logs */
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
          </div>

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

      {/* Modal 3: Module Features */}
      <Modal
        isOpen={Boolean(featuresTarget)}
        onClose={() => setFeaturesTarget(null)}
        title={`Module Flags — ${featuresTarget?.name || ''}`}
        subtitle="Enable or disable SaaS features per tenant (WhatsApp remains off until Phase 6)."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleSaveFeatures} className="space-y-3 text-xs">
          {FEATURE_META.map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between p-2.5 rounded-xl border border-slate-200 hover:bg-slate-50 cursor-pointer"
            >
              <span className="font-medium text-slate-800">{item.label}</span>
              <input
                type="checkbox"
                checked={Boolean(featuresForm[item.key])}
                onChange={(e) => setFeaturesForm({ ...featuresForm, [item.key]: e.target.checked })}
                className="w-4 h-4 accent-brand-600"
              />
            </label>
          ))}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setFeaturesTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={featuresSaving}>
              Save Feature Flags
            </Button>
          </div>
        </form>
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
    </div>
  );
};

export default SuperAdminConsole;
