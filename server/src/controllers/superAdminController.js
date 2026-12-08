import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import FeatureFlag from '../models/FeatureFlag.js';
import User from '../models/User.js';
import Employee from '../models/Employee.js';
import Location from '../models/Location.js';
import Shift from '../models/Shift.js';
import WeeklyOffRule from '../models/WeeklyOffRule.js';
import AuditLog from '../models/AuditLog.js';
import RefreshToken from '../models/RefreshToken.js';
import { logAudit } from '../services/auditService.js';
import { isPasswordAcceptable } from '../config/securityConfig.js';
import {
  ensureTenantSidecars,
  normalizeCompanyCode,
  provisionTenantWorkspace,
  resolvePlanLimits,
} from '../utils/tenantBootstrap.js';
import { getTenantUsageStats } from '../utils/tenantQuota.js';
import {
  formatUserResponse,
  generateAccessToken,
  serializeBrandingSummary,
  serializeFeaturesSummary,
  serializeTenantSummary,
} from './authController.js';

const FEATURE_KEYS = [
  'leaveManagement',
  'payroll',
  'whatsappAlerts',
  'biometricSync',
  'selfieVerification',
  'geofenceVerification',
  'locationQrPunch',
  'bilingualUi',
  'customReports',
];

const revokeTenantRefreshTokens = async (tenantId) => {
  const users = await User.find({ tenantId }).select('_id').lean();
  const userIds = users.map((u) => u._id);
  if (userIds.length > 0) {
    await RefreshToken.updateMany(
      { user: { $in: userIds }, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );
  }
};

const hydrateTenantRow = async (tenant) => {
  const [{ branding, features }, usage, owner] = await Promise.all([
    ensureTenantSidecars(tenant),
    getTenantUsageStats(tenant._id),
    tenant.ownerUserId
      ? User.findById(tenant.ownerUserId).select('name email isActive lastLogin').lean()
      : User.findOne({ tenantId: tenant._id, accessRole: 'OWNER' })
          .select('name email isActive lastLogin')
          .lean(),
  ]);

  return {
    ...tenant.toObject(),
    branding: serializeBrandingSummary(branding),
    features: serializeFeaturesSummary(features),
    usage,
    owner: owner || null,
  };
};

/**
 * Platform-wide KPI overview for the SuperAdmin console.
 */
export const getPlatformOverview = async (req, res) => {
  try {
    const [
      totalTenants,
      activeTenants,
      trialTenants,
      suspendedTenants,
      totalEmployees,
      activeEmployees,
      totalLocations,
      recentTenants,
    ] = await Promise.all([
      Tenant.countDocuments(),
      Tenant.countDocuments({ status: 'ACTIVE' }),
      Tenant.countDocuments({ status: 'TRIAL' }),
      Tenant.countDocuments({ status: 'SUSPENDED' }),
      Employee.countDocuments(),
      Employee.countDocuments({ employmentStatus: 'ACTIVE' }),
      Location.countDocuments(),
      Tenant.find().sort({ createdAt: -1 }).limit(5),
    ]);

    const hydratedRecent = await Promise.all(recentTenants.map(hydrateTenantRow));

    res.json({
      success: true,
      data: {
        totalTenants,
        activeTenants,
        trialTenants,
        suspendedTenants,
        totalEmployees,
        activeEmployees,
        totalLocations,
        recentTenants: hydratedRecent,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * List all company workspaces with live seat usage, branding, and feature flags.
 */
export const listTenants = async (req, res) => {
  try {
    const { status, search } = req.query;
    const query = {};
    if (status) query.status = status;
    if (search) {
      const q = String(search).trim();
      query.$or = [
        { name: { $regex: q, $options: 'i' } },
        { companyCode: { $regex: q.toUpperCase(), $options: 'i' } },
      ];
    }

    const tenants = await Tenant.find(query).sort({ createdAt: -1 });
    const data = await Promise.all(tenants.map(hydrateTenantRow));

    res.json({ success: true, count: data.length, data });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Provision a new company tenant alongside its initial Owner account and baseline shift/off rules.
 */
export const createTenant = async (req, res) => {
  try {
    const {
      name,
      companyCode,
      status = 'ACTIVE',
      planCode = 'STARTER',
      defaultLanguage = 'en',
      limits = {},
      billingNotes = '',
      branding = {},
      features = {},
      ownerName,
      ownerEmail,
      ownerPassword,
    } = req.body;

    if (!name || !companyCode || !ownerName || !ownerEmail || !ownerPassword) {
      return res.status(400).json({
        success: false,
        message: 'Company name, companyCode, ownerName, ownerEmail, and ownerPassword are required.',
      });
    }

    const normalizedCode = normalizeCompanyCode(companyCode);
    if (!normalizedCode || normalizedCode.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Company Code must contain at least 2 alphanumeric characters.',
      });
    }

    const pwCheck = isPasswordAcceptable(ownerPassword);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    const existingTenant = await Tenant.findOne({ companyCode: normalizedCode });
    if (existingTenant) {
      return res.status(400).json({
        success: false,
        message: `Company Code '${normalizedCode}' is already registered.`,
      });
    }

    const cleanOwnerEmail = String(ownerEmail).toLowerCase().trim();
    const superAdminEmail = (process.env.SUPERADMIN_EMAIL || '').toLowerCase().trim();
    if (superAdminEmail && cleanOwnerEmail === superAdminEmail) {
      return res.status(400).json({
        success: false,
        message: 'Owner email cannot match the Platform SuperAdmin email.',
      });
    }

    const provisioned = await provisionTenantWorkspace({
      name,
      companyCode: normalizedCode,
      status,
      planCode,
      limits,
      defaultLanguage,
      billingNotes,
      branding,
      features,
    });

    const ownerUser = await User.create({
      tenantId: provisioned.tenant._id,
      email: cleanOwnerEmail,
      password: ownerPassword,
      role: 'admin',
      accessRole: 'OWNER',
      name: String(ownerName).trim(),
      isSuperAdmin: false,
      adminType: 'admin',
      isActive: true,
      mustChangePassword: true,
    });

    provisioned.tenant.ownerUserId = ownerUser._id;
    await provisioned.tenant.save();

    // Seed baseline shift + weekly off rule inside new tenant (consumes zero location seats)
    await Promise.all([
      Shift.create({
        tenantId: provisioned.tenant._id,
        shiftName: 'General Day Shift',
        shiftCode: 'GEN-01',
        shiftType: 'GENERAL',
        startTime: '09:30',
        endTime: '18:30',
        gracePeriodMinutes: 15,
        minWorkingHours: 8,
        description: 'Default 9-hour working shift',
      }),
      WeeklyOffRule.create({
        tenantId: provisioned.tenant._id,
        department: 'DEFAULT',
        days: [0],
        description: 'Default Sunday weekly off rule',
      }),
    ]);

    await logAudit({
      req,
      tenantId: provisioned.tenant._id,
      action: 'TENANT_CREATED',
      targetModel: 'Tenant',
      targetId: provisioned.tenant._id,
      targetIdentifier: `${provisioned.tenant.name} (${provisioned.tenant.companyCode})`,
      details: `Platform SuperAdmin provisioned tenant '${provisioned.tenant.name}' (${provisioned.tenant.companyCode}) with Owner ${cleanOwnerEmail}`,
      afterValue: {
        companyCode: provisioned.tenant.companyCode,
        planCode: provisioned.tenant.planCode,
        limits: provisioned.tenant.limits,
        ownerEmail: cleanOwnerEmail,
      },
    });

    const hydrated = await hydrateTenantRow(provisioned.tenant);
    res.status(201).json({
      success: true,
      message: `Company '${provisioned.tenant.name}' provisioned successfully.`,
      data: hydrated,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Update a tenant's plan, quotas, billing notes, default language, or status.
 */
export const updateTenant = async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.params.id);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Company workspace not found.' });
    }

    const beforeValue = tenant.toObject();
    const {
      name,
      status,
      planCode,
      limits,
      defaultLanguage,
      billingNotes,
      suspendedReason,
      branding,
    } = req.body;

    if (name !== undefined && String(name).trim()) tenant.name = String(name).trim();
    if (planCode !== undefined) {
      tenant.planCode = planCode;
      if (!limits) {
        tenant.limits = resolvePlanLimits(planCode, tenant.limits);
      }
    }
    if (limits !== undefined) {
      tenant.limits = resolvePlanLimits(tenant.planCode, {
        ...tenant.limits?.toObject?.(),
        ...limits,
      });
    }
    if (defaultLanguage !== undefined && ['en', 'hi'].includes(defaultLanguage)) {
      tenant.defaultLanguage = defaultLanguage;
    }
    if (billingNotes !== undefined) tenant.billingNotes = String(billingNotes || '');
    if (suspendedReason !== undefined) tenant.suspendedReason = String(suspendedReason || '');
    if (status !== undefined && ['ACTIVE', 'TRIAL', 'SUSPENDED'].includes(status)) {
      tenant.status = status;
    }

    await tenant.save();

    if (tenant.status === 'SUSPENDED') {
      await revokeTenantRefreshTokens(tenant._id);
    }

    if (branding && typeof branding === 'object') {
      const { branding: bDoc } = await ensureTenantSidecars(tenant);
      if (branding.appName !== undefined) bDoc.appName = String(branding.appName).trim();
      if (branding.primaryColor !== undefined) bDoc.primaryColor = String(branding.primaryColor).trim();
      if (branding.showPoweredByGridNest !== undefined) {
        bDoc.showPoweredByGridNest =
          tenant.planCode === 'STARTER' ? true : Boolean(branding.showPoweredByGridNest);
      }
      await bDoc.save();
    }

    await logAudit({
      req,
      tenantId: tenant._id,
      action: 'TENANT_UPDATED',
      targetModel: 'Tenant',
      targetId: tenant._id,
      targetIdentifier: `${tenant.name} (${tenant.companyCode})`,
      details: `Updated company plan/quotas/status for ${tenant.name}`,
      beforeValue,
      afterValue: tenant.toObject(),
    });

    const hydrated = await hydrateTenantRow(tenant);
    res.json({
      success: true,
      message: `Company '${tenant.name}' updated.`,
      data: hydrated,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * 1-click Active / Suspended software access kill-switch for external billing control.
 */
export const updateTenantStatus = async (req, res) => {
  try {
    const { status, reason = '' } = req.body;
    const tenant = await Tenant.findById(req.params.id);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Company workspace not found.' });
    }

    const nextStatus =
      status && ['ACTIVE', 'TRIAL', 'SUSPENDED'].includes(status)
        ? status
        : tenant.status === 'SUSPENDED'
        ? 'ACTIVE'
        : 'SUSPENDED';

    tenant.status = nextStatus;
    if (nextStatus === 'SUSPENDED') {
      tenant.suspendedReason =
        String(reason || '').trim() || 'Workspace temporarily suspended by platform administrator.';
      await revokeTenantRefreshTokens(tenant._id);
    } else {
      tenant.suspendedReason = '';
    }
    await tenant.save();

    await logAudit({
      req,
      tenantId: tenant._id,
      action: nextStatus === 'SUSPENDED' ? 'TENANT_SUSPENDED' : 'TENANT_ACTIVATED',
      targetModel: 'Tenant',
      targetId: tenant._id,
      targetIdentifier: `${tenant.name} (${tenant.companyCode})`,
      details: `Company status set to ${nextStatus}${reason ? `: ${reason}` : ''}`,
    });

    const hydrated = await hydrateTenantRow(tenant);
    res.json({
      success: true,
      message: `Company '${tenant.name}' is now ${nextStatus}.`,
      data: hydrated,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Toggle SaaS modules per tenant (leave, payroll, whatsappAlerts, biometric, QR, bilingual UI).
 */
export const updateTenantFeatures = async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.params.id);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Company workspace not found.' });
    }

    const { features } = await ensureTenantSidecars(tenant);
    const beforeValue = features.toObject();

    for (const key of FEATURE_KEYS) {
      if (req.body[key] !== undefined) {
        features[key] = Boolean(req.body[key]);
      }
    }
    if (req.body.extraNotes !== undefined) {
      features.extraNotes = String(req.body.extraNotes || '');
    }
    await features.save();

    await logAudit({
      req,
      tenantId: tenant._id,
      action: 'TENANT_FEATURES_UPDATED',
      targetModel: 'FeatureFlag',
      targetId: features._id,
      targetIdentifier: `${tenant.name} (${tenant.companyCode})`,
      details: `Updated feature flags for ${tenant.name}`,
      beforeValue,
      afterValue: features.toObject(),
    });

    const hydrated = await hydrateTenantRow(tenant);
    res.json({
      success: true,
      message: `Feature flags updated for '${tenant.name}'.`,
      data: hydrated,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Start an audited 15-minute support impersonation session inside a specific company tenant.
 */
export const impersonateTenant = async (req, res) => {
  try {
    const reason = String(req.body?.reason || '').trim();
    if (reason.length < 5) {
      return res.status(400).json({
        success: false,
        message: 'A clear audit reason (minimum 5 characters) is required before entering support mode.',
      });
    }

    const tenant = await Tenant.findById(req.params.id);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Company workspace not found.' });
    }

    const { branding, features } = await ensureTenantSidecars(tenant);

    const impersonation = {
      active: true,
      tenantId: String(tenant._id),
      companyCode: tenant.companyCode,
      companyName: tenant.name,
      impersonatedBy: String(req.user._id),
      reason,
    };

    const token = generateAccessToken(
      req.user._id,
      {
        impersonateTenantId: String(tenant._id),
        impersonationReason: reason,
      },
      '15m'
    );

    await logAudit({
      req,
      tenantId: tenant._id,
      action: 'START_TENANT_IMPERSONATION',
      targetModel: 'Tenant',
      targetId: tenant._id,
      targetIdentifier: `${tenant.name} (${tenant.companyCode})`,
      details: `Platform SuperAdmin entered 15-min support mode for '${tenant.name}': ${reason}`,
    });

    res.json({
      success: true,
      message: `Entered support mode for '${tenant.name}'. Session expires in 15 minutes.`,
      token,
      user: formatUserResponse(req.user, { tenant, impersonation }),
      tenant: serializeTenantSummary(tenant),
      branding: serializeBrandingSummary(branding),
      features: serializeFeaturesSummary(features),
      impersonation,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Platform-wide AuditLog inspector across companies.
 */
export const getPlatformAuditLogs = async (req, res) => {
  try {
    const { tenantId, action, page = 1, limit = 50 } = req.query;
    const query = {};
    if (tenantId) query.tenantId = tenantId;
    if (action) query.action = action;

    const total = await AuditLog.countDocuments(query);
    const logs = await AuditLog.find(query)
      .populate('performedBy', 'email name accessRole')
      .populate('tenantId', 'name companyCode')
      .sort({ createdAt: -1 })
      .skip((Number(page) - 1) * Number(limit))
      .limit(Number(limit));

    res.json({
      success: true,
      total,
      page: Number(page),
      pages: Math.ceil(total / Number(limit)),
      data: logs,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
