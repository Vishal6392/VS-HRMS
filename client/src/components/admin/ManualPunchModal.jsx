import React, { useState, useEffect } from 'react';
import { Clock, CheckCircle2, AlertCircle, UserCheck } from 'lucide-react';
import api from '../../api/axios';
import Modal from '../common/Modal';
import Button from '../common/Button';

export const ManualPunchModal = ({
  isOpen,
  onClose,
  preselectedEmployee = null,
  defaultDate = '',
  onSuccess,
}) => {
  const [employees, setEmployees] = useState([]);
  const [loadingEmps, setLoadingEmps] = useState(false);
  const [employeeId, setEmployeeId] = useState('');
  const [attendanceDate, setAttendanceDate] = useState(
    () => defaultDate || new Date().toISOString().split('T')[0]
  );
  const [mode, setMode] = useState('SINGLE');
  const [eventType, setEventType] = useState('CHECK_IN');
  const [punchTime, setPunchTime] = useState('09:30');
  const [checkInTime, setCheckInTime] = useState('09:30');
  const [checkOutTime, setCheckOutTime] = useState('18:30');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setReason('');
    setAttendanceDate(defaultDate || new Date().toISOString().split('T')[0]);
    if (preselectedEmployee?._id) {
      setEmployeeId(preselectedEmployee._id);
    } else {
      setEmployeeId('');
      setLoadingEmps(true);
      api
        .get('/employees?status=ACTIVE&limit=500')
        .then((res) => {
          if (res.data.success) {
            const list = res.data.data || [];
            setEmployees(list);
            if (list.length > 0) setEmployeeId((prev) => prev || list[0]._id);
          }
        })
        .catch(() => {})
        .finally(() => setLoadingEmps(false));
    }
  }, [isOpen, preselectedEmployee?._id, defaultDate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!employeeId) {
      setError('Please select an employee.');
      return;
    }
    if (!reason.trim()) {
      setError('Please enter a reason (required for audit log).');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const payload = {
        employeeId,
        attendanceDate,
        mode,
        reason: reason.trim(),
        ...(mode === 'CHECK_IN_OUT'
          ? { checkInTime, checkOutTime }
          : { eventType, punchTime }),
      };

      const res = await api.post('/attendance/manual-punch', payload);
      if (res.data.success) {
        onSuccess?.(res.data.message);
        onClose();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to record manual punch.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Record Manual Punch (HR / Owner)"
      subtitle="Mark attendance on behalf of an employee when phone/camera/biometric fails. Permanently logged as MANUAL."
      maxWidth="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4 text-xs">
        {error && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div>
          <label className="block font-semibold uppercase text-slate-600 mb-1">
            Employee *
          </label>
          {preselectedEmployee ? (
            <div className="p-2.5 bg-slate-100 border border-slate-200 rounded-lg font-bold text-slate-900 flex items-center gap-2">
              <UserCheck className="w-4 h-4 text-brand-600 shrink-0" />
              <span>
                {preselectedEmployee.fullName} ({preselectedEmployee.employeeId})
              </span>
            </div>
          ) : loadingEmps ? (
            <div className="p-2.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-500">
              Loading your team employees...
            </div>
          ) : (
            <select
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              required
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-brand-500 font-medium"
            >
              <option value="">Select Employee...</option>
              {employees.map((emp) => (
                <option key={emp._id} value={emp._id}>
                  {emp.fullName} ({emp.employeeId}) — {emp.department}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">
              Attendance Date *
            </label>
            <input
              type="date"
              required
              value={attendanceDate}
              onChange={(e) => setAttendanceDate(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono"
            />
          </div>

          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">
              Punch Mode
            </label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value)}
              className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium"
            >
              <option value="SINGLE">Single Punch (In / Out)</option>
              <option value="CHECK_IN_OUT">Full Pair (In + Out)</option>
            </select>
          </div>
        </div>

        {mode === 'SINGLE' ? (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">
                Punch Type *
              </label>
              <select
                value={eventType}
                onChange={(e) => setEventType(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-medium"
              >
                <option value="CHECK_IN">Check In</option>
                <option value="CHECK_OUT">Check Out</option>
                <option value="BREAK_START">Break Start</option>
                <option value="BREAK_END">Break End</option>
              </select>
            </div>

            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">
                Time (IST) *
              </label>
              <input
                type="time"
                required
                value={punchTime}
                onChange={(e) => setPunchTime(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold"
              />
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">
                Check-In Time *
              </label>
              <input
                type="time"
                required
                value={checkInTime}
                onChange={(e) => setCheckInTime(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold uppercase text-slate-600 mb-1">
                Check-Out Time *
              </label>
              <input
                type="time"
                required
                value={checkOutTime}
                onChange={(e) => setCheckOutTime(e.target.value)}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg font-mono font-bold"
              />
            </div>
          </div>
        )}

        <div>
          <label className="block font-semibold uppercase text-slate-600 mb-1">
            Reason (Audit Log) *
          </label>
          <textarea
            rows={2}
            required
            placeholder="e.g., Employee phone battery dead / GPS signal error at site"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg resize-none"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={saving} icon={CheckCircle2}>
            Save Manual Punch
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default ManualPunchModal;
