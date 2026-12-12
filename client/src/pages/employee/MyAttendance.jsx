import React, { useState, useEffect } from 'react';
import * as XLSX from 'xlsx';
import api from '../../api/axios';
import Card from '../../components/common/Card';
import Button from '../../components/common/Button';
import StatusBadge from '../../components/common/StatusBadge';
import Modal from '../../components/common/Modal';
import AttendanceTimeline from '../../components/attendance/AttendanceTimeline';
import EmptyState from '../../components/common/EmptyState';
import {
  Calendar,
  Clock,
  ChevronRight,
  Loader2,
  CalendarCheck,
  FileSpreadsheet,
} from 'lucide-react';
import {
  formatDate,
  formatTime,
  formatDecimalHours,
  formatMinutesToDuration,
} from '../../utils/formatters';

export const MyAttendance = () => {
  const [history, setHistory] = useState([]);
  const [regularizations, setRegularizations] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedRecord, setSelectedRecord] = useState(null);
  const [regModalOpen, setRegModalOpen] = useState(false);
  const [regForm, setRegForm] = useState({
    attendanceDate: new Date().toISOString().split('T')[0],
    eventType: 'CHECK_IN',
    requestedTime: '09:30',
    reason: '',
  });
  const [regSaving, setRegSaving] = useState(false);
  const [regNotice, setRegNotice] = useState('');
  const [regError, setRegError] = useState('');

  const loadData = async () => {
    setIsLoading(true);
    try {
      const [histRes, regRes] = await Promise.all([
        api.get('/attendance/my-history'),
        api.get('/attendance/regularizations/my'),
      ]);
      if (histRes.data.success) setHistory(histRes.data.data || []);
      if (regRes.data.success) setRegularizations(regRes.data.data || []);
    } catch (err) {
      console.error('Failed to fetch personal attendance history:', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleSubmitRegularization = async (e) => {
    e.preventDefault();
    setRegSaving(true);
    setRegError('');
    setRegNotice('');
    try {
      const res = await api.post('/attendance/regularizations', regForm);
      setRegNotice(res.data?.message || 'Missed-punch request submitted.');
      setRegModalOpen(false);
      setRegForm({ ...regForm, reason: '' });
      await loadData();
    } catch (err) {
      setRegError(err.response?.data?.message || 'Failed to submit request.');
    } finally {
      setRegSaving(false);
    }
  };

  const handleExportExcel = () => {
    if (!history || history.length === 0) return;
    const exportRows = history.map((r) => ({
      'Date': r.attendanceDate,
      'Shift': r.shift?.shiftName || 'General Shift',
      'Check In': r.firstCheckIn ? formatTime(r.firstCheckIn) : '—',
      'Check Out': r.lastCheckOut ? formatTime(r.lastCheckOut) : '—',
      'Break (Min)': r.breakDurationMinutes || 0,
      'Working Hours': r.workingHours ? Number(r.workingHours.toFixed(2)) : 0,
      'Late (Min)': r.lateMinutes || 0,
      'Overtime (Min)': r.overtimeMinutes || 0,
      'Status': r.status,
    }));
    const worksheet = XLSX.utils.json_to_sheet(exportRows);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'My Attendance');
    XLSX.writeFile(workbook, `My_Attendance_History_${new Date().toISOString().split('T')[0]}.xlsx`);
  };

  if (isLoading) {
    return (
      <div className="py-20 flex flex-col items-center justify-center text-slate-400">
        <Loader2 className="w-8 h-8 animate-spin text-brand-600 mb-3" />
        <p className="text-sm font-medium text-slate-600">Loading your attendance records...</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
        <div>
          <h2 className="text-lg font-bold text-slate-900">My Attendance History</h2>
          <p className="text-xs text-slate-500">Review your past punches and working hours.</p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            icon={Clock}
            onClick={() => {
              setRegError('');
              setRegModalOpen(true);
            }}
            className="text-xs font-semibold"
          >
            Fix Missing Punch
          </Button>
          {history.length > 0 && (
            <Button
              variant="success"
              size="sm"
              icon={FileSpreadsheet}
              onClick={handleExportExcel}
              className="text-xs bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-xs"
            >
              Download Excel
            </Button>
          )}
        </div>
      </div>

      {regNotice && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 px-3 py-2 rounded-xl text-xs font-medium">
          {regNotice}
        </div>
      )}

      {regularizations.length > 0 && (
        <Card className="p-4 border-slate-200 space-y-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Missed-Punch Requests
          </h3>
          <div className="space-y-2">
            {regularizations.slice(0, 5).map((r) => (
              <div
                key={r._id}
                className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-0"
              >
                <div>
                  <span className="font-semibold text-slate-800">
                    {r.attendanceDate} · {r.eventType}
                  </span>
                  <span className="text-slate-500 ml-2">
                    ({formatTime(r.approvedTimestamp || r.requestedTimestamp)})
                  </span>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                    r.status === 'APPROVED'
                      ? 'bg-emerald-100 text-emerald-700'
                      : r.status === 'REJECTED'
                      ? 'bg-rose-100 text-rose-700'
                      : 'bg-amber-100 text-amber-700'
                  }`}
                >
                  {r.status}
                </span>
              </div>
            ))}
          </div>
        </Card>
      )}

      {history.length === 0 ? (
        <Card className="p-8">
          <EmptyState
            icon={CalendarCheck}
            title="No Attendance History"
            description="You do not have any past attendance records logged yet."
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {history.map((record) => (
            <Card
              key={record._id}
              hover
              onClick={() => setSelectedRecord(record)}
              className="p-4 cursor-pointer border-slate-200/90 transition-transform active:scale-[0.99]"
            >
              <div className="flex items-center justify-between mb-2">
                <div className="flex items-center gap-2">
                  <Calendar className="w-4 h-4 text-brand-600" />
                  <span className="text-sm font-bold text-slate-900 font-mono">
                    {formatDate(record.attendanceDate)}
                  </span>
                  <span className="text-[11px] text-slate-400 font-medium">
                    ({record.shift?.shiftName || 'General Shift'})
                  </span>
                </div>
                <StatusBadge status={record.status} />
              </div>

              <div className="grid grid-cols-3 gap-2 py-2 px-3 bg-slate-50 rounded-lg text-xs text-center border border-slate-100">
                <div>
                  <span className="text-[10px] text-slate-400 uppercase block">Check In</span>
                  <span className="font-semibold text-slate-700 font-mono">
                    {record.firstCheckIn ? formatTime(record.firstCheckIn) : '—'}
                  </span>
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 uppercase block">Check Out</span>
                  <span className="font-semibold text-slate-700 font-mono">
                    {record.lastCheckOut ? formatTime(record.lastCheckOut) : '—'}
                  </span>
                </div>

                <div>
                  <span className="text-[10px] text-slate-400 uppercase block">Worked</span>
                  <span className="font-bold text-emerald-600 font-mono">
                    {formatDecimalHours(record.workingHours)}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 flex items-center justify-between text-xs text-slate-400">
                <span>
                  Break: {formatMinutesToDuration(record.breakDurationMinutes)} &bull; Late:{' '}
                  {formatMinutesToDuration(record.lateMinutes)}
                </span>
                <span className="text-brand-600 font-medium flex items-center gap-0.5 text-xs">
                  View Timeline <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Selected Day Timeline Modal */}
      <Modal
        isOpen={!!selectedRecord}
        onClose={() => setSelectedRecord(null)}
        title={`Attendance on ${formatDate(selectedRecord?.attendanceDate)}`}
        subtitle="Chronological audit of GPS punches and live photos."
        maxWidth="max-w-lg"
      >
        {selectedRecord && (
          <div className="space-y-4">
            <AttendanceTimeline
              events={selectedRecord.events || []}
              summary={selectedRecord}
            />
          </div>
        )}
      </Modal>
      {/* Missed-Punch Regularization Modal */}
      <Modal
        isOpen={regModalOpen}
        onClose={() => setRegModalOpen(false)}
        title="Request Missed Punch Fix"
        subtitle="HR will verify your actual time and add a manual punch."
      >
        <form onSubmit={handleSubmitRegularization} className="space-y-3 text-xs">
          {regError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-700 px-3 py-2 rounded-lg">
              {regError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Date</label>
              <input
                type="date"
                required
                value={regForm.attendanceDate}
                onChange={(e) => setRegForm({ ...regForm, attendanceDate: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 mb-1">Punch Type</label>
              <select
                value={regForm.eventType}
                onChange={(e) => setRegForm({ ...regForm, eventType: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              >
                <option value="CHECK_IN">CHECK IN</option>
                <option value="CHECK_OUT">CHECK OUT</option>
                <option value="BREAK_START">BREAK START</option>
                <option value="BREAK_END">BREAK END</option>
              </select>
            </div>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Actual Punch Time</label>
            <input
              type="time"
              required
              value={regForm.requestedTime}
              onChange={(e) => setRegForm({ ...regForm, requestedTime: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 mb-1">Reason</label>
            <textarea
              rows={2}
              required
              placeholder="e.g. Forgot to punch out / network issue at site"
              value={regForm.reason}
              onChange={(e) => setRegForm({ ...regForm, reason: e.target.value })}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setRegModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={regSaving}>
              Submit Request
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default MyAttendance;
