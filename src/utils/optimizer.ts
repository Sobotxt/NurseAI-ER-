import type {
  BennerLevel,
  MonthRecord,
  MonthSchedule,
  OAIssue,
  OAReport,
  PatientLoadState,
  Profession,
  SecondaryDuty,
  ShiftCell,
  ShiftCode,
  ShiftCriteria,
  ShiftRequest,
  ShiftRequestType,
  StaffMember,
  StaffShiftSummary,
  TenureTierTargets,
} from '../types/staffing';

export const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export const THAI_WEEKDAYS_SHORT = ['อา', 'จ', 'อ', 'พ', 'พฤ', 'ศ', 'ส'];

export const SHIFT_TIME_DEFINITIONS: Record<
  'ด' | 'ช' | 'บ',
  { name: string; shortName: string; timeRange: string; label: string }
> = {
  ด: {
    name: 'เวรดึก',
    shortName: 'ดึก',
    timeRange: '00:00-08:00 น.',
    label: 'เวรดึก 00:00-08:00 น.',
  },
  ช: {
    name: 'เวรเช้า',
    shortName: 'เช้า',
    timeRange: '08:00-16:00 น.',
    label: 'เวรเช้า 08:00-16:00 น.',
  },
  บ: {
    name: 'เวรบ่าย',
    shortName: 'บ่าย',
    timeRange: '16:00-24:00 น.',
    label: 'เวรบ่าย 16:00-24:00 น.',
  },
};

export function formatShiftDescription(code?: ShiftCode): string {
  switch (code) {
    case 'ด':
      return 'เวรดึก (00:00-08:00 น.)';
    case 'ช':
      return 'เวรเช้า (08:00-16:00 น.)';
    case 'บ':
      return 'เวรบ่าย (16:00-24:00 น.)';
    case 'ชบ':
      return 'เวรควบเช้า-บ่าย (08:00-24:00 น.)';
    case 'ดบ':
      return 'เวรควบดึก-บ่าย (00:00-08:00, 16:00-24:00 น.)';
    case 'ดช':
      return 'เวรควบดึก-เช้า (00:00-16:00 น.)';
    case 'ล':
      return 'ลาพักผ่อน';
    case 'ป':
      return 'ลาป่วย';
    case 'ก':
      return 'ลากิจ';
    case 'ว':
      return 'วิทยากร';
    case 'ปฐม':
      return 'ออกหน่วยปฐมพยาบาล';
    case 'ปช':
    case 'อบรม':
      return 'ประชุม / อบรม (ปช)';
    case 'OFF':
      return 'วันหยุด (OFF · ผู้จัดเวรกำหนด)';
    default:
      return 'ว่าง (ยังไม่ได้จัดเวร)';
  }
}

export function getDaysInMonth(yearBE: number, monthIndex: number): number {
  const yearAD = yearBE - 543;
  return new Date(yearAD, monthIndex + 1, 0).getDate();
}

export function getWeekdayIndex(yearBE: number, monthIndex: number, day: number): number {
  const yearAD = yearBE - 543;
  return new Date(yearAD, monthIndex, day).getDay();
}

export function isWeekend(yearBE: number, monthIndex: number, day: number): boolean {
  const dow = getWeekdayIndex(yearBE, monthIndex, day);
  return dow === 0 || dow === 6;
}

export function parseMonthKey(monthKey: string): { yearBE: number; monthIndex: number } {
  const [yStr, mStr] = monthKey.split('-');
  const yearBE = Number.parseInt(yStr, 10) || 2569;
  const monthIndex = Math.max(0, Math.min(11, (Number.parseInt(mStr, 10) || 1) - 1));
  return { yearBE, monthIndex };
}

export function formatMonthKey(yearBE: number, monthIndex: number): string {
  return `${yearBE}-${String(monthIndex + 1).padStart(2, '0')}`;
}

export function addMonthsToKey(monthKey: string, delta: number): string {
  const { yearBE, monthIndex } = parseMonthKey(monthKey);
  const totalMonths = yearBE * 12 + monthIndex + delta;
  const nextYear = Math.floor(totalMonths / 12);
  const nextMonth = ((totalMonths % 12) + 12) % 12;
  return formatMonthKey(nextYear, nextMonth);
}

export function compareMonthDay(
  monthKeyA: string,
  dayA: number,
  monthKeyB: string,
  dayB: number
): number {
  if (monthKeyA !== monthKeyB) return monthKeyA.localeCompare(monthKeyB);
  return dayA - dayB;
}

export function doesRequestCoverMonth(req: ShiftRequest, targetMonthKey: string): boolean {
  const endM = req.endMonthKey || req.monthKey;
  return targetMonthKey >= req.monthKey && targetMonthKey <= endM;
}

export function getRequestDaysInMonth(
  req: ShiftRequest,
  targetMonthKey: string,
  daysInTargetMonth?: number
): number[] {
  const startM = req.monthKey;
  const endM = req.endMonthKey || req.monthKey;
  if (targetMonthKey < startM || targetMonthKey > endM) return [];

  const { yearBE, monthIndex } = parseMonthKey(targetMonthKey);
  const maxDays = daysInTargetMonth ?? getDaysInMonth(yearBE, monthIndex);

  const fromDay = targetMonthKey === startM ? Math.max(1, req.startDay) : 1;
  const toDay = targetMonthKey === endM ? Math.min(maxDays, req.endDay) : maxDays;
  if (fromDay > toDay) return [];

  const days: number[] = [];
  for (let d = fromDay; d <= toDay; d++) {
    days.push(d);
  }
  return days;
}

export function getRequestMonthSegments(
  req: ShiftRequest
): Array<{ monthKey: string; days: number[] }> {
  const startM = req.monthKey;
  const endM = req.endMonthKey || req.monthKey;
  const segments: Array<{ monthKey: string; days: number[] }> = [];
  let cur = startM;
  let guard = 0;
  while (cur <= endM && guard < 24) {
    guard++;
    const days = getRequestDaysInMonth(req, cur);
    if (days.length > 0) {
      segments.push({ monthKey: cur, days });
    }
    if (cur === endM) break;
    cur = addMonthsToKey(cur, 1);
  }
  return segments;
}

export function countRequestTotalDays(req: ShiftRequest): number {
  return getRequestMonthSegments(req).reduce((sum, seg) => sum + seg.days.length, 0);
}

export function formatRequestDateRange(req: ShiftRequest): string {
  const startM = req.monthKey;
  const endM = req.endMonthKey || req.monthKey;
  const sParsed = parseMonthKey(startM);
  const eParsed = parseMonthKey(endM);
  const sShort = THAI_MONTHS_SHORT[sParsed.monthIndex];
  const eShort = THAI_MONTHS_SHORT[eParsed.monthIndex];

  if (startM === endM) {
    return req.startDay === req.endDay
      ? `${req.startDay} ${sShort} ${sParsed.yearBE}`
      : `${req.startDay}–${req.endDay} ${sShort} ${sParsed.yearBE}`;
  }
  if (sParsed.yearBE === eParsed.yearBE) {
    return `${req.startDay} ${sShort} – ${req.endDay} ${eShort} ${eParsed.yearBE}`;
  }
  return `${req.startDay} ${sShort} ${sParsed.yearBE} – ${req.endDay} ${eShort} ${eParsed.yearBE}`;
}

// วันหยุดราชการและวันหยุดนักขัตฤกษ์ไทย (พ.ศ. 2569–2571)
export const THAI_PUBLIC_HOLIDAYS: Record<string, string> = {
  // พ.ศ. 2569 (2026)
  '2569-10-13': 'วันนวมินทรมหาราช',
  '2569-10-23': 'วันปิยมหาราช',
  '2569-12-05': 'วันพ่อแห่งชาติ / วันชาติ',
  '2569-12-07': 'วันชดเชยวันพ่อแห่งชาติ',
  '2569-12-10': 'วันรัฐธรรมนูญ',
  '2569-12-31': 'วันสิ้นปี',
  // พ.ศ. 2570 (2027)
  '2570-01-01': 'วันขึ้นปีใหม่',
  '2570-02-21': 'วันมาฆบูชา',
  '2570-02-22': 'วันชดเชยวันมาฆบูชา',
  '2570-04-06': 'วันพระบาทสมเด็จพระพุทธยอดฟ้าฯ (วันจักรี)',
  '2570-04-13': 'วันสงกรานต์',
  '2570-04-14': 'วันสงกรานต์',
  '2570-04-15': 'วันสงกรานต์',
  '2570-05-04': 'วันฉัตรมงคล',
  '2570-05-20': 'วันวิสาขบูชา',
  '2570-06-03': 'วันเฉลิมพระชนมพรรษาสมเด็จพระนางเจ้าฯ พระบรมราชินี',
  '2570-07-19': 'วันอาสาฬหบูชา',
  '2570-07-20': 'วันเข้าพรรษา',
  '2570-07-28': 'วันเฉลิมพระชนมพรรษาพระบาทสมเด็จพระเจ้าอยู่หัว',
  '2570-08-12': 'วันแม่แห่งชาติ',
  '2570-10-13': 'วันนวมินทรมหาราช',
  '2570-10-23': 'วันปิยมหาราช',
  '2570-10-25': 'วันชดเชยวันปิยมหาราช',
  '2570-12-05': 'วันพ่อแห่งชาติ / วันชาติ',
  '2570-12-06': 'วันชดเชยวันพ่อแห่งชาติ',
  '2570-12-10': 'วันรัฐธรรมนูญ',
  '2570-12-31': 'วันสิ้นปี',
  // พ.ศ. 2571 (2028)
  '2571-01-01': 'วันขึ้นปีใหม่',
  '2571-01-03': 'วันชดเชยวันขึ้นปีใหม่',
};

export function getThaiPublicHolidayName(
  yearBE: number,
  monthIndex: number,
  day: number
): string | null {
  const key = `${yearBE}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  return THAI_PUBLIC_HOLIDAYS[key] || null;
}

export function isDayScheduledInMonth(monthRecord: MonthRecord | undefined, day: number): boolean {
  if (!monthRecord?.schedule) return false;
  for (const row of Object.values(monthRecord.schedule)) {
    if (row?.[day]?.code) return true;
  }
  return false;
}

function stepCalendarDay(
  monthKey: string,
  day: number,
  delta: 1 | -1
): { monthKey: string; day: number } {
  const parsed = parseMonthKey(monthKey);
  const maxDays = getDaysInMonth(parsed.yearBE, parsed.monthIndex);
  if (delta === 1) {
    if (day < maxDays) return { monthKey, day: day + 1 };
    return { monthKey: addMonthsToKey(monthKey, 1), day: 1 };
  }
  if (day > 1) return { monthKey, day: day - 1 };
  const prevMonthKey = addMonthsToKey(monthKey, -1);
  const prevParsed = parseMonthKey(prevMonthKey);
  return {
    monthKey: prevMonthKey,
    day: getDaysInMonth(prevParsed.yearBE, prevParsed.monthIndex),
  };
}

function formatMonthDayShort(monthKey: string, day: number): string {
  const parsed = parseMonthKey(monthKey);
  return `${day} ${THAI_MONTHS_SHORT[parsed.monthIndex]} ${parsed.yearBE}`;
}

export interface RequestPolicyViolation {
  code: 'vacation_on_holiday' | 'consecutive_off_exceeded';
  title: string;
  description: string;
  details: string[];
}

export function validateBuriramShiftRequestPolicy(params: {
  staffId: string;
  startMonthKey: string;
  startDay: number;
  endMonthKey: string;
  endDay: number;
  requestType: ShiftRequestType;
  desiredShift?: ShiftCode;
  monthsMap: Record<string, MonthRecord>;
  existingRequests: ShiftRequest[];
}): RequestPolicyViolation[] {
  const {
    staffId,
    startMonthKey,
    startDay,
    endMonthKey,
    endDay,
    requestType,
    desiredShift,
    monthsMap,
    existingRequests,
  } = params;

  const violations: RequestPolicyViolation[] = [];
  const activeStaffReqs = existingRequests.filter(
    (r) => r.staffId === staffId && r.status !== 'rejected'
  );

  // Collect all dates in the requested span
  const requestedDates: Array<{ monthKey: string; day: number }> = [];
  let curM = startMonthKey;
  let curD = startDay;
  let safety = 0;
  while (compareMonthDay(curM, curD, endMonthKey, endDay) <= 0 && safety < 120) {
    requestedDates.push({ monthKey: curM, day: curD });
    const next = stepCalendarDay(curM, curD, 1);
    curM = next.monthKey;
    curD = next.day;
    safety++;
  }

  const isDateCoveredByReq = (req: ShiftRequest, mKey: string, d: number): boolean => {
    const rEndM = req.endMonthKey || req.monthKey;
    return (
      compareMonthDay(req.monthKey, req.startDay, mKey, d) <= 0 &&
      compareMonthDay(mKey, d, rEndM, req.endDay) <= 0
    );
  };

  // Rule 1: ห้ามขอลาพักผ่อนตรงกับวันหยุด (วันเสาร์-อาทิตย์, วันหยุดนักขัตฤกษ์, วันขอ OFF เดิม, หรือวันหยุด OFF ที่จัดในตารางแล้ว)
  const isVacationRequest =
    requestType === 'request_vacation' ||
    (requestType === 'request_leave' && desiredShift === 'ล');

  if (isVacationRequest) {
    const conflictDetails: string[] = [];
    for (const dt of requestedDates) {
      const parsed = parseMonthKey(dt.monthKey);
      const dow = getWeekdayIndex(parsed.yearBE, parsed.monthIndex, dt.day);
      const weekend = dow === 0 || dow === 6;
      const publicHoliday = getThaiPublicHolidayName(parsed.yearBE, parsed.monthIndex, dt.day);
      const hasExistingOffReq = activeStaffReqs.some(
        (r) => r.requestType === 'request_off' && isDateCoveredByReq(r, dt.monthKey, dt.day)
      );
      const monthRec = monthsMap[dt.monthKey];
      const cellCode = monthRec?.schedule[staffId]?.[dt.day]?.code;
      const isScheduledOff =
        cellCode === 'OFF' ||
        (isDayScheduledInMonth(monthRec, dt.day) && !cellCode);

      const reasons: string[] = [];
      if (weekend) {
        reasons.push(dow === 0 ? 'วันอาทิตย์ (วันหยุดสุดสัปดาห์)' : 'วันเสาร์ (วันหยุดสุดสัปดาห์)');
      }
      if (publicHoliday) {
        reasons.push(`วันหยุดนักขัตฤกษ์ (${publicHoliday})`);
      }
      if (hasExistingOffReq) {
        reasons.push('มีคำขอวันหยุด (OFF) ไว้แล้ว');
      }
      if (isScheduledOff) {
        reasons.push('เป็นวันหยุด (OFF) ในตารางเวรที่จัดไว้แล้ว');
      }

      if (reasons.length > 0) {
        conflictDetails.push(`${formatMonthDayShort(dt.monthKey, dt.day)} — ${reasons.join(', ')}`);
      }
    }

    if (conflictDetails.length > 0) {
      const displayDetails =
        conflictDetails.length > 6
          ? [
              ...conflictDetails.slice(0, 6),
              `และอีก ${conflictDetails.length - 6} วันที่ตรงกับวันหยุด`,
            ]
          : conflictDetails;
      violations.push({
        code: 'vacation_on_holiday',
        title: 'ไม่สามารถขอลาพักผ่อนตรงกับวันหยุดได้',
        description:
          'ตามข้อตกลงของกลุ่มภารกิจด้านการพยาบาล โรงพยาบาลบุรีรัมย์ ไม่อนุญาตให้ขอลาพักผ่อน (ล) ตรงกับวันหยุดสุดสัปดาห์ วันหยุดนักขัตฤกษ์ หรือวันหยุด (OFF) ของตนเอง',
        details: displayDetails,
      });
    }
  }

  // Rule 2: ห้ามขอหยุดติดต่อกันเกิน 4 วัน
  const isOffOrLeaveRequest =
    requestType === 'request_off' ||
    requestType === 'request_vacation' ||
    (requestType === 'request_leave' && (desiredShift === 'ล' || desiredShift === 'ก'));

  if (isOffOrLeaveRequest) {
    const isCombinedOffDay = (mKey: string, d: number): boolean => {
      if (
        compareMonthDay(startMonthKey, startDay, mKey, d) <= 0 &&
        compareMonthDay(mKey, d, endMonthKey, endDay) <= 0
      ) {
        return true;
      }
      const coveredByExisting = activeStaffReqs.some((r) => {
        const isOffType =
          r.requestType === 'request_off' ||
          r.requestType === 'request_vacation' ||
          (r.requestType === 'request_leave' &&
            (r.desiredShift === 'ล' || r.desiredShift === 'ก'));
        return isOffType && isDateCoveredByReq(r, mKey, d);
      });
      if (coveredByExisting) return true;

      const cellCode = monthsMap[mKey]?.schedule[staffId]?.[d]?.code;
      return cellCode === 'OFF' || cellCode === 'ล' || cellCode === 'ก';
    };

    let streakStart = { monthKey: startMonthKey, day: startDay };
    let streakEnd = { monthKey: endMonthKey, day: endDay };
    let backCount = 0;
    let fwdCount = 0;

    let probe = stepCalendarDay(startMonthKey, startDay, -1);
    while (backCount < 30 && isCombinedOffDay(probe.monthKey, probe.day)) {
      streakStart = probe;
      backCount++;
      probe = stepCalendarDay(probe.monthKey, probe.day, -1);
    }

    probe = stepCalendarDay(endMonthKey, endDay, 1);
    while (fwdCount < 30 && isCombinedOffDay(probe.monthKey, probe.day)) {
      streakEnd = probe;
      fwdCount++;
      probe = stepCalendarDay(probe.monthKey, probe.day, 1);
    }

    const directDays = requestedDates.length;
    const totalStreakDays = directDays + backCount + fwdCount;

    if (directDays > 4 || totalStreakDays > 4) {
      const details: string[] = [];
      if (directDays > 4) {
        details.push(
          `ช่วงวันที่ยื่นขอครั้งนี้: ${formatMonthDayShort(startMonthKey, startDay)} – ${formatMonthDayShort(
            endMonthKey,
            endDay
          )} (รวม ${directDays} วันติดต่อกัน)`
        );
      } else {
        details.push(
          `ช่วงวันที่ยื่นขอครั้งนี้ ${directDays} วัน เมื่อนับรวมวันหยุด/วันลาเดิมที่ต่อเนื่องกันจะเป็น ${totalStreakDays} วันติดต่อกัน (${formatMonthDayShort(
            streakStart.monthKey,
            streakStart.day
          )} – ${formatMonthDayShort(streakEnd.monthKey, streakEnd.day)})`
        );
      }
      details.push('เกณฑ์สูงสุดที่อนุญาต: ขอหยุดติดต่อกันได้ไม่เกิน 4 วันต่อช่วง');

      violations.push({
        code: 'consecutive_off_exceeded',
        title: 'ไม่สามารถขอหยุดติดต่อกันเกิน 4 วันได้',
        description:
          'ตามข้อตกลงของกลุ่มภารกิจด้านการพยาบาล โรงพยาบาลบุรีรัมย์ ไม่อนุญาตให้บุคลากรขอหยุด (OFF / ลาพักผ่อน / ลากิจ) ติดต่อกันเกิน 4 วัน',
        details,
      });
    }
  }

  return violations;
}

export function getBennerFromYears(years: number): BennerLevel {
  if (years < 1) return 'Novice';
  if (years < 3) return 'Advanced Beginner';
  if (years < 5) return 'Competent';
  if (years < 10) return 'Proficient';
  return 'Expert';
}

export function isOffCode(code?: ShiftCode): boolean {
  return code === 'OFF';
}

export function normalizeShiftDisplayCode(code?: ShiftCode): string {
  if (!code) return '';
  if (code === 'อบรม') return 'ปช';
  return code;
}

export function isLeaveCode(code?: ShiftCode): boolean {
  return (
    code === 'ล' ||
    code === 'ป' ||
    code === 'ก' ||
    code === 'ว' ||
    code === 'ปฐม' ||
    code === 'ปช' ||
    code === 'อบรม'
  );
}

export function isDoubleShift(code?: ShiftCode): boolean {
  return code === 'ชบ' || code === 'ดบ' || code === 'ดช';
}

export function getShiftsInCode(code?: ShiftCode): Array<'ด' | 'ช' | 'บ'> {
  if (!code || code === 'OFF' || isLeaveCode(code)) return [];
  if (code === 'ด') return ['ด'];
  if (code === 'ช') return ['ช'];
  if (code === 'บ') return ['บ'];
  if (code === 'ชบ') return ['ช', 'บ'];
  if (code === 'ดบ') return ['ด', 'บ'];
  if (code === 'ดช') return ['ด', 'ช'];
  return [];
}

export function shiftWeight(code?: ShiftCode): number {
  return getShiftsInCode(code).length;
}

export function formatStaffShortName(s: StaffMember): string {
  return `${s.prefix}${s.firstName} ${s.lastName}`;
}

export function canPerformERRegistry(member: StaffMember): boolean {
  if (typeof member.canDoRegistry === 'boolean') return member.canDoRegistry;
  return member.skills?.some((sk) => /registry|\brg\b/i.test(sk)) ?? false;
}

export function withRegistryEligibility(member: StaffMember, canDo: boolean): StaffMember {
  const filteredSkills = (member.skills || []).filter(
    (sk) => !/^(er\s*)?registry$/i.test(sk.trim()) && sk.trim().toUpperCase() !== 'RG'
  );
  return {
    ...member,
    canDoRegistry: canDo,
    skills: canDo ? [...filteredSkills, 'ER Registry'] : filteredSkills,
  };
}

export function canPerformEMS(member: StaffMember): boolean {
  if (typeof member.canDoEMS === 'boolean') return member.canDoEMS;
  return member.skills?.some((sk) => /\bems\b/i.test(sk)) ?? false;
}

export function withEMSEligibility(member: StaffMember, canDo: boolean): StaffMember {
  const filteredSkills = (member.skills || []).filter(
    (sk) => sk.trim().toUpperCase() !== 'EMS'
  );
  return {
    ...member,
    canDoEMS: canDo,
    skills: canDo ? [...filteredSkills, 'EMS'] : filteredSkills,
  };
}

export function canPerform1669(member: StaffMember): boolean {
  if (typeof member.canDo1669 === 'boolean') return member.canDo1669;
  return member.skills?.some((sk) => /1669/.test(sk)) ?? false;
}

export function with1669Eligibility(member: StaffMember, canDo: boolean): StaffMember {
  const filteredSkills = (member.skills || []).filter(
    (sk) => sk.trim() !== '1669'
  );
  return {
    ...member,
    canDo1669: canDo,
    skills: canDo ? [...filteredSkills, '1669'] : filteredSkills,
  };
}

/**
 * Checks cumulative senior-covers-junior tenure rule (Page 80: "อายุงานมากแทนอายุงานน้อยได้ แต่แทนกลับไม่ได้")
 * Returns the number of unmet tenure slots for a given shift & list of assigned RNs.
 */
export function evaluateTenureShortfall(assignedRNs: StaffMember[], targets: TenureTierTargets): number {
  const count10Plus = assignedRNs.filter((s) => s.experienceYears >= 10).length;
  const count5Plus = assignedRNs.filter((s) => s.experienceYears >= 5).length;
  const count3Plus = assignedRNs.filter((s) => s.experienceYears >= 3).length;
  const count1Plus = assignedRNs.filter((s) => s.experienceYears >= 1).length;
  const totalCount = assignedRNs.length;

  const req10Plus = targets.y10_plus;
  const req5Plus = targets.y10_plus + targets.y5_10;
  const req3Plus = req5Plus + targets.y3_5;
  const req1Plus = req3Plus + targets.y1_3;

  let deficit = 0;
  if (count10Plus < req10Plus) deficit += req10Plus - count10Plus;
  if (count5Plus < req5Plus) deficit = Math.max(deficit, req5Plus - count5Plus);
  if (count3Plus < req3Plus) deficit = Math.max(deficit, req3Plus - count3Plus);
  if (count1Plus < req1Plus) deficit = Math.max(deficit, req1Plus - count1Plus);
  if (totalCount < targets.total) deficit = Math.max(deficit, targets.total - totalCount);
  return deficit;
}

export function analyzeRosterOA(
  staff: StaffMember[],
  schedule: MonthSchedule,
  daysInMonth: number,
  yearBE: number,
  monthIndex: number,
  criteria: ShiftCriteria
): OAReport {
  const activeStaff = staff.filter((s) => s.active);
  const cellViolations: Record<string, string[]> = {};
  const issues: OAIssue[] = [];

  const addViolation = (staffId: string, day: number, message: string) => {
    const key = `${staffId}-${day}`;
    if (!cellViolations[key]) cellViolations[key] = [];
    if (!cellViolations[key].includes(message)) {
      cellViolations[key].push(message);
    }
  };

  let hardRuleViolations = 0;
  let registryViolations = 0;
  let ems1669Violations = 0;
  let doubleShiftDays = 0;
  let tenureShortfalls = 0;
  const invalidRegistryByStaff: Record<string, { member: StaffMember; days: number[] }> = {};
  const invalidEmsByStaff: Record<string, { member: StaffMember; days: number[] }> = {};
  const invalid1669ByStaff: Record<string, { member: StaffMember; days: number[] }> = {};

  const staffStats: StaffShiftSummary[] = activeStaff.map((member) => {
    const row = schedule[member.id] || {};
    let night = 0;
    let morning = 0;
    let afternoon = 0;
    let doubleCount = 0;
    let leaveCount = 0;
    let weekendShifts = 0;
    let consecutive = 0;
    let maxConsecutiveFound = 0;
    let streakStartDay = 1;

    for (let d = 1; d <= daysInMonth; d++) {
      const cell = row[d];
      const code = cell?.code || '';
      const shifts = getShiftsInCode(code);

      if (isLeaveCode(code)) {
        leaveCount++;
      }

      if (shifts.length > 0 && cell?.duty === 'RG' && !canPerformERRegistry(member)) {
        registryViolations++;
        hardRuleViolations++;
        addViolation(
          member.id,
          d,
          'มอบหมายหน้าที่ RG (ER Registry) ให้บุคลากรที่ยังไม่ได้รับสิทธิ์ปฏิบัติหน้าที่นี้'
        );
        if (!invalidRegistryByStaff[member.id]) {
          invalidRegistryByStaff[member.id] = { member, days: [] };
        }
        invalidRegistryByStaff[member.id].days.push(d);
      }

      if (shifts.length > 0 && cell?.duty === 'EMS' && !canPerformEMS(member)) {
        ems1669Violations++;
        hardRuleViolations++;
        addViolation(
          member.id,
          d,
          'มอบหมายหน้าที่ EMS ให้บุคลากรที่ยังไม่ได้รับสิทธิ์ปฏิบัติหน้าที่นี้'
        );
        if (!invalidEmsByStaff[member.id]) {
          invalidEmsByStaff[member.id] = { member, days: [] };
        }
        invalidEmsByStaff[member.id].days.push(d);
      }

      if (shifts.length > 0 && cell?.duty === '1669' && !canPerform1669(member)) {
        ems1669Violations++;
        hardRuleViolations++;
        addViolation(
          member.id,
          d,
          'มอบหมายหน้าที่ 1669 ให้บุคลากรที่ยังไม่ได้รับสิทธิ์ปฏิบัติหน้าที่นี้'
        );
        if (!invalid1669ByStaff[member.id]) {
          invalid1669ByStaff[member.id] = { member, days: [] };
        }
        invalid1669ByStaff[member.id].days.push(d);
      }

      if (shifts.length > 0) {
        if (consecutive === 0) streakStartDay = d;
        consecutive += shifts.length;
        if (consecutive > maxConsecutiveFound) maxConsecutiveFound = consecutive;

        if (shifts.includes('ด')) night++;
        if (shifts.includes('ช')) morning++;
        if (shifts.includes('บ')) afternoon++;
        if (isDoubleShift(code)) {
          doubleCount++;
          doubleShiftDays++;
          addViolation(member.id, d, `ควบ 2 เวร (${code}) ในวันเดียวกัน — ควรตรวจสอบความเหนื่อยล้า`);
        }
        if (isWeekend(yearBE, monthIndex, d)) {
          weekendShifts += shifts.length;
        }

        // Check quick turnaround: previous day had บ (16-24) and today has ช (08-16) is fine (8h rest),
        // but previous day had บ (ends 24:00) and today has ด (starts 00:00) = back-to-back 16h!
        if (d > 1) {
          const prevShifts = getShiftsInCode(row[d - 1]?.code);
          if (prevShifts.includes('บ') && shifts.includes('ด')) {
            hardRuleViolations++;
            addViolation(member.id, d, 'ขึ้นเวรบ่ายต่อดึกทันที (พัก 0 ชม.) ผิดกฎความปลอดภัย');
          }
          if (shifts.includes('ด') && shifts.includes('ช')) {
            hardRuleViolations++;
            addViolation(member.id, d, 'ควบเวรดึก-เช้า (16 ชม. ต่อเนื่อง) เสี่ยงภาวะเหนื่อยล้า');
          }
        }
      } else {
        if (consecutive > criteria.maxConsecutive) {
          hardRuleViolations++;
          const streakEnd = d - 1;
          for (let sd = streakStartDay; sd <= streakEnd; sd++) {
            addViolation(
              member.id,
              sd,
              `ขึ้นเวรติดกัน ${consecutive} เวร (เกินเกณฑ์ ${criteria.maxConsecutive} เวร)`
            );
          }
          issues.push({
            id: `consec-${member.id}-${streakStartDay}`,
            severity: 'critical',
            category: 'hard_rule',
            title: `${formatStaffShortName(member)} ขึ้นติดกัน ${consecutive} เวร (${streakStartDay}–${streakEnd} ${THAI_MONTHS_SHORT[monthIndex]})`,
            detail: `เกิน ${criteria.maxConsecutive} เวรโดยไม่มีวันหยุด`,
            reason: `บุคลากรขึ้นปฏิบัติงานต่อเนื่อง ${consecutive} เวร ซึ่งเกินข้อจำกัดความปลอดภัยของหน่วยงาน (${criteria.maxConsecutive} เวรติดกัน) เพิ่มความเสี่ยงภาวะเหนื่อยล้า (Staff Fatigue) และความคลาดเคลื่อนทางคลินิก`,
            remedy: `แทรกวันหยุดพักอย่างน้อย 1 วันในช่วงวันที่ ${streakStartDay + 3}–${streakEnd} และสลับบุคลากรที่มีระดับอายุงานเท่ากันหรือสูงกว่าขึ้นแทน`,
            staffId: member.id,
            days: Array.from({ length: streakEnd - streakStartDay + 1 }, (_, i) => streakStartDay + i),
          });
        }
        consecutive = 0;
      }
    }

    // Trailing streak check at end of month
    if (consecutive > criteria.maxConsecutive) {
      hardRuleViolations++;
      for (let sd = streakStartDay; sd <= daysInMonth; sd++) {
        addViolation(
          member.id,
          sd,
          `ขึ้นเวรติดกัน ${consecutive} เวร (เกินเกณฑ์ ${criteria.maxConsecutive} เวร)`
        );
      }
      issues.push({
        id: `consec-${member.id}-${streakStartDay}`,
        severity: 'critical',
        category: 'hard_rule',
        title: `${formatStaffShortName(member)} ขึ้นติดกัน ${consecutive} เวร (${streakStartDay}–${daysInMonth} ${THAI_MONTHS_SHORT[monthIndex]})`,
        detail: `เกิน ${criteria.maxConsecutive} เวรโดยไม่มีวันหยุด`,
        reason: `บุคลากรขึ้นปฏิบัติงานต่อเนื่อง ${consecutive} เวร เกินขีดจำกัด ${criteria.maxConsecutive} เวรติดกัน`,
        remedy: `ปรับวันหยุดพักในสัปดาห์สุดท้ายของเดือนและให้ระบบจัดเวรแทนอัตโนมัติ`,
        staffId: member.id,
        days: Array.from({ length: daysInMonth - streakStartDay + 1 }, (_, i) => streakStartDay + i),
      });
    }

    const totalShifts = night + morning + afternoon;
    if (criteria.maxShiftsPerPerson && totalShifts > criteria.maxShiftsPerPerson) {
      hardRuleViolations++;
      issues.push({
        id: `maxshift-${member.id}`,
        severity: 'warning',
        category: 'hard_rule',
        title: `${formatStaffShortName(member)} จำนวนเวรเกินกำหนด (${totalShifts}/${criteria.maxShiftsPerPerson} เวร)`,
        detail: `เกินเพดานเวรสูงสุดต่อคน`,
        reason: `รวมเวรทั้งเดือน ${totalShifts} เวร เกินเกณฑ์สูงสุด ${criteria.maxShiftsPerPerson} เวร`,
        remedy: `เกลี่ยเวรบางส่วนไปยังบุคลากรที่มีจำนวนเวรต่ำกว่าค่าเฉลี่ย`,
        staffId: member.id,
      });
    }

    return {
      staffId: member.id,
      name: formatStaffShortName(member),
      profession: member.profession,
      experienceYears: member.experienceYears,
      night,
      morning,
      afternoon,
      doubleCount,
      leaveCount,
      weekendShifts,
      totalShifts,
      diffFromAvg: 0,
      maxConsecutiveFound,
    };
  });

  // Add OA issues for any ineligible RG (ER Registry) assignments
  for (const { member, days } of Object.values(invalidRegistryByStaff)) {
    const previewDays = days.slice(0, 6).join(', ');
    const extraDays = days.length > 6 ? ` และอีก ${days.length - 6} วัน` : '';
    issues.push({
      id: `registry-ineligible-${member.id}`,
      severity: 'critical',
      category: 'registry',
      title: `${formatStaffShortName(member)} ได้รับมอบหมาย RG โดยไม่มีสิทธิ์ (${days.length} วัน)`,
      detail: `วันที่ ${previewDays}${extraDays}`,
      reason: `บุคลากรรายนี้ยังไม่ได้รับการกำหนดสิทธิ์ ER Registry (RG) การมอบหมายหน้าที่ลงทะเบียนผู้ป่วยฉุกเฉินอาจทำให้การบันทึกทะเบียนและคัดกรองคลาดเคลื่อน`,
      remedy: `เปลี่ยนภารกิจเสริมในวันดังกล่าวให้ผู้ที่มีป้ายกำกับ RG หรือเปิดสิทธิ์ ER Registry (RG) ให้บุคลากรรายนี้ในหน้าต่าง "บุคลากร"`,
      staffId: member.id,
      days,
    });
  }

  // Add OA issues for any ineligible EMS / 1669 assignments
  for (const { member, days } of Object.values(invalidEmsByStaff)) {
    const previewDays = days.slice(0, 6).join(', ');
    const extraDays = days.length > 6 ? ` และอีก ${days.length - 6} วัน` : '';
    issues.push({
      id: `ems-ineligible-${member.id}`,
      severity: 'critical',
      category: 'ems_1669',
      title: `${formatStaffShortName(member)} ได้รับมอบหมาย EMS โดยไม่มีสิทธิ์ (${days.length} วัน)`,
      detail: `วันที่ ${previewDays}${extraDays}`,
      reason: `บุคลากรรายนี้ยังไม่ได้รับการกำหนดสิทธิ์ปฏิบัติหน้าที่ทีมออกเหตุ EMS ซึ่งต้องการความพร้อมด้านการแพทย์ฉุกเฉินนอกโรงพยาบาล`,
      remedy: `เปลี่ยนหน้าที่ EMS ในวันดังกล่าวให้ผู้ที่มีป้ายกำกับ EMS หรือเปิดสิทธิ์ EMS ให้บุคลากรรายนี้ในหน้าต่าง "บุคลากร"`,
      staffId: member.id,
      days,
    });
  }

  for (const { member, days } of Object.values(invalid1669ByStaff)) {
    const previewDays = days.slice(0, 6).join(', ');
    const extraDays = days.length > 6 ? ` และอีก ${days.length - 6} วัน` : '';
    issues.push({
      id: `1669-ineligible-${member.id}`,
      severity: 'critical',
      category: 'ems_1669',
      title: `${formatStaffShortName(member)} ได้รับมอบหมาย 1669 โดยไม่มีสิทธิ์ (${days.length} วัน)`,
      detail: `วันที่ ${previewDays}${extraDays}`,
      reason: `บุคลากรรายนี้ยังไม่ได้รับการกำหนดสิทธิ์ปฏิบัติหน้าที่ศูนย์รับแจ้งเหตุและสั่งการ 1669`,
      remedy: `เปลี่ยนหน้าที่ 1669 ในวันดังกล่าวให้ผู้ที่มีป้ายกำกับ 1669 หรือเปิดสิทธิ์ 1669 ให้บุคลากรรายนี้ในหน้าต่าง "บุคลากร"`,
      staffId: member.id,
      days,
    });
  }

  // Check daily tenure & minimum headcount shortfalls for RNs
  const activeRNs = activeStaff.filter((s) => s.profession === 'RN');
  let shortfallDaysList: Array<{ day: number; shift: 'ด' | 'ช' | 'บ'; deficit: number }> = [];

  for (let d = 1; d <= daysInMonth; d++) {
    for (const shift of ['ด', 'ช', 'บ'] as const) {
      const assignedRNs = activeRNs.filter((s) =>
        getShiftsInCode(schedule[s.id]?.[d]?.code).includes(shift)
      );
      const deficit = evaluateTenureShortfall(assignedRNs, criteria.rn[shift]);
      if (deficit > 0) {
        tenureShortfalls += deficit;
        shortfallDaysList.push({ day: d, shift, deficit });
      }
    }
  }

  if (shortfallDaysList.length > 0) {
    const worst = shortfallDaysList.slice(0, 3);
    const sampleText = worst
      .map((w) => `วันที่ ${w.day} เวร${w.shift} (ขาด ${w.deficit})`)
      .join(', ');
    issues.push({
      id: 'tenure-shortfall-summary',
      severity: 'warning',
      category: 'tenure',
      title: `อัตรากำลังหรืออายุงานไม่ครบเกณฑ์ ${tenureShortfalls} ช่อง (${shortfallDaysList.length} เวร)`,
      detail: sampleText,
      reason: `จำนวนพยาบาล ER หรือสัดส่วนระดับอายุงาน/Benner ในบางเวรยังต่ำกว่าเกณฑ์ที่ตั้งไว้ (เช่น ${sampleText})`,
      remedy: `กดปุ่ม "จัดที่เหลือ" เพื่อให้ AI เติมอัตรากำลังให้ครบตามเกณฑ์อายุงานขั้นต่ำ หรือปรับเป้าหมายในหน้าตั้งค่าเกณฑ์`,
    });
  }

  // Compute averages & spreads across active RNs (those with >0 shifts or all active RNs)
  const rnStats = staffStats.filter((s) => s.profession === 'RN');
  const allAvg =
    staffStats.length > 0
      ? Number(
          (staffStats.reduce((sum, s) => sum + s.totalShifts, 0) / staffStats.length).toFixed(1)
        )
      : 0;

  staffStats.forEach((s) => {
    s.diffFromAvg = Number((s.totalShifts - allAvg).toFixed(1));
  });

  const calcSpread = (values: number[]) =>
    values.length > 0 ? Math.max(...values) - Math.min(...values) : 0;

  const nightSpread = calcSpread(rnStats.map((s) => s.night));
  const afternoonSpread = calcSpread(rnStats.map((s) => s.afternoon));
  const totalShiftSpread = calcSpread(rnStats.map((s) => s.totalShifts));
  const weekendSpread = calcSpread(rnStats.map((s) => s.weekendShifts));

  if (nightSpread >= 4) {
    const maxN = rnStats.reduce((a, b) => (b.night > a.night ? b : a), rnStats[0]);
    const minN = rnStats.reduce((a, b) => (b.night < a.night ? b : a), rnStats[0]);
    issues.push({
      id: 'spread-night',
      severity: 'warning',
      category: 'balance',
      title: `เวรดึกต่างกัน ${nightSpread} เวร`,
      detail: `สูงสุด ${maxN.name} (${maxN.night} เวร) · ต่ำสุด ${minN.name} (${minN.night} เวร)`,
      reason: `ความเหลื่อมล้ำของการขึ้นเวรดึกระหว่างพยาบาล ER ส่งผลต่อความยุติธรรมและวงจรการนอนหลับ`,
      remedy: `แลกเวรดึกของ ${maxN.name} จำนวน ${Math.floor(nightSpread / 2)} เวร กับ ${minN.name} หรือให้ AI ปรับสมดุลอัตโนมัติ`,
      staffId: maxN.staffId,
    });
  }

  if (afternoonSpread >= 5) {
    const maxA = rnStats.reduce((a, b) => (b.afternoon > a.afternoon ? b : a), rnStats[0]);
    const minA = rnStats.reduce((a, b) => (b.afternoon < a.afternoon ? b : a), rnStats[0]);
    issues.push({
      id: 'spread-afternoon',
      severity: 'warning',
      category: 'balance',
      title: `เวรบ่ายต่างกัน ${afternoonSpread} เวร`,
      detail: `สูงสุด ${maxA.name} (${maxA.afternoon} เวร) · ต่ำสุด ${minA.name} (${minA.afternoon} เวร)`,
      reason: `เวรบ่ายแผนก ER มีปริมาณผู้ป่วยสูงและซับซ้อน การกระจุกตัวทำให้เกิดความเหนื่อยล้าสะสม`,
      remedy: `กระจายเวรบ่ายจาก ${maxA.name} ไปยังผู้ที่มีเวรบ่ายน้อยกว่าค่าเฉลี่ย`,
      staffId: maxA.staffId,
    });
  }

  if (weekendSpread >= 4) {
    issues.push({
      id: 'spread-weekend',
      severity: 'info',
      category: 'balance',
      title: `เวรวันเสาร์–อาทิตย์ต่างกัน ${weekendSpread} เวร`,
      detail: `ควรกระจายวันหยุดสุดสัปดาห์ให้ยุติธรรมยิ่งขึ้น`,
      reason: `การกระจายเวร ส-อา ไม่สม่ำเสมอส่งผลต่อความสมดุลระหว่างชีวิตและการทำงาน (Work-Life Balance)`,
      remedy: `หมุนเวียนเวรวันหยุดในสัปดาห์ที่ 3–4 ให้บุคลากรที่มีจำนวนเวร ส-อา น้อยกว่า`,
    });
  }

  // Sort issues: critical first, then warning, then info
  const order = { critical: 0, warning: 1, info: 2 };
  issues.sort((a, b) => order[a.severity] - order[b.severity]);

  return {
    hardRuleViolations,
    registryViolations,
    ems1669Violations,
    tenureShortfalls,
    nightSpread,
    afternoonSpread,
    totalShiftSpread,
    weekendSpread,
    doubleShiftDays,
    cellViolations,
    issues,
    staffStats,
    averageShifts: allAvg,
  };
}

/**
 * Real Constraint-Aware Genetic/Greedy Optimization Engine ("จัดที่เหลือ")
 * Fills remaining empty shifts while respecting Hard Constraints, Senior-covers-Junior Tenure Tiers,
 * Secondary Duties (EMS/1669/SV/RG), and Fair Workload Balancing across Night/Afternoon/Weekend shifts.
 */
export function autoFillRemainingShifts(
  staff: StaffMember[],
  currentSchedule: MonthSchedule,
  daysInMonth: number,
  yearBE: number,
  monthIndex: number,
  criteria: ShiftCriteria,
  approvedRequests: ShiftRequest[] = []
): {
  schedule: MonthSchedule;
  assignedCount: number;
  fixedConflicts: number;
  skippedEditorShiftsCount: number;
} {
  // Deep clone schedule & record which (day, shift) slots were already arranged by the editor
  const next: MonthSchedule = {};
  const editorArrangedShifts = new Set<string>();
  for (const s of staff) {
    next[s.id] = {};
    const existingRow = currentSchedule[s.id] || {};
    for (let d = 1; d <= daysInMonth; d++) {
      if (existingRow[d]) {
        next[s.id][d] = { ...existingRow[d] };
        const note = existingRow[d].note || '';
        const isPureRequestNote =
          note.startsWith('คำขอเวรล่วงหน้า:') || note.startsWith('ตามคำขอเวรล่วงหน้า');
        if (!isPureRequestNote && existingRow[d].code) {
          for (const sh of getShiftsInCode(existingRow[d].code)) {
            editorArrangedShifts.add(`${d}-${sh}`);
          }
        }
      }
    }
  }

  const activeStaff = staff.filter((s) => s.active);

  // Build lookup sets from approved advance shift requests (supports cross-month requests)
  const currentMonthKey = formatMonthKey(yearBE, monthIndex);
  const offBlockedDays = new Map<string, Set<number>>();
  const avoidedShiftMap = new Map<string, Set<'ด' | 'ช' | 'บ'>>();

  for (const req of approvedRequests) {
    if (req.status !== 'approved') continue;
    const coveredDays = getRequestDaysInMonth(req, currentMonthKey, daysInMonth);
    for (const d of coveredDays) {
      if (req.requestType === 'request_off') {
        if (!offBlockedDays.has(req.staffId)) offBlockedDays.set(req.staffId, new Set());
        offBlockedDays.get(req.staffId)!.add(d);
        if (!next[req.staffId]?.[d]?.code) {
          if (!next[req.staffId]) next[req.staffId] = {};
          next[req.staffId][d] = {
            code: 'OFF',
            duty: '',
            note: 'ตามคำขอวันหยุด (อนุมัติ)',
          };
        }
      } else if (req.requestType === 'avoid_shift' && req.avoidedShift) {
        const k = `${req.staffId}-${d}`;
        if (!avoidedShiftMap.has(k)) avoidedShiftMap.set(k, new Set());
        avoidedShiftMap.get(k)!.add(req.avoidedShift);
      } else if (
        (req.requestType === 'prefer_shift' ||
          req.requestType === 'request_leave' ||
          req.requestType === 'request_vacation' ||
          req.requestType === 'prefer_duty') &&
        !next[req.staffId]?.[d]?.code
      ) {
        const targetShiftCode =
          req.desiredShift || (req.requestType === 'request_vacation' ? 'ล' : undefined);
        if (!targetShiftCode) continue;
        if (!next[req.staffId]) next[req.staffId] = {};
        const member = activeStaff.find((m) => m.id === req.staffId);
        let safeDuty: SecondaryDuty = '';
        if (req.desiredDuty === 'RG' && member && canPerformERRegistry(member)) safeDuty = 'RG';
        else if (req.desiredDuty === 'EMS' && member && canPerformEMS(member)) safeDuty = 'EMS';
        else if (req.desiredDuty === '1669' && member && canPerform1669(member)) safeDuty = '1669';
        else if (req.desiredDuty === 'SV') safeDuty = 'SV';
        next[req.staffId][d] = {
          code: targetShiftCode,
          duty: safeDuty,
          note: 'ตามคำขอเวรล่วงหน้า (อนุมัติ)',
        };
      }
    }
  }

  // Track running shift counters for fairness scoring
  const counts: Record<
    string,
    { total: number; ด: number; ช: number; บ: number; weekend: number }
  > = {};

  for (const s of activeStaff) {
    counts[s.id] = { total: 0, ด: 0, ช: 0, บ: 0, weekend: 0 };
    for (let d = 1; d <= daysInMonth; d++) {
      const shifts = getShiftsInCode(next[s.id]?.[d]?.code);
      for (const sh of shifts) {
        counts[s.id].total++;
        counts[s.id][sh]++;
        if (isWeekend(yearBE, monthIndex, d)) counts[s.id].weekend++;
      }
    }
  }

  const getConsecutiveIfAssigned = (staffId: string, day: number): number => {
    let left = 0;
    for (let d = day - 1; d >= 1; d--) {
      if (shiftWeight(next[staffId]?.[d]?.code) > 0) left += shiftWeight(next[staffId]?.[d]?.code);
      else break;
    }
    let right = 0;
    for (let d = day + 1; d <= daysInMonth; d++) {
      if (shiftWeight(next[staffId]?.[d]?.code) > 0) right += shiftWeight(next[staffId]?.[d]?.code);
      else break;
    }
    return left + 1 + right;
  };

  const canAssign = (
    member: StaffMember,
    day: number,
    shift: 'ด' | 'ช' | 'บ',
    allowRelaxedConsecutive = false
  ): boolean => {
    const existing = next[member.id]?.[day]?.code || '';
    if (existing !== '') return false; // Already assigned or on leave
    if (offBlockedDays.get(member.id)?.has(day)) return false; // Approved advance OFF request
    if (avoidedShiftMap.get(`${member.id}-${day}`)?.has(shift)) return false; // Approved avoid shift
    if (
      criteria.maxShiftsPerPerson &&
      counts[member.id].total >= criteria.maxShiftsPerPerson
    ) {
      return false;
    }
    // Hard rule: no บ yesterday -> ด today
    if (day > 1 && shift === 'ด') {
      const prevShifts = getShiftsInCode(next[member.id]?.[day - 1]?.code);
      if (prevShifts.includes('บ')) return false;
    }
    // Hard rule: no ด today -> บ yesterday / or บ today -> ด tomorrow
    if (day < daysInMonth && shift === 'บ') {
      const nextShifts = getShiftsInCode(next[member.id]?.[day + 1]?.code);
      if (nextShifts.includes('ด')) return false;
    }
    const maxC = allowRelaxedConsecutive ? criteria.maxConsecutive + 1 : criteria.maxConsecutive;
    if (getConsecutiveIfAssigned(member.id, day) > maxC) return false;
    return true;
  };

  const scoreCandidate = (member: StaffMember, day: number, shift: 'ด' | 'ช' | 'บ'): number => {
    const c = counts[member.id];
    const wknd = isWeekend(yearBE, monthIndex, day) ? c.weekend * 2.5 : 0;
    const shiftBias = c[shift] * 4.5;
    const totalBias = c.total * 3.0;
    // Slight preference for resting after night shift
    let fatiguePenalty = 0;
    if (day > 1 && getShiftsInCode(next[member.id]?.[day - 1]?.code).includes('ด') && shift === 'ช') {
      fatiguePenalty += 40;
    }
    // Deterministic slight tie-breaker by day & id hash
    const tie = ((member.id.charCodeAt(member.id.length - 1) + day * 7) % 10) * 0.05;
    return totalBias + shiftBias + wknd + fatiguePenalty + tie;
  };

  let assignedCount = 0;
  let skippedEditorShiftsCount = 0;

  const rns = activeStaff.filter((s) => s.profession === 'RN');
  const medics = activeStaff.filter(
    (s) => s.profession === 'Paramedic' || s.profession === 'AEMT'
  );
  const nas = activeStaff.filter((s) => s.profession === 'NA');

  // Helper to assign one staff from pool matching minYears
  const pickAndAssign = (
    pool: StaffMember[],
    day: number,
    shift: 'ด' | 'ช' | 'บ',
    minYears: number,
    duty: SecondaryDuty = ''
  ): boolean => {
    const eligible = pool
      .filter((m) => m.experienceYears >= minYears && canAssign(m, day, shift, false))
      .sort((a, b) => scoreCandidate(a, day, shift) - scoreCandidate(b, day, shift));

    const chosen =
      eligible[0] ||
      pool
        .filter((m) => m.experienceYears >= minYears && canAssign(m, day, shift, true))
        .sort((a, b) => scoreCandidate(a, day, shift) - scoreCandidate(b, day, shift))[0];

    if (!chosen) return false;
    next[chosen.id][day] = { code: shift, duty };
    counts[chosen.id].total++;
    counts[chosen.id][shift]++;
    if (isWeekend(yearBE, monthIndex, day)) counts[chosen.id].weekend++;
    assignedCount++;
    return true;
  };

  // Fill day by day, prioritizing scarce shifts first: ด -> บ -> ช
  for (let d = 1; d <= daysInMonth; d++) {
    for (const shift of ['ด', 'บ', 'ช'] as const) {
      // Rule 1: เวรที่ editor จัดแล้ว AI จะไม่จัดเวรเพิ่มในเวรนั้น
      if (editorArrangedShifts.has(`${d}-${shift}`)) {
        skippedEditorShiftsCount++;
        continue;
      }

      // 1. Registered Nurses (ER) respecting cumulative tenure tiers (senior-first)
      // Rule 2: สำหรับเวร ด/บ จะจัดเฉพาะเมื่อขาดคน (current < target.total) เท่านั้น
      const target = criteria.rn[shift];
      const getAssignedRNs = () =>
        rns.filter((s) => getShiftsInCode(next[s.id]?.[d]?.code).includes(shift));

      // Tier requirements from most senior down so senior nurses fill senior quotas first
      const tierChecks: Array<{ minYears: number; cumulativeReq: number }> = [
        { minYears: 10, cumulativeReq: target.y10_plus },
        { minYears: 5, cumulativeReq: target.y10_plus + target.y5_10 },
        { minYears: 3, cumulativeReq: target.y10_plus + target.y5_10 + target.y3_5 },
        { minYears: 1, cumulativeReq: target.y10_plus + target.y5_10 + target.y3_5 + target.y1_3 },
        { minYears: 0, cumulativeReq: target.total },
      ];

      for (const tc of tierChecks) {
        let safety = 0;
        while (safety < 40) {
          safety++;
          if ((shift === 'ด' || shift === 'บ') && getAssignedRNs().length >= target.total) {
            break;
          }
          const currentQualified = getAssignedRNs().filter(
            (s) => s.experienceYears >= tc.minYears
          ).length;
          if (currentQualified >= tc.cumulativeReq) break;
          const ok = pickAndAssign(rns, d, shift, tc.minYears);
          if (!ok) break;
        }
      }

      // 2. Paramedic / AEMT with EMS & 1669 duties — strictly for eligible staff
      const medicTarget = criteria.paramedicAemt[shift];
      const emsNeed = criteria.otherTasks[shift].ems;
      const c1669Need = criteria.otherTasks[shift].call1669;
      let currentMedics = medics.filter((s) =>
        getShiftsInCode(next[s.id]?.[d]?.code).includes(shift)
      );
      let safetyM = 0;
      while (currentMedics.length < medicTarget && safetyM < 20) {
        safetyM++;
        const currentEms = activeStaff.filter(
          (s) =>
            getShiftsInCode(next[s.id]?.[d]?.code).includes(shift) &&
            next[s.id]?.[d]?.duty === 'EMS' &&
            canPerformEMS(s)
        ).length;
        const current1669 = activeStaff.filter(
          (s) =>
            getShiftsInCode(next[s.id]?.[d]?.code).includes(shift) &&
            next[s.id]?.[d]?.duty === '1669' &&
            canPerform1669(s)
        ).length;

        let ok = false;
        if (currentEms < emsNeed) {
          ok = pickAndAssign(medics.filter(canPerformEMS), d, shift, 0, 'EMS');
          if (!ok) ok = pickAndAssign(medics, d, shift, 0, '');
        } else if (current1669 < c1669Need) {
          ok = pickAndAssign(medics.filter(canPerform1669), d, shift, 0, '1669');
          if (!ok) ok = pickAndAssign(medics, d, shift, 0, '');
        } else {
          ok = pickAndAssign(medics, d, shift, 0, '');
        }

        if (!ok) break;
        currentMedics = medics.filter((s) =>
          getShiftsInCode(next[s.id]?.[d]?.code).includes(shift)
        );
      }

      // 3. Nurse Aides (NA) with Service (SV) & Registry (RG) duties — RG strictly for eligible staff
      const naTarget = criteria.na[shift];
      const svNeed = criteria.otherTasks[shift].service;
      const rgNeed = criteria.otherTasks[shift].registry;
      let currentNAs = nas.filter((s) =>
        getShiftsInCode(next[s.id]?.[d]?.code).includes(shift)
      );
      let safetyN = 0;
      while (currentNAs.length < naTarget && safetyN < 20) {
        safetyN++;
        const currentSv = currentNAs.filter((s) => next[s.id]?.[d]?.duty === 'SV').length;
        const currentRg = activeStaff.filter(
          (s) =>
            getShiftsInCode(next[s.id]?.[d]?.code).includes(shift) &&
            next[s.id]?.[d]?.duty === 'RG' &&
            canPerformERRegistry(s)
        ).length;

        let ok = false;
        if (currentSv < svNeed) {
          ok = pickAndAssign(nas, d, shift, 0, 'SV');
        } else if (currentRg < rgNeed) {
          const eligibleNAs = nas.filter((m) => canPerformERRegistry(m));
          ok = pickAndAssign(eligibleNAs, d, shift, 0, 'RG');
          if (!ok) {
            ok = pickAndAssign(nas, d, shift, 0, '');
          }
        } else {
          ok = pickAndAssign(nas, d, shift, 0, '');
        }

        if (!ok) break;
        currentNAs = nas.filter((s) =>
          getShiftsInCode(next[s.id]?.[d]?.code).includes(shift)
        );
      }

      // 4. Fill remaining EMS / 1669 / RG quotas using any eligible staff scheduled on this shift
      const assignRemainingEligibleDuty = (
        duty: 'EMS' | '1669' | 'RG',
        needed: number,
        isEligible: (m: StaffMember) => boolean,
        professionPriority: Record<Profession, number>
      ) => {
        let currentTotal = activeStaff.filter(
          (s) =>
            getShiftsInCode(next[s.id]?.[d]?.code).includes(shift) &&
            next[s.id]?.[d]?.duty === duty &&
            isEligible(s)
        ).length;

        if (currentTotal >= needed) return;

        const candidates = activeStaff
          .filter((s) => {
            const cell = next[s.id]?.[d];
            if (!cell || !getShiftsInCode(cell.code).includes(shift)) return false;
            if (cell.duty) return false;
            return isEligible(s);
          })
          .sort((a, b) => {
            const pDiff = professionPriority[a.profession] - professionPriority[b.profession];
            if (pDiff !== 0) return pDiff;
            const aLead = a.regCode === 'HN' || a.regCode === 'CN' ? 1 : 0;
            const bLead = b.regCode === 'HN' || b.regCode === 'CN' ? 1 : 0;
            if (aLead !== bLead) return aLead - bLead;
            return a.experienceYears - b.experienceYears;
          });

        for (const cand of candidates) {
          if (currentTotal >= needed) break;
          next[cand.id][d] = { ...next[cand.id][d], duty };
          currentTotal++;
        }
      };

      assignRemainingEligibleDuty('EMS', emsNeed, canPerformEMS, {
        Paramedic: 0,
        AEMT: 1,
        RN: 2,
        NA: 3,
      });
      assignRemainingEligibleDuty('1669', c1669Need, canPerform1669, {
        AEMT: 0,
        Paramedic: 1,
        RN: 2,
        NA: 3,
      });
      assignRemainingEligibleDuty('RG', rgNeed, canPerformERRegistry, {
        NA: 0,
        AEMT: 1,
        Paramedic: 2,
        RN: 3,
      });
    }
  }

  // Pass 2: Repair obvious >maxConsecutive streaks by swapping one middle day to a rested peer
  let fixedConflicts = 0;
  for (const member of activeStaff) {
    let consec = 0;
    let startD = 1;
    for (let d = 1; d <= daysInMonth; d++) {
      const w = shiftWeight(next[member.id]?.[d]?.code);
      if (w > 0) {
        if (consec === 0) startD = d;
        consec += w;
        if (consec > criteria.maxConsecutive) {
          // Try relieving a middle day (skipping any editor-arranged shifts or approved requests)
          const preferredTarget = Math.min(
            daysInMonth,
            startD + Math.floor(criteria.maxConsecutive / 2)
          );
          const candidateDays: number[] = [preferredTarget];
          for (let candD = startD; candD <= d; candD++) {
            if (candD !== preferredTarget) candidateDays.push(candD);
          }
          const targetDay = candidateDays.find((candD) => {
            const cCell = next[member.id]?.[candD];
            const cSh = getShiftsInCode(cCell?.code)[0];
            if (!cSh || isDoubleShift(cCell?.code)) return false;
            if (editorArrangedShifts.has(`${candD}-${cSh}`)) return false;
            const cNote = cCell?.note || '';
            if (cNote.startsWith('คำขอเวรล่วงหน้า:') || cNote.startsWith('ตามคำขอเวรล่วงหน้า')) {
              return false;
            }
            return true;
          });
          const cellToMove = targetDay ? next[member.id]?.[targetDay] : undefined;
          const sh = getShiftsInCode(cellToMove?.code)[0];
          if (targetDay && cellToMove && sh && !isDoubleShift(cellToMove?.code)) {
            const movedDutyType = cellToMove?.duty;
            const dutyCheck =
              movedDutyType === 'RG'
                ? canPerformERRegistry
                : movedDutyType === 'EMS'
                ? canPerformEMS
                : movedDutyType === '1669'
                ? canPerform1669
                : null;
            const peers = activeStaff
              .filter(
                (p) =>
                  p.id !== member.id &&
                  p.profession === member.profession &&
                  p.experienceYears >= Math.min(member.experienceYears, 5) &&
                  canAssign(p, targetDay, sh, false)
              )
              .sort((a, b) => {
                if (dutyCheck) {
                  const eligDiff = (dutyCheck(b) ? 1 : 0) - (dutyCheck(a) ? 1 : 0);
                  if (eligDiff !== 0) return eligDiff;
                }
                return scoreCandidate(a, targetDay, sh) - scoreCandidate(b, targetDay, sh);
              });
            if (peers[0]) {
              const movedDuty: SecondaryDuty =
                dutyCheck && !dutyCheck(peers[0]) ? '' : cellToMove.duty || '';
              next[peers[0].id][targetDay] = {
                ...cellToMove,
                duty: movedDuty,
              };
              delete next[member.id][targetDay];
              counts[peers[0].id].total++;
              counts[peers[0].id][sh]++;
              counts[member.id].total--;
              counts[member.id][sh]--;
              fixedConflicts++;
              consec = 0;
            }
          }
        }
      } else {
        consec = 0;
      }
    }
  }

  return { schedule: next, assignedCount, fixedConflicts, skippedEditorShiftsCount };
}

/**
 * Calculates Real-Time Nursing Productivity per thesis Page 24 & 26:
 * - ESI 1 (Critical): 6.04 hrs/case (สุภาวดี วุฒิศิริ และคณะ, 2560)
 * - ESI 2 (Semi-Critical): 4.20 hrs/case
 * - ESI 3 (Urgent): 2.15 hrs/case
 * - ESI 4-5 (Non-Urgent): 1.00 hrs/case
 * - Observation Zone: 1.50 hrs/case
 * Productivity (%) = (Required Nursing Hours / Supplied Nursing Hours) * 100
 * Standard Optimal Band: 85% – 115%
 */
export function calculateERProductivity(
  patients: PatientLoadState,
  onDutyCount: number,
  shiftHours = 8
) {
  const requiredHours = Number(
    (
      patients.critical * 6.04 +
      patients.semi_critical * 4.2 +
      patients.urgent * 2.15 +
      patients.non_urgent * 1.0 +
      patients.observation * 1.5
    ).toFixed(1)
  );
  const suppliedHours = Math.max(1, onDutyCount * shiftHours);
  const productivityPct = Number(((requiredHours / suppliedHours) * 100).toFixed(1));
  const recommendedStaff = Math.max(4, Math.ceil(requiredHours / shiftHours));
  const gap = onDutyCount - recommendedStaff;

  let status: 'OPTIMAL' | 'OVERSTAFFED' | 'UNDERSTAFFED' = 'OPTIMAL';
  let statusLabel = 'เหมาะสมตามมาตรฐาน (85%–115%)';
  if (productivityPct > 115) {
    status = 'UNDERSTAFFED';
    statusLabel = 'ขาดอัตรากำลัง — ภาระงานเกินเกณฑ์ (>115%)';
  } else if (productivityPct < 85) {
    status = 'OVERSTAFFED';
    statusLabel = 'อัตรากำลังเกินความจำเป็น (<85%)';
  }

  const totalPatients =
    patients.critical +
    patients.semi_critical +
    patients.urgent +
    patients.non_urgent +
    patients.observation;

  // Recommended skill requirements (Page 74 logic)
  const requiredExperts = Math.max(2, Math.ceil(patients.critical * 0.6 + patients.semi_critical * 0.25));
  const requiredACLS = Math.max(3, Math.ceil(patients.critical * 0.8 + patients.semi_critical * 0.4));

  return {
    totalPatients,
    requiredHours,
    suppliedHours,
    productivityPct,
    recommendedStaff,
    gap,
    status,
    statusLabel,
    requiredExperts,
    requiredACLS,
  };
}

export function generate24HourForecast(
  patients: PatientLoadState,
  shiftStaffCounts: { ด: number; ช: number; บ: number }
) {
  const totalCurrent = Math.max(
    12,
    patients.critical +
      patients.semi_critical +
      patients.urgent +
      patients.non_urgent +
      patients.observation
  );
  // Typical Thai ER 24h arrival profile (ARIMA/LSTM smoothed curve): low 02-06, rises 08-12, peak 17-22
  const hourlyMultipliers = [
    0.58, 0.48, 0.42, 0.38, 0.40, 0.46, 0.58, 0.78, // 00-07 (เวรดึก)
    0.96, 1.12, 1.18, 1.10, 1.02, 1.05, 1.14, 1.22, // 08-15 (เวรเช้า)
    1.30, 1.38, 1.46, 1.42, 1.32, 1.18, 0.96, 0.76, // 16-23 (เวรบ่าย)
  ];

  return hourlyMultipliers.map((mult, hour) => {
    const predictedPatients = Math.round(totalCurrent * mult * 0.85);
    const shift: 'ด' | 'ช' | 'บ' = hour < 8 ? 'ด' : hour < 16 ? 'ช' : 'บ';
    const scheduledStaff = shiftStaffCounts[shift];
    // Effective capacity ~ 2.1 patients per staff per hour window weighted by acuity
    const staffCapacity = Math.round(scheduledStaff * 2.15);
    return {
      hour,
      label: `${String(hour).padStart(2, '0')}:00`,
      shift,
      predictedPatients,
      scheduledStaff,
      staffCapacity,
      isSurge: predictedPatients > staffCapacity,
    };
  });
}

export function calculatePSSUQStats(
  submissions: Array<{ scores: Record<number, number> }>
) {
  const calcMeanSD = (values: number[]) => {
    if (values.length === 0) return { mean: 0, sd: 0 };
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance =
      values.length > 1
        ? values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (values.length - 1)
        : 0;
    return {
      mean: Number(mean.toFixed(2)),
      sd: Number(Math.sqrt(variance).toFixed(2)),
    };
  };

  const interpret = (mean: number): string => {
    if (mean >= 4.51) return 'พึงพอใจมากที่สุด';
    if (mean >= 3.51) return 'พึงพอใจมาก';
    if (mean >= 2.51) return 'พึงพอใจปานกลาง';
    if (mean >= 1.51) return 'ไม่พึงพอใจ';
    return 'ไม่พึงพอใจที่สุด';
  };

  const itemStats: Record<number, { mean: number; sd: number; label: string }> = {};
  for (let i = 1; i <= 15; i++) {
    const vals = submissions.map((s) => s.scores[i]).filter((v) => typeof v === 'number');
    const { mean, sd } = calcMeanSD(vals);
    itemStats[i] = { mean, sd, label: interpret(mean) };
  }

  const dimRanges: Array<{ key: string; title: string; items: number[] }> = [
    { key: 'usefulness', title: 'ด้านที่ 1 ความเป็นประโยชน์ของระบบ (System Usefulness)', items: [1, 2, 3, 4, 5] },
    { key: 'info', title: 'ด้านที่ 2 คุณภาพข้อมูล (Information Quality)', items: [6, 7, 8, 9, 10] },
    { key: 'interface', title: 'ด้านที่ 3 คุณภาพของการแสดงผล (Interface Quality)', items: [11, 12, 13, 14, 15] },
  ];

  const dimensionStats = dimRanges.map((dim) => {
    const vals = submissions.flatMap((s) =>
      dim.items.map((id) => s.scores[id]).filter((v) => typeof v === 'number')
    );
    const { mean, sd } = calcMeanSD(vals);
    return { ...dim, mean, sd, label: interpret(mean) };
  });

  const allVals = submissions.flatMap((s) =>
    Object.values(s.scores).filter((v) => typeof v === 'number')
  );
  const overall = calcMeanSD(allVals);

  return {
    count: submissions.length,
    itemStats,
    dimensionStats,
    overall: { ...overall, label: interpret(overall.mean) },
  };
}

export interface ShiftSafetyDeficit {
  day: number;
  shift: 'ช' | 'บ' | 'ด';
  shiftName: string;
  rnCount: number;
  minRN: number;
  medicCount: number;
  minMedic: number;
  naCount: number;
  minNA: number;
  totalCount: number;
  minTotal: number;
  reasons: string[];
}

export function checkRosterMinimumSafety(
  staff: StaffMember[],
  schedule: MonthSchedule,
  daysInMonth: number,
  criteria: ShiftCriteria,
  changedDays?: number[]
): ShiftSafetyDeficit[] {
  const activeStaff = staff.filter((s) => s.active);
  const changedSet = new Set(changedDays || []);
  const shiftDefs: Array<{ code: 'ช' | 'บ' | 'ด'; name: string }> = [
    { code: 'ช', name: 'เวรเช้า' },
    { code: 'บ', name: 'เวรบ่าย' },
    { code: 'ด', name: 'เวรดึก' },
  ];

  const deficits: ShiftSafetyDeficit[] = [];

  for (let d = 1; d <= daysInMonth; d++) {
    let dayHasAnyShift = false;
    const counts: Record<'ช' | 'บ' | 'ด', { rn: number; medic: number; na: number }> = {
      ช: { rn: 0, medic: 0, na: 0 },
      บ: { rn: 0, medic: 0, na: 0 },
      ด: { rn: 0, medic: 0, na: 0 },
    };

    for (const s of activeStaff) {
      const shifts = getShiftsInCode(schedule[s.id]?.[d]?.code);
      if (shifts.length > 0) dayHasAnyShift = true;
      for (const sh of shifts) {
        if (s.profession === 'RN') counts[sh].rn++;
        else if (s.profession === 'Paramedic' || s.profession === 'AEMT') counts[sh].medic++;
        else counts[sh].na++;
      }
    }

    if (!dayHasAnyShift && !changedSet.has(d)) {
      continue;
    }

    for (const { code, name } of shiftDefs) {
      const c = counts[code];
      const minRN = criteria.rn[code].total;
      const minMedic = criteria.paramedicAemt[code];
      const minNA = criteria.na[code];
      const minTotal = minRN + minMedic + minNA;
      const totalCount = c.rn + c.medic + c.na;

      const reasons: string[] = [];
      if (c.rn < minRN) reasons.push(`RN ${c.rn}/${minRN}`);
      if (c.medic < minMedic) reasons.push(`Para/AEMT ${c.medic}/${minMedic}`);
      if (c.na < minNA) reasons.push(`NA ${c.na}/${minNA}`);

      if (reasons.length > 0) {
        deficits.push({
          day: d,
          shift: code,
          shiftName: name,
          rnCount: c.rn,
          minRN,
          medicCount: c.medic,
          minMedic,
          naCount: c.na,
          minNA,
          totalCount,
          minTotal,
          reasons,
        });
      }
    }
  }

  if (changedSet.size > 0) {
    deficits.sort((a, b) => {
      const aChanged = changedSet.has(a.day) ? 0 : 1;
      const bChanged = changedSet.has(b.day) ? 0 : 1;
      if (aChanged !== bChanged) return aChanged - bChanged;
      return a.day - b.day;
    });
  }

  return deficits;
}

