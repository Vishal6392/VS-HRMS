import React, { useState, useEffect } from 'react';
import {
  ShieldCheck,
  UserPlus,
  Shield,
  KeyRound,
  Trash2,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Lock,
  Eye,
  EyeOff,
  Sparkles,
  Users,
  Search,
  RefreshCw,
  MapPin,
  Edit3,
} from 'lucide-react';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../../components/common/Button';
import { Modal } from '../../components/common/Modal';
import { formatDate } from '../../utils/formatters';

export const AdminManagement = () => {
  const { user: currentUser, isOwner } = useAuth();
  const [admins, setAdmins] = useState([]);
  const [locations, setLocations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [alert, setAlert] = useState(null);

  // Create Admin Modal
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    name: '',
    email: '',
    password: '',
    accessRole: 'HR_ADMIN',
    managedLocationIds: [],
  });
  const [createLoading, setCreateLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Edit Scope Modal
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    id: '',
    name: '',
    email: '',
    accessRole: 'HR_ADMIN',
    managedLocationIds: [],
  });
  const [editLoading, setEditLoading] = useState(false);

  // Reset Password Modal
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [selectedAdmin, setSelectedAdmin] = useState(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetLoading, setResetLoading] = useState(false);
  const [showResetPassword, setShowResetPassword] = useState(false);

  // Delete Confirm Modal
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [adminToDelete, setAdminToDelete] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const fetchAdmins = async () => {
    setLoading(true);
    try {
      const [admRes, locRes] = await Promise.all([
        api.get('/admin-users'),
        api.get('/locations?status=ACTIVE'),
      ]);
      if (admRes.data.success) setAdmins(admRes.data.data || []);
      if (locRes.data.success) setLocations(locRes.data.data || []);
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.response?.data?.message || 'Failed to fetch admin team.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAdmins();
  }, []);

  const handleGeneratePassword = (targetSetter) => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%';
    let pass = '';
    for (let i = 0; i < 10; i++) {
      pass += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    targetSetter(pass);
  };

  const toggleLocationSelection = (locId, list, setter) => {
    const exists = list.includes(locId);
    const next = exists ? list.filter((id) => id !== locId) : [...list, locId];
    setter(next);
  };

  const handleCreateAdmin = async (e) => {
    e.preventDefault();
    if (!createForm.name || !createForm.email || !createForm.password) {
      setAlert({ type: 'error', message: 'Please fill all required fields.' });
      return;
    }
    setCreateLoading(true);
    setAlert(null);
    try {
      const res = await api.post('/admin-users', createForm);
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setCreateModalOpen(false);
        setCreateForm({
          name: '',
          email: '',
          password: '',
          accessRole: 'HR_ADMIN',
          managedLocationIds: [],
        });
        fetchAdmins();
      }
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.response?.data?.message || 'Failed to create team member.',
      });
    } finally {
      setCreateLoading(false);
    }
  };

  const openEditScope = (admin) => {
    setEditForm({
      id: admin._id,
      name: admin.name || '',
      email: admin.email || '',
      accessRole: admin.accessRole || 'HR_ADMIN',
      managedLocationIds: (admin.managedLocationIds || []).map((l) => String(l?._id || l)),
    });
    setEditModalOpen(true);
  };

  const handleUpdateScope = async (e) => {
    e.preventDefault();
    setEditLoading(true);
    setAlert(null);
    try {
      const res = await api.put(`/admin-users/${editForm.id}`, {
        name: editForm.name,
        accessRole: editForm.accessRole,
        managedLocationIds: editForm.managedLocationIds,
      });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setEditModalOpen(false);
        fetchAdmins();
      }
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.response?.data?.message || 'Failed to update role/locations.',
      });
    } finally {
      setEditLoading(false);
    }
  };

  const handleToggleStatus = async (admin) => {
    try {
      const res = await api.put(`/admin-users/${admin._id}/status`);
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setAdmins((prev) =>
          prev.map((a) => (a._id === admin._id ? { ...a, isActive: res.data.data.isActive } : a))
        );
      }
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.response?.data?.message || 'Failed to update admin status.',
      });
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 8) {
      setAlert({ type: 'error', message: 'Password must be at least 8 characters.' });
      return;
    }
    setResetLoading(true);
    setAlert(null);
    try {
      const res = await api.put(`/admin-users/${selectedAdmin._id}/password`, { newPassword });
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setResetModalOpen(false);
        setSelectedAdmin(null);
        setNewPassword('');
      }
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.response?.data?.message || 'Failed to reset password.',
      });
    } finally {
      setResetLoading(false);
    }
  };

  const handleDeleteAdmin = async () => {
    if (!adminToDelete) return;
    setDeleteLoading(true);
    try {
      const res = await api.delete(`/admin-users/${adminToDelete._id}`);
      if (res.data.success) {
        setAlert({ type: 'success', message: res.data.message });
        setDeleteModalOpen(false);
        setAdminToDelete(null);
        fetchAdmins();
      }
    } catch (err) {
      setAlert({
        type: 'error',
        message: err.response?.data?.message || 'Failed to delete admin.',
      });
    } finally {
      setDeleteLoading(false);
    }
  };

  const filteredAdmins = admins.filter(
    (a) =>
      a.name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.email?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.accessRole?.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const ownerCount = admins.filter((a) => a.accessRole === 'OWNER').length;
  const hrCount = admins.filter((a) => a.accessRole === 'HR_ADMIN').length;
  const areaCount = admins.filter((a) => a.accessRole === 'AREA_MANAGER').length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-brand-100 text-brand-700">
              Company Access Control
            </span>
            <span className="text-xs text-slate-400">•</span>
            <span className="text-xs font-medium text-slate-500">HR Admins & Area Managers</span>
          </div>
          <h1 className="text-2xl font-bold text-slate-900 mt-1 tracking-tight">
            Admin & Area Manager Team
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Delegate company HR control or assign location-scoped Area Managers.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={fetchAdmins} disabled={loading}>
            <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button variant="primary" size="sm" onClick={() => setCreateModalOpen(true)}>
            <UserPlus className="w-4 h-4 mr-1.5" />
            Add Admin / Area Manager
          </Button>
        </div>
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
            {alert.type === 'error' ? (
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            )}
            <span>{alert.message}</span>
          </div>
          <button type="button" onClick={() => setAlert(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Role Hierarchy Card */}
      <div className="bg-gradient-to-r from-brand-50 to-slate-50 border border-brand-200/80 rounded-2xl p-4 sm:p-5">
        <div className="flex items-start gap-3.5">
          <div className="w-9 h-9 rounded-xl bg-brand-600 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div className="space-y-1 text-xs sm:text-sm text-slate-600">
            <h3 className="font-bold text-slate-900">Company Role Isolation</h3>
            <p>
              <strong>Owner / HR Admin:</strong> Manage company employees, shifts, locations, branding, payroll lock, and audit logs.{' '}
              <strong>Area Manager:</strong> Restricted strictly to employees, rosters, and attendance within their assigned Work Locations.
            </p>
          </div>
        </div>
      </div>

      {/* Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            Total Team <Users className="w-4 h-4 text-slate-500" />
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2">{admins.length}</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            Owners <Shield className="w-4 h-4 text-brand-600" />
          </div>
          <div className="text-2xl font-bold text-brand-600 mt-2">{ownerCount}</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            HR Admins <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-bold text-emerald-600 mt-2">{hrCount}</div>
        </div>
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs font-semibold uppercase text-slate-500">
            Area Managers <MapPin className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-2xl font-bold text-amber-600 mt-2">{areaCount}</div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-card overflow-hidden">
        <div className="p-4 border-b border-slate-100 flex flex-col sm:flex-row items-center justify-between gap-3 bg-slate-50/50">
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search name, email, or role..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-xs rounded-xl border border-slate-200 bg-white"
            />
          </div>
          <div className="text-xs text-slate-500">
            Showing <strong>{filteredAdmins.length}</strong> accounts
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50/90 text-slate-600 uppercase text-[11px] font-semibold border-b border-slate-200">
              <tr>
                <th className="px-5 py-3.5">Profile</th>
                <th className="px-4 py-3.5">Role</th>
                <th className="px-4 py-3.5">Assigned Locations / Scope</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Last Login</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredAdmins.length === 0 ? (
                <tr>
                  <td colSpan="6" className="py-12 text-center text-slate-400">
                    {loading ? 'Loading admin team...' : 'No company admin accounts found.'}
                  </td>
                </tr>
              ) : (
                filteredAdmins.map((admin) => {
                  const isSelf = String(admin._id) === String(currentUser?._id);
                  const isTargetOwner = admin.accessRole === 'OWNER';
                  const canManage = !isSelf && (!isTargetOwner || isOwner);
                  return (
                    <tr key={admin._id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="px-5 py-4">
                        <div className="font-semibold text-slate-900">
                          {admin.name} {isSelf && <span className="text-[10px] text-brand-600">(You)</span>}
                        </div>
                        <div className="text-[11px] text-slate-500 font-mono">{admin.email}</div>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
                            isTargetOwner
                              ? 'bg-brand-50 text-brand-700 border-brand-200'
                              : admin.accessRole === 'AREA_MANAGER'
                              ? 'bg-amber-50 text-amber-800 border-amber-200'
                              : 'bg-slate-100 text-slate-700 border-slate-200'
                          }`}
                        >
                          {admin.accessRole}
                        </span>
                      </td>
                      <td className="px-4 py-4">
                        {admin.accessRole === 'AREA_MANAGER' ? (
                          <div className="flex flex-wrap gap-1">
                            {(admin.managedLocationIds || []).map((loc) => (
                              <span
                                key={loc._id || loc}
                                className="px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 text-[10px] font-medium"
                              >
                                {loc.locationName || loc}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span className="text-[11px] text-emerald-700 font-medium">All Company Locations</span>
                        )}
                      </td>
                      <td className="px-4 py-4">
                        {admin.isActive ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-700 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                            Suspended
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-slate-500 font-mono text-[11px]">
                        {admin.lastLogin ? formatDate(admin.lastLogin, 'dd MMM yyyy, HH:mm') : 'Never'}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {canManage ? (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditScope(admin)}
                              title="Edit Role / Locations"
                              className="p-1.5 text-slate-500 hover:text-brand-600 hover:bg-brand-50 rounded-lg border border-slate-200"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleStatus(admin)}
                              className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                                admin.isActive
                                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              }`}
                            >
                              {admin.isActive ? 'Suspend' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedAdmin(admin);
                                setNewPassword('');
                                setResetModalOpen(true);
                              }}
                              title="Reset Password"
                              className="p-1.5 text-slate-500 hover:text-brand-600 rounded-lg border border-slate-200"
                            >
                              <KeyRound className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAdminToDelete(admin);
                                setDeleteModalOpen(true);
                              }}
                              title="Delete"
                              className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg border border-slate-200"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Protected</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create Modal */}
      <Modal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        title="Add Company Admin or Area Manager"
        subtitle="Creates an account inside your company workspace."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleCreateAdmin} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 uppercase mb-1">Full Name *</label>
            <input
              type="text"
              required
              value={createForm.name}
              onChange={(e) => setCreateForm({ ...createForm, name: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 uppercase mb-1">Email *</label>
            <input
              type="email"
              required
              value={createForm.email}
              onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200"
            />
          </div>
          <div>
            <label className="block font-semibold text-slate-700 uppercase mb-1">Access Role *</label>
            <select
              value={createForm.accessRole}
              onChange={(e) => setCreateForm({ ...createForm, accessRole: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            >
              <option value="HR_ADMIN">HR_ADMIN (Full Company HR)</option>
              <option value="AREA_MANAGER">AREA_MANAGER (Location Scoped)</option>
              {isOwner && <option value="OWNER">OWNER (Co-Owner)</option>}
            </select>
          </div>

          {createForm.accessRole === 'AREA_MANAGER' && (
            <div>
              <label className="block font-semibold text-slate-700 uppercase mb-1">
                Assigned Work Locations *
              </label>
              <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1.5 bg-slate-50">
                {locations.length === 0 ? (
                  <p className="text-[11px] text-slate-400">Create active locations first.</p>
                ) : (
                  locations.map((loc) => (
                    <label key={loc._id} className="flex items-center gap-2 text-xs cursor-pointer">
                      <input
                        type="checkbox"
                        checked={createForm.managedLocationIds.includes(loc._id)}
                        onChange={() =>
                          toggleLocationSelection(loc._id, createForm.managedLocationIds, (next) =>
                            setCreateForm({ ...createForm, managedLocationIds: next })
                          )
                        }
                        className="accent-brand-600"
                      />
                      <span>{loc.locationName}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="font-semibold text-slate-700 uppercase">Initial Password *</label>
              <button
                type="button"
                onClick={() => handleGeneratePassword((val) => setCreateForm({ ...createForm, password: val }))}
                className="text-[11px] text-brand-600 font-semibold flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" /> Generate Strong
              </button>
            </div>
            <div className="relative">
              <input
                type={showPassword ? 'text' : 'password'}
                required
                minLength={8}
                value={createForm.password}
                onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono pr-10"
              />
              <button
                type="button"
                onClick={() => setShowPassword(!showPassword)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
              >
                {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setCreateModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" isLoading={createLoading}>
              Save Team Member
            </Button>
          </div>
        </form>
      </Modal>

      {/* Edit Role / Area Scope Modal */}
      <Modal
        isOpen={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        title={`Edit Scope — ${editForm.name}`}
        subtitle={editForm.email}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleUpdateScope} className="space-y-4 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 uppercase mb-1">Role</label>
            <select
              value={editForm.accessRole}
              onChange={(e) => setEditForm({ ...editForm, accessRole: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50"
            >
              <option value="HR_ADMIN">HR_ADMIN</option>
              <option value="AREA_MANAGER">AREA_MANAGER</option>
              {isOwner && <option value="OWNER">OWNER</option>}
            </select>
          </div>
          {editForm.accessRole === 'AREA_MANAGER' && (
            <div>
              <label className="block font-semibold text-slate-700 uppercase mb-1">Assigned Work Locations</label>
              <div className="max-h-36 overflow-y-auto border border-slate-200 rounded-xl p-2 space-y-1.5 bg-slate-50">
                {locations.map((loc) => (
                  <label key={loc._id} className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editForm.managedLocationIds.includes(loc._id)}
                      onChange={() =>
                        toggleLocationSelection(loc._id, editForm.managedLocationIds, (next) =>
                          setEditForm({ ...editForm, managedLocationIds: next })
                        )
                      }
                      className="accent-brand-600"
                    />
                    <span>{loc.locationName}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setEditModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" isLoading={editLoading}>
              Update Permissions
            </Button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        isOpen={resetModalOpen}
        onClose={() => setResetModalOpen(false)}
        title="Reset Admin Password"
        subtitle={selectedAdmin?.email || ''}
        maxWidth="max-w-md"
      >
        <form onSubmit={handleResetPassword} className="space-y-4 text-xs">
          <div className="flex items-center justify-between">
            <label className="font-semibold text-slate-700 uppercase">New Password *</label>
            <button
              type="button"
              onClick={() => handleGeneratePassword(setNewPassword)}
              className="text-[11px] text-brand-600 font-semibold flex items-center gap-1"
            >
              <Sparkles className="w-3 h-3" /> Generate
            </button>
          </div>
          <div className="relative">
            <input
              type={showResetPassword ? 'text' : 'password'}
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono pr-10"
            />
            <button
              type="button"
              onClick={() => setShowResetPassword(!showResetPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
            >
              {showResetPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setResetModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" type="submit" isLoading={resetLoading}>
              Update Password
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirm Modal */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Confirm Deletion"
        subtitle="Permanently removes this team account."
        maxWidth="max-w-md"
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600">
            Delete account <strong>{adminToDelete?.name}</strong> ({adminToDelete?.email})?
          </p>
          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="outline" size="sm" type="button" onClick={() => setDeleteModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" size="sm" type="button" onClick={handleDeleteAdmin} isLoading={deleteLoading}>
              Delete Account
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
};

export default AdminManagement;
