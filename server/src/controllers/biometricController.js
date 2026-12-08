import crypto from 'crypto';
import BiometricDevice from '../models/BiometricDevice.js';
import BiometricPunchLog from '../models/BiometricPunchLog.js';
import Employee from '../models/Employee.js';
import FeatureFlag from '../models/FeatureFlag.js';
import { recordBiometricPunch } from '../services/attendancePunchService.js';
import { logAudit } from '../services/auditService.js';

const mapVerifyMode = (raw) => {
  const val = String(raw ?? '').trim().toUpperCase();
  if (val === 'FACE' || val === '15') return 'FACE';
  if (val === 'FINGERPRINT' || val === 'FP' || val === 'THUMB' || val === '1') return 'FINGERPRINT';
  if (val === 'CARD' || val === '4') return 'CARD';
  if (val === 'PIN' || val === '3') return 'PIN';
  return 'FINGERPRINT';
};

const ensureBiometricEnabled = async (tenantId) => {
  const flags = await FeatureFlag.findOne({ tenantId }).lean();
  if (!flags?.biometricSync) {
    const err = new Error('Biometric sync is disabled for this company. Enable it in Super Admin Console.');
    err.statusCode = 403;
    throw err;
  }
};

const findEmployeeForBiometric = async (tenantId, identifier) => {
  const clean = String(identifier || '').trim();
  if (!clean) return null;

  return Employee.findOne({
    tenantId,
    $or: [
      { biometricUserId: clean },
      { employeeId: clean.toUpperCase() },
      ...(clean.match(/^[0-9a-fA-F]{24}$/) ? [{ _id: clean }] : []),
    ],
  }).populate('assignedShift');
};

export const getDevices = async (req, res) => {
  try {
    const [devices, flags] = await Promise.all([
      BiometricDevice.find({ tenantId: req.tenantId })
        .populate('locationId', 'locationName locationCode')
        .sort({ createdAt: -1 }),
      FeatureFlag.findOne({ tenantId: req.tenantId }).lean(),
    ]);

    res.json({
      success: true,
      biometricSyncEnabled: Boolean(flags?.biometricSync),
      data: devices,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createDevice = async (req, res) => {
  try {
    const {
      deviceName,
      serialNumber,
      deviceType = 'COMBO',
      protocol = 'ZKTECO_ADMS',
      locationId = null,
      debounceSeconds = 120,
    } = req.body;

    if (!deviceName || !serialNumber) {
      return res.status(400).json({
        success: false,
        message: 'Device name and serial number are required.',
      });
    }

    const deviceKey = `bio_${crypto.randomBytes(10).toString('hex')}`;
    const webhookSecret = crypto.randomBytes(20).toString('hex');

    const device = await BiometricDevice.create({
      tenantId: req.tenantId,
      deviceName: deviceName.trim(),
      serialNumber: serialNumber.trim().toUpperCase(),
      deviceType,
      protocol,
      locationId: locationId || null,
      deviceKey,
      webhookSecret,
      debounceSeconds: Number(debounceSeconds) || 120,
    });

    await logAudit({
      tenantId: req.tenantId,
      actor: req.user._id,
      action: 'BIOMETRIC_DEVICE_CREATED',
      targetType: 'BiometricDevice',
      targetId: device._id,
      details: `Registered ${device.deviceName} (${device.serialNumber}, ${device.protocol})`,
      ipAddress: req.ip,
    });

    res.status(201).json({
      success: true,
      message: 'Biometric device registered successfully.',
      data: {
        ...device.toObject(),
        webhookSecret,
      },
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(400).json({
        success: false,
        message: 'A device with this serial number is already registered for your company.',
      });
    }
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateDevice = async (req, res) => {
  try {
    const { deviceName, deviceType, protocol, locationId, debounceSeconds, isActive } = req.body;
    const device = await BiometricDevice.findOne({
      _id: req.params.id,
      tenantId: req.tenantId,
    });

    if (!device) {
      return res.status(404).json({ success: false, message: 'Biometric device not found.' });
    }

    if (deviceName !== undefined) device.deviceName = deviceName.trim();
    if (deviceType !== undefined) device.deviceType = deviceType;
    if (protocol !== undefined) device.protocol = protocol;
    if (locationId !== undefined) device.locationId = locationId || null;
    if (debounceSeconds !== undefined) device.debounceSeconds = Math.max(0, Number(debounceSeconds) || 0);
    if (isActive !== undefined) device.isActive = Boolean(isActive);

    await device.save();
    res.json({ success: true, data: device });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const deleteDevice = async (req, res) => {
  try {
    const device = await BiometricDevice.findOneAndDelete({
      _id: req.params.id,
      tenantId: req.tenantId,
    });
    if (!device) {
      return res.status(404).json({ success: false, message: 'Biometric device not found.' });
    }
    res.json({ success: true, message: 'Biometric device removed.' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPunchLogs = async (req, res) => {
  try {
    const limit = Math.min(100, Number(req.query.limit) || 40);
    const logs = await BiometricPunchLog.find({ tenantId: req.tenantId })
      .populate('device', 'deviceName serialNumber deviceType')
      .populate('employee', 'fullName employeeId biometricUserId')
      .sort({ createdAt: -1 })
      .limit(limit);

    res.json({ success: true, data: logs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const simulatePunch = async (req, res) => {
  try {
    await ensureBiometricEnabled(req.tenantId);

    const {
      deviceId,
      biometricUserId,
      employeeId,
      verifyMode = 'FACE',
      punchTimestamp,
    } = req.body;

    const device = await BiometricDevice.findOne({
      _id: deviceId,
      tenantId: req.tenantId,
    });
    if (!device || !device.isActive) {
      return res.status(404).json({
        success: false,
        message: 'Active biometric device not found.',
      });
    }

    const identifier = biometricUserId || employeeId;
    const employee = await findEmployeeForBiometric(req.tenantId, identifier);

    const result = await recordBiometricPunch({
      req,
      device,
      employee,
      punchTimestamp: punchTimestamp || new Date(),
      verifyMode: mapVerifyMode(verifyMode),
      sourceProtocol: 'SIMULATOR',
      rawPayload: req.body,
    });

    res.json({
      success: true,
      debounced: Boolean(result.debounced),
      ignored: Boolean(result.ignored),
      message: result.log?.statusMessage || 'Biometric punch processed.',
      data: result,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

/**
 * Signed Webhook endpoint for cloud biometric bridges:
 * POST /api/biometric/push/:deviceKey
 */
export const handleSignedWebhookPush = async (req, res) => {
  try {
    const { deviceKey } = req.params;
    const device = await BiometricDevice.findOne({ deviceKey }).select('+webhookSecret');

    if (!device || !device.isActive) {
      return res.status(404).json({ success: false, message: 'Biometric device not found or inactive.' });
    }

    await ensureBiometricEnabled(device.tenantId);

    const providedSig = String(req.headers['x-biometric-signature'] || '').trim();
    const providedSecret = String(req.headers['x-device-secret'] || '').trim();
    const secret = device.webhookSecret || '';

    let authorized = false;
    if (providedSig && secret) {
      const expectedSig = crypto
        .createHmac('sha256', secret)
        .update(JSON.stringify(req.body || {}))
        .digest('hex');
      const a = Buffer.from(providedSig);
      const b = Buffer.from(expectedSig);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        authorized = true;
      }
    } else if (providedSecret && secret) {
      const a = Buffer.from(providedSecret);
      const b = Buffer.from(secret);
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
        authorized = true;
      }
    }

    if (!authorized) {
      return res.status(401).json({ success: false, message: 'Invalid biometric webhook signature.' });
    }

    const { biometricUserId, employeeId, timestamp, verifyMode = 'FINGERPRINT' } = req.body;
    const employee = await findEmployeeForBiometric(device.tenantId, biometricUserId || employeeId);

    const result = await recordBiometricPunch({
      req,
      device,
      employee,
      punchTimestamp: timestamp || new Date(),
      verifyMode: mapVerifyMode(verifyMode),
      sourceProtocol: 'WEBHOOK',
      rawPayload: req.body,
    });

    res.json({
      success: true,
      debounced: Boolean(result.debounced),
      ignored: Boolean(result.ignored),
      eventType: result.log?.resolvedEventType,
      message: result.log?.statusMessage,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({
      success: false,
      message: error.message,
    });
  }
};

/**
 * ZKTeco / eSSL ADMS Handshake: GET /iclock/cdata?SN=...
 */
export const handleAdmsHandshake = async (req, res) => {
  try {
    const sn = String(req.query.SN || req.query.sn || '').trim().toUpperCase();
    if (!sn) {
      return res.status(400).send('ERR: MISSING SN');
    }

    const device = await BiometricDevice.findOne({ serialNumber: sn });
    if (!device || !device.isActive) {
      return res.status(404).send('ERR: UNKNOWN DEVICE');
    }

    device.lastHeartbeatAt = new Date();
    await device.save();

    res.type('text/plain').send('GET OPTION FROM: ' + sn + '\nATTLOGStamp=0\nDelay=30\nOK');
  } catch (error) {
    res.status(500).send('ERR: SERVER_ERROR');
  }
};

/**
 * ZKTeco / eSSL ADMS Push: POST /iclock/cdata?SN=...&table=ATTLOG
 */
export const handleAdmsPush = async (req, res) => {
  try {
    const sn = String(req.query.SN || req.query.sn || '').trim().toUpperCase();
    const table = String(req.query.table || 'ATTLOG').trim().toUpperCase();

    if (!sn) {
      return res.status(400).send('ERR: MISSING SN');
    }

    const device = await BiometricDevice.findOne({ serialNumber: sn });
    if (!device || !device.isActive) {
      return res.status(404).send('ERR: UNKNOWN DEVICE');
    }

    await ensureBiometricEnabled(device.tenantId);

    device.lastHeartbeatAt = new Date();
    await device.save();

    if (table !== 'ATTLOG') {
      return res.type('text/plain').send('OK');
    }

    const rawText = typeof req.body === 'string' ? req.body : String(req.body?.raw || '');
    const lines = rawText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);

    let processed = 0;
    for (const line of lines) {
      const parts = line.split('\t');
      const pin = (parts[0] || '').trim();
      const tsStr = (parts[1] || '').trim();
      const verifyRaw = parts[3] || parts[2] || '1';
      if (!pin || !tsStr) continue;

      const employee = await findEmployeeForBiometric(device.tenantId, pin);
      try {
        await recordBiometricPunch({
          req,
          device,
          employee,
          punchTimestamp: new Date(tsStr.replace(' ', 'T')),
          verifyMode: mapVerifyMode(verifyRaw),
          sourceProtocol: 'ADMS',
          rawPayload: { line },
        });
        processed += 1;
      } catch (err) {
        // Individual bad lines are already logged in BiometricPunchLog; continue batch
      }
    }

    res.type('text/plain').send(`OK: ${processed}`);
  } catch (error) {
    res.status(error.statusCode || 500).send(`ERR: ${error.message}`);
  }
};
