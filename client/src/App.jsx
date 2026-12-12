import React, { Suspense, lazy } from 'react';
import { BrowserRouter, HashRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { BrandProvider } from './context/BrandContext';
import { LanguageProvider } from './context/LanguageContext';

// Layouts
import EmployeeLayout from './components/layout/EmployeeLayout';
import AdminLayout from './components/layout/AdminLayout';

// Lazy-loaded Pages for fast initial load on slow mobile networks
const Login = lazy(() => import('./pages/auth/Login'));
const ForcePasswordChange = lazy(() => import('./pages/auth/ForcePasswordChange'));
const EmployeeDashboard = lazy(() => import('./pages/employee/Dashboard'));
const MyAttendance = lazy(() => import('./pages/employee/MyAttendance'));
const MyBreaks = lazy(() => import('./pages/employee/MyBreaks'));
const EmployeeLeaves = lazy(() => import('./pages/employee/Leaves'));
const MyPayslips = lazy(() => import('./pages/employee/MyPayslips'));
const Profile = lazy(() => import('./pages/employee/Profile'));

const AdminDashboard = lazy(() => import('./pages/admin/Dashboard'));
const Employees = lazy(() => import('./pages/admin/Employees'));
const Shifts = lazy(() => import('./pages/admin/Shifts'));
const ShiftRoster = lazy(() => import('./pages/admin/ShiftRoster'));
const AttendanceLive = lazy(() => import('./pages/admin/AttendanceLive'));
const LeaveApprovals = lazy(() => import('./pages/admin/LeaveManagement'));
const Reports = lazy(() => import('./pages/admin/Reports'));
const Locations = lazy(() => import('./pages/admin/Locations'));
const AuditLogs = lazy(() => import('./pages/admin/AuditLogs'));
const AdminManagement = lazy(() => import('./pages/admin/AdminManagement'));
const CompanySettings = lazy(() => import('./pages/admin/CompanySettings'));
const BiometricDevices = lazy(() => import('./pages/admin/BiometricDevices'));
const NotificationSettings = lazy(() => import('./pages/admin/NotificationSettings'));
const PayrollManagement = lazy(() => import('./pages/admin/PayrollManagement'));
const SetupWizard = lazy(() => import('./pages/admin/SetupWizard'));
const SuperAdminConsole = lazy(() => import('./pages/superadmin/SuperAdminConsole'));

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
            <Suspense
              fallback={
                <div className="min-h-screen flex items-center justify-center bg-slate-50 text-slate-500 text-xs font-medium">
                  Loading...
                </div>
              }
            >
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
            </Suspense>
          </Router>
        </LanguageProvider>
      </BrandProvider>
    </AuthProvider>
  );
}

export default App;
