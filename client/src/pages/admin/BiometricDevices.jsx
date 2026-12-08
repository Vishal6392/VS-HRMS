import React, { useEffect, useState } from 'react';
import {
  Fingerprint,
  ScanFace,
  Plus,
  Play,
  Trash2,
  RefreshCw,
  ShieldAlert,
  Copy,
  Check,
  Server,
} from 'lucide-react';
import api from '../../api/axios';

export default function BiometricDevices() {
  const [devices, setDevices] = useState([]);
  const [logs, setLogs] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [locations, setLocations] = useState([]);
  const [biometricEnabled, setBiometricEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [createdSecret, setCreatedSecret] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  // Add device form
  const [deviceForm, setDeviceForm] = useState({
    deviceName: '',
    serialNumber: '',
    deviceType: 'COMBO',
    protocol: 'ZKTECO_ADMS',
    locationId: '',
    debounceSeconds: 120,
  });

  // Simulator form
  const [simForm, setSimForm] = useState({
    deviceId: '',
    employeeId: '',
    verifyMode: 'FACE',
    punchTimestamp: '',
  });
  const [simRunning, setSimRunning] = useState(false);

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [devRes, logRes, empRes, locRes] = await Promise.all([
        api.get('/biometric/devices'),
        api.get('/biometric/logs?limit=30'),
        api.get('/employees'),
        api.get('/locations'),
      ]);
      const devList = devRes.data?.data || [];
      setDevices(devList);
      setBiometricEnabled(Boolean(devRes.data?.biometricSyncEnabled));
      setLogs(logRes.data?.data || []);
      setEmployees(empRes.data?.data || []);
      setLocations(locRes.data?.data || []);
      if (devList.length > 0 && !simForm.deviceId) {
        setSimForm((prev) => ({ ...prev, deviceId: devList[0]._id }));
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load biometric data.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleCopy = (text, key) => {
    navigator.clipboard?.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  };

  const handleCreateDevice = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setCreatedSecret(null);
    try {
      const res = await api.post('/biometric/devices', deviceForm);
      const created = res.data?.data;
      setCreatedSecret({
        serialNumber: created.serialNumber,
        deviceKey: created.deviceKey,
        webhookSecret: created.webhookSecret,
      });
      setDeviceForm({
        deviceName: '',
        serialNumber: '',
        deviceType: 'COMBO',
        protocol: 'ZKTECO_ADMS',
        locationId: '',
        debounceSeconds: 120,
      });
      setNotice('Biometric device registered.');
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to register device.');
    }
  };

  const handleDeleteDevice = async (id) => {
    if (!window.confirm('Remove this biometric device?')) return;
    try {
      await api.delete(`/biometric/devices/${id}`);
      setNotice('Device removed.');
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to delete device.');
    }
  };

  const handleSimulate = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSimRunning(true);
    try {
      const payload = {
        deviceId: simForm.deviceId,
        employeeId: simForm.employeeId,
        verifyMode: simForm.verifyMode,
        ...(simForm.punchTimestamp ? { punchTimestamp: new Date(simForm.punchTimestamp).toISOString() } : {}),
      };
      const res = await api.post('/biometric/simulate', payload);
      setNotice(res.data?.message || 'Simulated punch processed.');
      await loadAll();
    } catch (err) {
      setError(err.response?.data?.message || 'Punch simulation failed.');
    } finally {
      setSimRunning(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Fingerprint className="w-6 h-6 text-brand-600" />
            Biometric Devices & Punch Simulator
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Register Face & Fingerprint terminals (ZKTeco / eSSL ADMS or Signed Webhook) and test live punches.
          </p>
        </div>
        <button
          type="button"
          onClick={loadAll}
          className="inline-flex items-center gap-2 px-3 py-2 text-sm font-medium bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
        >
          <RefreshCw className="w-4 h-4" />
          Refresh
        </button>
      </div>

      {!biometricEnabled && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-amber-900">
          <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5 text-amber-600" />
          <div className="text-sm">
            <p className="font-semibold">Biometric Sync Add-on is currently OFF for this company</p>
            <p className="text-amber-700 mt-0.5">
              You can pre-register devices here, and ask Platform Super Admin to enable{' '}
              <code className="bg-amber-100 px-1 rounded">biometricSync</code> when hardware goes live.
            </p>
          </div>
        </div>
      )}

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

      {createdSecret && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-4 space-y-2 text-sm">
          <p className="font-semibold text-indigo-950">
            Save Webhook Credentials for {createdSecret.serialNumber} (shown once)
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-indigo-700">Endpoint:</span>
            <code className="bg-white px-2 py-1 rounded border border-indigo-200 text-xs">
              /api/biometric/push/{createdSecret.deviceKey}
            </code>
            <button
              type="button"
              onClick={() => handleCopy(createdSecret.webhookSecret, 'secret')}
              className="inline-flex items-center gap-1 px-2.5 py-1 bg-indigo-600 text-white rounded text-xs font-medium"
            >
              {copiedKey === 'secret' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              Copy Secret
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Register Device */}
        <form onSubmit={handleCreateDevice} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Plus className="w-4 h-4 text-brand-600" />
            Register Biometric Terminal
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Device Name</label>
              <input
                type="text"
                required
                placeholder="Main Gate Face Terminal"
                value={deviceForm.deviceName}
                onChange={(e) => setDeviceForm({ ...deviceForm, deviceName: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Serial Number (SN)</label>
              <input
                type="text"
                required
                placeholder="ZK-IND-1001"
                value={deviceForm.serialNumber}
                onChange={(e) => setDeviceForm({ ...deviceForm, serialNumber: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Biometric Type</label>
              <select
                value={deviceForm.deviceType}
                onChange={(e) => setDeviceForm({ ...deviceForm, deviceType: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="COMBO">Face + Fingerprint (Combo)</option>
                <option value="FACE">Face Recognition</option>
                <option value="FINGERPRINT">Fingerprint / Thumb</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Protocol</label>
              <select
                value={deviceForm.protocol}
                onChange={(e) => setDeviceForm({ ...deviceForm, protocol: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="ZKTECO_ADMS">ZKTeco ADMS (/iclock/cdata)</option>
                <option value="ESSL_ADMS">eSSL ADMS (/iclock/cdata)</option>
                <option value="WEBHOOK">Signed Cloud Webhook</option>
                <option value="SIMULATOR">Test Simulator Only</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Assigned Location</label>
              <select
                value={deviceForm.locationId}
                onChange={(e) => setDeviceForm({ ...deviceForm, locationId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Any / Unassigned</option>
                {locations.map((loc) => (
                  <option key={loc._id} value={loc._id}>
                    {loc.locationName || loc.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Debounce (Seconds)</label>
              <input
                type="number"
                min={0}
                max={3600}
                value={deviceForm.debounceSeconds}
                onChange={(e) => setDeviceForm({ ...deviceForm, debounceSeconds: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            className="w-full sm:w-auto px-4 py-2 bg-brand-600 hover:bg-brand-700 text-white text-sm font-semibold rounded-lg"
          >
            Register Terminal
          </button>
        </form>

        {/* Admin Punch Simulator */}
        <form onSubmit={handleSimulate} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <ScanFace className="w-4 h-4 text-brand-600" />
            Admin Biometric Punch Simulator
          </h2>
          <p className="text-xs text-slate-500">
            Test Face & Fingerprint punches through the live Attendance Engine (smart IN/OUT + debounce + Month Lock).
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Terminal</label>
              <select
                required
                value={simForm.deviceId}
                onChange={(e) => setSimForm({ ...simForm, deviceId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Select device...</option>
                {devices.map((d) => (
                  <option key={d._id} value={d._id}>
                    {d.deviceName} ({d.serialNumber})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Employee</label>
              <select
                required
                value={simForm.employeeId}
                onChange={(e) => setSimForm({ ...simForm, employeeId: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="">Select employee...</option>
                {employees.map((emp) => (
                  <option key={emp._id} value={emp.biometricUserId || emp.employeeId}>
                    {emp.fullName} ({emp.employeeId}
                    {emp.biometricUserId ? ` · Bio:${emp.biometricUserId}` : ''})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Verify Mode</label>
              <select
                value={simForm.verifyMode}
                onChange={(e) => setSimForm({ ...simForm, verifyMode: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              >
                <option value="FACE">Face Scan</option>
                <option value="FINGERPRINT">Fingerprint (Thumb)</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Timestamp (Optional)</label>
              <input
                type="datetime-local"
                value={simForm.punchTimestamp}
                onChange={(e) => setSimForm({ ...simForm, punchTimestamp: e.target.value })}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg text-sm"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={simRunning || !biometricEnabled || devices.length === 0}
            className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-semibold rounded-lg"
          >
            <Play className="w-4 h-4" />
            {simRunning ? 'Simulating...' : 'Simulate Biometric Punch'}
          </button>
        </form>
      </div>

      {/* Registered Devices List */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <Server className="w-4 h-4 text-slate-500" />
            Registered Terminals ({devices.length})
          </h2>
          <span className="text-xs text-slate-500">ADMS URL: /iclock/cdata?SN=SERIAL</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Device</th>
                <th className="px-4 py-3">Serial / Key</th>
                <th className="px-4 py-3">Protocol</th>
                <th className="px-4 py-3">Punches</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    Loading terminals...
                  </td>
                </tr>
              ) : devices.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No biometric devices registered yet.
                  </td>
                </tr>
              ) : (
                devices.map((d) => (
                  <tr key={d._id}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900">{d.deviceName}</div>
                      <div className="text-xs text-slate-500">
                        {d.deviceType}{' '}
                        {d.locationId?.locationName || d.locationId?.name
                          ? `· ${d.locationId.locationName || d.locationId.name}`
                          : ''}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">
                      <div>{d.serialNumber}</div>
                      <div className="text-slate-400">{d.deviceKey}</div>
                    </td>
                    <td className="px-4 py-3 text-xs">{d.protocol}</td>
                    <td className="px-4 py-3 font-semibold">{d.punchCount || 0}</td>
                    <td className="px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleDeleteDevice(d._id)}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                        title="Remove terminal"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Punch Logs */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200">
          <h2 className="text-base font-bold text-slate-900">Recent Biometric Punch Logs</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase">
              <tr>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Employee</th>
                <th className="px-4 py-3">Terminal</th>
                <th className="px-4 py-3">Mode</th>
                <th className="px-4 py-3">Result</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {logs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    No biometric punch logs recorded yet.
                  </td>
                </tr>
              ) : (
                logs.map((log) => (
                  <tr key={log._id}>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {new Date(log.punchTimestamp).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-medium text-slate-900">
                        {log.employee?.fullName || log.biometricUserId}
                      </span>
                      {log.employeeId && (
                        <span className="text-xs text-slate-500 ml-1">({log.employeeId})</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">{log.device?.deviceName || log.serialNumber}</td>
                    <td className="px-4 py-3 text-xs font-medium">{log.verifyMode}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-semibold ${
                          log.resolvedEventType === 'CHECK_IN' || log.resolvedEventType === 'CHECK_OUT'
                            ? 'bg-emerald-100 text-emerald-700'
                            : log.resolvedEventType === 'DEBOUNCED' || log.resolvedEventType === 'IGNORED'
                            ? 'bg-amber-100 text-amber-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {log.resolvedEventType}
                      </span>
                      <span className="text-xs text-slate-500 ml-2">{log.statusMessage}</span>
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
