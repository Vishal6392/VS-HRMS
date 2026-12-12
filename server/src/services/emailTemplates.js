const escapeHtml = (value = '') =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const buildEmailLayout = ({
  brandName = 'GridNest HRMS',
  headerText = '',
  primaryColor = '#4F46E5',
  showPoweredByGridNest = true,
  title,
  bodyHtml,
}) => {
  const safeBrand = escapeHtml(headerText || brandName);
  const safeColor = /^#[0-9A-Fa-f]{6}$/.test(primaryColor) ? primaryColor : '#4F46E5';

  return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:24px;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;color:#0f172a;">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #e2e8f0;">
    <div style="background:${safeColor};padding:20px 24px;color:#ffffff;">
      <div style="font-size:18px;font-weight:700;">${safeBrand}</div>
    </div>
    <div style="padding:24px;font-size:14px;line-height:1.6;">
      <h2 style="margin:0 0 12px 0;font-size:17px;color:#0f172a;">${escapeHtml(title)}</h2>
      ${bodyHtml}
    </div>
    ${
      showPoweredByGridNest !== false
        ? '<div style="padding:12px 24px;background:#f8fafc;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;text-align:center;">Powered by GridNest HRMS</div>'
        : ''
    }
  </div>
</body>
</html>`;
};

const TEMPLATES = {
  OTP_RESET: {
    en: ({ fullName, otp, companyName }) => ({
      subject: `Password Reset OTP — ${companyName || 'GridNest HRMS'}`,
      text: `Hello ${fullName || 'Team Member'},\n\nYour 6-digit password reset verification code is: ${otp}\nThis code expires in 10 minutes.\n\nIf you did not request this, please ignore this email.`,
      title: 'Password Reset Verification Code',
      bodyHtml: `
        <p>Hello <strong>${escapeHtml(fullName || 'Team Member')}</strong>,</p>
        <p>Use the verification code below to reset your password (valid for 10 minutes):</p>
        <div style="margin:18px 0;padding:14px 18px;background:#eef2ff;border-radius:10px;text-align:center;font-size:26px;font-weight:700;letter-spacing:6px;color:#312e81;">
          ${escapeHtml(otp)}
        </div>
        <p style="font-size:12px;color:#64748b;">If you did not request a password reset, you can safely ignore this message.</p>
      `,
    }),
    hi: ({ fullName, otp, companyName }) => ({
      subject: `पासवर्ड रीसेट OTP — ${companyName || 'GridNest HRMS'}`,
      text: `नमस्ते ${fullName || 'सदस्य'},\n\nआपका 6 अंकों का पासवर्ड रीसेट OTP कोड है: ${otp}\nयह कोड 10 मिनट में समाप्त हो जाएगा।`,
      title: 'पासवर्ड रीसेट सत्यापन कोड (OTP)',
      bodyHtml: `
        <p>नमस्ते <strong>${escapeHtml(fullName || 'सदस्य')}</strong>,</p>
        <p>अपना पासवर्ड रीसेट करने के लिए नीचे दिए गए 6 अंकों के OTP का उपयोग करें (10 मिनट के लिए मान्य):</p>
        <div style="margin:18px 0;padding:14px 18px;background:#eef2ff;border-radius:10px;text-align:center;font-size:26px;font-weight:700;letter-spacing:6px;color:#312e81;">
          ${escapeHtml(otp)}
        </div>
        <p style="font-size:12px;color:#64748b;">यदि आपने यह अनुरोध नहीं किया है, तो कृपया इस ईमेल को अनदेखा करें।</p>
      `,
    }),
  },

  LEAVE_APPLIED: {
    en: ({
      employeeName,
      employeeId,
      leaveTypeName,
      startDate,
      endDate,
      totalDays,
      reason,
      overlapWarning,
      approveUrl,
      rejectUrl,
    }) => ({
      subject: `Leave Request: ${employeeName} (${leaveTypeName}, ${totalDays}d)`,
      text: `${employeeName} (${employeeId}) applied for ${leaveTypeName} from ${startDate} to ${endDate} (${totalDays} day(s)). Reason: ${reason}.${
        overlapWarning ? `\nNote: ${overlapWarning}` : ''
      }\n\nApprove: ${approveUrl}\nReject: ${rejectUrl}`,
      title: 'New Leave Approval Request',
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}) has requested leave:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin:12px 0;">
          <tr><td style="padding:6px 0;color:#64748b;">Leave Type:</td><td style="font-weight:600;">${escapeHtml(leaveTypeName)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Dates:</td><td style="font-weight:600;">${escapeHtml(startDate)} to ${escapeHtml(endDate)} (${escapeHtml(totalDays)} day(s))</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Reason:</td><td>${escapeHtml(reason)}</td></tr>
        </table>
        ${
          overlapWarning
            ? `<div style="padding:10px 12px;margin:12px 0;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;color:#92400e;font-size:12px;">${escapeHtml(overlapWarning)}</div>`
            : ''
        }
        <div style="margin-top:18px;">
          <a href="${escapeHtml(approveUrl)}" style="display:inline-block;padding:10px 18px;background:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;margin-right:10px;">Approve Leave</a>
          <a href="${escapeHtml(rejectUrl)}" style="display:inline-block;padding:10px 18px;background:#e11d48;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">Reject Leave</a>
        </div>
        <p style="font-size:11px;color:#64748b;margin-top:14px;">These quick links are signed and expire automatically.</p>
      `,
    }),
    hi: ({
      employeeName,
      employeeId,
      leaveTypeName,
      startDate,
      endDate,
      totalDays,
      reason,
      overlapWarning,
      approveUrl,
      rejectUrl,
    }) => ({
      subject: `अवकाश अनुरोध: ${employeeName} (${leaveTypeName}, ${totalDays} दिन)`,
      text: `${employeeName} (${employeeId}) ने ${startDate} से ${endDate} (${totalDays} दिन) के लिए ${leaveTypeName} का अनुरोध किया है। कारण: ${reason}।\nApprove: ${approveUrl}\nReject: ${rejectUrl}`,
      title: 'नया अवकाश स्वीकृति अनुरोध',
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}) ने अवकाश के लिए आवेदन किया है:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin:12px 0;">
          <tr><td style="padding:6px 0;color:#64748b;">अवकाश प्रकार:</td><td style="font-weight:600;">${escapeHtml(leaveTypeName)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">तिथि:</td><td style="font-weight:600;">${escapeHtml(startDate)} से ${escapeHtml(endDate)} (${escapeHtml(totalDays)} दिन)</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">कारण:</td><td>${escapeHtml(reason)}</td></tr>
        </table>
        ${
          overlapWarning
            ? `<div style="padding:10px 12px;margin:12px 0;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;color:#92400e;font-size:12px;">${escapeHtml(overlapWarning)}</div>`
            : ''
        }
        <div style="margin-top:18px;">
          <a href="${escapeHtml(approveUrl)}" style="display:inline-block;padding:10px 18px;background:#059669;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;margin-right:10px;">स्वीकृत करें (Approve)</a>
          <a href="${escapeHtml(rejectUrl)}" style="display:inline-block;padding:10px 18px;background:#e11d48;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:700;">अस्वीकृत करें (Reject)</a>
        </div>
      `,
    }),
  },

  LEAVE_DECISION: {
    en: ({ employeeName, leaveTypeName, startDate, endDate, status, reviewerName, remarks }) => ({
      subject: `Leave ${status}: ${leaveTypeName} (${startDate} to ${endDate})`,
      text: `Hello ${employeeName},\n\nYour ${leaveTypeName} request (${startDate} to ${endDate}) has been ${status} by ${reviewerName}.${
        remarks ? `\nRemarks: ${remarks}` : ''
      }`,
      title: `Leave Request ${status}`,
      bodyHtml: `
        <p>Hello <strong>${escapeHtml(employeeName)}</strong>,</p>
        <p>Your <strong>${escapeHtml(leaveTypeName)}</strong> request for <strong>${escapeHtml(startDate)}</strong> to <strong>${escapeHtml(endDate)}</strong> has been marked as <strong style="color:${
        status === 'APPROVED' ? '#059669' : '#e11d48'
      };">${escapeHtml(status)}</strong> by ${escapeHtml(reviewerName)}.</p>
        ${remarks ? `<p><strong>Remarks:</strong> ${escapeHtml(remarks)}</p>` : ''}
      `,
    }),
    hi: ({ employeeName, leaveTypeName, startDate, endDate, status, reviewerName, remarks }) => ({
      subject: `अवकाश निर्णय (${status}): ${leaveTypeName} (${startDate} – ${endDate})`,
      text: `नमस्ते ${employeeName},\n\n${startDate} से ${endDate} तक का आपका ${leaveTypeName} अनुरोध ${reviewerName} द्वारा ${status} कर दिया गया है।`,
      title: `अवकाश स्थिति: ${status}`,
      bodyHtml: `
        <p>नमस्ते <strong>${escapeHtml(employeeName)}</strong>,</p>
        <p><strong>${escapeHtml(startDate)}</strong> से <strong>${escapeHtml(endDate)}</strong> तक का आपका <strong>${escapeHtml(leaveTypeName)}</strong> आवेदन ${escapeHtml(reviewerName)} द्वारा <strong>${escapeHtml(status)}</strong> किया गया है।</p>
        ${remarks ? `<p><strong>टिप्पणी:</strong> ${escapeHtml(remarks)}</p>` : ''}
      `,
    }),
  },

  LATE_ARRIVAL: {
    en: ({ employeeName, employeeId, attendanceDate, lateMinutes, shiftName, companyName }) => ({
      subject: `Late Arrival Alert: ${employeeName} (${lateMinutes}m) — ${companyName || 'GridNest HRMS'}`,
      text: `${employeeName} (${employeeId}) arrived ${lateMinutes} minutes late on ${attendanceDate} for shift ${shiftName || 'Default'}.`,
      title: 'Late Arrival Alert',
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}) checked in <strong>${escapeHtml(lateMinutes)} min</strong> late.</p>
        <p style="font-size:13px;color:#475569;">Date: ${escapeHtml(attendanceDate)} | Shift: ${escapeHtml(shiftName || 'Default')}</p>
      `,
    }),
    hi: ({ employeeName, employeeId, attendanceDate, lateMinutes, shiftName, companyName }) => ({
      subject: `देरी से आगमन सूचना: ${employeeName} (${lateMinutes} मिनट) — ${companyName || 'GridNest HRMS'}`,
      text: `${employeeName} (${employeeId}) ${attendanceDate} को शिफ्ट ${shiftName || 'Default'} के लिए ${lateMinutes} मिनट देरी से आए।`,
      title: 'देरी से आगमन सूचना',
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}) <strong>${escapeHtml(lateMinutes)} मिनट</strong> देरी से पंच-इन हुए।</p>
        <p style="font-size:13px;color:#475569;">तिथि: ${escapeHtml(attendanceDate)} | शिफ्ट: ${escapeHtml(shiftName || 'Default')}</p>
      `,
    }),
  },

  ABSENT_ALERT: {
    en: ({ employeeName, employeeId, attendanceDate, shiftName, companyName }) => ({
      subject: `Absence Alert: ${employeeName} (${attendanceDate}) — ${companyName || 'GridNest HRMS'}`,
      text: `${employeeName} (${employeeId}) has no attendance punch or approved leave recorded on ${attendanceDate} (Shift: ${shiftName || 'Default'}).`,
      title: 'Employee Absence Alert',
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}) has no punch or approved leave on <strong>${escapeHtml(attendanceDate)}</strong>.</p>
        <p style="font-size:13px;color:#475569;">Scheduled Shift: ${escapeHtml(shiftName || 'Default')}</p>
      `,
    }),
    hi: ({ employeeName, employeeId, attendanceDate, shiftName, companyName }) => ({
      subject: `अनुपस्थिति सूचना: ${employeeName} (${attendanceDate}) — ${companyName || 'GridNest HRMS'}`,
      text: `${employeeName} (${employeeId}) की ${attendanceDate} को कोई उपस्थिति या स्वीकृत अवकाश दर्ज नहीं है (शिफ्ट: ${shiftName || 'Default'})।`,
      title: 'अनुपस्थिति सूचना',
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}) की <strong>${escapeHtml(attendanceDate)}</strong> को कोई पंच या अवकाश दर्ज नहीं है।</p>
        <p style="font-size:13px;color:#475569;">शिफ्ट: ${escapeHtml(shiftName || 'Default')}</p>
      `,
    }),
  },

  DAILY_OWNER_SUMMARY: {
    en: ({ attendanceDate, totalScheduled, presentCount, lateCount, absentCount, onLeaveCount, companyName }) => ({
      subject: `Daily Attendance Summary (${attendanceDate}) — ${companyName || 'GridNest HRMS'}`,
      text: `Daily Summary for ${attendanceDate}: Scheduled ${totalScheduled}, Present ${presentCount}, Late ${lateCount}, Absent ${absentCount}, On Leave ${onLeaveCount}.`,
      title: `Daily Attendance Summary — ${attendanceDate}`,
      bodyHtml: `
        <p>Here is today's workforce attendance summary for <strong>${escapeHtml(attendanceDate)}</strong>:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin:12px 0;">
          <tr><td style="padding:6px 0;color:#64748b;">Scheduled Staff:</td><td style="font-weight:700;">${escapeHtml(totalScheduled)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Present / Checked-In:</td><td style="font-weight:700;color:#059669;">${escapeHtml(presentCount)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Late Arrivals:</td><td style="font-weight:700;color:#d97706;">${escapeHtml(lateCount)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">Absent (Unplanned):</td><td style="font-weight:700;color:#dc2626;">${escapeHtml(absentCount)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">On Approved Leave:</td><td style="font-weight:700;color:#4f46e5;">${escapeHtml(onLeaveCount)}</td></tr>
        </table>
      `,
    }),
    hi: ({ attendanceDate, totalScheduled, presentCount, lateCount, absentCount, onLeaveCount, companyName }) => ({
      subject: `दैनिक उपस्थिति सारांश (${attendanceDate}) — ${companyName || 'GridNest HRMS'}`,
      text: `${attendanceDate} का दैनिक सारांश: निर्धारित ${totalScheduled}, उपस्थित ${presentCount}, देरी ${lateCount}, अनुपस्थित ${absentCount}, अवकाश पर ${onLeaveCount}।`,
      title: `दैनिक उपस्थिति सारांश — ${attendanceDate}`,
      bodyHtml: `
        <p><strong>${escapeHtml(attendanceDate)}</strong> का दैनिक कार्यबल उपस्थिति सारांश:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin:12px 0;">
          <tr><td style="padding:6px 0;color:#64748b;">कुल निर्धारित:</td><td style="font-weight:700;">${escapeHtml(totalScheduled)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">उपस्थित:</td><td style="font-weight:700;color:#059669;">${escapeHtml(presentCount)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">देरी से आगमन:</td><td style="font-weight:700;color:#d97706;">${escapeHtml(lateCount)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">अनुपस्थित:</td><td style="font-weight:700;color:#dc2626;">${escapeHtml(absentCount)}</td></tr>
          <tr><td style="padding:6px 0;color:#64748b;">स्वीकृत अवकाश पर:</td><td style="font-weight:700;color:#4f46e5;">${escapeHtml(onLeaveCount)}</td></tr>
        </table>
      `,
    }),
  },

  BIOMETRIC_PUNCH: {
    en: ({ employeeName, eventType, verifyMode, deviceName, punchTime, companyName }) => ({
      subject: `Biometric ${eventType}: ${employeeName} — ${companyName || 'GridNest HRMS'}`,
      text: `${employeeName} recorded ${eventType} via ${verifyMode} on ${deviceName} at ${punchTime}.`,
      title: `Biometric ${eventType} Recorded`,
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> recorded <strong>${escapeHtml(eventType)}</strong> (${escapeHtml(verifyMode)}) at <strong>${escapeHtml(deviceName)}</strong>.</p>
        <p style="font-size:13px;color:#475569;">Time: ${escapeHtml(punchTime)}</p>
      `,
    }),
    hi: ({ employeeName, eventType, verifyMode, deviceName, punchTime, companyName }) => ({
      subject: `बायोमेट्रिक ${eventType}: ${employeeName} — ${companyName || 'GridNest HRMS'}`,
      text: `${employeeName} ने ${deviceName} पर ${verifyMode} द्वारा ${punchTime} को ${eventType} दर्ज किया।`,
      title: `बायोमेट्रिक ${eventType} दर्ज`,
      bodyHtml: `
        <p><strong>${escapeHtml(employeeName)}</strong> ने <strong>${escapeHtml(deviceName)}</strong> पर <strong>${escapeHtml(verifyMode)}</strong> द्वारा <strong>${escapeHtml(eventType)}</strong> दर्ज किया।</p>
        <p style="font-size:13px;color:#475569;">समय: ${escapeHtml(punchTime)}</p>
      `,
    }),
  },

  PAYSLIP_EMAIL: {
    en: ({ employeeName, employeeId, monthLabel, payableDays, grossPay, totalDeductions, netPay, companyName }) => ({
      subject: `Payslip for ${monthLabel} — ${companyName || 'GridNest HRMS'}`,
      text: `Hello ${employeeName} (${employeeId}),\n\nYour payslip for ${monthLabel} is ready.\nPayable Days: ${payableDays}\nGross Pay: INR ${grossPay}\nDeductions: INR ${totalDeductions}\nNet Pay: INR ${netPay}\n\nYou can also view and print it from the Employee Portal.`,
      title: `Payslip — ${monthLabel}`,
      bodyHtml: `
        <p>Hello <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}),</p>
        <p>Your salary payslip for <strong>${escapeHtml(monthLabel)}</strong> has been approved and is summarized below:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin:14px 0;border:1px solid #e2e8f0;">
          <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Payable Days</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;text-align:right;">${escapeHtml(payableDays)}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Gross Earnings</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;text-align:right;">&#8377;${escapeHtml(grossPay)}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">Total Deductions</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;text-align:right;color:#dc2626;">-&#8377;${escapeHtml(totalDeductions)}</td></tr>
          <tr style="background:#f8fafc;"><td style="padding:10px 12px;font-weight:700;">Net Payable</td><td style="padding:10px 12px;font-weight:700;text-align:right;color:#059669;font-size:15px;">&#8377;${escapeHtml(netPay)}</td></tr>
        </table>
      `,
    }),
    hi: ({ employeeName, employeeId, monthLabel, payableDays, grossPay, totalDeductions, netPay, companyName }) => ({
      subject: `वेतन पर्ची (${monthLabel}) — ${companyName || 'GridNest HRMS'}`,
      text: `नमस्ते ${employeeName} (${employeeId}),\n\n${monthLabel} के लिए आपकी वेतन पर्ची तैयार है।\nदेय दिन: ${payableDays}\nकुल आय: ₹${grossPay}\nकटौती: ₹${totalDeductions}\nशुद्ध वेतन: ₹${netPay}`,
      title: `वेतन पर्ची — ${monthLabel}`,
      bodyHtml: `
        <p>नमस्ते <strong>${escapeHtml(employeeName)}</strong> (${escapeHtml(employeeId)}),</p>
        <p><strong>${escapeHtml(monthLabel)}</strong> के लिए आपकी वेतन पर्ची स्वीकृत हो गई है:</p>
        <table style="width:100%;border-collapse:collapse;font-size:13px;margin:14px 0;border:1px solid #e2e8f0;">
          <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">देय दिन</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;text-align:right;">${escapeHtml(payableDays)}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">कुल आय</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;text-align:right;">&#8377;${escapeHtml(grossPay)}</td></tr>
          <tr><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;color:#64748b;">कुल कटौती</td><td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-weight:600;text-align:right;color:#dc2626;">-&#8377;${escapeHtml(totalDeductions)}</td></tr>
          <tr style="background:#f8fafc;"><td style="padding:10px 12px;font-weight:700;">शुद्ध देय वेतन</td><td style="padding:10px 12px;font-weight:700;text-align:right;color:#059669;font-size:15px;">&#8377;${escapeHtml(netPay)}</td></tr>
        </table>
      `,
    }),
  },

  SUBSCRIPTION_EXPIRING: {
    en: ({ ownerName, companyName, companyCode, daysRemaining, endDateFormatted }) => ({
      subject: `Action Required: ${companyName} Subscription Expires in ${daysRemaining} Day(s)`,
      text: `Hello ${ownerName || 'Owner'},\n\nYour GridNest HRMS subscription for ${companyName} (${companyCode}) will expire in ${daysRemaining} day(s) on ${endDateFormatted}.\nPlease renew your plan before the expiry date to avoid automatic account hold.`,
      title: 'Subscription Renewal Reminder',
      bodyHtml: `
        <p>Hello <strong>${escapeHtml(ownerName || 'Company Owner')}</strong>,</p>
        <p>Your subscription for <strong>${escapeHtml(companyName)}</strong> (${escapeHtml(companyCode)}) is expiring in <strong>${escapeHtml(daysRemaining)} day(s)</strong> on <strong>${escapeHtml(endDateFormatted)}</strong>.</p>
        <div style="padding:12px 14px;margin:14px 0;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;color:#92400e;font-size:13px;">
          Please contact your GridNest administrator to renew before <strong>${escapeHtml(endDateFormatted)}</strong> so your team does not lose access.
        </div>
      `,
    }),
    hi: ({ ownerName, companyName, companyCode, daysRemaining, endDateFormatted }) => ({
      subject: `सूचना: ${companyName} की सदस्यता ${daysRemaining} दिन में समाप्त हो रही है`,
      text: `नमस्ते ${ownerName || 'प्रबंधक'},\n\n${companyName} (${companyCode}) की GridNest HRMS सदस्यता ${daysRemaining} दिन में (${endDateFormatted}) समाप्त हो रही है। कृपया समय पर नवीनीकरण कराएं।`,
      title: 'सदस्यता नवीनीकरण अनुस्मारक',
      bodyHtml: `
        <p>नमस्ते <strong>${escapeHtml(ownerName || 'कंपनी ओनर')}</strong>,</p>
        <p><strong>${escapeHtml(companyName)}</strong> (${escapeHtml(companyCode)}) की सदस्यता <strong>${escapeHtml(daysRemaining)} दिन</strong> में (<strong>${escapeHtml(endDateFormatted)}</strong>) समाप्त हो रही है।</p>
        <div style="padding:12px 14px;margin:14px 0;background:#fffbeb;border:1px solid #fde68a;border-radius:8px;color:#92400e;font-size:13px;">
          सेवा में रुकावट से बचने के लिए कृपया ${escapeHtml(endDateFormatted)} से पहले नवीनीकरण कराएं।
        </div>
      `,
    }),
  },
};

export const renderEmailTemplate = ({
  templateKey,
  language = 'en',
  data = {},
  branding = null,
  companyName = 'GridNest HRMS',
}) => {
  const group = TEMPLATES[templateKey];
  if (!group) {
    throw new Error(`Unknown email template key: ${templateKey}`);
  }
  const lang = language === 'hi' ? 'hi' : 'en';
  const renderer = group[lang] || group.en;
  const rendered = renderer({ ...data, companyName });

  const html = buildEmailLayout({
    brandName: branding?.appName || companyName || 'GridNest HRMS',
    headerText: branding?.emailHeaderText || branding?.appName || companyName,
    primaryColor: branding?.primaryColor || '#4F46E5',
    showPoweredByGridNest: branding?.showPoweredByGridNest !== false,
    title: rendered.title,
    bodyHtml: rendered.bodyHtml,
  });

  return {
    language: lang,
    subject: rendered.subject,
    text: rendered.text,
    html,
  };
};
