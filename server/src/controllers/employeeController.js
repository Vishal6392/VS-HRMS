import Employee from '../models/Employee.js';
import User from '../models/User.js';
import Shift from '../models/Shift.js';
import Location from '../models/Location.js';
import ShiftRoster from '../models/ShiftRoster.js';
import EmployeeLocationAssignment from '../models/EmployeeLocationAssignment.js';
import AttendanceEvent from '../models/AttendanceEvent.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import RefreshToken from '../models/RefreshToken.js';
import { logAudit } from '../services/auditService.js';
import { escapeRegex } from '../utils/regex.js';
import { isPasswordAcceptable } from '../config/securityConfig.js';
import { assertTenantQuota } from '../utils/tenantQuota.js';
import { isValidFaceDescriptor, normalizeFaceDescriptor } from '../utils/faceMath.js';
import {
  COMPANY_ADMIN_ROLES,
  getScopedEmployeeIdsForAreaManager,
  isAreaManagerRequest,
  isEmployeeInScope,
  ROLES,
} from '../middleware/tenantScope.js';

/**
 * Resolve and validate optional primaryLocationId, reportingManagerId, and biometricUserId within tenant.
 */
const resolveTenantEmployeeLinks = async (tenantId, { primaryLocationId, reportingManagerId, biometricUserId, excludeEmployeeId = null }) => {
  const result = {};

  if (primaryLocationId !== undefined) {
    if (!primaryLocationId) {
      result.primaryLocationId = null;
    } else {
      const loc = await Location.findOne({ _id: primaryLocationId, tenantId });
      if (!loc) {
        const err = new Error('Primary work location not found in this company.');
        err.statusCode = 400;
        throw err;
      }
      result.primaryLocationId = loc._id;
    }
  }

  if (reportingManagerId !== undefined) {
    if (!reportingManagerId) {
      result.reportingManagerId = null;
    } else {
      if (excludeEmployeeId && String(reportingManagerId) === String(excludeEmployeeId)) {
        const err = new Error('Employee cannot be their own reporting manager.');
        err.statusCode = 400;
        throw err;
      }
      const mgr = await Employee.findOne({ _id: reportingManagerId, tenantId }).select('fullName employeeId');
      if (!mgr) {
        const err = new Error('Reporting manager not found in this company.');
        err.statusCode = 400;
        throw err;
      }
      result.reportingManagerId = mgr._id;
      result.reportingManagerName = mgr.fullName;
    }
  }

  if (biometricUserId !== undefined) {
    const cleanBio = String(biometricUserId || '').trim();
    if (!cleanBio) {
      result.biometricUserId = undefined;
    } else {
      const dupFilter = { tenantId, biometricUserId: cleanBio };
      if (excludeEmployeeId) dupFilter._id = { $ne: excludeEmployeeId };
      const dupBio = await Employee.findOne(dupFilter).select('_id employeeId');
      if (dupBio) {
        const err = new Error(`Biometric User ID '${cleanBio}' is already assigned to employee ${dupBio.employeeId}.`);
        err.statusCode = 400;
        throw err;
      }
      result.biometricUserId = cleanBio;
    }
  }

  return result;
};

export const getEmployees = async (req, res) => {
  try {
    const { search, department, shift, status, locationId, staffType, page = 1, limit = 50 } = req.query;
    const query = { tenantId: req.tenantId };

    if (department) query.department = department;
    if (shift) query.assignedShift = shift;
    if (status) query.employmentStatus = status;
    if (locationId) query.primaryLocationId = locationId;
    if (staffType) query.staffType = staffType;

    const scopedIds = await getScopedEmployeeIdsForAreaManager(req);
    if (scopedIds !== null) {
      query._id = { $in: scopedIds };
    }

    const adminEmail = (process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
    query.employeeId = { $ne: 'ADM001' };
    if (adminEmail) {
      query.email = { $ne: adminEmail };
    }

    if (search) {
      const searchRegex = new RegExp(escapeRegex(search.trim()), 'i');
      query.$and = [
        {
          $or: [
            { fullName: searchRegex },
            { employeeId: searchRegex },
            { email: searchRegex },
            { designation: searchRegex },
            { biometricUserId: searchRegex },
          ],
        },
      ];
    }

    const total = await Employee.countDocuments(query);
    const employees = await Employee.find(query)
      .populate('assignedShift', 'shiftName shiftCode shiftType startTime endTime')
      .populate('primaryLocationId', 'locationName locationCode locationType')
      .populate('reportingManagerId', 'fullName employeeId')
      .sort({ employeeId: 1 })
      .skip((page - 1) * limit)
      .limit(Number(limit));

    res.json({
      success: true,
      total,
      page: Number(page),
      pages: Math.ceil(total / limit),
      data: employees,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

export const exportEmployeesCsv = async (req, res) => {
  try {
    const query = { tenantId: req.tenantId };
    if (isAreaManagerRequest(req)) {
      const managedIds = getManagedLocationIds(req);
      query.primaryLocationId = { $in: managedIds };
    }
    const employees = await Employee.find(query)
      .populate('assignedShift', 'shiftCode shiftName')
      .populate('primaryLocationId', 'locationCode locationName')
      .sort({ employeeId: 1 })
      .lean();

    const csvEscape = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = [
      'employeeId',
      'fullName',
      'email',
      'mobile',
      'department',
      'designation',
      'staffType',
      'shiftCode',
      'locationCode',
      'biometricUserId',
      'employmentStatus',
    ];
    const lines = [
      headers.join(','),
      ...employees.map((e) =>
        [
          e.employeeId,
          e.fullName,
          e.email,
          e.mobile,
          e.department,
          e.designation,
          e.staffType || 'MONTHLY',
          e.assignedShift?.shiftCode || '',
          e.primaryLocationId?.locationCode || '',
          e.biometricUserId || '',
          e.employmentStatus || 'ACTIVE',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="employees-export.csv"');
    res.send(lines.join('\n'));
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getEmployeeById = async (req, res) => {
  try {
    const requesterEmpId = req.user?.employee?._id || req.user?.employee;
    const isSelf = requesterEmpId && String(requesterEmpId) === String(req.params.id);

    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId })
      .populate('assignedShift')
      .populate('primaryLocationId', 'locationName locationCode locationType')
      .populate('reportingManagerId', 'fullName employeeId')
      .populate('user', 'email role accessRole managedLocationIds isActive lastLogin mustChangePassword');

    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    const isCompanyAdmin = COMPANY_ADMIN_ROLES.includes(req.effectiveAccessRole);
    if (!isSelf && (!isCompanyAdmin || !(await isEmployeeInScope(req, employee)))) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: You do not have permission to view this employee profile.',
      });
    }

    res.json({ success: true, data: employee });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createEmployee = async (req, res) => {
  try {
    const {
      employeeId,
      fullName,
      mobile,
      email,
      department,
      designation,
      joiningDate,
      reportingManager,
      reportingManagerId,
      primaryLocationId,
      staffType,
      whatsappNumber,
      whatsappOptIn,
      biometricUserId,
      documents,
      assignedShift,
      password,
      profilePhoto,
      role = 'employee',
    } = req.body;

    if (!employeeId || !fullName || !mobile || !email || !department || !designation || !joiningDate || !assignedShift || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required employee fields including an initial password.',
      });
    }

    await assertTenantQuota(req.tenant, 'employees');

    const pwCheck = isPasswordAcceptable(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    const cleanEmpId = employeeId.toUpperCase().trim();
    const cleanEmail = email.toLowerCase().trim();

    // Check duplicate employee ID or email inside tenant
    const existingId = await Employee.findOne({ tenantId: req.tenantId, employeeId: cleanEmpId });
    if (existingId) {
      return res.status(400).json({
        success: false,
        message: `Employee ID '${employeeId}' is already registered in this company.`,
      });
    }

    const existingEmail = await User.findOne({ tenantId: req.tenantId, email: cleanEmail });
    if (existingEmail) {
      return res.status(400).json({
        success: false,
        message: `Email '${email}' is already associated with an account in this company.`,
      });
    }

    // Validate shift exists inside tenant
    const shift = await Shift.findOne({ _id: assignedShift, tenantId: req.tenantId });
    if (!shift) {
      return res.status(400).json({ success: false, message: 'Assigned shift does not exist in this company.' });
    }

    const links = await resolveTenantEmployeeLinks(req.tenantId, {
      primaryLocationId,
      reportingManagerId,
      biometricUserId,
    });

    const resolvedAccessRole = role === 'admin' ? ROLES.HR_ADMIN : ROLES.EMPLOYEE;

    // 1. Create Employee
    const employeePayload = {
      tenantId: req.tenantId,
      employeeId: cleanEmpId,
      fullName: fullName.trim(),
      mobile: mobile.trim(),
      email: cleanEmail,
      department: department.trim(),
      designation: designation.trim(),
      staffType: staffType || 'MONTHLY',
      joiningDate: new Date(joiningDate),
      reportingManager: (reportingManager ?? links.reportingManagerName ?? '').trim(),
      reportingManagerId: links.reportingManagerId || null,
      primaryLocationId: links.primaryLocationId || null,
      whatsappNumber: whatsappNumber ? String(whatsappNumber).trim() : mobile.trim(),
      whatsappOptIn: Boolean(whatsappOptIn),
      documents: Array.isArray(documents) ? documents : [],
      assignedShift,
      profilePhoto: profilePhoto || '',
      attendanceLocationPolicy: req.body.attendanceLocationPolicy || 'ASSIGNED_LOCATIONS',
      employmentStatus: 'ACTIVE',
    };
    if (links.biometricUserId) {
      employeePayload.biometricUserId = links.biometricUserId;
    }

    const employee = await Employee.create(employeePayload);

    // 2. Create User login credentials (require password change on first login)
    const user = await User.create({
      tenantId: req.tenantId,
      email: cleanEmail,
      password,
      role: resolvedAccessRole === ROLES.HR_ADMIN ? 'admin' : 'employee',
      accessRole: resolvedAccessRole,
      employee: employee._id,
      isActive: true,
      mustChangePassword: true,
    });

    employee.user = user._id;
    await employee.save();

    await logAudit({
      req,
      action: 'EMPLOYEE_CREATED',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Created new employee profile and credentials for ${employee.fullName}`,
      afterValue: {
        employeeId: employee.employeeId,
        fullName: employee.fullName,
        email: employee.email,
        department: employee.department,
        designation: employee.designation,
        staffType: employee.staffType,
      },
    });

    const populatedEmployee = await Employee.findById(employee._id)
      .populate('assignedShift')
      .populate('primaryLocationId', 'locationName locationCode locationType')
      .populate('reportingManagerId', 'fullName employeeId');

    res.status(201).json({
      success: true,
      message: 'Employee created successfully.',
      data: populatedEmployee,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
};

export const updateEmployee = async (req, res) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Employee is outside your assigned location area.',
      });
    }

    // Area Managers cannot grant or change tenant-wide status/assignments outside area scope
    if (isAreaManagerRequest(req) && req.body.primaryLocationId !== undefined) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden: Area Managers cannot reassign primary work locations.',
      });
    }

    const beforeValue = employee.toObject();

    if (req.body.assignedShift && String(req.body.assignedShift) !== String(employee.assignedShift)) {
      const shiftExists = await Shift.findOne({ _id: req.body.assignedShift, tenantId: req.tenantId });
      if (!shiftExists) {
        return res.status(400).json({ success: false, message: 'Assigned shift does not exist in this company.' });
      }
    }

    if (
      req.body.employmentStatus === 'ACTIVE' &&
      employee.employmentStatus !== 'ACTIVE'
    ) {
      await assertTenantQuota(req.tenant, 'employees');
    }

    const links = await resolveTenantEmployeeLinks(req.tenantId, {
      primaryLocationId: req.body.primaryLocationId,
      reportingManagerId: req.body.reportingManagerId,
      biometricUserId: req.body.biometricUserId,
      excludeEmployeeId: employee._id,
    });

    const allowedFields = [
      'fullName',
      'mobile',
      'department',
      'designation',
      'joiningDate',
      'reportingManager',
      'assignedShift',
      'profilePhoto',
      'employmentStatus',
      'attendanceLocationPolicy',
      'staffType',
      'whatsappNumber',
      'whatsappOptIn',
      'exitDate',
      'documents',
    ];

    allowedFields.forEach((field) => {
      if (req.body[field] !== undefined) {
        employee[field] = req.body[field];
      }
    });

    if (links.primaryLocationId !== undefined) {
      employee.primaryLocationId = links.primaryLocationId;
    }
    if (links.reportingManagerId !== undefined) {
      employee.reportingManagerId = links.reportingManagerId;
      if (req.body.reportingManager === undefined && links.reportingManagerName) {
        employee.reportingManager = links.reportingManagerName;
      }
    }
    if (req.body.biometricUserId !== undefined) {
      employee.biometricUserId = links.biometricUserId;
    }

    // Handle email update with uniqueness validation within tenant and sync to User account
    if (req.body.email && req.body.email.toLowerCase().trim() !== employee.email) {
      const newEmail = req.body.email.toLowerCase().trim();

      const duplicateUser = await User.findOne({
        tenantId: req.tenantId,
        email: newEmail,
        _id: { $ne: employee.user },
      });
      const duplicateEmp = await Employee.findOne({
        tenantId: req.tenantId,
        email: newEmail,
        _id: { $ne: employee._id },
      });

      if (duplicateUser || duplicateEmp) {
        return res.status(400).json({
          success: false,
          message: `Email '${newEmail}' is already registered with another account in this company.`,
        });
      }

      employee.email = newEmail;

      await User.findOneAndUpdate(
        { tenantId: req.tenantId, $or: [{ employee: employee._id }, { _id: employee.user }] },
        { email: newEmail }
      );
    }

    await employee.save();

    if (req.body.employmentStatus !== undefined) {
      await User.findOneAndUpdate(
        { tenantId: req.tenantId, employee: employee._id },
        { isActive: req.body.employmentStatus === 'ACTIVE' }
      );
    }

    await logAudit({
      req,
      action: 'EMPLOYEE_UPDATED',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Updated employee profile for ${employee.fullName}`,
      beforeValue,
      afterValue: employee.toObject(),
    });

    const updated = await Employee.findById(employee._id)
      .populate('assignedShift')
      .populate('primaryLocationId', 'locationName locationCode locationType')
      .populate('reportingManagerId', 'fullName employeeId');

    res.json({
      success: true,
      message: 'Employee updated successfully.',
      data: updated,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
};

export const deleteEmployee = async (req, res) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    const superAdminEmail = (process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
    if (employee.employeeId === 'ADM001' || (superAdminEmail && employee.email === superAdminEmail)) {
      return res.status(400).json({ success: false, message: 'Protected admin account cannot be deleted.' });
    }

    const linkedUser = await User.findOne({
      tenantId: req.tenantId,
      $or: [{ employee: employee._id }, { email: employee.email }, { _id: employee.user }],
    });

    if (
      linkedUser &&
      (linkedUser.role === 'admin' ||
        COMPANY_ADMIN_ROLES.includes(linkedUser.accessRole) ||
        linkedUser.accessRole === ROLES.PLATFORM_SUPERADMIN)
    ) {
      return res.status(400).json({ success: false, message: 'Admin accounts cannot be deleted here.' });
    }

    if (linkedUser) {
      await RefreshToken.deleteMany({ user: linkedUser._id });
      await User.findByIdAndDelete(linkedUser._id);
    }

    await Promise.all([
      AttendanceEvent.deleteMany({ tenantId: req.tenantId, $or: [{ employee: employee._id }, { employeeId: employee.employeeId }] }),
      AttendanceSummary.deleteMany({ tenantId: req.tenantId, $or: [{ employee: employee._id }, { employeeId: employee.employeeId }] }),
      ShiftRoster.deleteMany({ tenantId: req.tenantId, employee: employee._id }),
      EmployeeLocationAssignment.deleteMany({ tenantId: req.tenantId, employeeId: employee._id }),
    ]);

    await Employee.findByIdAndDelete(employee._id);

    await logAudit({
      req,
      action: 'EMPLOYEE_DELETED',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Permanently deleted employee profile, login credentials, and attendance data for ${employee.fullName}`,
    });

    res.json({
      success: true,
      message: `Employee ${employee.fullName} (${employee.employeeId}) permanently deleted.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const toggleEmployeeStatus = async (req, res) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Employee outside your area scope.' });
    }

    const newStatus = employee.employmentStatus === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    if (newStatus === 'ACTIVE') {
      await assertTenantQuota(req.tenant, 'employees');
    }

    employee.employmentStatus = newStatus;
    if (newStatus === 'ACTIVE') {
      employee.exitDate = null;
    }
    await employee.save();

    await User.findOneAndUpdate(
      { tenantId: req.tenantId, employee: employee._id },
      { isActive: newStatus === 'ACTIVE' }
    );

    await logAudit({
      req,
      action: newStatus === 'ACTIVE' ? 'EMPLOYEE_ACTIVATED' : 'EMPLOYEE_DEACTIVATED',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Set employee status to ${newStatus}`,
    });

    res.json({
      success: true,
      message: `Employee marked as ${newStatus}.`,
      data: employee,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      code: error.code,
      message: error.message,
    });
  }
};

export const adminResetEmployeePassword = async (req, res) => {
  try {
    const { newPassword } = req.body;
    const pwCheck = isPasswordAcceptable(newPassword || '');
    if (!newPassword || !pwCheck.valid) {
      return res.status(400).json({
        success: false,
        message: pwCheck.message || 'Password must be at least 8 characters.',
      });
    }

    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Employee outside your area scope.' });
    }

    let user = await User.findOne({ tenantId: req.tenantId, employee: employee._id });
    if (!user) {
      user = await User.findOne({ tenantId: req.tenantId, email: employee.email });
    }

    if (!user) {
      user = await User.create({
        tenantId: req.tenantId,
        email: employee.email,
        password: newPassword,
        role: 'employee',
        accessRole: ROLES.EMPLOYEE,
        employee: employee._id,
        isActive: employee.employmentStatus === 'ACTIVE',
        mustChangePassword: true,
      });
      employee.user = user._id;
      await employee.save();
    } else {
      user.password = newPassword;
      user.mustChangePassword = true;
      user.failedLoginAttempts = 0;
      user.lockUntil = null;
      await user.save();
    }

    await RefreshToken.updateMany({ user: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });

    await logAudit({
      req,
      action: 'ADMIN_PASSWORD_RESET',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Admin reset password for employee ${employee.fullName}`,
    });

    res.json({
      success: true,
      message: `Password successfully updated for ${employee.fullName}.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const resolveSelfEmployeeDoc = async (req, extraSelect = '') => {
  const empId = req.user.employee?._id || req.user.employee;
  let query = empId ? Employee.findOne({ _id: empId, tenantId: req.tenantId }) : null;
  if (query && extraSelect) query = query.select(extraSelect);
  let employee = query ? await query : null;

  if (!employee) {
    let fallback = Employee.findOne({
      tenantId: req.tenantId,
      $or: [{ user: req.user._id }, { email: req.user.email?.toLowerCase().trim() }],
    });
    if (extraSelect) fallback = fallback.select(extraSelect);
    employee = await fallback;
  }
  return employee;
};

export const getMyFaceProfile = async (req, res) => {
  try {
    const employee = await resolveSelfEmployeeDoc(req, '+faceDescriptor');
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }
    res.json({
      success: true,
      data: {
        employeeId: employee.employeeId,
        fullName: employee.fullName,
        faceEnrolled: Boolean(employee.faceEnrolled && employee.faceDescriptor?.length === 128),
        faceLockStatus: employee.faceLockStatus || 'UNENROLLED',
        faceEnrolledAt: employee.faceEnrolledAt || null,
        faceDescriptor: employee.faceDescriptor?.length === 128 ? employee.faceDescriptor : [],
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const enrollMyFace = async (req, res) => {
  try {
    const { descriptor, samplePhoto = '' } = req.body;
    if (!isValidFaceDescriptor(descriptor)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_FACE_DESCRIPTOR',
        message: 'A valid 128-point live face vector is required for enrollment.',
      });
    }

    const employee = await resolveSelfEmployeeDoc(req, '+faceDescriptor +faceSamplePhoto');
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }

    if (employee.faceEnrolled && employee.faceDescriptor?.length === 128) {
      return res.status(403).json({
        success: false,
        code: 'FACE_ALREADY_LOCKED',
        message: 'Your face profile is already locked. Only Company Owner or HR Admin can reset it.',
      });
    }

    employee.faceEnrolled = true;
    employee.faceDescriptor = normalizeFaceDescriptor(descriptor);
    employee.faceSamplePhoto = samplePhoto ? String(samplePhoto).slice(0, 120000) : '';
    employee.faceEnrolledAt = new Date();
    employee.faceEnrolledBy = req.user._id;
    employee.faceLockStatus = 'ENROLLED';
    await employee.save();

    await logAudit({
      req,
      action: 'EMPLOYEE_FACE_ENROLLED',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `First-time face lock enrolled by employee ${employee.fullName}`,
    });

    res.json({
      success: true,
      message: 'Your face profile has been registered and locked successfully.',
      data: {
        faceEnrolled: true,
        faceLockStatus: employee.faceLockStatus,
        faceEnrolledAt: employee.faceEnrolledAt,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getEmployeeFaceProfile = async (req, res) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId }).select(
      '+faceDescriptor +faceSamplePhoto'
    );
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }
    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Employee outside your area scope.' });
    }

    res.json({
      success: true,
      data: {
        _id: employee._id,
        employeeId: employee.employeeId,
        fullName: employee.fullName,
        faceEnrolled: Boolean(employee.faceEnrolled && employee.faceDescriptor?.length === 128),
        faceLockStatus: employee.faceLockStatus || 'UNENROLLED',
        faceEnrolledAt: employee.faceEnrolledAt || null,
        faceSamplePhoto: employee.faceSamplePhoto || '',
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const adminEnrollEmployeeFace = async (req, res) => {
  try {
    const { descriptor, samplePhoto = '' } = req.body;
    if (!isValidFaceDescriptor(descriptor)) {
      return res.status(400).json({
        success: false,
        code: 'INVALID_FACE_DESCRIPTOR',
        message: 'A clear frontal face photo or camera capture is required to extract a valid face template.',
      });
    }

    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId }).select(
      '+faceDescriptor +faceSamplePhoto'
    );
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }
    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Employee outside your area scope.' });
    }

    employee.faceEnrolled = true;
    employee.faceDescriptor = normalizeFaceDescriptor(descriptor);
    employee.faceSamplePhoto = samplePhoto ? String(samplePhoto).slice(0, 120000) : '';
    employee.faceEnrolledAt = new Date();
    employee.faceEnrolledBy = req.user._id;
    employee.faceLockStatus = 'ENROLLED';
    await employee.save();

    await logAudit({
      req,
      action: 'ADMIN_EMPLOYEE_FACE_ENROLLED',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Admin enrolled/updated face lock for ${employee.fullName}`,
    });

    res.json({
      success: true,
      message: `Face lock enrolled for ${employee.fullName}.`,
      data: {
        _id: employee._id,
        faceEnrolled: true,
        faceLockStatus: employee.faceLockStatus,
        faceEnrolledAt: employee.faceEnrolledAt,
        faceSamplePhoto: employee.faceSamplePhoto,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const adminResetEmployeeFace = async (req, res) => {
  try {
    const employee = await Employee.findOne({ _id: req.params.id, tenantId: req.tenantId }).select(
      '+faceDescriptor +faceSamplePhoto'
    );
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }
    if (!(await isEmployeeInScope(req, employee))) {
      return res.status(403).json({ success: false, message: 'Forbidden: Employee outside your area scope.' });
    }

    employee.faceEnrolled = false;
    employee.faceDescriptor = [];
    employee.faceSamplePhoto = '';
    employee.faceEnrolledAt = null;
    employee.faceEnrolledBy = null;
    employee.faceLockStatus = 'RESET_REQUIRED';
    await employee.save();

    await logAudit({
      req,
      action: 'ADMIN_EMPLOYEE_FACE_RESET',
      targetModel: 'Employee',
      targetId: employee._id,
      targetIdentifier: `${employee.fullName} (${employee.employeeId})`,
      details: `Admin reset face lock for ${employee.fullName}; employee can enroll again on next punch or admin setup`,
    });

    res.json({
      success: true,
      message: `Face lock reset for ${employee.fullName}. Next setup will lock their new face.`,
      data: {
        _id: employee._id,
        faceEnrolled: false,
        faceLockStatus: employee.faceLockStatus,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
