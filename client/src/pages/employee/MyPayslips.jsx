import React, { useEffect, useState } from 'react';
import { FileText, Send, Printer, CheckCircle2, Clock, XCircle } from 'lucide-react';
import api from '../../api/axios';

export default function MyPayslips() {
  const now = new Date();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [note, setNote] = useState('');
  const [requests, setRequests] = useState([]);
  const [payslips, setPayslips] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadData = async () => {
    try {
      const [reqRes, slipRes] = await Promise.all([
        api.get('/payroll/my-requests'),
        api.get('/payroll/my-payslips'),
      ]);
      setRequests(reqRes.data?.data || []);
      setPayslips(slipRes.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load payslips.');
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleRequestPayslip = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await api.post('/payroll/my-requests', {
        year,
        month,
        requestNote: note,
      });
      setNotice(res.data?.message || 'Payslip request submitted.');
      setNote('');
      await loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Could not submit payslip request.');
    }
  };

  const handlePrintPayslip = async (slipId) => {
    try {
      const res = await api.get(`/payroll/payslips/${slipId}/print`, {
        responseType: 'text',
      });
      const win = window.open('', '_blank');
      if (win) {
        win.document.write(res.data);
        win.document.close();
        win.focus();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to open printable payslip.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
          <FileText className="w-5 h-5 text-brand-600" />
          My Payslips
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Request salary slips from HR/Admin and download approved payslips.
        </p>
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

      {/* Request Payslip */}
      <form onSubmit={handleRequestPayslip} className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Request Payslip</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
          <input
            type="number"
            value={year}
            onChange={(e) => setYear(Number(e.target.value))}
            className="px-3 py-2 border border-slate-200 rounded-lg text-sm"
          />
          <input
            type="text"
            placeholder="Optional note..."
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="col-span-2 px-3 py-2 border border-slate-200 rounded-lg text-sm"
          />
        </div>
        <button
          type="submit"
          className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-lg"
        >
          <Send className="w-4 h-4" />
          Request Approval
        </button>
      </form>

      {/* Unlocked Approved Payslips */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Approved & Unlocked Payslips</h2>
        {payslips.length === 0 ? (
          <p className="text-sm text-slate-400">No unlocked payslips yet.</p>
        ) : (
          <div className="space-y-2">
            {payslips.map((slip) => (
              <div
                key={slip._id}
                className="flex items-center justify-between p-3 border border-slate-200 rounded-lg"
              >
                <div>
                  <div className="font-semibold text-slate-900">
                    {slip.month}/{slip.year} — ₹{slip.netPay}
                  </div>
                  <div className="text-xs text-slate-500">
                    Payable Days: {slip.payableDays} · Status: {slip.paymentStatus}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handlePrintPayslip(slip._id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white rounded-lg text-xs font-semibold"
                >
                  <Printer className="w-3.5 h-3.5" />
                  View / Print
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Request History */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 space-y-3">
        <h2 className="text-sm font-bold text-slate-900">Request Status History</h2>
        {requests.length === 0 ? (
          <p className="text-sm text-slate-400">No payslip requests submitted.</p>
        ) : (
          <div className="space-y-2">
            {requests.map((r) => (
              <div key={r._id} className="flex items-center justify-between text-sm py-2 border-b border-slate-100 last:border-0">
                <span>
                  {r.month}/{r.year}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-semibold">
                  {r.status === 'APPROVED' && <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                  {r.status === 'PENDING' && <Clock className="w-3.5 h-3.5 text-amber-600" />}
                  {r.status === 'REJECTED' && <XCircle className="w-3.5 h-3.5 text-rose-600" />}
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
