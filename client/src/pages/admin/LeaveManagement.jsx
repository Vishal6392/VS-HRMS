import React, { useState, useEffect, useCallback } from 'react';
import {
  CalendarCheck,
  CheckCircle2,
  XCircle,
  Plus,
  RefreshCw,
  AlertTriangle,
  Sliders,
} from 'lucide-react';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import Modal from '../../components/common/Modal';

export const LeaveApprovals = () => {
  const { isOwnerOrHR } = useAuth();
  const [tab, setTab] = useState('requests');
  const [statusFilter, setStatusFilter] = useState('');
  const [requests, setRequests] = useState([]);
  const [leaveTypes, setLeaveTypes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [alert, setAlert] = useState(null);

  // Review Modal
  const [reviewTarget, setReviewTarget] = useState(null);
  const [reviewDecision, setReviewDecision] = useState('APPROVED');
  const [reviewRemarks, setReviewRemarks] = useState('');
  const [reviewing, setReviewing] = useState(false);

  // Create Leave Type Modal
  const [typeModalOpen, setTypeModalOpen] = useState(false);
  const [typeForm, setTypeForm] = useState({
    name: '',
    code: '',
    isPaid: true,
    annualQuota: 12,
    allowHalfDay: true,
  });
  const [savingType, setSavingType] = useState(false);

  const loadLeaves = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, typeRes] = await Promise.all([
        api.get(`/leaves${statusFilter ? `?status=${statusFilter}` : ''}`),
        api.get('/leaves/types'),
      ]);
      if (reqRes.data.success) setRequests(reqRes.data.data || []);
      if (typeRes.data.success) setLeaveTypes(typeRes.data.data || []);
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to load leave records.' });
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadLeaves();
  }, [loadLeaves]);

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewing(true);
    setAlert(null);
    try {
      const res = await api.post(`/leaves/${reviewTarget._id}/review`, {
        decision: reviewDecision,
        remarks: reviewRemarks,
      });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setReviewTarget(null);
        setReviewRemarks('');
        loadLeaves();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Review failed.' });
    } finally {
      setReviewing(false);
    }
  };

  const handleCreateType = async (e) => {
    e.preventDefault();
    setSavingType(true);
    try {
      const res = await api.post('/leaves/types', typeForm);
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setTypeModalOpen(false);
        setTypeForm({ name: '', code: '', isPaid: true, annualQuota: 12, allowHalfDay: true });
        loadLeaves();
      }
    } catch (err) {
      setAlert({ type: 'error', message: err.response?.data?.message || 'Failed to create leave type.' });
    } finally {
      setSavingType(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Leave Management</h1>
          <p className="text-sm text-slate-500">Approve/reject staff leave applications (auto-syncs Shift Roster).</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadLeaves} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {isOwnerOrHR && (
            <Button variant="primary" size="sm" onClick={() => setTypeModalOpen(true)}>
              <Plus className="w-4 h-4 mr-1" />
              Add Leave Type
            </Button>
          )}
        </div>
      </div>

      {alert && (
        <div
          className={`p-4 rounded-xl text-xs sm:text-sm flex items-center justify-between border ${
            alert.type === 'error'
              ? 'bg-rose-50 border-rose-200 text-rose-800'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span>{alert.message}</span>
          <button type="button" onClick={() => setAlert(null)} className="text-xs underline">
            Dismiss
          </button>
        </div>
      )}

      <div className="inline-flex bg-white p-1 rounded-xl border border-slate-200 shadow-xs">
        <button
          type="button"
          onClick={() => setTab('requests')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
            tab === 'requests' ? 'bg-brand-600 text-white' : 'text-slate-600'
          }`}
        >
          <CalendarCheck className="w-3.5 h-3.5" />
          Requests ({requests.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('types')}
          className={`px-4 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
            tab === 'types' ? 'bg-brand-600 text-white' : 'text-slate-600'
          }`}
        >
          <Sliders className="w-3.5 h-3.5" />
          Leave Types ({leaveTypes.length})
        </button>
      </div>

      {tab === 'requests' ? (
        <Card className="border-slate-200 overflow-hidden">
          <div className="p-4 border-b border-slate-100 bg-slate-50/50 flex items-center justify-between">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="text-xs bg-white border border-slate-200 rounded-lg px-3 py-1.5"
            >
              <option value="">All Statuses</option>
              <option value="PENDING">PENDING</option>
              <option value="APPROVED">APPROVED</option>
              <option value="REJECTED">REJECTED</option>
              <option value="CANCELLED">CANCELLED</option>
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
                <tr>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3">Leave Type & Dates</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {requests.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="py-10 text-center text-slate-400">
                      No leave requests found.
                    </td>
                  </tr>
                ) : (
                  requests.map((r) => (
                    <tr key={r._id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-bold text-slate-900">{r.employee?.fullName}</div>
                        <div className="text-[11px] text-slate-500 font-mono">
                          {r.employee?.employeeId} · {r.employee?.department}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-brand-700">{r.leaveType?.name || r.leaveTypeCode}</div>
                        <div className="font-mono text-[11px] text-slate-600">
                          {r.startDate === r.endDate ? r.startDate : `${r.startDate} → ${r.endDate}`} ({r.totalDays}d)
                        </div>
                        {r.overlapDates?.length > 0 && (
                          <div className="text-[10px] text-amber-700 flex items-center gap-1 mt-0.5">
                            <AlertTriangle className="w-3 h-3" /> Overlap noticed: {r.overlapDates.join(', ')}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 max-w-xs text-slate-700">{r.reason}</td>
                      <td className="px-4 py-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                            r.status === 'APPROVED'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : r.status === 'REJECTED'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : r.status === 'CANCELLED'
                              ? 'bg-slate-100 text-slate-500 border-slate-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {r.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        {r.status === 'PENDING' ? (
                          <div className="inline-flex gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(r);
                                setReviewDecision('APPROVED');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 font-semibold"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5 inline mr-1" />
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewTarget(r);
                                setReviewDecision('REJECTED');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 border border-rose-200 hover:bg-rose-100 font-semibold"
                            >
                              <XCircle className="w-3.5 h-3.5 inline mr-1" />
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">
                            {r.reviewedByName || 'Processed'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {leaveTypes.map((lt) => (
            <Card key={lt._id} className="p-4 border-slate-200">
              <div className="flex items-center justify-between">
                <span className="font-bold text-sm text-slate-900">{lt.name}</span>
                <span className="font-mono text-xs px-2 py-0.5 rounded bg-brand-50 text-brand-700 font-bold">
                  {lt.code}
                </span>
              </div>
              <div className="mt-3 text-xs text-slate-600 space-y-1">
                <div>Annual Quota: <strong>{lt.annualQuota} days</strong></div>
                <div>Pay Type: <strong>{lt.isPaid ? 'Paid Leave' : 'Unpaid (LOP)'}</strong></div>
                <div>Half-Day Allowed: <strong>{lt.allowHalfDay ? 'Yes' : 'No'}</strong></div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Review Modal */}
      <Modal
        isOpen={Boolean(reviewTarget)}
        onClose={() => setReviewTarget(null)}
        title={`${reviewDecision === 'APPROVED' ? 'Approve' : 'Reject'} Leave Request`}
        subtitle={`${reviewTarget?.employee?.fullName || ''} (${reviewTarget?.startDate} → ${reviewTarget?.endDate})`}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleReviewSubmit} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">Optional Remarks</label>
            <textarea
              rows={3}
              value={reviewRemarks}
              onChange={(e) => setReviewRemarks(e.target.value)}
              placeholder="Approval / rejection note..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setReviewTarget(null)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant={reviewDecision === 'APPROVED' ? 'primary' : 'danger'}
              size="sm"
              isLoading={reviewing}
            >
              Confirm {reviewDecision}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Add Leave Type Modal */}
      <Modal
        isOpen={typeModalOpen}
        onClose={() => setTypeModalOpen(false)}
        title="Add Company Leave Type"
        subtitle="Defines leave policy for employees in your company."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateType} className="space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Name *</label>
              <input
                type="text"
                required
                placeholder="e.g. Maternity Leave"
                value={typeForm.name}
                onChange={(e) => setTypeForm({ ...typeForm, name: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">Code *</label>
              <input
                type="text"
                required
                placeholder="e.g. ML"
                value={typeForm.code}
                onChange={(e) => setTypeForm({ ...typeForm, code: e.target.value.toUpperCase() })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">Annual Quota (Days)</label>
            <input
              type="number"
              min={0}
              value={typeForm.annualQuota}
              onChange={(e) => setTypeForm({ ...typeForm, annualQuota: Number(e.target.value) })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            />
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={typeForm.isPaid}
              onChange={(e) => setTypeForm({ ...typeForm, isPaid: e.target.checked })}
              className="accent-brand-600"
            />
            <span>Paid Leave</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={typeForm.allowHalfDay}
              onChange={(e) => setTypeForm({ ...typeForm, allowHalfDay: e.target.checked })}
              className="accent-brand-600"
            />
            <span>Allow Half-Day</span>
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={() => setTypeModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={savingType}>
              Create Leave Type
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default LeaveApprovals;
