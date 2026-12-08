import React, { useEffect, useState } from 'react';
import { BellRing, Send, Save, Clock, MessageSquare, Mail, Smartphone } from 'lucide-react';
import api from '../../api/axios';

export default function NotificationSettings() {
  const [rules, setRules] = useState([]);
  const [logs, setLogs] = useState([]);
  const [whatsappAddonEnabled, setWhatsappAddonEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState('');
  const [digestRunning, setDigestRunning] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const [rulesRes, logsRes] = await Promise.all([
        api.get('/notifications/rules'),
        api.get('/notifications/logs?limit=30'),
      ]);
      setRules(rulesRes.data?.data || []);
      setWhatsappAddonEnabled(Boolean(rulesRes.data?.whatsappAddonEnabled));
      setLogs(logsRes.data?.data || []);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load notification settings.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const updateLocalRule = (id, updater) => {
    setRules((prev) => prev.map((r) => (r._id === id ? updater(r) : r)));
  };

  const handleSaveRule = async (rule) => {
    setSavingId(rule._id);
    setError('');
    setNotice('');
    try {
      await api.put(`/notifications/rules/${rule._id}`, {
        isEnabled: rule.isEnabled,
        channels: rule.channels,
        recipients: rule.recipients,
        quietHoursEnabled: rule.quietHoursEnabled,
        quietHoursStart: rule.quietHoursStart,
        quietHoursEnd: rule.quietHoursEnd,
        thresholdMinutes: rule.thresholdMinutes,
      });
      setNotice(`Saved rule: ${rule.label || rule.eventKey}`);
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to save notification rule.');
    } finally {
      setSavingId('');
    }
  };

  const handleRunDigest = async () => {
    setDigestRunning(true);
    setError('');
    setNotice('');
    try {
      const res = await api.post('/notifications/run-daily-digest', {});
      const s = res.data?.data;
      setNotice(
        `Daily digest executed for ${s?.attendanceDate}: Scheduled ${s?.totalScheduled}, Present ${s?.presentCount}, Late ${s?.lateCount}, Absent ${s?.absentCount}.`
      );
      await loadData();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to run daily digest.');
    } finally {
      setDigestRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <BellRing className="w-6 h-6 text-brand-600" />
            Notification Rules & Alerts Engine
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Configure Late Arrival, Absent Alerts, Daily Owner Summary, Quiet Hours, and Email/In-App delivery.
          </p>
        </div>
        <button
          type="button"
          onClick={handleRunDigest}
          disabled={digestRunning}
          className="inline-flex items-center gap-2 px-4 py-2 bg-brand-600 hover:bg-brand-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
        >
          <Send className="w-4 h-4" />
          {digestRunning ? 'Running Digest...' : 'Run Daily Summary Now'}
        </button>
      </div>

      {/* PlusChat WhatsApp Add-on Status Banner */}
      <div className="bg-slate-900 text-slate-100 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-start gap-3">
          <MessageSquare className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="text-sm">
            <p className="font-semibold">
              PlusChat WhatsApp Alerts:{' '}
              <span className={whatsappAddonEnabled ? 'text-emerald-400' : 'text-amber-300'}>
                {whatsappAddonEnabled ? 'ENABLED' : 'ON HOLD (OFF by Default)'}
              </span>
            </p>
            <p className="text-xs text-slate-400 mt-0.5">
              In-App & Email alerts are active now. WhatsApp alerts activate only when Super Admin enables the{' '}
              <code>whatsappAlerts</code> add-on.
            </p>
          </div>
        </div>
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

      {/* Rules List */}
      <div className="space-y-4">
        {loading ? (
          <div className="bg-white rounded-xl border border-slate-200 p-6 text-center text-slate-400 text-sm">
            Loading notification rules...
          </div>
        ) : (
          rules.map((rule) => (
            <div key={rule._id} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{rule.label || rule.eventKey}</h3>
                  <span className="text-xs font-mono text-slate-400">{rule.eventKey}</span>
                </div>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rule.isEnabled}
                      onChange={(e) =>
                        updateLocalRule(rule._id, (r) => ({ ...r, isEnabled: e.target.checked }))
                      }
                      className="rounded border-slate-300 text-brand-600"
                    />
                    Enabled
                  </label>
                  <button
                    type="button"
                    onClick={() => handleSaveRule(rule)}
                    disabled={savingId === rule._id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {savingId === rule._id ? 'Saving...' : 'Save'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                {/* Channels */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Delivery Channels</div>
                  <div className="flex flex-wrap gap-3">
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={Boolean(rule.channels?.inApp)}
                        onChange={(e) =>
                          updateLocalRule(rule._id, (r) => ({
                            ...r,
                            channels: { ...r.channels, inApp: e.target.checked },
                          }))
                        }
                      />
                      <Smartphone className="w-3.5 h-3.5 text-slate-500" /> In-App
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <input
                        type="checkbox"
                        checked={Boolean(rule.channels?.email)}
                        onChange={(e) =>
                          updateLocalRule(rule._id, (r) => ({
                            ...r,
                            channels: { ...r.channels, email: e.target.checked },
                          }))
                        }
                      />
                      <Mail className="w-3.5 h-3.5 text-slate-500" /> Email
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400">
                      <input
                        type="checkbox"
                        disabled={!whatsappAddonEnabled}
                        checked={Boolean(rule.channels?.whatsapp)}
                        onChange={(e) =>
                          updateLocalRule(rule._id, (r) => ({
                            ...r,
                            channels: { ...r.channels, whatsapp: e.target.checked },
                          }))
                        }
                      />
                      WhatsApp {!whatsappAddonEnabled && '(Add-on OFF)'}
                    </label>
                  </div>
                </div>

                {/* Recipients & Threshold */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Recipients</div>
                  <select
                    value={rule.recipients}
                    onChange={(e) =>
                      updateLocalRule(rule._id, (r) => ({ ...r, recipients: e.target.value }))
                    }
                    className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg text-xs"
                  >
                    <option value="EMPLOYEE">Employee Only</option>
                    <option value="APPROVERS">HR / Area Approvers</option>
                    <option value="OWNER">Owner / HR Admin</option>
                    <option value="EMPLOYEE_AND_APPROVERS">Employee + Approvers</option>
                  </select>
                </div>

                {/* Quiet Hours */}
                <div className="space-y-2">
                  <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 uppercase cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(rule.quietHoursEnabled)}
                      onChange={(e) =>
                        updateLocalRule(rule._id, (r) => ({ ...r, quietHoursEnabled: e.target.checked }))
                      }
                    />
                    <Clock className="w-3.5 h-3.5" /> Quiet Hours
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      type="time"
                      disabled={!rule.quietHoursEnabled}
                      value={rule.quietHoursStart || '22:00'}
                      onChange={(e) =>
                        updateLocalRule(rule._id, (r) => ({ ...r, quietHoursStart: e.target.value }))
                      }
                      className="px-2 py-1 border border-slate-200 rounded text-xs disabled:opacity-50"
                    />
                    <span className="text-xs text-slate-400">to</span>
                    <input
                      type="time"
                      disabled={!rule.quietHoursEnabled}
                      value={rule.quietHoursEnd || '07:00'}
                      onChange={(e) =>
                        updateLocalRule(rule._id, (r) => ({ ...r, quietHoursEnd: e.target.value }))
                      }
                      className="px-2 py-1 border border-slate-200 rounded text-xs disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Delivery Logs */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Recent Notification Delivery Logs</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Event</th>
                <th className="px-4 py-3">Channel</th>
                <th className="px-4 py-3">Recipient</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No notification delivery logs yet.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log._id}>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {new Date(log.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-xs font-medium">{log.eventKey}</td>
                    <td className="px-4 py-3 text-xs">{log.channel}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{log.recipient}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                          log.status === 'SENT'
                            ? 'bg-emerald-100 text-emerald-700'
                            : log.status.startsWith('SKIPPED')
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
