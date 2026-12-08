import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarPlus,
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  History,
  Ban,
} from 'lucide-react';
import api from '../../api/axios';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';
import { formatDate } from '../../utils/formatters';

export const EmployeeLeaves = () => {
  const [balances, setBalances] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState(null);

  const [applyOpen, setApplyOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    leaveTypeId: '',
    startDate: new Date().toISOString().split('T')[0],
    endDate: new Date().toISOString().split('T')[0],
    isHalfDay: false,
    halfDaySession: 'FIRST_HALF',
    reason: '',
  });

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [balRes, typeRes, reqRes] = await Promise.all([
        api.get('/leaves/my-balances'),
        api.get('/leaves/types?activeOnly=true'),
        api.get('/leaves/my'),
      ]);
      if (balRes.data.success) setBalances(balRes.data.data || []);
      if (typeRes.data.success) {
        const list = typeRes.data.data || [];
        setLeaveTypes(list);
        if (list.length > 0 && !form.leaveTypeId) {
          setForm((prev) => ({ ...prev, leaveTypeId: list[0]._id }));
        }
      }
      if (reqRes.data.success) setRequests(reqRes.data.data || []);
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to load leave records.' });
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleApply = async (e) => {
    e.preventDefault();
    setSaving(true);
    setAlert(null);
    try {
      const res = await api.post('/leaves', {
        ...form,
        endDate: form.isHalfDay ? form.startDate : form.endDate,
      });
      if (res.data.success) {
        setAlert({
          type: res.data.warning ? 'warning' : 'success',
          message: res.data.message,
        });
        setApplyOpen(false);
        setForm((prev) => ({ ...prev, reason: '', isHalfDay: false }));
        loadData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to submit leave application.' });
    } finally {
      setSaving(false);
    }
  };

  const handleCancel = async (id) => {
    if (!window.confirm('Cancel this leave request?')) return;
    try {
      const res = await api.post(`/leaves/${id}/cancel`, { reason: 'Cancelled by employee' });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        loadData();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Unable to cancel request.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Leaves & Time Off</h2>
          <p className="text-xs text-slate-500">Check balances, apply for leave, and track HR approval status.</p>
        </div>
        <Button variant="primary" size="sm" icon={CalendarPlus} onClick={() => setApplyOpen(true)}>
          Apply Leave
        </Button>
      </div>

      {alert && (
        <div
          className={`p-3.5 rounded-xl text-xs flex items-center justify-between border ${
            alert.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : alert.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{alert.message}</span>
          <button type="button" onClick={() => setAlert(null)} className="underline font-semibold">
            Dismiss
          </button>
        </div>
      )}

      {/* Balances Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {balances.map((b) => {
          const lt = b.leaveType || {};
          const available =
            Number(b.allocated || 0) +
            Number(b.carriedForward || 0) -
            Number(b.used || 0) -
            Number(b.pending || 0);
          return (
            <Card key={b._id} className="p-4 border-slate-200">
              <div className="flex items-center justify-between text-xs font-bold text-slate-700">
                <span>{lt.name || 'Leave'}</span>
                <span className="px-1.5 py-0.5 rounded bg-brand-50 text-brand-700 font-mono text-[10px]">
                  {lt.code}
                </span>
              </div>
              <div className="text-2xl font-extrabold text-slate-900 mt-2">
                {lt.isPaid ? Math.max(0, available) : 'Unpaid'}
              </div>
              <div className="text-[11px] text-slate-500 mt-1">
                Used: {b.used} · Pending: {b.pending}
              </div>
            </Card>
          );
        })}
      </div>

      {/* History List */}
      <Card className="border-slate-200 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
            <History className="w-4 h-4 text-brand-600" />
            My Leave Applications
          </h3>
          <span className="text-xs text-slate-500">{requests.length} total</span>
        </div>

        <div className="divide-y divide-slate-100">
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading leave requests...</div>
          ) : requests.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No leave applications submitted yet.</div>
          ) : (
            requests.map((r) => (
              <div key={r._id} className="p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-xs text-slate-900">
                      {r.leaveType?.name || r.leaveTypeCode}
                    </span>
                    <span className="text-[11px] font-mono bg-slate-100 px-2 py-0.5 rounded text-slate-700">
                      {r.startDate === r.endDate ? r.startDate : `${r.startDate} → ${r.endDate}`} ({r.totalDays}d)
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                        r.status === 'APPROVED'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : r.status === 'REJECTED'
                          ? 'bg-rose-50 text-rose-700 border-rose-200'
                          : r.status === 'CANCELLED'
                          ? 'bg-slate-100 text-slate-500 border-slate-200'
                          : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {r.status === 'APPROVED' && <CheckCircle2 className="w-3 h-3" />}
                      {r.status === 'REJECTED' && <XCircle className="w-3 h-3" />}
                      {r.status === 'PENDING' && <Clock className="w-3 h-3" />}
                      {r.status}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{r.reason}</p>
                  {r.reviewRemarks && (
                    <p className="text-[11px] text-slate-500 italic">
                      HR Note ({r.reviewedByName}): {r.reviewRemarks}
                    </p>
                  )}
                  <div className="text-[10px] text-slate-400 flex flex-wrap gap-2 pt-0.5">
                    {(r.statusHistory || []).map((h, idx) => (
                      <span key={idx}>
                        {h.status} ({h.channel} · {formatDate(h.changedAt, 'dd MMM HH:mm')})
                      </span>
                    ))}
                  </div>
                </div>

                {['PENDING', 'APPROVED'].includes(r.status) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => handleCancel(r._id)}
                    className="self-start sm:self-center text-rose-600 border-rose-200 hover:bg-rose-50"
                  >
                    <Ban className="w-3.5 h-3.5 mr-1" />
                    Cancel
                  </Button>
                )}
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Apply Leave Modal */}
      <Modal
        isOpen={applyOpen}
        onClose={() => setApplyOpen(false)}
        title="Apply for Leave"
        subtitle="Submits request to your manager / HR via Bell & Email."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleApply} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">Leave Type *</label>
            <select
              required
              value={form.leaveTypeId}
              onChange={(e) => setForm({ ...form, leaveTypeId: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            >
              {leaveTypes.map((lt) => (
                <option key={lt._id} value={lt._id}>
                  {lt.name} ({lt.code}) {lt.isPaid ? '' : '— Unpaid'}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Start Date *</label>
              <input
                type="date"
                required
                value={form.startDate}
                onChange={(e) =>
                  setForm({
                    ...form,
                    startDate: e.target.value,
                    endDate: form.endDate < e.target.value ? e.target.value : form.endDate,
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
              />
            </div>

            {!form.isHalfDay && (
              <div>
                <label className="block font-semibold uppercase text-slate-600 mb-1">End Date *</label>
                <input
                  type="date"
                  required
                  min={form.startDate}
                  value={form.endDate}
                  onChange={(e) => setForm({ ...form, endDate: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={form.isHalfDay}
              onChange={(e) => setForm({ ...form, isHalfDay: e.target.checked })}
              className="accent-brand-600"
            />
            <span className="font-medium text-slate-700">Apply for Half Day (0.5 day)</span>
          </label>

          {form.isHalfDay && (
            <select
              value={form.halfDaySession}
              onChange={(e) => setForm({ ...form, halfDaySession: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            >
              <option value="FIRST_HALF">First Half</option>
              <option value="SECOND_HALF">Second Half</option>
            </select>
          )}

          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">Reason *</label>
            <textarea
              rows={3}
              required
              placeholder="Reason for leave..."
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setApplyOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={saving}>
              Submit Request
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default EmployeeLeaves;
