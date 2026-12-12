import React from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BrandProvider } from './context/BrandContext';
import { LanguageProvider } from './context/LanguageContext';

// Layouts
import EmployeeLayout from './components/layout/EmployeeLayout';
import AdminLayout from './components/layout/AdminLayout';

// Pages
import Login from './pages/auth/Login';
import ForcePasswordChange from './pages/auth/ForcePasswordChange';
import EmployeeDashboard from './pages/employee/Dashboard';
import MyAttendance from './pages/employee/MyAttendance';
import MyBreaks from './pages/employee/MyBreaks';
import EmployeeLeaves from './pages/employee/Leaves';
import MyPayslips from './pages/employee/MyPayslips';
import Profile from './pages/employee/Profile';

import AdminDashboard from './pages/admin/Dashboard';
import Employees from './pages/admin/Employees';
import Shifts from './pages/admin/Shifts';
import ShiftRoster from './pages/admin/ShiftRoster';
import AttendanceLive from './pages/admin/AttendanceLive';
import LeaveApprovals from './pages/admin/LeaveManagement';
import Reports from './pages/admin/Reports';
import Locations from './pages/admin/Locations';
import AuditLogs from './pages/admin/AuditLogs';
import AdminManagement from './pages/admin/AdminManagement';
import CompanySettings from './pages/admin/CompanySettings';
import BiometricDevices from './pages/admin/BiometricDevices';
import NotificationSettings from './pages/admin/NotificationSettings';
import PayrollManagement from './pages/admin/PayrollManagement';
import SetupWizard from './pages/admin/SetupWizard';
import SuperAdminConsole from './pages/superadmin/SuperAdminConsole';

const Router =
  typeof window !== 'undefined' && window.location.hostname.includes('github.io')
    ? HashRouter
    : BrowserRouter;

const ProtectedRoute = ({ children, allowedRoles }) => {
  const { user, isAuthenticated, isLoading, isPlatformSuperAdmin } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 font-medium text-sm">
        Initializing session...
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (user?.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }

  if (isPlatformSuperAdmin) {
    return <Navigate to="/superadmin" replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user?.role)) {
    if (user?.role === 'employee') {
      return <Navigate to="/employee/dashboard" replace />;
    }
    return <Navigate to="/admin/dashboard" replace />;
  }

  return children;
};

const PlatformSuperAdminRoute = ({ children }) => {
  const { isAuthenticated, isLoading, isPlatformSuperAdmin, user } = useAuth();
  if (isLoading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!isPlatformSuperAdmin) {
    return <Navigate to={user?.role === 'admin' ? '/admin/dashboard' : '/employee/dashboard'} replace />;
  }
  return children;
};

const ForcePasswordRoute = ({ children }) => {
  const { user, isAuthenticated, isLoading, isPlatformSuperAdmin } = useAuth();
  if (isLoading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!user?.mustChangePassword) {
    if (isPlatformSuperAdmin) return <Navigate to="/superadmin" replace />;
    return <Navigate to={user?.role === 'admin' ? '/admin/dashboard' : '/employee/dashboard'} replace />;
  }
  return children;
};

const OwnerOrHRRoute = ({ children }) => {
  const { isOwnerOrHR, isLoading } = useAuth();
  if (isLoading) return null;
  if (!isOwnerOrHR) {
    return <Navigate to="/admin/dashboard" replace />;
  }
  return children;
};

const FeatureRoute = ({ featureKey, fallback = '/admin/dashboard', children }) => {
  const { features, isLoading } = useAuth();
  if (isLoading) return null;
  if (features && features[featureKey] === false) {
    return <Navigate to={fallback} replace />;
  }
  return children;
};

const RootRedirect = () => {
  const { user, isAuthenticated, isLoading, isPlatformSuperAdmin } = useAuth();

  if (isLoading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.mustChangePassword) return <Navigate to="/change-password" replace />;
  if (isPlatformSuperAdmin) return <Navigate to="/superadmin" replace />;
  if (user?.role === 'admin') return <Navigate to="/admin/dashboard" replace />;
  return <Navigate to="/employee/dashboard" replace />;
};

function App() {
  return (
    <AuthProvider>
      <BrandProvider>
        <LanguageProvider>
          <Router>
            <Routes>
              {/* Public Common Portal Authentication */}
              <Route path="/login" element={<Login />} />
              <Route
                path="/change-password"
                element={
                  <ForcePasswordRoute>
                    <ForcePasswordChange />
                  </ForcePasswordRoute>
                }
              />

              {/* Platform SuperAdmin Console */}
              <Route
                path="/superadmin"
                element={
                  <PlatformSuperAdminRoute>
                    <SuperAdminConsole />
                  </PlatformSuperAdminRoute>
                }
              />

              {/* Employee Routes (Mobile First) */}
              <Route
                path="/employee"
                element={
                  <ProtectedRoute allowedRoles={['employee', 'admin']}>
                    <EmployeeLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="dashboard" replace />} />
                <Route path="dashboard" element={<EmployeeDashboard />} />
                <Route path="attendance" element={<MyAttendance />} />
                <Route path="breaks" element={<MyBreaks />} />
                <Route
                  path="leaves"
                  element={
                    <FeatureRoute featureKey="leaveManagement" fallback="/employee/dashboard">
                      <EmployeeLeaves />
                    </FeatureRoute>
                  }
                />
                <Route
                  path="payslips"
                  element={
                    <FeatureRoute featureKey="payroll" fallback="/employee/dashboard">
                      <MyPayslips />
                    </FeatureRoute>
                  }
                />
                <Route path="profile" element={<Profile />} />
              </Route>

              {/* Company Admin / HR / Area Manager Routes */}
              <Route
                path="/admin"
                element={
                  <ProtectedRoute allowedRoles={['admin']}>
                    <AdminLayout />
                  </ProtectedRoute>
                }
              >
                <Route index element={<Navigate to="dashboard" replace />} />
                <Route path="dashboard" element={<AdminDashboard />} />
                <Route path="employees" element={<Employees />} />
                <Route path="shifts" element={<Shifts />} />
                <Route path="roster" element={<ShiftRoster />} />
                <Route path="locations" element={<Locations />} />
                <Route path="attendance" element={<AttendanceLive />} />
                <Route
                  path="leaves"
                  element={
                    <FeatureRoute featureKey="leaveManagement">
                      <LeaveApprovals />
                    </FeatureRoute>
                  }
                />
                <Route
                  path="biometrics"
                  element={
                    <FeatureRoute featureKey="biometricSync">
                      <BiometricDevices />
                    </FeatureRoute>
                  }
                />
                <Route
                  path="payroll"
                  element={
                    <OwnerOrHRRoute>
                      <FeatureRoute featureKey="payroll">
                        <PayrollManagement />
                      </FeatureRoute>
                    </OwnerOrHRRoute>
                  }
                />
                <Route
                  path="setup-wizard"
                  element={
                    <OwnerOrHRRoute>
                      <SetupWizard />
                    </OwnerOrHRRoute>
                  }
                />
                <Route
                  path="notifications"
                  element={
                    <OwnerOrHRRoute>
                      <NotificationSettings />
                    </OwnerOrHRRoute>
                  }
                />
                <Route
                  path="reports"
                  element={
                    <FeatureRoute featureKey="customReports">
                      <Reports />
                    </FeatureRoute>
                  }
                />
                <Route
                  path="company-settings"
                  element={
                    <OwnerOrHRRoute>
                      <CompanySettings />
                    </OwnerOrHRRoute>
                  }
                />
                <Route
                  path="audit-logs"
                  element={
                    <OwnerOrHRRoute>
                      <AuditLogs />
                    </OwnerOrHRRoute>
                  }
                />
                <Route
                  path="admins"
                  element={
                    <OwnerOrHRRoute>
                      <AdminManagement />
                    </OwnerOrHRRoute>
                  }
                />
              </Route>

              {/* Fallback Root Navigation */}
              <Route path="/" element={<RootRedirect />} />
              <Route path="*" element={<RootRedirect />} />
            </Routes>
          </Router>
        </LanguageProvider>
      </BrandProvider>
    </AuthProvider>
  );
}

export default App;
