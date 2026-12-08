import crypto from 'crypto';
import AttendanceEvent from '../models/AttendanceEvent.js';

export const getSelfieRetentionDays = () => {
  const days = Number(process.env.SELFIE_RETENTION_DAYS || 40);
  return Number.isFinite(days) && days > 0 ? days : 40;
};

export const isR2Configured = () =>
  Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET_NAME
  );

const hmacSha256 = (key, data) => crypto.createHmac('sha256', key).update(data).digest();
const sha256Hex = (data) => crypto.createHash('sha256').update(data).digest('hex');

const signR2Request = ({ method, key, contentType = '', payloadBuffer = Buffer.alloc(0) }) => {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET_NAME;

  const host = `${accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${bucket}/${key}`;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';
  const payloadHash = sha256Hex(payloadBuffer);

  const headersMap = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) headersMap['content-type'] = contentType;

  const sortedKeys = Object.keys(headersMap).sort();
  const canonicalHeaders = sortedKeys.map((k) => `${k}:${headersMap[k]}\n`).join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return {
    url: `https://${host}${canonicalUri}`,
    headers: {
      ...headersMap,
      Authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    },
  };
};

const parseBase64Image = (dataUrl) => {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(String(dataUrl || '').trim());
  if (!match) return null;
  const mimeType = match[1].toLowerCase();
  const ext = mimeType.includes('png') ? 'png' : mimeType.includes('webp') ? 'webp' : 'jpg';
  return {
    mimeType,
    ext,
    buffer: Buffer.from(match[2], 'base64'),
  };
};

/**
 * Store an attendance selfie in Cloudflare R2 (when configured) with a 40-day expiry,
 * or store cleanly with tenant-prefixed key metadata in dev/test fallback mode.
 */
export const storeAttendanceSelfie = async ({
  tenantId,
  employeeId,
  attendanceDate,
  photoUrl,
  punchNow = new Date(),
}) => {
  const clean = String(photoUrl || '').trim();
  if (!clean) {
    return {
      photoUrl: '',
      photoKey: '',
      photoStorageProvider: 'NONE',
      photoExpiresAt: null,
    };
  }

  const retentionDays = getSelfieRetentionDays();
  const expiresAt = new Date(new Date(punchNow).getTime() + retentionDays * 24 * 60 * 60 * 1000);
  const parsed = parseBase64Image(clean);
  const ext = parsed?.ext || 'jpg';
  const photoKey = `tenants/${String(tenantId)}/selfies/${attendanceDate}/${String(employeeId)}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;

  if (isR2Configured() && parsed) {
    const signed = signR2Request({
      method: 'PUT',
      key: photoKey,
      contentType: parsed.mimeType,
      payloadBuffer: parsed.buffer,
    });
    const res = await fetch(signed.url, {
      method: 'PUT',
      headers: signed.headers,
      body: parsed.buffer,
    });
    if (!res.ok) {
      throw new Error(`Cloudflare R2 upload failed (${res.status})`);
    }
    const publicBase = (process.env.R2_PUBLIC_BASE_URL || '').replace(/\/$/, '');
    return {
      photoUrl: publicBase ? `${publicBase}/${photoKey}` : `r2://${photoKey}`,
      photoKey,
      photoStorageProvider: 'R2',
      photoExpiresAt: expiresAt,
    };
  }

  // Local / Test fallback (still tracks tenant-prefixed key & 40-day expiry)
  return {
    photoUrl: clean,
    photoKey,
    photoStorageProvider: 'INLINE',
    photoExpiresAt: expiresAt,
  };
};

export const deleteR2Object = async (photoKey) => {
  if (!photoKey || !isR2Configured()) return { deleted: false, skipped: true };
  const signed = signR2Request({ method: 'DELETE', key: photoKey });
  const res = await fetch(signed.url, {
    method: 'DELETE',
    headers: signed.headers,
  });
  return { deleted: res.ok, status: res.status };
};

/**
 * 40-Day Auto-Delete Cleanup:
 * Removes expired selfie files/links while preserving attendance timestamps & GPS audit logs forever.
 */
export const cleanupExpiredSelfies = async ({ tenantId = null, nowDate = new Date() } = {}) => {
  const query = {
    photoPurgedAt: null,
    photoExpiresAt: { $ne: null, $lte: nowDate },
    photoStorageProvider: { $in: ['R2', 'INLINE'] },
  };
  if (tenantId) query.tenantId = tenantId;

  const expiredEvents = await AttendanceEvent.find(query)
    .select('_id photoKey photoStorageProvider')
    .limit(500)
    .lean();

  let purgedCount = 0;
  let r2DeletedCount = 0;

  for (const ev of expiredEvents) {
    if (ev.photoStorageProvider === 'R2' && ev.photoKey) {
      try {
        const res = await deleteR2Object(ev.photoKey);
        if (res.deleted) r2DeletedCount += 1;
      } catch (err) {
        console.error(`R2 delete failed for ${ev.photoKey}:`, err.message);
      }
    }

    await AttendanceEvent.updateOne(
      { _id: ev._id },
      {
        $set: {
          photoUrl: '',
          photoKey: '',
          photoStorageProvider: 'NONE',
          photoPurgedAt: nowDate,
        },
      }
    );
    purgedCount += 1;
  }

  return {
    purgedCount,
    r2DeletedCount,
    checkedAt: nowDate.toISOString(),
  };
};
