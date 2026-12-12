import React, { useState, useEffect } from 'react';
import {
  Palette,
  Building2,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Lock,
  Users,
  MapPin,
} from 'lucide-react';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/common/Button';
import Card from '../../components/common/Card';

export const CompanySettings = () => {
  const { updateTenantSession } = useAuth();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [alert, setAlert] = useState(null);
  const [tenant, setTenant] = useState(null);
  const [features, setFeatures] = useState(null);
  const [usage, setUsage] = useState(null);

  const [form, setForm] = useState({
    name: '',
    defaultLanguage: 'en',
    appName: '',
    logoUrl: '',
    primaryColor: '#4F46E5',
    accentColor: '#0F172A',
    loginTagline: '',
    emailHeaderText: '',
    showPoweredByGridNest: true,
  });

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.get('/tenant/settings');
        if (res.data.success) {
          const { tenant: t, branding: b, features: f, usage: u } = res.data;
          setTenant(t);
          setFeatures(f);
          setUsage(u);
          setForm({
            name: t?.name || '',
            defaultLanguage: t?.defaultLanguage || 'en',
            appName: b?.appName || 'GridNest HRMS',
            logoUrl: b?.logoUrl || '',
            primaryColor: b?.primaryColor || '#4F46E5',
            accentColor: b?.accentColor || '#0F172A',
            loginTagline: b?.loginTagline || '',
            emailHeaderText: b?.emailHeaderText || '',
            showPoweredByGridNest: b?.showPoweredByGridNest !== false,
          });
        }
      } catch (err) {
        setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to load company settings.' });
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    setAlert(null);
    try {
      const res = await api.put('/tenant/settings', form);
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setTenant(res.data.tenant);
        setFeatures(res.data.features);
        setUsage(res.data.usage);
        setForm((prev) => ({
          ...prev,
          showPoweredByGridNest: res.data.branding?.showPoweredByGridNest !== false,
        }));
        updateTenantSession({
          tenant: res.data.tenant,
          branding: res.data.branding,
          features: res.data.features,
        });
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to update branding settings.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="p-8 text-center text-sm text-slate-500">Loading company settings...</div>;
  }

  const whiteLabelLocked = !features?.allowWhiteLabel;

  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand-100 text-brand-700">
            Code: {tenant?.companyCode}
          </span>
          <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
            Plan: {tenant?.planCode}
          </span>
        </div>
        <h1 className="text-2xl font-bold text-slate-900 mt-1">Company Branding & Settings</h1>
        <p className="text-sm text-slate-500">
          Customize your white-label portal appearance, company name, and default interface language.
        </p>
      </div>

      {alert && (
        <div
          className={`p-4 rounded-xl text-sm flex items-center justify-between border ${
            alert.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {alert.type === 'error' ? <AlertTriangle className="w-4 h-4" /> : <CheckCircle2 className="w-4 h-4" />}
            <span>{alert.message}</span>
          </div>
          <button type="button" onClick={() => setAlert(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Usage & Quota Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="p-4 border-slate-200">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            Active Employee Seats <Users className="w-4 h-4 text-brand-600" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-2">
            {usage?.activeEmployees ?? 0} / {tenant?.limits?.maxEmployees ?? 25}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Total employees in directory: {usage?.totalEmployees ?? 0}</p>
        </Card>

        <Card className="p-4 border-slate-200">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            Configured Work Locations <MapPin className="w-4 h-4 text-brand-600" />
          </div>
          <div className="text-xl font-bold text-slate-900 mt-2">
            {usage?.totalLocations ?? 0} / {tenant?.limits?.maxLocations ?? 3}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Active geo-fence zones: {usage?.activeLocations ?? 0}</p>
        </Card>
      </div>

      {/* White-Label Form */}
      <Card className="p-6 border-slate-200">
        <form onSubmit={handleSave} className="space-y-5 text-xs">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Company Legal / Display Name</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">White-Label Portal App Name</label>
              <input
                type="text"
                required
                value={form.appName}
                onChange={(e) => setForm({ ...form, appName: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Company Default UI Language</label>
              <select
                value={form.defaultLanguage}
                onChange={(e) => setForm({ ...form, defaultLanguage: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              >
                <option value="en">English (EN)</option>
                <option value="hi">Hindi (हिन्दी)</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Company Logo URL (Optional)</label>
              <input
                type="url"
                placeholder="https://example.com/logo.png"
                value={form.logoUrl}
                onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>

            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Primary Theme Color</label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={form.primaryColor}
                  onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                  className="h-10 w-12 rounded-lg border border-slate-200 cursor-pointer"
                />
                <input
                  type="text"
                  pattern="^#[0-9A-Fa-f]{6}$"
                  value={form.primaryColor}
                  onChange={(e) => setForm({ ...form, primaryColor: e.target.value })}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-sm"
                />
              </div>
            </div>

            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Login Subtitle / Tagline</label>
              <input
                type="text"
                value={form.loginTagline}
                onChange={(e) => setForm({ ...form, loginTagline: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-sm"
              />
            </div>
          </div>

          <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 flex items-center justify-between">
            <div>
              <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                {whiteLabelLocked && <Lock className="w-3.5 h-3.5 text-amber-600" />}
                Show "Powered by GridNest HRMS" Badge
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                {whiteLabelLocked
                  ? `Required on your current ${tenant?.planCode || 'plan'} configuration. Contact Platform Super Admin to enable White-Label.`
                  : 'Optional branding attribution on login, emails, and navigation footer.'}
              </p>
            </div>
            <input
              type="checkbox"
              disabled={whiteLabelLocked}
              checked={whiteLabelLocked ? true : Boolean(form.showPoweredByGridNest)}
              onChange={(e) => setForm({ ...form, showPoweredByGridNest: e.target.checked })}
              className="w-4 h-4 accent-brand-600"
            />
          </div>

          <div className="flex justify-end pt-2 border-t border-slate-100">
            <Button type="submit" variant="primary" size="sm" isLoading={saving}>
              <Palette className="w-4 h-4 mr-1.5" />
              Save Branding & Settings
            </Button>
          </div>
        </form>
      </Card>

      {/* Active Feature Flags Overview */}
      {features && (
        <Card className="p-5 border-slate-200">
          <h3 className="text-sm font-bold text-slate-900 mb-3 flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-brand-600" />
            Enabled Modules for Your Plan
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            {Object.entries(features).map(([k, enabled]) => (
              <div
                key={k}
                className={`px-3 py-2 rounded-xl border flex items-center justify-between ${
                  enabled ? 'bg-emerald-50/70 border-emerald-200 text-emerald-800' : 'bg-slate-50 border-slate-200 text-slate-400'
                }`}
              >
                <span className="font-medium capitalize">{k.replace(/([A-Z])/g, ' $1')}</span>
                <span className="text-[10px] font-bold">{enabled ? 'ON' : 'OFF'}</span>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
};

export default CompanySettings;
