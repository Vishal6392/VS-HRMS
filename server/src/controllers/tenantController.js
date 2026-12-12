import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import FeatureFlag from '../models/FeatureFlag.js';
import { logAudit } from '../services/auditService.js';
import { ensureTenantSidecars, normalizeCompanyCode } from '../utils/tenantBootstrap.js';
import { getTenantUsageStats } from '../utils/tenantQuota.js';
import {
  serializeBrandingSummary,
  serializeFeaturesSummary,
  serializeTenantSummary,
} from './authController.js';

const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

/**
 * Resolve public white-label branding by optional companyCode query for login screen preview.
 */
export const getPublicBranding = async (req, res) => {
  try {
    const rawCode = req.query.companyCode || req.query.company || '';
    const code = normalizeCompanyCode(rawCode);

    if (!code) {
      return res.json({
        success: true,
        found: false,
        branding: serializeBrandingSummary(null),
        tenant: null,
      });
    }

    const tenant = await Tenant.findOne({ companyCode: code });
    if (!tenant) {
      return res.status(404).json({
        success: false,
        found: false,
        message: `No company workspace matched code '${code}'.`,
        branding: serializeBrandingSummary(null),
      });
    }

    const { branding, features } = await ensureTenantSidecars(tenant);
    return res.json({
      success: true,
      found: true,
      tenant: {
        name: tenant.name,
        companyCode: tenant.companyCode,
        status: tenant.status,
        defaultLanguage: tenant.defaultLanguage || 'en',
      },
      branding: serializeBrandingSummary(branding, features),
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Retrieve active company settings, branding, feature flags, and usage quotas.
 */
export const getTenantSettings = async (req, res) => {
  try {
    const [usage] = await Promise.all([getTenantUsageStats(req.tenantId)]);
    res.json({
      success: true,
      tenant: serializeTenantSummary(req.tenant),
      branding: serializeBrandingSummary(req.branding, req.features),
      features: serializeFeaturesSummary(req.features),
      usage,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * Update company profile, default language, and white-label branding (Owner / HR Admin only).
 */
export const updateTenantSettings = async (req, res) => {
  try {
    const {
      name,
      defaultLanguage,
      appName,
      logoUrl,
      primaryColor,
      accentColor,
      loginTagline,
      emailHeaderText,
      showPoweredByGridNest,
    } = req.body;

    const tenant = await Tenant.findById(req.tenantId);
    if (!tenant) {
      return res.status(404).json({ success: false, message: 'Company workspace not found.' });
    }

    const { branding, features } = await ensureTenantSidecars(tenant);

    if (showPoweredByGridNest === false && !features.allowWhiteLabel) {
      return res.status(403).json({
        success: false,
        code: 'PLAN_UPGRADE_REQUIRED',
        message: "Hiding the 'Powered by GridNest' badge requires the White-Label module enabled on your plan.",
      });
    }

    if (primaryColor !== undefined && !HEX_COLOR_RE.test(String(primaryColor).trim())) {
      return res.status(400).json({ success: false, message: 'primaryColor must be a 6-digit hex code (e.g. #4F46E5).' });
    }
    if (accentColor !== undefined && !HEX_COLOR_RE.test(String(accentColor).trim())) {
      return res.status(400).json({ success: false, message: 'accentColor must be a 6-digit hex code (e.g. #0F172A).' });
    }

    const beforeValue = {
      name: tenant.name,
      defaultLanguage: tenant.defaultLanguage,
      branding: branding.toObject(),
    };

    if (name !== undefined && String(name).trim()) {
      tenant.name = String(name).trim();
    }
    if (defaultLanguage !== undefined) {
      if (!['en', 'hi'].includes(defaultLanguage)) {
        return res.status(400).json({ success: false, message: "defaultLanguage must be 'en' or 'hi'." });
      }
      tenant.defaultLanguage = defaultLanguage;
    }
    await tenant.save();

    if (appName !== undefined && String(appName).trim()) branding.appName = String(appName).trim();
    if (logoUrl !== undefined) branding.logoUrl = String(logoUrl || '').trim();
    if (primaryColor !== undefined) branding.primaryColor = String(primaryColor).trim();
    if (accentColor !== undefined) branding.accentColor = String(accentColor).trim();
    if (loginTagline !== undefined) branding.loginTagline = String(loginTagline || '').trim();
    if (emailHeaderText !== undefined) branding.emailHeaderText = String(emailHeaderText || '').trim();
    if (showPoweredByGridNest !== undefined) {
      branding.showPoweredByGridNest = !features.allowWhiteLabel ? true : Boolean(showPoweredByGridNest);
    }
    if (!features.allowWhiteLabel) {
      branding.showPoweredByGridNest = true;
    }
    await branding.save();

    await logAudit({
      req,
      action: 'TENANT_SETTINGS_UPDATED',
      targetModel: 'TenantBranding',
      targetId: tenant._id,
      targetIdentifier: `${tenant.name} (${tenant.companyCode})`,
      details: `Updated company settings and branding for ${tenant.name}`,
      beforeValue,
      afterValue: {
        name: tenant.name,
        defaultLanguage: tenant.defaultLanguage,
        branding: branding.toObject(),
      },
    });

    const usage = await getTenantUsageStats(tenant._id);

    res.json({
      success: true,
      message: 'Company branding and settings updated successfully.',
      tenant: serializeTenantSummary(tenant),
      branding: serializeBrandingSummary(branding, features),
      features: serializeFeaturesSummary(features),
      usage,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
