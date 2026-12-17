import crypto from 'crypto';
import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import FeatureFlag from '../models/FeatureFlag.js';
import PlanDefinition from '../models/PlanDefinition.js';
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
  ensureDefaultPlans,
  ensureTenantSidecars,
  normalizeCompanyCode,
  provisionTenantWorkspace,
  resolvePlanConfig,
  resolvePlanLimits,
} from '../utils/tenantBootstrap.js';
import { sendTemplatedEmail } from '../services/emailService.js';
import { getTenantUsageStats } from '../utils/tenantQuota.js';
import {
  formatUserResponse,
  generateAccessToken,
  serializeBrandingSummary,
  serializeFeaturesSummary,
  serializeTenantSummary,
} from './authController.js';

const FEATURE_KEYS = [
  'mobilePunch',
  'leaveManagement',
  'payroll',
  'whatsappAlerts',
  'biometricSync',
  'selfieVerification',
  'faceRecognition',
  'geofenceVerification',
  'locationQrPunch',
  'bilingualUi',
  'customReports',
  'allowWhiteLabel',
];

const LIMIT_KEYS = ['maxEmployees', 'maxLocations', 'whatsappMonthlyQuota'];

const syncTenantOverrideLists = (tenant, featuresDoc, planCfg) => {
  tenant.customFeatureOverrides = FEATURE_KEYS.filter(
    (k) => Boolean(featuresDoc[k]) !== Boolean(planCfg?.features?.[k])
  );
  tenant.customLimitOverrides = LIMIT_KEYS.filter(
    (k) => Number(tenant.limits?.[k] ?? 0) !== Number(planCfg?.limits?.[k] ?? 0)
  );
};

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
    branding: serializeBrandingSummary(branding, features),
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
      subscription = {},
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
      subscription,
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
      subscription,
      applyPlanFeatures = false,
      defaultLanguage,
      billingNotes,
      suspendedReason,
      branding,
    } = req.body;

    if (name !== undefined && String(name).trim()) tenant.name = String(name).trim();
    if (planCode !== undefined) {
      tenant.planCode = planCode;
      const planCfg = await resolvePlanConfig(planCode);
      if (!limits) {
        tenant.limits = resolvePlanLimits(planCode, planCfg.limits || {});
        tenant.customLimitOverrides = [];
      }
      if (applyPlanFeatures) {
        const { branding: bDoc, features: fDoc } = await ensureTenantSidecars(tenant);
        for (const key of FEATURE_KEYS) {
          if (planCfg.features?.[key] !== undefined) {
            fDoc[key] = Boolean(planCfg.features[key]);
          }
        }
        await fDoc.save();
        if (!fDoc.allowWhiteLabel && bDoc.showPoweredByGridNest === false) {
          bDoc.showPoweredByGridNest = true;
          await bDoc.save();
        }
        tenant.customFeatureOverrides = [];
      }
    }
    if (limits !== undefined) {
      tenant.limits = resolvePlanLimits(tenant.planCode, {
        ...tenant.limits?.toObject?.(),
        ...limits,
      });
      const planCfg = await resolvePlanConfig(tenant.planCode);
      const { features: fDoc } = await ensureTenantSidecars(tenant);
      syncTenantOverrideLists(tenant, fDoc, planCfg);
    }
    if (subscription && typeof subscription === 'object') {
      tenant.subscription = tenant.subscription || {};
      if (subscription.startDate !== undefined) {
        tenant.subscription.startDate = subscription.startDate ? new Date(subscription.startDate) : null;
      }
      if (subscription.endDate !== undefined) {
        tenant.subscription.endDate = subscription.endDate ? new Date(subscription.endDate) : null;
      }
      if (subscription.graceDays !== undefined) {
        tenant.subscription.graceDays = Math.max(0, Number(subscription.graceDays) || 0);
      }
      if (subscription.autoHoldOnExpiry !== undefined) {
        tenant.subscription.autoHoldOnExpiry = Boolean(subscription.autoHoldOnExpiry);
      }
    }
    if (defaultLanguage !== undefined && ['en', 'hi'].includes(defaultLanguage)) {
      tenant.defaultLanguage = defaultLanguage;
    }
    if (billingNotes !== undefined) tenant.billingNotes = String(billingNotes || '');
    if (suspendedReason !== undefined) tenant.suspendedReason = String(suspendedReason || '');
    if (status !== undefined && ['ACTIVE', 'TRIAL', 'SUSPENDED', 'EXPIRED'].includes(status)) {
      tenant.status = status;
      if (status === 'ACTIVE' || status === 'TRIAL') {
        if (tenant.subscription) tenant.subscription.expiredAt = null;
      }
    }

    await tenant.save();

    if (tenant.status === 'SUSPENDED' || tenant.status === 'EXPIRED') {
      await revokeTenantRefreshTokens(tenant._id);
    }

    if (branding && typeof branding === 'object') {
      const { branding: bDoc, features: fDoc } = await ensureTenantSidecars(tenant);
      if (branding.appName !== undefined) bDoc.appName = String(branding.appName).trim();
      if (branding.primaryColor !== undefined) bDoc.primaryColor = String(branding.primaryColor).trim();
      if (branding.showPoweredByGridNest !== undefined) {
        bDoc.showPoweredByGridNest = !fDoc.allowWhiteLabel ? true : Boolean(branding.showPoweredByGridNest);
      }
      if (!fDoc.allowWhiteLabel) {
        bDoc.showPoweredByGridNest = true;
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

    const { branding, features } = await ensureTenantSidecars(tenant);
    const planCfg = await resolvePlanConfig(tenant.planCode);
    const beforeValue = {
      limits: tenant.limits?.toObject?.() || tenant.limits,
      features: features.toObject(),
    };

    const { limits, resetToPlanDefaults = false } = req.body;

    if (resetToPlanDefaults) {
      tenant.limits = resolvePlanLimits(tenant.planCode, planCfg.limits || {});
      for (const key of FEATURE_KEYS) {
        if (planCfg.features?.[key] !== undefined) {
          features[key] = Boolean(planCfg.features[key]);
        }
      }
      tenant.customFeatureOverrides = [];
      tenant.customLimitOverrides = [];
    } else {
      for (const key of FEATURE_KEYS) {
        if (req.body[key] !== undefined) {
          features[key] = Boolean(req.body[key]);
        }
      }
      if (limits && typeof limits === 'object') {
        const nextLimits = { ...(tenant.limits?.toObject?.() || tenant.limits || {}) };
        if (limits.maxEmployees !== undefined) {
          nextLimits.maxEmployees = Math.max(1, Number(limits.maxEmployees) || 1);
        }
        if (limits.maxLocations !== undefined) {
          nextLimits.maxLocations = Math.max(1, Number(limits.maxLocations) || 1);
        }
        if (limits.whatsappMonthlyQuota !== undefined) {
          nextLimits.whatsappMonthlyQuota = Math.max(0, Number(limits.whatsappMonthlyQuota) || 0);
        }
        tenant.limits = resolvePlanLimits(tenant.planCode, nextLimits);
      }
      if (req.body.extraNotes !== undefined) {
        features.extraNotes = String(req.body.extraNotes || '');
      }
      syncTenantOverrideLists(tenant, features, planCfg);
    }

    await features.save();
    await tenant.save();

    if (!features.allowWhiteLabel && branding.showPoweredByGridNest === false) {
      branding.showPoweredByGridNest = true;
      await branding.save();
    }

    await logAudit({
      req,
      tenantId: tenant._id,
      action: 'TENANT_FEATURES_UPDATED',
      targetModel: 'FeatureFlag',
      targetId: features._id,
      targetIdentifier: `${tenant.name} (${tenant.companyCode})`,
      details: resetToPlanDefaults
        ? `Reset feature flags and quotas to ${tenant.planCode} plan defaults for ${tenant.name}`
        : `Updated feature flags/quotas for ${tenant.name}`,
      beforeValue,
      afterValue: {
        limits: tenant.limits?.toObject?.() || tenant.limits,
        features: features.toObject(),
      },
    });

    const hydrated = await hydrateTenantRow(tenant);
    res.json({
      success: true,
      message: resetToPlanDefaults
        ? `Restored ${tenant.planCode} defaults for '${tenant.name}'.`
        : `Module flags & quotas updated for '${tenant.name}'.`,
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
      branding: serializeBrandingSummary(branding, features),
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

export const getPlanDefinitions = async (req, res) => {
  try {
    const plans = await ensureDefaultPlans();
    res.json({ success: true, data: plans });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updatePlanDefinition = async (req, res) => {
  try {
    const code = String(req.params.planCode || '').toUpperCase().trim();
    if (!['STARTER', 'GROWTH', 'PRO'].includes(code)) {
      return res.status(400).json({ success: false, message: 'Invalid plan code.' });
    }
    await ensureDefaultPlans();
    const plan = await PlanDefinition.findOne({ planCode: code });
    if (!plan) {
      return res.status(404).json({ success: false, message: 'Plan definition not found.' });
    }

    const {
      displayName,
      tagline,
      monthlyPriceInr,
      limits,
      features,
      syncExistingTenants = true,
      overwriteCustomOverrides = false,
    } = req.body;
    if (displayName !== undefined && String(displayName).trim()) plan.displayName = String(displayName).trim();
    if (tagline !== undefined) plan.tagline = String(tagline || '').trim();
    if (monthlyPriceInr !== undefined) plan.monthlyPriceInr = Math.max(0, Number(monthlyPriceInr) || 0);
    if (limits && typeof limits === 'object') {
      if (limits.maxEmployees !== undefined) plan.limits.maxEmployees = Math.max(1, Number(limits.maxEmployees) || 25);
      if (limits.maxLocations !== undefined) plan.limits.maxLocations = Math.max(1, Number(limits.maxLocations) || 3);
      if (limits.whatsappMonthlyQuota !== undefined) {
        plan.limits.whatsappMonthlyQuota = Math.max(0, Number(limits.whatsappMonthlyQuota) || 0);
      }
    }
    if (features && typeof features === 'object') {
      for (const key of Object.keys(plan.features.toObject())) {
        if (features[key] !== undefined) {
          plan.features[key] = Boolean(features[key]);
        }
      }
    }
    await plan.save();

    let syncedCount = 0;
    if (syncExistingTenants) {
      const matchingTenants = await Tenant.find({ planCode: code });
      for (const t of matchingTenants) {
        const limitOverrides = new Set(overwriteCustomOverrides ? [] : t.customLimitOverrides || []);
        const featureOverrides = new Set(overwriteCustomOverrides ? [] : t.customFeatureOverrides || []);

        const currentLimits = t.limits?.toObject?.() || t.limits || {};
        t.limits = {
          maxEmployees: limitOverrides.has('maxEmployees')
            ? Number(currentLimits.maxEmployees || plan.limits.maxEmployees)
            : plan.limits.maxEmployees,
          maxLocations: limitOverrides.has('maxLocations')
            ? Number(currentLimits.maxLocations || plan.limits.maxLocations)
            : plan.limits.maxLocations,
          whatsappMonthlyQuota: limitOverrides.has('whatsappMonthlyQuota')
            ? Number(currentLimits.whatsappMonthlyQuota ?? plan.limits.whatsappMonthlyQuota)
            : plan.limits.whatsappMonthlyQuota,
        };
        if (overwriteCustomOverrides) {
          t.customLimitOverrides = [];
          t.customFeatureOverrides = [];
        }

        const { branding: bDoc, features: fDoc } = await ensureTenantSidecars(t);
        for (const key of FEATURE_KEYS) {
          if (!featureOverrides.has(key) && plan.features[key] !== undefined) {
            fDoc[key] = Boolean(plan.features[key]);
          }
        }
        await fDoc.save();

        if (!fDoc.allowWhiteLabel && bDoc.showPoweredByGridNest === false) {
          bDoc.showPoweredByGridNest = true;
          await bDoc.save();
        }

        syncTenantOverrideLists(t, fDoc, plan);
        await t.save();
        syncedCount += 1;
      }
    }

    await logAudit({
      req,
      scope: 'PLATFORM',
      action: 'PLAN_DEFINITION_UPDATED',
      targetModel: 'PlanDefinition',
      targetId: plan._id,
      targetIdentifier: plan.planCode,
      details: `Updated ${plan.planCode} plan limits and module matrix${syncExistingTenants ? ` (synced ${syncedCount} companies)` : ''}`,
    });

    res.json({
      success: true,
      message: syncExistingTenants
        ? `${plan.displayName} plan updated and synced to ${syncedCount} ${syncedCount === 1 ? 'company' : 'companies'}.`
        : `${plan.displayName} plan updated.`,
      data: plan,
      syncedCount,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const resetTenantOwnerPassword = async (req, res) => {
  try {
    const tenant = await Tenant.findById(req.params.id);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Company workspace not found.' });
    }

    const ownerUser = tenant.ownerUserId
      ? await User.findById(tenant.ownerUserId)
      : await User.findOne({ tenantId: tenant._id, accessRole: 'OWNER' });

    if (!ownerUser) {
      return res.status(404).json({ success: false, message: 'Company Owner account not found.' });
    }

    const customPassword = String(req.body.newPassword || '').trim();
    const generatedPassword =
      customPassword ||
      `Gn#${crypto.randomBytes(4).toString('hex').toUpperCase()}@${crypto.randomInt(10, 99)}`;

    const pwCheck = isPasswordAcceptable(generatedPassword);
    if (!pwCheck.valid) {
      return res.status(400).json({ success: false, message: pwCheck.message });
    }

    ownerUser.password = generatedPassword;
    ownerUser.mustChangePassword = true;
    ownerUser.failedLoginAttempts = 0;
    ownerUser.lockUntil = null;
    await ownerUser.save();

    await RefreshToken.updateMany(
      { user: ownerUser._id, revokedAt: null },
      { $set: { revokedAt: new Date() } }
    );

    await logAudit({
      req,
      tenantId: tenant._id,
      scope: 'PLATFORM',
      action: 'OWNER_PASSWORD_REGENERATED',
      targetModel: 'User',
      targetId: ownerUser._id,
      targetIdentifier: `${ownerUser.email} (${tenant.companyCode})`,
      details: `Platform SuperAdmin regenerated temporary password for ${tenant.name} Owner (${ownerUser.email})`,
    });

    let emailSent = false;
    if (req.body.sendEmail && ownerUser.email) {
      const { branding } = await ensureTenantSidecars(tenant);
      const emailRes = await sendTemplatedEmail({
        tenantId: tenant._id,
        to: ownerUser.email,
        templateKey: 'OTP_RESET',
        language: tenant.defaultLanguage || 'en',
        branding,
        companyName: tenant.name,
        data: {
          fullName: ownerUser.name || ownerUser.email,
          otp: generatedPassword,
        },
        metadata: { action: 'OWNER_PASSWORD_REGENERATED' },
      });
      emailSent = Boolean(emailRes.sent);
    }

    res.json({
      success: true,
      message: `Temporary password regenerated for ${ownerUser.email}.`,
      data: {
        ownerEmail: ownerUser.email,
        temporaryPassword: generatedPassword,
        emailSent,
      },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
