import nodemailer from 'nodemailer';
import EmailLog from '../models/EmailLog.js';
import EmailSuppression from '../models/EmailSuppression.js';
import { renderEmailTemplate } from './emailTemplates.js';

const getEmailProvider = () => {
  const explicit = (process.env.EMAIL_PROVIDER || '').toLowerCase().trim();
  if (explicit) return explicit;
  if ((process.env.RESEND_API_KEY || '').trim()) return 'resend';
  return 'smtp';
};

const sendViaResend = async ({ to, subject, text, html, fromEmail, fromName }) => {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    return { provider: 'console', messageId: `resend-mock-${Date.now()}` };
  }

  // Resend rejects unverified .local/.test domains or malformed addresses; fallback to onboarding@resend.dev
  const isValidEmail = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(fromEmail);
  const effectiveFromEmail =
    !isValidEmail || fromEmail.endsWith('.local') || fromEmail.endsWith('.test')
      ? 'onboarding@resend.dev'
      : fromEmail;
  const safeName = String(fromName || '').replace(/["<>]/g, '').trim();
  const fromHeader = safeName ? `${safeName} <${effectiveFromEmail}>` : effectiveFromEmail;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: fromHeader,
      to: [to],
      subject,
      text,
      html,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Resend API error (${res.status}): ${errText}`);
  }
  const data = await res.json();
  return { provider: 'resend', messageId: data.id || '' };
};

const sendViaSmtp = async ({ to, subject, text, html, from }) => {
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = (process.env.SMTP_PASS || '').trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (!host || !user) {
    // Graceful local/dev/test fallback when SMTP is not yet configured
    return {
      provider: 'console',
      messageId: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
  }

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    auth: { user, pass },
  });

  const info = await transporter.sendMail({
    from,
    to,
    subject,
    text,
    html,
  });

  return {
    provider: 'smtp',
    messageId: info.messageId || '',
  };
};

const sendViaBrevo = async ({ to, subject, text, html, fromEmail, fromName }) => {
  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  if (!apiKey) {
    return { provider: 'console', messageId: `brevo-mock-${Date.now()}` };
  }

  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: { email: fromEmail, name: fromName },
      to: [{ email: to }],
      subject,
      textContent: text,
      htmlContent: html,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Brevo API error (${res.status}): ${errText}`);
  }
  const data = await res.json();
  return { provider: 'brevo', messageId: data.messageId || '' };
};

const sendViaSendGrid = async ({ to, subject, text, html, fromEmail, fromName }) => {
  const apiKey = (process.env.SENDGRID_API_KEY || '').trim();
  if (!apiKey) {
    return { provider: 'console', messageId: `sendgrid-mock-${Date.now()}` };
  }

  const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: fromEmail, name: fromName },
      subject,
      content: [
        { type: 'text/plain', value: text },
        { type: 'text/html', value: html },
      ],
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`SendGrid API error (${res.status}): ${errText}`);
  }
  return { provider: 'sendgrid', messageId: res.headers.get('x-message-id') || '' };
};

/**
 * Send a transactional email using the configured adapter, respecting EmailSuppression & logging EmailLog.
 */
export const sendTemplatedEmail = async ({
  tenantId = null,
  to,
  templateKey,
  language = 'en',
  data = {},
  branding = null,
  companyName = 'GridNest HRMS',
  metadata = {},
}) => {
  const cleanTo = String(to || '').toLowerCase().trim();
  if (!cleanTo) {
    return { sent: false, reason: 'EMPTY_RECIPIENT' };
  }

  const rendered = renderEmailTemplate({
    templateKey,
    language,
    data,
    branding,
    companyName,
  });

  const providerMode = getEmailProvider();
  const suppressed = await EmailSuppression.findOne({ email: cleanTo, active: true }).lean();
  if (suppressed) {
    await EmailLog.create({
      tenantId,
      to: cleanTo,
      templateKey,
      language: rendered.language,
      provider: providerMode,
      subject: rendered.subject,
      status: 'SKIPPED_SUPPRESSED',
      errorMessage: `Recipient suppressed (${suppressed.reason})`,
      metadata,
    });
    return { sent: false, suppressed: true, reason: suppressed.reason };
  }

  const rawFrom = String(process.env.EMAIL_FROM || 'GridNest HRMS <no-reply@gridnest.local>')
    .trim()
    .replace(/^["']+|["']+$/g, '')
    .trim();
  const fromMatch = rawFrom.match(/^(.*?)<([^>]+)>$/);
  const fromName = (branding?.appName || (fromMatch ? fromMatch[1] : companyName) || 'GridNest HRMS')
    .replace(/["<>]/g, '')
    .trim();
  const fromEmail = (fromMatch ? fromMatch[2] : rawFrom).replace(/["<>]/g, '').trim();
  const from = fromName ? `${fromName} <${fromEmail}>` : fromEmail;

  try {
    let transportResult;
    if (providerMode === 'resend') {
      transportResult = await sendViaResend({
        to: cleanTo,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        fromEmail,
        fromName,
      });
    } else if (providerMode === 'brevo') {
      transportResult = await sendViaBrevo({
        to: cleanTo,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        fromEmail,
        fromName,
      });
    } else if (providerMode === 'sendgrid') {
      transportResult = await sendViaSendGrid({
        to: cleanTo,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        fromEmail,
        fromName,
      });
    } else if (providerMode === 'console') {
      transportResult = { provider: 'console', messageId: `console-${Date.now()}` };
    } else {
      transportResult = await sendViaSmtp({
        to: cleanTo,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        from,
      });
    }

    if (process.env.NODE_ENV === 'test') {
      globalThis.__gridnestTestEmails = globalThis.__gridnestTestEmails || [];
      globalThis.__gridnestTestEmails.push({
        tenantId: tenantId ? String(tenantId) : null,
        to: cleanTo,
        templateKey,
        language: rendered.language,
        subject: rendered.subject,
        text: rendered.text,
        html: rendered.html,
        data,
      });
    } else if (transportResult.provider === 'console') {
      console.log(`📧 [DEV EMAIL -> ${cleanTo}] [${rendered.language}] ${rendered.subject}`);
    } else {
      console.log(`📧 [EMAIL SENT -> ${cleanTo}] [${transportResult.provider}] id=${transportResult.messageId}`);
    }

    await EmailLog.create({
      tenantId,
      to: cleanTo,
      templateKey,
      language: rendered.language,
      provider: transportResult.provider,
      subject: rendered.subject,
      status: 'SENT',
      providerMessageId: transportResult.messageId,
      metadata,
    });

    return {
      sent: true,
      provider: transportResult.provider,
      messageId: transportResult.messageId,
    };
  } catch (error) {
    console.error(`📧 Email delivery failed [${providerMode} -> ${cleanTo}]:`, error.message);
    await EmailLog.create({
      tenantId,
      to: cleanTo,
      templateKey,
      language: rendered.language,
      provider: providerMode,
      subject: rendered.subject,
      status: 'FAILED',
      errorMessage: error.message,
      metadata,
    });
    return { sent: false, error: error.message };
  }
};
