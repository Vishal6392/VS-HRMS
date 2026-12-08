import Employee from '../models/Employee.js';
import SalaryProfile from '../models/SalaryProfile.js';
import AdvanceLedger from '../models/AdvanceLedger.js';
import PayrollRun from '../models/PayrollRun.js';
import Payslip from '../models/Payslip.js';
import AttendanceSummary from '../models/AttendanceSummary.js';
import SalaryAttendancePolicy from '../models/SalaryAttendancePolicy.js';
import { loadRosterContext, resolveExpectedSchedule } from './rosterEngine.js';

const roundMoney = (val) => Math.round((Number(val) || 0) * 100) / 100;

const getEffectivePolicy = async (tenantId) => {
  const existing = await SalaryAttendancePolicy.findOne({ tenantId }).lean();
  if (existing) return existing;
  return {
    countWeekOffAsPaid: true,
    countHolidayAsPaid: true,
    countPaidLeaveAsPaid: true,
    countCompOffAsPaid: true,
  };
};

export const generateTenantPayrollRun = async ({ tenantId, year, month, generatedBy = null }) => {
  const targetYear = Number(year);
  const targetMonth = Number(month);
  const monthStr = String(targetMonth).padStart(2, '0');
  const daysInMonth = new Date(targetYear, targetMonth, 0).getDate();
  const startDate = `${targetYear}-${monthStr}-01`;
  const endDate = `${targetYear}-${monthStr}-${String(daysInMonth).padStart(2, '0')}`;

  const existingRun = await PayrollRun.findOne({ tenantId, year: targetYear, month: targetMonth });
  if (existingRun && (existingRun.status === 'FINALIZED' || existingRun.status === 'PAID')) {
    const err = new Error(`Payroll for ${targetYear}-${monthStr} is already ${existingRun.status}.`);
    err.statusCode = 409;
    throw err;
  }

  const [policy, employees, profiles, advances] = await Promise.all([
    getEffectivePolicy(tenantId),
    Employee.find({ tenantId, employmentStatus: 'ACTIVE' }).populate('assignedShift').lean(),
    SalaryProfile.find({ tenantId, isActive: true }).lean(),
    AdvanceLedger.find({ tenantId, status: 'ACTIVE', remainingBalance: { $gt: 0 } }).lean(),
  ]);

  const profileMap = new Map(profiles.map((p) => [String(p.employee), p]));
  const advanceMap = new Map();
  for (const adv of advances) {
    const key = String(adv.employee);
    if (!advanceMap.has(key)) advanceMap.set(key, []);
    advanceMap.get(key).push(adv);
  }

  const empIds = employees.map((e) => e._id);
  const [rosterCtx, summaries] = await Promise.all([
    loadRosterContext({ startDate, endDate, employeeIds: empIds, tenantId }),
    AttendanceSummary.find({
      tenantId,
      attendanceDate: { $gte: startDate, $lte: endDate },
      employee: { $in: empIds },
    }).lean(),
  ]);

  const summaryMap = new Map();
  for (const s of summaries) {
    summaryMap.set(`${String(s.employee)}_${s.attendanceDate}`, s);
  }

  const run =
    existingRun ||
    (await PayrollRun.create({
      tenantId,
      year: targetYear,
      month: targetMonth,
      status: 'DRAFT',
      generatedBy,
    }));

  let totalGross = 0;
  let totalDeductions = 0;
  let totalNetPay = 0;
  const generatedPayslips = [];

  for (const emp of employees) {
    const profile = profileMap.get(String(emp._id));
    if (!profile) continue;

    let presentDays = 0;
    let absentDays = 0;
    let weekOffDays = 0;
    let compOffDays = 0;
    let holidayDays = 0;
    let paidLeaveDays = 0;
    let weekOffWorkedDays = 0;
    let holidayWorkedDays = 0;
    let totalWorkMinutes = 0;
    let totalOvertimeMinutes = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const dStr = `${targetYear}-${monthStr}-${String(d).padStart(2, '0')}`;
      const expected = resolveExpectedSchedule({
        employee: emp,
        dateStr: dStr,
        rostersMap: rosterCtx.rostersMap,
        holidaysMap: rosterCtx.holidaysMap,
        departmentRuleMap: rosterCtx.departmentRuleMap,
      });

      const sum = summaryMap.get(`${String(emp._id)}_${dStr}`);
      const hasPunches = Boolean(sum && sum.firstCheckIn);
      const isWeekOffWorked =
        expected.isWeekOffOverride || (expected.expectedStatus === 'WEEK_OFF' && hasPunches);
      const isHolidayWorked =
        expected.isHolidayOverride || (expected.expectedStatus === 'HOLIDAY' && hasPunches);

      if (hasPunches) {
        presentDays += 1;
        if (isWeekOffWorked) weekOffWorkedDays += 1;
        else if (isHolidayWorked) holidayWorkedDays += 1;
        totalWorkMinutes += (sum.workingHours || 0) * 60;
        totalOvertimeMinutes += sum.overtimeMinutes || 0;
      } else if (expected.expectedStatus === 'WEEK_OFF') {
        weekOffDays += 1;
      } else if (expected.expectedStatus === 'COMP_OFF') {
        compOffDays += 1;
      } else if (expected.expectedStatus === 'HOLIDAY') {
        holidayDays += 1;
      } else if (expected.expectedStatus === 'LEAVE') {
        paidLeaveDays += 1;
      } else {
        absentDays += 1;
      }
    }

    const payableDays =
      presentDays +
      (policy.countWeekOffAsPaid ? weekOffDays : 0) +
      (policy.countCompOffAsPaid ? compOffDays : 0) +
      (policy.countHolidayAsPaid ? holidayDays : 0) +
      (policy.countPaidLeaveAsPaid ? paidLeaveDays : 0);

    const totalWorkingHours = roundMoney(totalWorkMinutes / 60);
    const overtimeHours = roundMoney(totalOvertimeMinutes / 60);

    let basicEarned = 0;
    let hraEarned = 0;
    let allowanceEarned = 0;

    if (profile.payType === 'MONTHLY') {
      const ratio = daysInMonth > 0 ? payableDays / daysInMonth : 0;
      basicEarned = roundMoney(profile.basePay * ratio);
      hraEarned = roundMoney(profile.hra * ratio);
      allowanceEarned = roundMoney(profile.specialAllowance * ratio);
    } else if (profile.payType === 'DAILY') {
      basicEarned = roundMoney(profile.basePay * payableDays);
      hraEarned = roundMoney(profile.hra * payableDays);
      allowanceEarned = roundMoney(profile.specialAllowance * payableDays);
    } else {
      basicEarned = roundMoney(profile.basePay * totalWorkingHours);
      hraEarned = roundMoney(profile.hra);
      allowanceEarned = roundMoney(profile.specialAllowance);
    }

    const overtimePay = roundMoney(overtimeHours * (profile.overtimeHourlyRate || 0));
    const grossPay = roundMoney(basicEarned + hraEarned + allowanceEarned + overtimePay);

    const pf = profile.pfEnabled
      ? roundMoney(basicEarned * ((profile.pfEmployeePercent || 12) / 100))
      : 0;
    const esi = profile.esiEnabled
      ? roundMoney(grossPay * ((profile.esiEmployeePercent || 0.75) / 100))
      : 0;
    const pt = profile.ptEnabled && grossPay > 0 ? roundMoney(profile.ptAmount || 200) : 0;

    const empAdvances = advanceMap.get(String(emp._id)) || [];
    const plannedEmi = empAdvances.reduce(
      (sum, a) => sum + Math.min(a.monthlyDeduction, a.remainingBalance),
      0
    );
    const maxDeductible = Math.max(0, grossPay - pf - esi - pt);
    const advanceEmi = roundMoney(Math.min(plannedEmi, maxDeductible));
    const empTotalDeductions = roundMoney(pf + esi + pt + advanceEmi);
    const netPay = roundMoney(Math.max(0, grossPay - empTotalDeductions));

    const slip = await Payslip.findOneAndUpdate(
      { tenantId, employee: emp._id, year: targetYear, month: targetMonth },
      {
        $set: {
          payrollRun: run._id,
          employeeId: emp.employeeId,
          employeeName: emp.fullName,
          department: emp.department || '',
          designation: emp.designation || '',
          payType: profile.payType,
          calendarDays: daysInMonth,
          payableDays,
          presentDays,
          absentDays,
          weekOffWorkedDays,
          holidayWorkedDays,
          totalWorkingHours,
          overtimeHours,
          earnings: {
            basicEarned,
            hraEarned,
            allowanceEarned,
            overtimePay,
            grossPay,
          },
          deductions: {
            pf,
            esi,
            pt,
            advanceEmi,
            totalDeductions: empTotalDeductions,
          },
          netPay,
        },
      },
      { new: true, upsert: true }
    );

    totalGross = roundMoney(totalGross + grossPay);
    totalDeductions = roundMoney(totalDeductions + empTotalDeductions);
    totalNetPay = roundMoney(totalNetPay + netPay);
    generatedPayslips.push(slip);
  }

  run.employeeCount = generatedPayslips.length;
  run.totalGross = totalGross;
  run.totalDeductions = totalDeductions;
  run.totalNetPay = totalNetPay;
  run.generatedBy = generatedBy;
  await run.save();

  return { run, payslips: generatedPayslips };
};

export const finalizePayrollRun = async ({ tenantId, runId }) => {
  const run = await PayrollRun.findOne({ _id: runId, tenantId });
  if (!run) {
    const err = new Error('Payroll run not found.');
    err.statusCode = 404;
    throw err;
  }
  if (run.status !== 'DRAFT') {
    return run;
  }

  // Apply AdvanceLedger EMI deductions once upon finalization
  const payslips = await Payslip.find({ tenantId, payrollRun: run._id });
  for (const slip of payslips) {
    let remainingToDeduct = slip.deductions?.advanceEmi || 0;
    if (remainingToDeduct <= 0) continue;

    const advances = await AdvanceLedger.find({
      tenantId,
      employee: slip.employee,
      status: 'ACTIVE',
      remainingBalance: { $gt: 0 },
    }).sort({ issuedDate: 1 });

    for (const adv of advances) {
      if (remainingToDeduct <= 0) break;
      const cut = Math.min(adv.remainingBalance, remainingToDeduct);
      adv.remainingBalance = roundMoney(adv.remainingBalance - cut);
      if (adv.remainingBalance <= 0) {
        adv.remainingBalance = 0;
        adv.status = 'SETTLED';
      }
      await adv.save();
      remainingToDeduct = roundMoney(remainingToDeduct - cut);
    }
  }

  run.status = 'FINALIZED';
  run.finalizedAt = new Date();
  await run.save();
  return run;
};
