import SalaryProfile from '../models/SalaryProfile.js';
import AdvanceLedger from '../models/AdvanceLedger.js';
import PayrollRun from '../models/PayrollRun.js';
import Payslip from '../models/Payslip.js';
import PayslipRequest from '../models/PayslipRequest.js';
import Employee from '../models/Employee.js';
import Tenant from '../models/Tenant.js';
import TenantBranding from '../models/TenantBranding.js';
import User from '../models/User.js';
import { generateTenantPayrollRun, finalizePayrollRun } from '../services/payrollEngine.js';
import {
  createInAppNotifications,
  resolveLeaveApproverUsers,
} from '../services/notificationService.js';
import { sendTemplatedEmail } from '../services/emailService.js';
import { cleanupExpiredSelfies } from '../services/r2StorageService.js';

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const formatMonthLabel = (year, month) =>
  `${MONTH_NAMES[(Number(month) || 1) - 1] || 'Month'} ${year}`;

export const getSalaryProfiles = async (req, res) => {
  try {
    const profiles = await SalaryProfile.find({ tenantId: req.tenantId })
      .populate('employee', 'fullName employeeId department designation staffType employmentStatus')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: profiles });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const upsertSalaryProfile = async (req, res) => {
  try {
    const emp = await Employee.findOne({ _id: req.params.employeeId, tenantId: req.tenantId });
    if (!emp) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    const {
      payType = emp.staffType || 'MONTHLY',
      basePay,
      hra = 0,
      specialAllowance = 0,
      overtimeHourlyRate = 0,
      pfEnabled = false,
      pfEmployeePercent = 12,
      esiEnabled = false,
      esiEmployeePercent = 0.75,
      ptEnabled = false,
      ptAmount = 200,
      bankAccountNumber = '',
      ifscCode = '',
      upiId = '',
    } = req.body;

    if (basePay === undefined || Number(basePay) < 0) {
      return res.status(400).json({ success: false, message: 'Valid basePay is required.' });
    }

    const profile = await SalaryProfile.findOneAndUpdate(
      { tenantId: req.tenantId, employee: emp._id },
      {
        $set: {
          payType,
          basePay: Number(basePay),
          hra: Number(hra) || 0,
          specialAllowance: Number(specialAllowance) || 0,
          overtimeHourlyRate: Number(overtimeHourlyRate) || 0,
          pfEnabled: Boolean(pfEnabled),
          pfEmployeePercent: Number(pfEmployeePercent) || 12,
          esiEnabled: Boolean(esiEnabled),
          esiEmployeePercent: Number(esiEmployeePercent) || 0.75,
          ptEnabled: Boolean(ptEnabled),
          ptAmount: Number(ptAmount) || 200,
          bankAccountNumber: String(bankAccountNumber || '').trim(),
          ifscCode: String(ifscCode || '').trim().toUpperCase(),
          upiId: String(upiId || '').trim(),
          isActive: true,
        },
      },
      { new: true, upsert: true }
    ).populate('employee', 'fullName employeeId department designation');

    res.json({ success: true, data: profile });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getAdvances = async (req, res) => {
  try {
    const advances = await AdvanceLedger.find({ tenantId: req.tenantId })
      .populate('employee', 'fullName employeeId department')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: advances });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const createAdvance = async (req, res) => {
  try {
    const { employeeId, totalAmount, monthlyDeduction, reason = 'Salary Advance / Udhaar' } = req.body;
    const emp = await Employee.findOne({ _id: employeeId, tenantId: req.tenantId });
    if (!emp) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    const total = Number(totalAmount);
    const emi = Number(monthlyDeduction);
    if (!total || total <= 0 || !emi || emi <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Total amount and monthly EMI deduction must be greater than 0.',
      });
    }

    const advance = await AdvanceLedger.create({
      tenantId: req.tenantId,
      employee: emp._id,
      totalAmount: total,
      monthlyDeduction: emi,
      remainingBalance: total,
      reason,
      createdBy: req.user._id,
    });

    const populated = await AdvanceLedger.findById(advance._id).populate(
      'employee',
      'fullName employeeId department'
    );
    res.status(201).json({ success: true, data: populated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const updateAdvanceStatus = async (req, res) => {
  try {
    const { status } = req.body;
    if (!['ACTIVE', 'PAUSED', 'SETTLED'].includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid advance status.' });
    }
    const adv = await AdvanceLedger.findOneAndUpdate(
      { _id: req.params.id, tenantId: req.tenantId },
      { $set: { status, ...(status === 'SETTLED' ? { remainingBalance: 0 } : {}) } },
      { new: true }
    );
    if (!adv) {
      return res.status(404).json({ success: false, message: 'Advance record not found.' });
    }
    res.json({ success: true, data: adv });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPayrollRuns = async (req, res) => {
  try {
    const runs = await PayrollRun.find({ tenantId: req.tenantId }).sort({ year: -1, month: -1 });
    res.json({ success: true, data: runs });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const generatePayroll = async (req, res) => {
  try {
    const now = new Date();
    const year = Number(req.body.year) || now.getFullYear();
    const month = Number(req.body.month) || now.getMonth() + 1;

    const result = await generateTenantPayrollRun({
      tenantId: req.tenantId,
      year,
      month,
      generatedBy: req.user._id,
    });

    res.json({
      success: true,
      message: `Payroll generated for ${formatMonthLabel(year, month)} (${result.payslips.length} employees).`,
      data: result,
    });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

export const finalizeRun = async (req, res) => {
  try {
    const run = await finalizePayrollRun({ tenantId: req.tenantId, runId: req.params.id });
    res.json({ success: true, message: 'Payroll run finalized.', data: run });
  } catch (error) {
    res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

export const markRunPaid = async (req, res) => {
  try {
    const run = await PayrollRun.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!run) {
      return res.status(404).json({ success: false, message: 'Payroll run not found.' });
    }
    if (run.status === 'DRAFT') {
      await finalizePayrollRun({ tenantId: req.tenantId, runId: run._id });
    }
    await Payslip.updateMany(
      { tenantId: req.tenantId, payrollRun: run._id },
      { $set: { paymentStatus: 'PAID' } }
    );
    const updated = await PayrollRun.findByIdAndUpdate(
      run._id,
      { $set: { status: 'PAID' } },
      { new: true }
    );
    res.json({ success: true, message: 'Payroll run marked as PAID.', data: updated });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getRunPayslips = async (req, res) => {
  try {
    const payslips = await Payslip.find({
      tenantId: req.tenantId,
      payrollRun: req.params.id,
    }).sort({ employeeName: 1 });
    res.json({ success: true, data: payslips });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const sendPayslipEmailInternal = async ({ tenantId, payslip }) => {
  const [emp, tenant, branding] = await Promise.all([
    Employee.findById(payslip.employee).populate('user', 'preferredLanguage email').lean(),
    Tenant.findById(tenantId).lean(),
    TenantBranding.findOne({ tenantId }).lean(),
  ]);
  const toEmail = emp?.user?.email || emp?.email;
  if (!toEmail) return { sent: false, reason: 'NO_EMAIL' };

  const lang = emp?.user?.preferredLanguage || tenant?.defaultLanguage || 'en';
  const monthLabel = formatMonthLabel(payslip.year, payslip.month);
  const res = await sendTemplatedEmail({
    tenantId,
    to: toEmail,
    templateKey: 'PAYSLIP_EMAIL',
    language: lang,
    data: {
      employeeName: payslip.employeeName,
      employeeId: payslip.employeeId,
      monthLabel,
      payableDays: payslip.payableDays,
      grossPay: payslip.earnings?.grossPay || 0,
      totalDeductions: payslip.deductions?.totalDeductions || 0,
      netPay: payslip.netPay || 0,
    },
    branding,
    companyName: branding?.appName || tenant?.companyName || 'GridNest HRMS',
    metadata: { payslipId: String(payslip._id) },
  });

  if (res.sent) {
    await Payslip.updateOne({ _id: payslip._id }, { $set: { emailedAt: new Date() } });
  }
  return res;
};

export const emailPayslip = async (req, res) => {
  try {
    const payslip = await Payslip.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!payslip) {
      return res.status(404).json({ success: false, message: 'Payslip not found.' });
    }
    const emailRes = await sendPayslipEmailInternal({ tenantId: req.tenantId, payslip });
    if (!emailRes.sent) {
      return res.status(400).json({
        success: false,
        message: `Could not send payslip email (${emailRes.reason || 'FAILED'}).`,
      });
    }
    res.json({
      success: true,
      message: `Payslip emailed to ${payslip.employeeName}.`,
      data: emailRes,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

// --- Employee Payslip Request & Approval Flow ---

export const requestMyPayslip = async (req, res) => {
  try {
    const emp = await Employee.findOne({ tenantId: req.tenantId, user: req.user._id });
    if (!emp) {
      return res.status(404).json({ success: false, message: 'Employee profile not found.' });
    }
    const year = Number(req.body.year);
    const month = Number(req.body.month);
    if (!year || !month) {
      return res.status(400).json({ success: false, message: 'Year and month are required.' });
    }

    const payslip = await Payslip.findOne({
      tenantId: req.tenantId,
      employee: emp._id,
      year,
      month,
    });
    if (!payslip) {
      return res.status(404).json({
        success: false,
        message: `No generated payslip found for ${formatMonthLabel(year, month)}.`,
      });
    }

    const request = await PayslipRequest.findOneAndUpdate(
      { tenantId: req.tenantId, employee: emp._id, year, month },
      {
        $set: {
          payslip: payslip._id,
          status: 'PENDING',
          requestNote: String(req.body.requestNote || '').trim(),
          reviewRemarks: '',
          reviewedBy: null,
          reviewedAt: null,
        },
      },
      { new: true, upsert: true }
    );

    const approvers = await resolveLeaveApproverUsers(req.tenantId, emp);
    if (approvers.length > 0) {
      await createInAppNotifications({
        tenantId: req.tenantId,
        recipientUserIds: approvers.map((u) => u._id),
        type: 'PAYSLIP_REQUESTED',
        title: 'Payslip Request Pending',
        message: `${emp.fullName} (${emp.employeeId}) requested payslip for ${formatMonthLabel(year, month)}.`,
        link: '/admin/payroll',
        metadata: { requestId: String(request._id), year, month },
      });
    }

    res.status(201).json({
      success: true,
      message: `Payslip request submitted for ${formatMonthLabel(year, month)}.`,
      data: request,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMyPayslipRequests = async (req, res) => {
  try {
    const emp = await Employee.findOne({ tenantId: req.tenantId, user: req.user._id });
    if (!emp) return res.json({ success: true, data: [] });

    const requests = await PayslipRequest.find({
      tenantId: req.tenantId,
      employee: emp._id,
    }).sort({ year: -1, month: -1 });
    res.json({ success: true, data: requests });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getMyUnlockedPayslips = async (req, res) => {
  try {
    const emp = await Employee.findOne({ tenantId: req.tenantId, user: req.user._id });
    if (!emp) return res.json({ success: true, data: [] });

    const payslips = await Payslip.find({
      tenantId: req.tenantId,
      employee: emp._id,
      unlockedForEmployee: true,
    }).sort({ year: -1, month: -1 });

    res.json({ success: true, data: payslips });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPayslipRequestsAdmin = async (req, res) => {
  try {
    const requests = await PayslipRequest.find({ tenantId: req.tenantId })
      .populate('employee', 'fullName employeeId department designation')
      .populate('payslip', 'netPay payableDays year month unlockedForEmployee emailedAt')
      .sort({ createdAt: -1 });
    res.json({ success: true, data: requests });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const reviewPayslipRequest = async (req, res) => {
  try {
    const { action, reviewRemarks = '', sendEmail = false } = req.body;
    if (!['APPROVED', 'REJECTED'].includes(action)) {
      return res.status(400).json({ success: false, message: 'Action must be APPROVED or REJECTED.' });
    }

    const request = await PayslipRequest.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!request) {
      return res.status(404).json({ success: false, message: 'Payslip request not found.' });
    }

    request.status = action;
    request.reviewRemarks = String(reviewRemarks || '').trim();
    request.reviewedBy = req.user._id;
    request.reviewedAt = new Date();
    await request.save();

    const payslip = await Payslip.findOne({ _id: request.payslip, tenantId: req.tenantId });
    if (action === 'APPROVED' && payslip) {
      payslip.unlockedForEmployee = true;
      await payslip.save();

      if (sendEmail) {
        await sendPayslipEmailInternal({ tenantId: req.tenantId, payslip });
      }
    }

    const emp = await Employee.findById(request.employee).select('user fullName').lean();
    if (emp?.user) {
      await createInAppNotifications({
        tenantId: req.tenantId,
        recipientUserIds: [emp.user],
        type: action === 'APPROVED' ? 'PAYSLIP_APPROVED' : 'PAYSLIP_REJECTED',
        title: action === 'APPROVED' ? 'Payslip Approved' : 'Payslip Request Rejected',
        message:
          action === 'APPROVED'
            ? `Your payslip for ${formatMonthLabel(request.year, request.month)} is now unlocked.`
            : `Your payslip request for ${formatMonthLabel(request.year, request.month)} was rejected.`,
        link: '/employee/payslips',
        metadata: { requestId: String(request._id) },
      });
    }

    res.json({
      success: true,
      message: `Payslip request ${action.toLowerCase()}.`,
      data: request,
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const getPrintablePayslip = async (req, res) => {
  try {
    const payslip = await Payslip.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!payslip) {
      return res.status(404).send('Payslip not found.');
    }

    const isAdmin = ['OWNER', 'HR_ADMIN', 'AREA_MANAGER'].includes(req.user.accessRole);
    if (!isAdmin) {
      const emp = await Employee.findOne({ tenantId: req.tenantId, user: req.user._id }).lean();
      if (!emp || String(emp._id) !== String(payslip.employee) || !payslip.unlockedForEmployee) {
        return res.status(403).send('Payslip is not unlocked for download.');
      }
    }

    const [tenant, branding] = await Promise.all([
      Tenant.findById(req.tenantId).lean(),
      TenantBranding.findOne({ tenantId: req.tenantId }).lean(),
    ]);

    const company = branding?.appName || tenant?.companyName || 'GridNest HRMS';
    const monthLabel = formatMonthLabel(payslip.year, payslip.month);

    const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Payslip - ${payslip.employeeName} (${monthLabel})</title>
  <style>
    body { font-family: Arial, sans-serif; color: #0f172a; margin: 24px; }
    .card { max-width: 720px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 10px; padding: 24px; }
    .hdr { display: flex; justify-content: space-between; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 13px; }
    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
    th { background: #f8fafc; }
    .num { text-align: right; }
    .net { font-size: 18px; font-weight: 700; color: #059669; margin-top: 16px; text-align: right; }
  </style>
</head>
<body>
  <div class="card">
    <div class="hdr">
      <div><h2 style="margin:0">${company}</h2><div style="font-size:12px;color:#475569">Salary Payslip — ${monthLabel}</div></div>
      <div style="text-align:right;font-size:12px;">Status: <strong>${payslip.paymentStatus}</strong></div>
    </div>
    <table>
      <tr><th>Employee</th><td>${payslip.employeeName} (${payslip.employeeId})</td><th>Department</th><td>${payslip.department || '—'}</td></tr>
      <tr><th>Designation</th><td>${payslip.designation || '—'}</td><th>Payable Days</th><td>${payslip.payableDays} / ${payslip.calendarDays}</td></tr>
    </table>
    <table>
      <thead><tr><th>Earnings</th><th class="num">Amount (INR)</th><th>Deductions</th><th class="num">Amount (INR)</th></tr></thead>
      <tbody>
        <tr><td>Basic</td><td class="num">${payslip.earnings.basicEarned}</td><td>PF</td><td class="num">${payslip.deductions.pf}</td></tr>
        <tr><td>HRA</td><td class="num">${payslip.earnings.hraEarned}</td><td>ESI</td><td class="num">${payslip.deductions.esi}</td></tr>
        <tr><td>Allowances</td><td class="num">${payslip.earnings.allowanceEarned}</td><td>Prof. Tax</td><td class="num">${payslip.deductions.pt}</td></tr>
        <tr><td>Overtime</td><td class="num">${payslip.earnings.overtimePay}</td><td>Advance / EMI</td><td class="num">${payslip.deductions.advanceEmi}</td></tr>
        <tr><th>Gross Pay</th><th class="num">${payslip.earnings.grossPay}</th><th>Total Deductions</th><th class="num">${payslip.deductions.totalDeductions}</th></tr>
      </tbody>
    </table>
    <div class="net">Net Payable: INR ${payslip.netPay}</div>
  </div>
</body>
</html>`;

    res.type('text/html').send(html);
  } catch (error) {
    res.status(500).send(error.message);
  }
};

export const runSelfieCleanup = async (req, res) => {
  try {
    const asOf = req.body.asOfDate ? new Date(req.body.asOfDate) : new Date();
    const result = await cleanupExpiredSelfies({
      tenantId: req.tenantId,
      nowDate: asOf,
    });
    res.json({ success: true, data: result });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;

export const bulkImportSalaryProfiles = async (req, res) => {
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    if (rows.length === 0) {
      return res.status(400).json({ success: false, message: 'No salary profile rows provided.' });
    }

    const employees = await Employee.find({ tenantId: req.tenantId }).lean();
    const empByCode = new Map(employees.map((e) => [String(e.employeeId).toUpperCase(), e]));

    let importedCount = 0;
    let skippedCount = 0;
    const errors = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const code = String(r.employeeId || '').trim().toUpperCase();
      const emp = empByCode.get(code);
      if (!emp) {
        skippedCount += 1;
        errors.push(`Row ${i + 1}: employeeId '${code}' not found.`);
        continue;
      }

      const basePay = Number(r.basePay);
      if (Number.isNaN(basePay) || basePay < 0) {
        skippedCount += 1;
        errors.push(`Row ${i + 1}: invalid basePay for ${code}.`);
        continue;
      }

      const payType = ['MONTHLY', 'DAILY', 'HOURLY'].includes(String(r.payType || '').toUpperCase())
        ? String(r.payType).toUpperCase()
        : emp.staffType || 'MONTHLY';

      await SalaryProfile.findOneAndUpdate(
        { tenantId: req.tenantId, employee: emp._id },
        {
          $set: {
            payType,
            basePay,
            hra: Number(r.hra) || 0,
            specialAllowance: Number(r.specialAllowance) || 0,
            overtimeHourlyRate: Number(r.overtimeHourlyRate) || 0,
            pfEnabled: String(r.pfEnabled).toLowerCase() === 'true' || r.pfEnabled === true,
            esiEnabled: String(r.esiEnabled).toLowerCase() === 'true' || r.esiEnabled === true,
            ptEnabled: String(r.ptEnabled).toLowerCase() === 'true' || r.ptEnabled === true,
            bankAccountNumber: String(r.bankAccountNumber || '').trim(),
            ifscCode: String(r.ifscCode || '').trim().toUpperCase(),
            upiId: String(r.upiId || '').trim(),
            isActive: true,
          },
        },
        { new: true, upsert: true }
      );
      importedCount += 1;
    }

    res.json({
      success: true,
      message: `Imported ${importedCount} salary profile(s), skipped ${skippedCount}.`,
      data: { importedCount, skippedCount, errors },
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const exportSalaryProfilesCsv = async (req, res) => {
  try {
    const profiles = await SalaryProfile.find({ tenantId: req.tenantId })
      .populate('employee', 'employeeId fullName department designation')
      .sort({ createdAt: -1 })
      .lean();

    const headers = [
      'employeeId',
      'fullName',
      'department',
      'payType',
      'basePay',
      'hra',
      'specialAllowance',
      'overtimeHourlyRate',
      'pfEnabled',
      'esiEnabled',
      'ptEnabled',
      'bankAccountNumber',
      'ifscCode',
      'upiId',
    ];

    const lines = [
      headers.join(','),
      ...profiles.map((p) =>
        [
          p.employee?.employeeId || '',
          p.employee?.fullName || '',
          p.employee?.department || '',
          p.payType,
          p.basePay,
          p.hra,
          p.specialAllowance,
          p.overtimeHourlyRate,
          Boolean(p.pfEnabled),
          Boolean(p.esiEnabled),
          Boolean(p.ptEnabled),
          p.bankAccountNumber || '',
          p.ifscCode || '',
          p.upiId || '',
        ]
          .map(csvCell)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="salary-profiles-export.csv"');
    res.send(lines.join('\n'));
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};

export const exportRunPayoutCsv = async (req, res) => {
  try {
    const run = await PayrollRun.findOne({ _id: req.params.id, tenantId: req.tenantId }).lean();
    if (!run) {
      return res.status(404).json({ success: false, message: 'Payroll run not found.' });
    }

    const [payslips, profiles] = await Promise.all([
      Payslip.find({ tenantId: req.tenantId, payrollRun: run._id }).sort({ employeeName: 1 }).lean(),
      SalaryProfile.find({ tenantId: req.tenantId }).lean(),
    ]);
    const profileMap = new Map(profiles.map((p) => [String(p.employee), p]));

    const headers = [
      'employeeId',
      'employeeName',
      'department',
      'payableDays',
      'grossPay',
      'totalDeductions',
      'netPay',
      'bankAccountNumber',
      'ifscCode',
      'upiId',
      'paymentStatus',
    ];

    const lines = [
      headers.join(','),
      ...payslips.map((s) => {
        const prof = profileMap.get(String(s.employee)) || {};
        return [
          s.employeeId,
          s.employeeName,
          s.department || '',
          s.payableDays,
          s.earnings?.grossPay || 0,
          s.deductions?.totalDeductions || 0,
          s.netPay || 0,
          prof.bankAccountNumber || '',
          prof.ifscCode || '',
          prof.upiId || '',
          s.paymentStatus,
        ]
          .map(csvCell)
          .join(',');
      }),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="bank-payout-${run.year}-${String(run.month).padStart(2, '0')}.csv"`
    );
    res.send(lines.join('\n'));
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
};
