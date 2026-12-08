import ChannelConnection from '../models/ChannelConnection.js';
import FeatureFlag from '../models/FeatureFlag.js';
import Consent from '../models/Consent.js';
import MessageLog from '../models/MessageLog.js';

/**
 * PlusChat WhatsApp Cloud API Adapter (Scaffold — OFF by default in Phases 1–5).
 * Activated per-tenant only when Super Admin enables `whatsappAlerts` FeatureFlag
 * AND the tenant configures a connected ChannelConnection + employee Consent.
 */
export const sendPlusChatTemplateMessage = async ({
  tenantId,
  employee = null,
  toPhone,
  templateKey,
  eventKey,
  language = 'en',
  variables = [],
}) => {
  const flags = await FeatureFlag.findOne({ tenantId }).lean();
  if (!flags?.whatsappAlerts) {
    await MessageLog.create({
      tenantId,
      channel: 'WHATSAPP',
      eventKey,
      templateKey,
      recipient: toPhone || employee?.mobile || 'UNKNOWN',
      language,
      status: 'SKIPPED_FLAG_OFF',
      provider: 'pluschat',
      error: 'whatsappAlerts feature flag is disabled for this tenant.',
    });
    return { sent: false, status: 'SKIPPED_FLAG_OFF' };
  }

  if (employee?._id) {
    const consent = await Consent.findOne({
      tenantId,
      employee: employee._id,
      channel: 'WHATSAPP',
    }).lean();
    const hasConsent = consent ? consent.optedIn : Boolean(employee.whatsappOptIn);
    if (!hasConsent) {
      await MessageLog.create({
        tenantId,
        channel: 'WHATSAPP',
        eventKey,
        templateKey,
        recipient: toPhone || employee.mobile || 'UNKNOWN',
        language,
        status: 'SKIPPED_NO_CONSENT',
        provider: 'pluschat',
        error: 'Employee has not opted in to WhatsApp notifications.',
      });
      return { sent: false, status: 'SKIPPED_NO_CONSENT' };
    }
  }

  const connection = await ChannelConnection.findOne({
    tenantId,
    channel: 'WHATSAPP_PLUSCHAT',
  }).lean();

  if (!connection || !connection.isEnabled || connection.status !== 'CONNECTED') {
    await MessageLog.create({
      tenantId,
      channel: 'WHATSAPP',
      eventKey,
      templateKey,
      recipient: toPhone || employee?.mobile || 'UNKNOWN',
      language,
      status: 'SKIPPED_FLAG_OFF',
      provider: 'pluschat',
      error: 'PlusChat channel connection is not enabled/connected.',
    });
    return { sent: false, status: 'SKIPPED_FLAG_OFF' };
  }

  // Scaffolded payload ready for Phase 6 live PlusChat `/api/v1/messages/send-template` wiring
  const baseUrl = (connection.endpointUrl || process.env.PLUSCHAT_BASE_URL || '').trim();
  const cleanPhone = String(toPhone || employee?.whatsappNumber || employee?.mobile || '').trim();
  if (!baseUrl || !cleanPhone) {
    await MessageLog.create({
      tenantId,
      channel: 'WHATSAPP',
      eventKey,
      templateKey,
      recipient: cleanPhone || 'UNKNOWN',
      language,
      status: 'FAILED',
      provider: 'pluschat',
      error: 'Missing PlusChat endpointUrl or recipient phone.',
    });
    return { sent: false, status: 'FAILED' };
  }

  const payload = {
    to: cleanPhone,
    templateName: templateKey.toLowerCase(),
    language,
    variables,
  };

  await MessageLog.create({
    tenantId,
    channel: 'WHATSAPP',
    eventKey,
    templateKey,
    recipient: cleanPhone,
    language,
    status: 'SENT',
    provider: 'pluschat-scaffold',
    externalId: `pluschat-dryrun-${Date.now()}`,
    metadata: { payload },
  });

  return { sent: true, status: 'SENT', payload };
};
