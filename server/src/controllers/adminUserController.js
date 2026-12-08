import User from '../models/User.js';
import Location from '../models/Location.js';
import RefreshToken from '../models/RefreshToken.js';
import { logAudit } from '../services/auditService.js';
import { isPasswordAcceptable } from '../config/securityConfig.js';
import { ROLES, resolveAccessRole } from '../middleware/tenantScope.js';

const COMPANY_MANAGED_ADMIN_ROLES = [ROLES.OWNER, ROLES.HR_ADMIN, ROLES.AREA_MANAGER];

const validateTenantLocations = async (tenantId, locationIds = []) => {
  if (!Array.isArray(locationIds) || locationIds.length === 0) return [];
  const cleanIds = [...new Set(locationIds.map((id) => String(id).trim()).filter(Boolean))];
  const matched = await Location.find({ _id: { $in: cleanIds }, tenantId }).select('_id');
  if (matched.length !== cleanIds.length) {
    const err = new Error('One or more selected work locations do not belong to this company.');
    err.statusCode = 400;
    throw err;
  }
  return matched.map((l) => l._id);
};

const formatAdminRecord = (user) => {
  const roleCode = resolveAccessRole(user);
  return {
    _id: user._id,
    email: user.email,
    name: user.name || 'Admin',
    role: user.role,
    accessRole: roleCode,
    managedLocationIds: user.managedLocationIds || [],
    isSuperAdmin: roleCode === ROLES.OWNER,
    adminType: roleCode === ROLES.OWNER ? 'owner' : roleCode.toLowerCase(),
    isActive: user.isActive,
    lastLogin: user.lastLogin,
    createdAt: user.createdAt,
  };
};

/**
 * List company admin users (OWNER, HR_ADMIN, AREA_MANAGER) scoped to the active tenant.
 */
export const getAdminUsers = async (req, res) => {
  try {
    const admins = await User.find({
      tenantId: req.tenantId,
      accessRole: { $in: COMPANY_MANAGED_ADMIN_ROLES },
    })
      .select('-password')
      .populate('managedLocationIds', 'locationName locationCode locationType')
      .sort({ createdAt: -1 });

    const roleRank = { [ROLES.OWNER]: 3, [ROLES.HR_ADMIN]: 2, [ROLES.AREA_MANAGER]: 1 };
    const formatted = admins
      .map(formatAdminRecord)
      .sort((a, b) => (roleRank[b.accessRole] || 0) - (roleRank[a.accessRole] || 0));

    res.json({
      success: true,
      count: formatted.length,
      data: formatted,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Create a new company admin (HR_ADMIN, AREA_MANAGER, or OWNER) inside the active tenant.
 */
export const createAdminUser = async (req, res) => {
  try {
    const {
      name,
      email,
      password,
      accessRole = ROLES.HR_ADMIN,
      managedLocationIds = [],
    } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide full name, email, and password.',
      });
    }

    if (!COMPANY_MANAGED_ADMIN_ROLES.includes(accessRole)) {
      return res.status(400).json({
        success: false,
        message: 'accessRole must be OWNER, HR_ADMIN, or AREA_MANAGER.',
      });
    }

    if (accessRole === ROLES.OWNER && req.effectiveAccessRole !== ROLES.OWNER) {
      return res.status(403).json({
        success: false,
        message: 'Only a Company Owner can create another Owner account.',
      });
    }

    const pwCheck = isPasswordAcceptable(password);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    const cleanEmail = email.toLowerCase().trim();
    const existingUser = await User.findOne({ tenantId: req.tenantId, email: cleanEmail });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: `A user with email '${cleanEmail}' already exists in this company.`,
      });
    }

    const validatedLocs =
      accessRole === ROLES.AREA_MANAGER
        ? await validateTenantLocations(req.tenantId, managedLocationIds)
        : [];

    if (accessRole === ROLES.AREA_MANAGER && validatedLocs.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Area Manager requires at least one assigned work location.',
      });
    }

    const newAdmin = await User.create({
      tenantId: req.tenantId,
      email: cleanEmail,
      password,
      role: 'admin',
      accessRole,
      managedLocationIds: validatedLocs,
      name: name.trim(),
      isSuperAdmin: false,
      adminType: 'admin',
      employee: null,
      isActive: true,
      mustChangePassword: true,
    });

    await logAudit({
      req,
      action: 'CREATE_ADMIN',
      targetModel: 'User',
      targetId: newAdmin._id,
      targetIdentifier: cleanEmail,
      details: `Created company ${accessRole}: ${name.trim()} (${cleanEmail})`,
      afterValue: {
        email: cleanEmail,
        name: name.trim(),
        accessRole,
        managedLocationIds: validatedLocs,
      },
    });

    const populated = await User.findById(newAdmin._id)
      .select('-password')
      .populate('managedLocationIds', 'locationName locationCode locationType');

    res.status(201).json({
      success: true,
      message: `${accessRole} '${name.trim()}' created successfully.`,
      data: formatAdminRecord(populated),
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

/**
 * Update a company admin's role or Area Manager location scope.
 */
export const updateAdminUser = async (req, res) => {
  try {
    const { id } = req.params;
    const { name, accessRole, managedLocationIds } = req.body;

    const targetUser = await User.findOne({
      _id: id,
      tenantId: req.tenantId,
      accessRole: { $in: COMPANY_MANAGED_ADMIN_ROLES },
    });

    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Company admin user not found.' });
    }

    const currentTargetRole = resolveAccessRole(targetUser);
    if (
      (currentTargetRole === ROLES.OWNER || accessRole === ROLES.OWNER) &&
      req.effectiveAccessRole !== ROLES.OWNER
    ) {
      return res.status(403).json({
        success: false,
        message: 'Only a Company Owner can modify Owner privileges.',
      });
    }

    if (name !== undefined && name.trim()) {
      targetUser.name = name.trim();
    }

    if (accessRole !== undefined) {
      if (!COMPANY_MANAGED_ADMIN_ROLES.includes(accessRole)) {
        return res.status(400).json({ success: false, message: 'Invalid admin accessRole.' });
      }
      targetUser.accessRole = accessRole;
    }

    const effectiveNextRole = resolveAccessRole(targetUser);
    if (effectiveNextRole === ROLES.AREA_MANAGER) {
      if (managedLocationIds !== undefined) {
        const validated = await validateTenantLocations(req.tenantId, managedLocationIds);
        if (validated.length === 0) {
          return res.status(400).json({
            success: false,
            message: 'Area Manager must be assigned at least one work location.',
          });
        }
        targetUser.managedLocationIds = validated;
      } else if (!targetUser.managedLocationIds?.length) {
        return res.status(400).json({
          success: false,
          message: 'Area Manager requires at least one assigned work location.',
        });
      }
    } else if (accessRole !== undefined) {
      targetUser.managedLocationIds = [];
    }

    await targetUser.save();

    await logAudit({
      req,
      action: 'UPDATE_ADMIN_SCOPE',
      targetModel: 'User',
      targetId: targetUser._id,
      targetIdentifier: targetUser.email,
      details: `Updated admin role/locations for ${targetUser.email}`,
      afterValue: {
        accessRole: targetUser.accessRole,
        managedLocationIds: targetUser.managedLocationIds,
      },
    });

    const populated = await User.findById(targetUser._id)
      .select('-password')
      .populate('managedLocationIds', 'locationName locationCode locationType');

    res.json({
      success: true,
      message: 'Admin permissions updated successfully.',
      data: formatAdminRecord(populated),
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

/**
 * Toggle Admin active / inactive status within tenant.
 */
export const toggleAdminStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const targetUser = await User.findOne({
      _id: id,
      tenantId: req.tenantId,
      accessRole: { $in: COMPANY_MANAGED_ADMIN_ROLES },
    });

    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Company admin user not found.' });
    }

    if (String(targetUser._id) === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'You cannot deactivate your own account.' });
    }

    if (resolveAccessRole(targetUser) === ROLES.OWNER && req.effectiveAccessRole !== ROLES.OWNER) {
      return res.status(403).json({ success: false, message: 'Only a Company Owner can manage Owner accounts.' });
    }

    targetUser.isActive = !targetUser.isActive;
    await targetUser.save();

    if (!targetUser.isActive) {
      await RefreshToken.updateMany(
        { user: targetUser._id, revokedAt: null },
        { $set: { revokedAt: new Date() } }
      );
    }

    await logAudit({
      req,
      action: 'UPDATE_ADMIN_STATUS',
      targetModel: 'User',
      targetId: targetUser._id,
      targetIdentifier: targetUser.email,
      details: `Admin ${targetUser.email} status changed to ${targetUser.isActive ? 'Active' : 'Inactive'}`,
      afterValue: { isActive: targetUser.isActive },
    });

    res.json({
      success: true,
      message: `Admin '${targetUser.name || targetUser.email}' is now ${targetUser.isActive ? 'Active' : 'Inactive'}.`,
      data: {
        _id: targetUser._id,
        isActive: targetUser.isActive,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Reset a company admin's password within tenant.
 */
export const resetAdminPassword = async (req, res) => {
  try {
    const { id } = req.params;
    const { newPassword } = req.body;

    const pwCheck = isPasswordAcceptable(newPassword || '');
    if (!newPassword || !pwCheck.valid) {
      return res.status(400).json({
        success: false,
        message: pwCheck.message || 'New password must be at least 8 characters.',
      });
    }

    const targetUser = await User.findOne({
      _id: id,
      tenantId: req.tenantId,
      accessRole: { $in: COMPANY_MANAGED_ADMIN_ROLES },
    });
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Company admin user not found.' });
    }

    if (resolveAccessRole(targetUser) === ROLES.OWNER && req.effectiveAccessRole !== ROLES.OWNER) {
      return res.status(403).json({ success: false, message: 'Only a Company Owner can reset another Owner password.' });
    }

    targetUser.password = newPassword;
    targetUser.mustChangePassword = true;
    targetUser.failedLoginAttempts = 0;
    targetUser.lockUntil = null;
    await targetUser.save();

    await RefreshToken.updateMany(
      { user: targetUser._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    await logAudit({
      req,
      action: 'RESET_ADMIN_PASSWORD',
      targetModel: 'User',
      targetId: targetUser._id,
      targetIdentifier: targetUser.email,
      details: `Company admin reset password for ${targetUser.email}`,
    });

    res.json({
      success: true,
      message: `Password reset successfully for '${targetUser.name || targetUser.email}'.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Delete a company admin within tenant.
 */
export const deleteAdminUser = async (req, res) => {
  try {
    const { id } = req.params;
    const targetUser = await User.findOne({
      _id: id,
      tenantId: req.tenantId,
      accessRole: { $in: COMPANY_MANAGED_ADMIN_ROLES },
    });

    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Company admin user not found.' });
    }

    if (String(targetUser._id) === String(req.user._id)) {
      return res.status(400).json({ success: false, message: 'You cannot delete your own account.' });
    }

    if (resolveAccessRole(targetUser) === ROLES.OWNER) {
      if (req.effectiveAccessRole !== ROLES.OWNER) {
        return res.status(403).json({ success: false, message: 'Only a Company Owner can delete another Owner.' });
      }
      const ownerCount = await User.countDocuments({
        tenantId: req.tenantId,
        accessRole: ROLES.OWNER,
        isActive: true,
      });
      if (ownerCount <= 1) {
        return res.status(400).json({ success: false, message: 'Cannot delete the sole active Company Owner.' });
      }
    }

    await RefreshToken.deleteMany({ user: id });
    await User.findByIdAndDelete(id);

    await logAudit({
      req,
      action: 'DELETE_ADMIN',
      targetModel: 'User',
      targetId: id,
      targetIdentifier: targetUser.email,
      details: `Deleted company admin account: ${targetUser.email}`,
    });

    res.json({
      success: true,
      message: `Admin '${targetUser.name || targetUser.email}' deleted successfully.`,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
