import React, { useEffect, useState } from 'react';
import {
  Rocket,
  CheckCircle2,
  Building2,
  MapPin,
  Clock,
  Users,
  ShieldCheck,
  Upload,
  Download,
  FileSpreadsheet,
} from 'lucide-react';
import api from '../../api/axios';

const parseCsvText = (text) => {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const vals = line.split(',').map((v) => v.trim());
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = vals[idx] ?? '';
    });
    return obj;
  });
};

const STEPS = [
  { id: 1, title: 'Branding & Language', icon: Building2 },
  { id: 2, title: 'Locations & Geofence', icon: MapPin },
  { id: 3, title: 'Shifts Bulk Import', icon: Clock },
  { id: 4, title: 'Employees Bulk Import', icon: Users },
  { id: 5, title: 'Backup Drill & Go-Live', icon: ShieldCheck },
];

export default function SetupWizard() {
  const [step, setStep] = useState(1);
  const [onboarding, setOnboarding] = useState({ completed: false, currentStep: 1, completedSteps: [] });
  const [readiness, setReadiness] = useState({});
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Step 1
  const [brandForm, setBrandForm] = useState({
    appName: '',
    loginTagline: '',
    defaultLanguage: 'en',
  });

  // Step 2
  const [locForm, setLocForm] = useState({
    locationName: '',
    locationCode: '',
    address: '',
    latitude: '28.6139',
    longitude: '77.2090',
    allowedRadiusMeters: 200,
  });

  // Step 3 & 4 CSV
  const [shiftCsv, setShiftCsv] = useState(
    'shiftName,shiftCode,shiftType,startTime,endTime,gracePeriodMinutes,minWorkingHours\nGeneral Day,GEN-01,GENERAL,09:00,18:00,15,8'
  );
  const [empCsv, setEmpCsv] = useState(
    'employeeId,fullName,email,mobile,department,designation,staffType,shiftCode\nEMP001,Asha Verma,asha@company.test,9876543210,Operations,Executive,MONTHLY,GEN-01'
  );

  const loadStatus = async () => {
    try {
      const [onbRes, setRes] = await Promise.all([
        api.get('/tenant/onboarding'),
        api.get('/tenant/settings'),
      ]);
      const data = onbRes.data?.data;
      if (data) {
        setOnboarding(data.onboarding || {});
        setReadiness(data.readiness || {});
        if (data.onboarding?.currentStep) setStep(data.onboarding.currentStep);
      }
      const settings = setRes.data?.data;
      if (settings) {
        setBrandForm({
          appName: settings.branding?.appName || settings.tenant?.name || '',
          loginTagline: settings.branding?.loginTagline || '',
          defaultLanguage: settings.tenant?.defaultLanguage || 'en',
        });
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load setup wizard status.');
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const markStepDone = async (stepNum, nextStepNum) => {
    const updated = [...new Set([...(onboarding.completedSteps || []), stepNum])];
    await api.patch('/tenant/onboarding', {
      currentStep: nextStepNum || stepNum,
      completedSteps: updated,
    });
    setStep(nextStepNum || stepNum);
    await loadStatus();
  };

  const handleSaveBrand = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await api.put('/tenant/settings', {
        defaultLanguage: brandForm.defaultLanguage,
        branding: {
          appName: brandForm.appName,
          loginTagline: brandForm.loginTagline,
        },
      });
      setNotice('Branding & default language saved.');
      await markStepDone(1, 2);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save branding.');
    }
  };

  const handleCreateLocation = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await api.post('/locations', {
        ...locForm,
        locationType: 'OFFICE',
        latitude: Number(locForm.latitude),
        longitude: Number(locForm.longitude),
        allowedRadiusMeters: Number(locForm.allowedRadiusMeters) || 200,
      });
      setNotice('Office location added.');
      setLocForm({ ...locForm, locationName: '', locationCode: '', address: '' });
      await markStepDone(2, 3);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to create location.');
    }
  };

  const handleImportShifts = async () => {
    setError('');
    setNotice('');
    try {
      const rows = parseCsvText(shiftCsv);
      const res = await api.post('/tenant/import-shifts', { rows });
      setNotice(res.data?.message || 'Shifts imported.');
      await markStepDone(3, 4);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to import shifts.');
    }
  };

  const handleImportEmployees = async () => {
    setError('');
    setNotice('');
    try {
      const rows = parseCsvText(empCsv);
      const res = await api.post('/tenant/import-employees', { rows });
      setNotice(res.data?.message || 'Employees imported.');
      await markStepDone(4, 5);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to import employees.');
    }
  };

  const handleDownloadBackup = async () => {
    setError('');
    setNotice('');
    try {
      const res = await api.get('/tenant/backup-export');
      const snapshot = res.data?.data;
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `gridnest-backup-${snapshot?.companyCode || 'tenant'}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setNotice('Full tenant JSON backup downloaded.');
    } catch (err) {
      setError(err.response?.data?.message || 'Backup export failed.');
    }
  };

  const handleVerifyBackupDrill = async () => {
    setError('');
    setNotice('');
    try {
      const expRes = await api.get('/tenant/backup-export');
      const snapshot = expRes.data?.data;
      const verRes = await api.post('/tenant/backup-verify', { snapshot });
      if (verRes.data?.success) {
        setNotice(
          `Backup Drill Passed! SHA-256 checksum verified (${Object.keys(snapshot.counts || {}).length} collections).`
        );
      } else {
        setError('Backup verification drill failed.');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Backup drill failed.');
    }
  };

  const handleCompleteOnboarding = async () => {
    await api.patch('/tenant/onboarding', {
      completed: true,
      currentStep: 5,
      completedSteps: [1, 2, 3, 4, 5],
    });
    setNotice('Company onboarding marked complete! Ready for live pilot.');
    await loadStatus();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Rocket className="w-6 h-6 text-brand-600" />
            5-Step Company Setup Wizard
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Fast-track onboarding with bulk CSV/Excel import, readiness checks, and tenant backup drill.
          </p>
        </div>
        {onboarding.completed && (
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-100 text-emerald-700 rounded-full text-xs font-bold">
            <CheckCircle2 className="w-4 h-4" />
            Pilot Ready
          </span>
        )}
      </div>

      {/* Stepper */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {STEPS.map((s) => {
          const Icon = s.icon;
          const isDone = (onboarding.completedSteps || []).includes(s.id);
          const isActive = step === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setStep(s.id)}
              className={`p-3 rounded-xl border text-left transition-colors ${
                isActive
                  ? 'border-brand-600 bg-brand-50 text-brand-900'
                  : isDone
                  ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                  : 'border-slate-200 bg-white text-slate-600'
              }`}
            >
              <div className="flex items-center justify-between mb-1">
                <Icon className="w-4 h-4" />
                <span className="text-xs font-bold">Step {s.id}</span>
              </div>
              <div className="text-xs font-semibold truncate">{s.title}</div>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-sm">
          {error}
        </div>
      )}
      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-4 py-3 rounded-xl text-sm">
          {notice}
        </div>
      )}

      {/* Step 1 */}
      {step === 1 && (
        <form onSubmit={handleSaveBrand} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900">Step 1: Company Branding & Default Language</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Portal App Name</label>
              <input
                type="text"
                required
                value={brandForm.appName}
                onChange={(e) => setBrandForm({ ...brandForm, appName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Login Tagline</label>
              <input
                type="text"
                value={brandForm.loginTagline}
                onChange={(e) => setBrandForm({ ...brandForm, loginTagline: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Default Language</label>
              <select
                value={brandForm.defaultLanguage}
                onChange={(e) => setBrandForm({ ...brandForm, defaultLanguage: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="en">English (EN)</option>
                <option value="hi">हिन्दी (HI)</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-lg"
          >
            Save & Continue
          </button>
        </form>
      )}

      {/* Step 2 */}
      {step === 2 && (
        <form onSubmit={handleCreateLocation} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Step 2: Add Primary Office / Area Location</h2>
            <span className="text-xs font-semibold text-slate-500">
              Configured: {readiness.locationsCount || 0} location(s)
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              placeholder="Location Name (e.g. HQ)"
              value={locForm.locationName}
              onChange={(e) => setLocForm({ ...locForm, locationName: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
            <input
              type="text"
              required
              placeholder="Code (e.g. HQ-01)"
              value={locForm.locationCode}
              onChange={(e) => setLocForm({ ...locForm, locationCode: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm uppercase"
            />
            <input
              type="text"
              placeholder="Address"
              value={locForm.address}
              onChange={(e) => setLocForm({ ...locForm, address: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="Latitude"
              value={locForm.latitude}
              onChange={(e) => setLocForm({ ...locForm, latitude: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
            <input
              type="text"
              placeholder="Longitude"
              value={locForm.longitude}
              onChange={(e) => setLocForm({ ...locForm, longitude: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
            <input
              type="number"
              placeholder="Radius (m)"
              value={locForm.allowedRadiusMeters}
              onChange={(e) => setLocForm({ ...locForm, allowedRadiusMeters: e.target.value })}
              className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
            />
          </div>
          <div className="flex gap-3">
            <button
              type="submit"
              className="px-4 py-2 bg-brand-600 text-white text-sm font-semibold rounded-lg"
            >
              Add Location & Continue
            </button>
            <button
              type="button"
              onClick={() => markStepDone(2, 3)}
              className="px-4 py-2 border border-slate-200 text-slate-700 text-sm font-medium rounded-lg"
            >
              Skip / Next
            </button>
          </div>
        </form>
      )}

      {/* Step 3 */}
      {step === 3 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-brand-600" />
              Step 3: Bulk Shift Import (CSV)
            </h2>
            <span className="text-xs font-semibold text-slate-500">
              Configured: {readiness.shiftsCount || 0} shift(s)
            </span>
          </div>
          <textarea
            rows={5}
            value={shiftCsv}
            onChange={(e) => setShiftCsv(e.target.value)}
            className="w-full p-3 font-mono text-xs border border-slate-200 rounded-lg"
          />
          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleImportShifts}
              className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 text-white text-sm font-semibold rounded-lg"
            >
              <Upload className="w-4 h-4" />
              Import Shifts & Continue
            </button>
            <button
              type="button"
              onClick={() => markStepDone(3, 4)}
              className="px-4 py-2 border border-slate-200 text-slate-700 text-sm font-medium rounded-lg"
            >
              Skip / Next
            </button>
          </div>
        </div>
      )}

      {/* Step 4 */}
      {step === 4 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-brand-600" />
              Step 4: Bulk Employee Import (CSV)
            </h2>
            <span className="text-xs font-semibold text-slate-500">
              Configured: {readiness.employeesCount || 0} employee(s)
            </span>
          </div>
          <textarea
            rows={6}
            value={empCsv}
            onChange={(e) => setEmpCsv(e.target.value)}
            className="w-full p-3 font-mono text-xs border border-slate-200 rounded-lg"
          />
          <div className="flex gap-3">
            <button
              type="button"
              onClick={handleImportEmployees}
              className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 text-white text-sm font-semibold rounded-lg"
            >
              <Upload className="w-4 h-4" />
              Import Employees & Continue
            </button>
            <button
              type="button"
              onClick={() => markStepDone(4, 5)}
              className="px-4 py-2 border border-slate-200 text-slate-700 text-sm font-medium rounded-lg"
            >
              Skip / Next
            </button>
          </div>
        </div>
      )}

      {/* Step 5 */}
      {step === 5 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900">Step 5: Pilot Readiness, Backup Export & Drill</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
            <div className="p-3 bg-slate-50 rounded-lg">
              <div className="text-xs text-slate-500">Locations</div>
              <div className="font-bold text-lg">{readiness.locationsCount ?? 0}</div>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <div className="text-xs text-slate-500">Shifts</div>
              <div className="font-bold text-lg">{readiness.shiftsCount ?? 0}</div>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <div className="text-xs text-slate-500">Employees</div>
              <div className="font-bold text-lg">{readiness.employeesCount ?? 0}</div>
            </div>
            <div className="p-3 bg-slate-50 rounded-lg">
              <div className="text-xs text-slate-500">Leave Types</div>
              <div className="font-bold text-lg">{readiness.leaveTypesCount ?? 0}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white text-sm font-semibold rounded-lg"
            >
              <Download className="w-4 h-4" />
              Download Tenant JSON Backup
            </button>
            <button
              type="button"
              onClick={handleVerifyBackupDrill}
              className="inline-flex items-center gap-2 px-4 py-2 border border-slate-300 text-slate-800 text-sm font-semibold rounded-lg hover:bg-slate-50"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Run Backup Integrity Drill
            </button>
            <button
              type="button"
              onClick={handleCompleteOnboarding}
              className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold rounded-lg"
            >
              <CheckCircle2 className="w-4 h-4" />
              Complete Onboarding
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
