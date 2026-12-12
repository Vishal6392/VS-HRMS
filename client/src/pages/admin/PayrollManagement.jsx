import React, { useEffect, useState } from 'react';
import {
  IndianRupee,
  Play,
  CheckCircle2,
  Mail,
  FileText,
  Wallet,
  Users,
  XCircle,
  Check,
  Download,
  Upload,
} from 'lucide-react';
import api from '../../api/axios';

export default function PayrollManagement() {
  const now = new Date();
  const [tab, setTab] = useState('runs');
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);

  const [runs, setRuns] = useState([]);
  const [selectedRun, setSelectedRun] = useState(null);
  const [payslips, setPayslips] = useState([]);
  const [requests, setRequests] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [advances, setAdvances] = useState([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [profileForm, setProfileForm] = useState({
    employeeId: '',
    payType: 'MONTHLY',
    basePay: '',
    hra: 0,
    specialAllowance: 0,
    overtimeHourlyRate: 0,
    pfEnabled: false,
    esiEnabled: false,
    ptEnabled: false,
  });

  const [advanceForm, setAdvanceForm] = useState({
    employeeId: '',
    totalAmount: '',
    monthlyDeduction: '',
    reason: 'Salary Advance / Udhaar',
  });

  const [salaryCsv, setSalaryCsv] = useState(
    'employeeId,payType,basePay,hra,specialAllowance,overtimeHourlyRate,bankAccountNumber,ifscCode,upiId\nEMP001,MONTHLY,25000,5000,2000,0,1234567890,SBIN0001234,emp@upi'
  );

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [runsRes, reqRes, profRes, empRes, advRes] = await Promise.all([
        api.get('/payroll/runs'),
        api.get('/payroll/requests'),
        api.get('/payroll/profiles'),
        api.get('/employees'),
        api.get('/payroll/advances'),
      ]);
      const runList = runsRes.data?.data || [];
      setRuns(runList);
      setRequests(reqRes.data?.data || []);
      setProfiles(profRes.data?.data || []);
      setEmployees(empRes.data?.data || []);
      setAdvances(advRes.data?.data || []);

      if (runList.length > 0 && !selectedRun) {
        setSelectedRun(runList[0]);
        const pRes = await api.get(`/payroll/runs/${runList[0]._id}/payslips`);
        setPayslips(pRes.data?.data || []);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load payroll data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const selectRun = async (run) => {
    setSelectedRun(run);
    try {
      const res = await api.get(`/payroll/runs/${run._id}/payslips`);
      setPayslips(res.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load payslips.');
    }
  };

  const handleGeneratePayroll = async () => {
    setError('');
    setNotice('');
    try {
      const res = await api.post('/payroll/runs/generate', { year, month });
      setNotice(res.data?.message || 'Payroll generated.');
      const run = res.data?.data?.run;
      if (run) {
        setSelectedRun(run);
        setPayslips(res.data?.data?.payslips || []);
      }
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to generate payroll.');
    }
  };

  const handleFinalizeRun = async (runId) => {
    setError('');
    setNotice('');
    try {
      await api.patch(`/payroll/runs/${runId}/finalize`);
      setNotice('Payroll run finalized and Advance EMIs applied.');
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to finalize run.');
    }
  };

  const handleMarkPaid = async (runId) => {
    setError('');
    setNotice('');
    try {
      await api.patch(`/payroll/runs/${runId}/mark-paid`);
      setNotice('Payroll run marked as PAID.');
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to mark paid.');
    }
  };

  const handleSendPayslipEmail = async (payslipId) => {
    setError('');
    setNotice('');
    try {
      const res = await api.post(`/payroll/payslips/${payslipId}/send-email`);
      setNotice(res.data?.message || 'Payslip emailed.');
      if (selectedRun) await selectRun(selectedRun);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to email payslip.');
    }
  };

  const handleReviewRequest = async (id, action, sendEmail = false) => {
    setError('');
    setNotice('');
    try {
      const res = await api.patch(`/payroll/requests/${id}/review`, {
        action,
        sendEmail,
      });
      setNotice(res.data?.message || `Request ${action.toLowerCase()}.`);
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to review request.');
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await api.put(`/payroll/profiles/${profileForm.employeeId}`, profileForm);
      setNotice('Salary profile saved.');
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save salary profile.');
    }
  };

  const handleCreateAdvance = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      await api.post('/payroll/advances', advanceForm);
      setNotice('Advance / Udhaar entry recorded.');
      setAdvanceForm({
        employeeId: '',
        totalAmount: '',
        monthlyDeduction: '',
        reason: 'Salary Advance / Udhaar',
      });
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to add advance.');
    }
  };

  const handleDownloadCsv = async (urlPath, filename) => {
    setError('');
    try {
      const res = await api.get(urlPath, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.response?.data?.message || 'CSV export failed.');
    }
  };

  const handleBulkImportProfiles = async () => {
    setError('');
    setNotice('');
    try {
      const lines = String(salaryCsv || '')
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        setError('Please provide CSV header + at least one data row.');
        return;
      }
      const headers = lines[0].split(',').map((h) => h.trim());
      const rows = lines.slice(1).map((line) => {
        const vals = line.split(',').map((v) => v.trim());
        const obj = {};
        headers.forEach((h, i) => {
          obj[h] = vals[i] ?? '';
        });
        return obj;
      });
      const res = await api.post('/payroll/profiles/bulk-import', { rows });
      setNotice(res.data?.message || 'Salary profiles imported.');
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Bulk import failed.');
    }
  };

  const pendingRequestsCount = requests.filter((r) => r.status === 'PENDING').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <IndianRupee className="w-6 h-6 text-brand-600" />
            Payroll & Payslip Management
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Run monthly payroll, manage advances (udhaar/EMI), approve employee payslip requests & email payslips.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-2">
        {[
          { key: 'runs', label: 'Payroll Runs & Payslips', icon: FileText },
          {
            key: 'requests',
            label: `Payslip Requests${pendingRequestsCount > 0 ? ` (${pendingRequestsCount})` : ''}`,
            icon: CheckCircle2,
          },
          { key: 'profiles', label: 'Salary Profiles', icon: Users },
          { key: 'advances', label: 'Advance / Udhaar Ledger', icon: Wallet },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setTab(item.key)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors ${
                tab === item.key
                  ? 'bg-brand-600 text-white'
                  : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4" />
              {item.label}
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

      {tab === 'runs' && (
        <div className="space-y-6">
          {/* Generate Bar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Month</label>
              <select
                value={month}
                onChange={(e) => setMonth(Number(e.target.value))}
                className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {new Date(2026, m - 1, 1).toLocaleString('en-US', { month: 'long' })}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Year</label>
              <input
                type="number"
                value={year}
                onChange={(e) => setYear(Number(e.target.value))}
                className="w-24 px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <button
              type="button"
              onClick={handleGeneratePayroll}
              className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-lg"
            >
              <Play className="w-4 h-4" />
              Generate Payroll
            </button>
          </div>

          {/* Runs List */}
          <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 font-bold text-slate-900 text-sm">
              Monthly Payroll Runs
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Period</th>
                    <th className="px-4 py-3">Staff</th>
                    <th className="px-4 py-3">Net Payout</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                        Loading...
                      </td>
                    </tr>
                  ) : runs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                        No payroll runs generated yet.
                      </td>
                    </tr>
                  ) : (
                    runs.map((run) => (
                      <tr
                        key={run._id}
                        onClick={() => selectRun(run)}
                        className={`cursor-pointer hover:bg-slate-50 ${
                          selectedRun?._id === run._id ? 'bg-brand-50/40' : ''
                        }`}
                      >
                        <td className="px-4 py-3 font-semibold">
                          {run.month}/{run.year}
                        </td>
                        <td className="px-4 py-3">{run.employeeCount}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-700">
                          ₹{run.totalNetPay?.toLocaleString('en-IN')}
                        </td>
                        <td className="px-4 py-3">
                          <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">
                            {run.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right space-x-2" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() =>
                              handleDownloadCsv(
                                `/payroll/runs/${run._id}/payout-export`,
                                `bank-payout-${run.year}-${String(run.month).padStart(2, '0')}.csv`
                              )
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-800 text-white rounded text-xs font-semibold"
                          >
                            <Download className="w-3 h-3" /> Payout CSV
                          </button>
                          {run.status === 'DRAFT' && (
                            <button
                              type="button"
                              onClick={() => handleFinalizeRun(run._id)}
                              className="px-2.5 py-1 bg-indigo-600 text-white rounded text-xs font-semibold"
                            >
                              Finalize
                            </button>
                          )}
                          {run.status !== 'PAID' && (
                            <button
                              type="button"
                              onClick={() => handleMarkPaid(run._id)}
                              className="px-2.5 py-1 bg-emerald-600 text-white rounded text-xs font-semibold"
                            >
                              Mark Paid
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payslips of Selected Run */}
          {selectedRun && (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 font-bold text-slate-900 text-sm">
                Payslips for {selectedRun.month}/{selectedRun.year} ({payslips.length})
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Payable</th>
                      <th className="px-4 py-3">Gross</th>
                      <th className="px-4 py-3">Deductions</th>
                      <th className="px-4 py-3">Net Pay</th>
                      <th className="px-4 py-3">App Access</th>
                      <th className="px-4 py-3 text-right">Email</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {payslips.map((slip) => (
                      <tr key={slip._id}>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{slip.employeeName}</div>
                          <div className="text-xs text-slate-500">
                            {slip.employeeId} · {slip.payType}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {slip.payableDays} / {slip.calendarDays}d
                        </td>
                        <td className="px-4 py-3">₹{slip.earnings?.grossPay}</td>
                        <td className="px-4 py-3 text-rose-600">-₹{slip.deductions?.totalDeductions}</td>
                        <td className="px-4 py-3 font-bold text-emerald-700">₹{slip.netPay}</td>
                        <td className="px-4 py-3 text-xs">
                          {slip.unlockedForEmployee ? (
                            <span className="text-emerald-700 font-semibold">Unlocked</span>
                          ) : (
                            <span className="text-slate-400">Locked</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleSendPayslipEmail(slip._id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded text-xs font-medium"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            {slip.emailedAt ? 'Resend' : 'Send Email'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'requests' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="px-5 py-3 border-b border-slate-200 font-bold text-slate-900 text-sm">
            Employee Payslip Requests ({requests.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Period</th>
                  <th className="px-4 py-3">Net Pay</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                      No payslip requests yet.
                    </td>
                  </tr>
                ) : (
                  requests.map((reqItem) => (
                    <tr key={reqItem._id}>
                      <td className="px-4 py-3 font-medium">
                        {reqItem.employee?.fullName} ({reqItem.employee?.employeeId})
                      </td>
                      <td className="px-4 py-3">
                        {reqItem.month}/{reqItem.year}
                      </td>
                      <td className="px-4 py-3 font-semibold">₹{reqItem.payslip?.netPay ?? '—'}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-semibold ${
                            reqItem.status === 'APPROVED'
                              ? 'bg-emerald-100 text-emerald-700'
                              : reqItem.status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-700'
                              : 'bg-amber-100 text-amber-700'
                          }`}
                        >
                          {reqItem.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        {reqItem.status === 'PENDING' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleReviewRequest(reqItem._id, 'APPROVED', false)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-600 text-white rounded text-xs font-semibold"
                            >
                              <Check className="w-3.5 h-3.5" /> Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewRequest(reqItem._id, 'APPROVED', true)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-brand-600 text-white rounded text-xs font-semibold"
                            >
                              <Mail className="w-3.5 h-3.5" /> Approve & Email
                            </button>
                            <button
                              type="button"
                              onClick={() => handleReviewRequest(reqItem._id, 'REJECTED', false)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-600 text-white rounded text-xs font-semibold"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Reject
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'profiles' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleSaveProfile} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-slate-900 text-base">Configure Salary Profile</h2>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Employee</label>
              <select
                required
                value={profileForm.employeeId}
                onChange={(e) => setProfileForm({ ...profileForm, employeeId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Select employee...</option>
                {employees.map((emp) => (
                  <option key={emp._id} value={emp._id}>
                    {emp.fullName} ({emp.employeeId})
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Pay Type</label>
                <select
                  value={profileForm.payType}
                  onChange={(e) => setProfileForm({ ...profileForm, payType: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                >
                  <option value="MONTHLY">MONTHLY</option>
                  <option value="DAILY">DAILY</option>
                  <option value="HOURLY">HOURLY</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Base Pay (₹)</label>
                <input
                  type="number"
                  required
                  value={profileForm.basePay}
                  onChange={(e) => setProfileForm({ ...profileForm, basePay: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">HRA (₹)</label>
                <input
                  type="number"
                  value={profileForm.hra}
                  onChange={(e) => setProfileForm({ ...profileForm, hra: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">Allowances (₹)</label>
                <input
                  type="number"
                  value={profileForm.specialAllowance}
                  onChange={(e) => setProfileForm({ ...profileForm, specialAllowance: e.target.value })}
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={profileForm.pfEnabled}
                  onChange={(e) => setProfileForm({ ...profileForm, pfEnabled: e.target.checked })}
                />
                PF (12%)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={profileForm.esiEnabled}
                  onChange={(e) => setProfileForm({ ...profileForm, esiEnabled: e.target.checked })}
                />
                ESI (0.75%)
              </label>
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={profileForm.ptEnabled}
                  onChange={(e) => setProfileForm({ ...profileForm, ptEnabled: e.target.checked })}
                />
                Prof. Tax
              </label>
            </div>
            <button
              type="submit"
              className="w-full px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-lg"
            >
              Save Salary Profile
            </button>
          </form>

          <div className="lg:col-span-2 space-y-6">
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
                <span className="font-bold text-slate-900 text-sm">
                  Active Salary Profiles ({profiles.length})
                </span>
                <button
                  type="button"
                  onClick={() => handleDownloadCsv('/payroll/profiles/export', 'salary-profiles-export.csv')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                    <tr>
                      <th className="px-4 py-3">Employee</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Base Pay</th>
                      <th className="px-4 py-3">Statutory</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {profiles.map((p) => (
                      <tr key={p._id}>
                        <td className="px-4 py-3 font-medium">
                          {p.employee?.fullName} ({p.employee?.employeeId})
                        </td>
                        <td className="px-4 py-3 text-xs">{p.payType}</td>
                        <td className="px-4 py-3 font-semibold">₹{p.basePay}</td>
                        <td className="px-4 py-3 text-xs text-slate-500">
                          {[p.pfEnabled && 'PF', p.esiEnabled && 'ESI', p.ptEnabled && 'PT']
                            .filter(Boolean)
                            .join(', ') || 'None'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <h3 className="font-bold text-slate-900 text-sm flex items-center gap-2">
                <Upload className="w-4 h-4 text-brand-600" />
                Bulk Import Salary Profiles (CSV / Excel)
              </h3>
              <textarea
                rows={4}
                value={salaryCsv}
                onChange={(e) => setSalaryCsv(e.target.value)}
                className="w-full p-2.5 font-mono text-xs border border-slate-200 rounded-lg"
              />
              <button
                type="button"
                onClick={handleBulkImportProfiles}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-xs font-semibold rounded-lg"
              >
                <Upload className="w-3.5 h-3.5" />
                Import Salary CSV
              </button>
            </div>
          </div>
        </div>
      )}

      {tab === 'advances' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form onSubmit={handleCreateAdvance} className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
            <h2 className="font-bold text-slate-900 text-base">Issue Salary Advance / Udhaar</h2>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Employee</label>
              <select
                required
                value={advanceForm.employeeId}
                onChange={(e) => setAdvanceForm({ ...advanceForm, employeeId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Select employee...</option>
                {employees.map((emp) => (
                  <option key={emp._id} value={emp._id}>
                    {emp.fullName} ({emp.employeeId})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Total Amount (₹)</label>
              <input
                type="number"
                required
                value={advanceForm.totalAmount}
                onChange={(e) => setAdvanceForm({ ...advanceForm, totalAmount: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Monthly EMI Deduction (₹)</label>
              <input
                type="number"
                required
                value={advanceForm.monthlyDeduction}
                onChange={(e) => setAdvanceForm({ ...advanceForm, monthlyDeduction: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <button
              type="submit"
              className="w-full px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-lg"
            >
              Record Advance
            </button>
          </form>

          <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 font-bold text-slate-900 text-sm">
              Advance Ledger ({advances.length})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-xs uppercase text-slate-600">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-4 py-3">Total</th>
                    <th className="px-4 py-3">EMI / Mo</th>
                    <th className="px-4 py-3">Remaining</th>
                    <th className="px-4 py-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {advances.map((a) => (
                    <tr key={a._id}>
                      <td className="px-4 py-3 font-medium">
                        {a.employee?.fullName} ({a.employee?.employeeId})
                      </td>
                      <td className="px-4 py-3">₹{a.totalAmount}</td>
                      <td className="px-4 py-3">₹{a.monthlyDeduction}</td>
                      <td className="px-4 py-3 font-semibold text-amber-700">₹{a.remainingBalance}</td>
                      <td className="px-4 py-3 text-xs font-semibold">{a.status}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
