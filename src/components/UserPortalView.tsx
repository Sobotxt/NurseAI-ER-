import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightLeft,
  Calendar,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileCheck2,
  Search,
  Send,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { StaffCalendarModal } from './StaffCalendarModal';
import type {
  AuthUser,
  MonthRecord,
  SecondaryDuty,
  ShiftCode,
  ShiftCriteria,
  ShiftRequest,
  ShiftRequestPriority,
  ShiftRequestStatus,
  ShiftRequestType,
  ShiftSwapRequest,
  ShiftSwapStatus,
  StaffMember,
  UnitWorkspace,
} from '../types/staffing';
import {
  canAcceptShiftSwap,
  canApproveShiftRequests,
  ROLE_META,
} from '../utils/rbac';
import {
  addMonthsToKey,
  canPerform1669,
  canPerformEMS,
  canPerformERRegistry,
  compareMonthDay,
  countRequestTotalDays,
  doesRequestCoverMonth,
  formatRequestDateRange,
  formatShiftDescription,
  formatStaffShortName,
  getBennerFromYears,
  getDaysInMonth,
  getRequestDaysInMonth,
  getShiftsInCode,
  getThaiPublicHolidayName,
  getWeekdayIndex,
  isLeaveCode,
  isWeekend,
  parseMonthKey,
  type RequestPolicyViolation,
  SHIFT_TIME_DEFINITIONS,
  THAI_MONTHS,
  THAI_MONTHS_SHORT,
  THAI_WEEKDAYS_SHORT,
  validateBuriramShiftRequestPolicy,
} from '../utils/optimizer';

interface UserPortalViewProps {
  currentUser: AuthUser;
  activeUnit: UnitWorkspace;
  activeMonth: MonthRecord;
  criteria: ShiftCriteria;
  shiftRequests: ShiftRequest[];
  shiftSwaps: ShiftSwapRequest[];
  onSelectMonth: (yearBE: number, monthIndex: number) => void;
  onCreateShiftRequest: (
    request: Omit<ShiftRequest, 'id' | 'status' | 'createdAt'>,
    notifyLineGroup: boolean
  ) => void;
  onCancelShiftRequest: (requestId: string) => void;
  onReviewShiftRequest: (
    requestId: string,
    decision: 'approved' | 'rejected',
    reviewerNote: string,
    applyImmediately: boolean
  ) => void;
  onApplyAllApprovedRequests: () => void;
  onCreateShiftSwap: (
    swap: Omit<ShiftSwapRequest, 'id' | 'status' | 'createdAt'>
  ) => void;
  onSchedulerExecuteSwap: (
    swapId: string,
    decision: 'accept' | 'reject',
    note?: string
  ) => void;
  onApproverDecideSwap: (
    swapId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => void;
}

const REQUEST_TYPE_LABELS: Record<ShiftRequestType, string> = {
  prefer_shift: 'ขอเวรที่ต้องการ',
  request_off: 'ขอวันหยุด (OFF)',
  request_vacation: 'ขอพักผ่อน',
  avoid_shift: 'ขอเลี่ยงเวร',
  request_leave: 'ขอลา / อบรม',
  prefer_duty: 'ขอปฏิบัติหน้าที่เสริม',
};

const SHIFT_PICK_OPTIONS: Array<{ code: ShiftCode; label: string; time: string }> = [
  { code: 'ช', label: 'เวรเช้า (ช)', time: '08:00-16:00 น.' },
  { code: 'บ', label: 'เวรบ่าย (บ)', time: '16:00-24:00 น.' },
  { code: 'ด', label: 'เวรดึก (ด)', time: '00:00-08:00 น.' },
  { code: 'ชบ', label: 'ควบเช้า–บ่าย (ชบ)', time: '08:00-24:00 น.' },
];

const LEAVE_PICK_OPTIONS: Array<{ code: ShiftCode; label: string }> = [
  { code: 'ล', label: 'ล — ลาพักผ่อน' },
  { code: 'ก', label: 'ก — ลากิจ' },
  { code: 'ปช', label: 'ปช — ประชุม / อบรม' },
  { code: 'ว', label: 'ว — วิทยากร' },
];

const QUICK_REASONS = [
  'ติดธุระครอบครัว',
  'นัดตรวจสุขภาพ / พบแพทย์',
  'อบรม / ประชุมวิชาการ',
  'ขอพักหลังลงเวรดึกต่อเนื่อง',
  'สลับเตรียมความพร้อมรับเวรวันหยุด',
];

function getShiftChipStyle(code?: ShiftCode): string {
  if (!code) {
    return 'border border-dashed border-slate-300 bg-slate-50 text-slate-500 dark:border-slate-700 dark:bg-slate-800/40 dark:text-slate-400';
  }
  switch (code) {
    case 'ด':
      return 'bg-blue-600 text-white';
    case 'ช':
      return 'bg-amber-400 text-amber-950';
    case 'บ':
      return 'bg-orange-500 text-white';
    case 'ชบ':
      return 'bg-orange-600 text-white';
    case 'ดบ':
    case 'ดช':
      return 'bg-indigo-600 text-white';
    case 'ป':
      return 'bg-red-100 text-red-800 dark:bg-red-950/70 dark:text-red-200';
    case 'ว':
      return 'bg-teal-100 text-teal-800 dark:bg-teal-950/70 dark:text-teal-200';
    case 'ปฐม':
      return 'bg-pink-500 text-white font-semibold';
    case 'ปช':
    case 'อบรม':
      return 'bg-sky-500 text-white font-semibold';
    case 'OFF':
      return 'bg-red-600 text-white font-semibold';
    default:
      return 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200';
  }
}

function getDutyTagStyle(duty?: SecondaryDuty): string {
  if (duty === 'RG') {
    return 'bg-cyan-100 text-cyan-800 dark:bg-cyan-950/80 dark:text-cyan-300';
  }
  if (duty === 'EMS') {
    return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300';
  }
  if (duty === '1669') {
    return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300';
  }
  if (duty === 'SV') {
    return 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-200';
  }
  return '';
}

function describeRequestDetail(req: ShiftRequest): string {
  switch (req.requestType) {
    case 'prefer_shift':
      return `ขอขึ้นเวร "${req.desiredShift || 'ช'}"`;
    case 'request_off':
      return 'ขอวันหยุด (OFF)';
    case 'request_vacation':
      return 'ขอพักผ่อน (ล)';
    case 'avoid_shift':
      return `ขอเลี่ยงเวร "${req.avoidedShift || 'ด'}"`;
    case 'request_leave': {
      const codeLabel = req.desiredShift === 'อบรม' ? 'ปช' : req.desiredShift || 'ล';
      return `ขอลา/ภารกิจ "${codeLabel}"`;
    }
    case 'prefer_duty':
      return `ขอหน้าที่ ${req.desiredDuty || 'EMS'} (เวร ${req.desiredShift || 'ช'})`;
  }
}

function getMonthLabel(monthKey: string): string {
  const { yearBE, monthIndex } = parseMonthKey(monthKey);
  return `${THAI_MONTHS[monthIndex]} ${yearBE}`;
}

export const UserPortalView: React.FC<UserPortalViewProps> = ({
  currentUser,
  activeUnit,
  activeMonth,
  criteria,
  shiftRequests,
  shiftSwaps,
  onSelectMonth,
  onCreateShiftRequest,
  onCancelShiftRequest,
  onReviewShiftRequest,
  onApplyAllApprovedRequests,
  onCreateShiftSwap,
  onSchedulerExecuteSwap,
  onApproverDecideSwap,
}) => {
  const activeStaff = useMemo(
    () => activeUnit.staff.filter((s) => s.active),
    [activeUnit.staff]
  );

  const canAcceptSwap = canAcceptShiftSwap(currentUser.role);
  const canApproveQueue = canApproveShiftRequests(currentUser.role);

  const [portalMode, setPortalMode] = useState<'staff' | 'scheduler_swap' | 'manager'>(() => {
    if (currentUser.role === 'approver') return 'manager';
    return 'staff';
  });
  const [selectedStaffId, setSelectedStaffId] = useState<string>(() => {
    if (currentUser.staffId && activeStaff.some((s) => s.id === currentUser.staffId)) {
      return currentUser.staffId;
    }
    const preferred = activeStaff.find((s) => s.id === 'rn-8') || activeStaff[0];
    return preferred?.id || '';
  });

  useEffect(() => {
    if (currentUser.staffId && activeStaff.some((s) => s.id === currentUser.staffId)) {
      setSelectedStaffId(currentUser.staffId);
    }
  }, [currentUser.staffId, activeStaff]);

  useEffect(() => {
    if (portalMode === 'manager' && !canApproveQueue) {
      setPortalMode('staff');
    } else if (portalMode === 'scheduler_swap' && !canAcceptSwap) {
      setPortalMode('staff');
    }
  }, [portalMode, canApproveQueue, canAcceptSwap]);

  const [staffSearch, setStaffSearch] = useState('');
  const [selectedDay, setSelectedDay] = useState<number>(22);
  const [teamShiftTab, setTeamShiftTab] = useState<'ช' | 'บ' | 'ด'>('ช');
  const [isCalendarWindowOpen, setIsCalendarWindowOpen] = useState(false);

  const requestFormRef = useRef<HTMLElement | null>(null);
  const swapSectionRef = useRef<HTMLElement | null>(null);

  // Shift Swap Form State (Level 1)
  const [swapDay, setSwapDay] = useState<number>(22);
  const [swapTargetStaffId, setSwapTargetStaffId] = useState<string>('');
  const [swapReason, setSwapReason] = useState<string>('');
  const [swapFilter, setSwapFilter] = useState<'all' | ShiftSwapStatus>('pending_peer');
  const [swapNotes, setSwapNotes] = useState<Record<string, string>>({});

  // Request Form State (Month & Day separated to support cross-month advance requests)
  const [startMonthKey, setStartMonthKey] = useState<string>(activeMonth.key);
  const [startDay, setStartDay] = useState<number>(22);
  const [endMonthKey, setEndMonthKey] = useState<string>(activeMonth.key);
  const [endDay, setEndDay] = useState<number>(22);
  const [requestType, setRequestType] = useState<ShiftRequestType>('request_off');
  const [desiredShift, setDesiredShift] = useState<ShiftCode>('ช');
  const [avoidedShift, setAvoidedShift] = useState<'ด' | 'ช' | 'บ'>('ด');
  const [desiredDuty, setDesiredDuty] = useState<SecondaryDuty>('EMS');
  const [priority, setPriority] = useState<ShiftRequestPriority>('hard');
  const [reason, setReason] = useState('');
  const [notifyLineGroup, setNotifyLineGroup] = useState(false);

  // History / Manager Filters
  const [myScope, setMyScope] = useState<'month' | 'all'>('month');
  const [myStatusFilter, setMyStatusFilter] = useState<'all' | ShiftRequestStatus>('all');
  const [managerScope, setManagerScope] = useState<'month' | 'all'>('month');
  const [managerStatusFilter, setManagerStatusFilter] = useState<'all' | ShiftRequestStatus>('pending');
  const [managerSearch, setManagerSearch] = useState('');
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [policyPopupViolations, setPolicyPopupViolations] = useState<
    RequestPolicyViolation[] | null
  >(null);

  const selectedStaff: StaffMember | undefined = useMemo(
    () => activeStaff.find((s) => s.id === selectedStaffId) || activeStaff[0],
    [activeStaff, selectedStaffId]
  );

  const filteredStaffOptions = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    if (!q) return activeStaff;
    return activeStaff.filter((s) => {
      const name = formatStaffShortName(s).toLowerCase();
      return name.includes(q) || s.profession.toLowerCase().includes(q);
    });
  }, [activeStaff, staffSearch]);

  const monthOptions = useMemo(() => {
    const keys = new Set<string>();
    const startKey = '2569-10';
    for (let i = 0; i <= 15; i++) {
      keys.add(addMonthsToKey(startKey, i));
    }
    keys.add(activeMonth.key);
    keys.add(startMonthKey);
    keys.add(endMonthKey);
    return Array.from(keys)
      .sort()
      .map((key) => {
        const { yearBE, monthIndex } = parseMonthKey(key);
        return {
          key,
          yearBE,
          monthIndex,
          label: `${THAI_MONTHS[monthIndex]} ${yearBE}`,
        };
      });
  }, [activeMonth.key, startMonthKey, endMonthKey]);

  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);
  const firstWeekday = getWeekdayIndex(activeMonth.yearBE, activeMonth.monthIndex, 1);

  const startMonthParsed = useMemo(() => parseMonthKey(startMonthKey), [startMonthKey]);
  const daysInStartMonth = getDaysInMonth(startMonthParsed.yearBE, startMonthParsed.monthIndex);
  const safeStartDay = Math.min(daysInStartMonth, Math.max(1, startDay));

  const safeEndMonthKey = endMonthKey < startMonthKey ? startMonthKey : endMonthKey;
  const endMonthParsed = useMemo(() => parseMonthKey(safeEndMonthKey), [safeEndMonthKey]);
  const daysInEndMonth = getDaysInMonth(endMonthParsed.yearBE, endMonthParsed.monthIndex);
  const minEndDayForMonth = safeEndMonthKey === startMonthKey ? safeStartDay : 1;
  const safeEndDay = Math.min(daysInEndMonth, Math.max(minEndDayForMonth, endDay));

  const safeSelectedDay = Math.min(daysInMonth, Math.max(1, selectedDay));

  const isCrossMonthForm = startMonthKey !== safeEndMonthKey;

  const previewRequestShape = useMemo<ShiftRequest>(
    () => ({
      id: 'preview',
      unitId: activeUnit.id,
      staffId: selectedStaff?.id || '',
      staffName: '',
      profession: selectedStaff?.profession || 'RN',
      monthKey: startMonthKey,
      endMonthKey: safeEndMonthKey,
      startDay: safeStartDay,
      endDay: safeEndDay,
      requestType,
      priority,
      reason: '',
      status: 'pending',
      createdAt: '',
    }),
    [activeUnit.id, selectedStaff, startMonthKey, safeEndMonthKey, safeStartDay, safeEndDay, requestType, priority]
  );

  const previewRangeText = useMemo(
    () => formatRequestDateRange(previewRequestShape),
    [previewRequestShape]
  );
  const previewTotalDays = useMemo(
    () => countRequestTotalDays(previewRequestShape),
    [previewRequestShape]
  );

  const allRequestsForUnit = useMemo(
    () => shiftRequests.filter((r) => r.unitId === activeUnit.id),
    [shiftRequests, activeUnit.id]
  );

  const monthRequestsForUnit = useMemo(
    () => allRequestsForUnit.filter((r) => doesRequestCoverMonth(r, activeMonth.key)),
    [allRequestsForUnit, activeMonth.key]
  );

  const pendingUnitCount = useMemo(
    () => allRequestsForUnit.filter((r) => r.status === 'pending').length,
    [allRequestsForUnit]
  );

  const unitSwaps = useMemo(
    () => shiftSwaps.filter((sw) => sw.unitId === activeUnit.id),
    [shiftSwaps, activeUnit.id]
  );

  const pendingPeerSwapCount = useMemo(
    () => unitSwaps.filter((sw) => sw.status === 'pending_peer').length,
    [unitSwaps]
  );

  const pendingApproveSwapCount = useMemo(
    () =>
      unitSwaps.filter(
        (sw) => sw.status === 'accepted_by_scheduler' || sw.status === 'pending_peer'
      ).length,
    [unitSwaps]
  );

  const mySwaps = useMemo(() => {
    if (!selectedStaff) return [];
    return unitSwaps.filter(
      (sw) => sw.requesterStaffId === selectedStaff.id || sw.targetStaffId === selectedStaff.id
    );
  }, [unitSwaps, selectedStaff]);

  const unappliedApprovedCount = useMemo(
    () =>
      monthRequestsForUnit.filter(
        (r) =>
          r.status === 'approved' &&
          !r.appliedToSchedule &&
          r.requestType !== 'avoid_shift'
      ).length,
    [monthRequestsForUnit]
  );

  const allMyRequests = useMemo(() => {
    if (!selectedStaff) return [];
    return allRequestsForUnit.filter((r) => r.staffId === selectedStaff.id);
  }, [allRequestsForUnit, selectedStaff]);

  const myMonthRequests = useMemo(() => {
    if (!selectedStaff) return [];
    return monthRequestsForUnit.filter((r) => r.staffId === selectedStaff.id);
  }, [monthRequestsForUnit, selectedStaff]);

  const scopedMyRequests = myScope === 'all' ? allMyRequests : myMonthRequests;

  const filteredMyRequests = useMemo(() => {
    if (myStatusFilter === 'all') return scopedMyRequests;
    return scopedMyRequests.filter((r) => r.status === myStatusFilter);
  }, [scopedMyRequests, myStatusFilter]);

  // Personal Monthly Metrics
  const personalStats = useMemo(() => {
    if (!selectedStaff) {
      return { total: 0, ด: 0, ช: 0, บ: 0, offDays: 0, leaveDays: 0, weekendShifts: 0 };
    }
    const row = activeMonth.schedule[selectedStaff.id] || {};
    let total = 0;
    let ด = 0;
    let ช = 0;
    let บ = 0;
    let offDays = 0;
    let leaveDays = 0;
    let weekendShifts = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const code = row[d]?.code || '';
      const shifts = getShiftsInCode(code);
      if (shifts.length === 0) {
        if (isLeaveCode(code)) leaveDays++;
        else offDays++;
      } else {
        for (const sh of shifts) {
          total++;
          if (sh === 'ด') ด++;
          if (sh === 'ช') ช++;
          if (sh === 'บ') บ++;
          if (isWeekend(activeMonth.yearBE, activeMonth.monthIndex, d)) {
            weekendShifts++;
          }
        }
      }
    }
    return { total, ด, ช, บ, offDays, leaveDays, weekendShifts };
  }, [selectedStaff, activeMonth, daysInMonth]);

  // Requests mapped by day for the selected user's calendar (supports cross-month spans)
  const myRequestsByDay = useMemo(() => {
    const map: Record<number, ShiftRequest[]> = {};
    for (const req of myMonthRequests) {
      const covered = getRequestDaysInMonth(req, activeMonth.key, daysInMonth);
      for (const d of covered) {
        if (!map[d]) map[d] = [];
        map[d].push(req);
      }
    }
    return map;
  }, [myMonthRequests, activeMonth.key, daysInMonth]);

  // Team roster for the selected calendar date
  const selectedDayTeam = useMemo(() => {
    const byShift: Record<'ช' | 'บ' | 'ด', Array<{ member: StaffMember; duty?: SecondaryDuty; code: ShiftCode }>> = {
      ช: [],
      บ: [],
      ด: [],
    };
    for (const s of activeStaff) {
      const cell = activeMonth.schedule[s.id]?.[safeSelectedDay];
      if (!cell?.code) continue;
      const shifts = getShiftsInCode(cell.code);
      for (const sh of shifts) {
        byShift[sh].push({ member: s, duty: cell.duty, code: cell.code });
      }
    }
    return byShift;
  }, [activeStaff, activeMonth.schedule, safeSelectedDay]);

  const formPolicyViolations = useMemo(() => {
    if (!selectedStaff) return [];
    return validateBuriramShiftRequestPolicy({
      staffId: selectedStaff.id,
      startMonthKey,
      startDay: safeStartDay,
      endMonthKey: safeEndMonthKey,
      endDay: safeEndDay,
      requestType,
      desiredShift,
      monthsMap: activeUnit.months,
      existingRequests: allRequestsForUnit,
    });
  }, [
    selectedStaff,
    startMonthKey,
    safeStartDay,
    safeEndMonthKey,
    safeEndDay,
    requestType,
    desiredShift,
    activeUnit.months,
    allRequestsForUnit,
  ]);

  // Guardrail check for the form (reads schedules of startMonthKey & safeEndMonthKey)
  const formGuardrail = useMemo(() => {
    if (!selectedStaff) return null;
    if (formPolicyViolations.length > 0) {
      const first = formPolicyViolations[0];
      return {
        level: 'critical' as const,
        text: `${first.title}: ${first.details[0] || first.description}`,
      };
    }
    if (requestType === 'prefer_duty') {
      if (desiredDuty === 'RG' && !canPerformERRegistry(selectedStaff)) {
        return {
          level: 'warning' as const,
          text: `${formatStaffShortName(selectedStaff)} ยังไม่ได้เปิดสิทธิ์ ER Registry (RG) ในหน้าจัดการบุคลากร`,
        };
      }
      if (desiredDuty === 'EMS' && !canPerformEMS(selectedStaff)) {
        return {
          level: 'warning' as const,
          text: `${formatStaffShortName(selectedStaff)} ยังไม่ได้เปิดสิทธิ์ปฏิบัติหน้าที่ EMS`,
        };
      }
      if (desiredDuty === '1669' && !canPerform1669(selectedStaff)) {
        return {
          level: 'warning' as const,
          text: `${formatStaffShortName(selectedStaff)} ยังไม่ได้เปิดสิทธิ์ปฏิบัติหน้าที่ศูนย์สั่งการ 1669`,
        };
      }
    }

    if (requestType === 'prefer_shift' || requestType === 'prefer_duty') {
      const startRow = activeUnit.months[startMonthKey]?.schedule[selectedStaff.id] || {};
      const endRow = activeUnit.months[safeEndMonthKey]?.schedule[selectedStaff.id] || {};
      const reqShifts = getShiftsInCode(desiredShift);

      if (reqShifts.includes('ด')) {
        const prevMonthKey = safeStartDay > 1 ? startMonthKey : addMonthsToKey(startMonthKey, -1);
        const prevParsed = parseMonthKey(prevMonthKey);
        const prevDay =
          safeStartDay > 1
            ? safeStartDay - 1
            : getDaysInMonth(prevParsed.yearBE, prevParsed.monthIndex);
        const prevRow = activeUnit.months[prevMonthKey]?.schedule[selectedStaff.id] || {};
        if (getShiftsInCode(prevRow[prevDay]?.code).includes('บ')) {
          return {
            level: 'critical' as const,
            text: `วันที่ ${prevDay} ${THAI_MONTHS_SHORT[prevParsed.monthIndex]} มีเวรบ่าย (บ) อยู่แล้ว — การขอเวรดึก (ด) ต่อทันทีจะเข้าข่ายเวรบ่ายต่อดึก (เวลาพัก < 8 ชม.)`,
          };
        }
      }

      if (reqShifts.includes('บ')) {
        const nextMonthKey =
          safeEndDay < daysInEndMonth ? safeEndMonthKey : addMonthsToKey(safeEndMonthKey, 1);
        const nextParsed = parseMonthKey(nextMonthKey);
        const nextDay = safeEndDay < daysInEndMonth ? safeEndDay + 1 : 1;
        const nextRow = activeUnit.months[nextMonthKey]?.schedule[selectedStaff.id] || {};
        if (getShiftsInCode(nextRow[nextDay]?.code).includes('ด')) {
          return {
            level: 'critical' as const,
            text: `วันที่ ${nextDay} ${THAI_MONTHS_SHORT[nextParsed.monthIndex]} มีเวรดึก (ด) อยู่แล้ว — การขอเวรบ่าย (บ) จะเข้าข่ายบ่ายต่อดึก`,
          };
        }
      }

      if (reqShifts.includes('ช') && safeStartDay > 1) {
        if (getShiftsInCode(startRow[safeStartDay - 1]?.code).includes('ด')) {
          return {
            level: 'warning' as const,
            text: `วันที่ ${safeStartDay - 1} มีเวรดึก (ด) — การขอเวรเช้า (ช) ต่อทันทีอาจทำให้พักผ่อนไม่เพียงพอ`,
          };
        }
      }
      void endRow;
    }

    const hasOverlap = allMyRequests.some((r) => {
      if (r.status === 'rejected') return false;
      const rEndM = r.endMonthKey || r.monthKey;
      return (
        compareMonthDay(r.monthKey, r.startDay, safeEndMonthKey, safeEndDay) <= 0 &&
        compareMonthDay(startMonthKey, safeStartDay, rEndM, r.endDay) <= 0
      );
    });
    if (hasOverlap) {
      return {
        level: 'info' as const,
        text: 'มีคำขอเวรในช่วงวันที่เลือกอยู่แล้ว หากส่งใหม่ระบบจะบันทึกเป็นคำขอเพิ่มเติมให้หัวหน้าเวรพิจารณา',
      };
    }

    return null;
  }, [
    selectedStaff,
    formPolicyViolations,
    requestType,
    desiredDuty,
    desiredShift,
    startMonthKey,
    safeStartDay,
    safeEndMonthKey,
    safeEndDay,
    daysInEndMonth,
    activeUnit.months,
    allMyRequests,
  ]);

  const handleStepMonth = (delta: number) => {
    const nextKey = addMonthsToKey(activeMonth.key, delta);
    const { yearBE, monthIndex } = parseMonthKey(nextKey);
    onSelectMonth(yearBE, monthIndex);
    setSelectedDay(1);
    setStartMonthKey(nextKey);
    setStartDay(1);
    setEndMonthKey(nextKey);
    setEndDay(1);
  };

  const handleCalendarDayClick = (day: number) => {
    setSelectedDay(day);
    setStartMonthKey(activeMonth.key);
    setStartDay(day);
    setEndMonthKey(activeMonth.key);
    setEndDay(day);
  };

  const handleQuickRequestFromCalendar = (monthKey: string, day: number) => {
    setSelectedDay(day);
    setStartMonthKey(monthKey);
    setStartDay(day);
    setEndMonthKey(monthKey);
    setEndDay(day);
    setIsCalendarWindowOpen(false);
    setTimeout(() => {
      requestFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const handleQuickSwapFromCalendar = (day: number) => {
    setSelectedDay(day);
    setSwapDay(day);
    setIsCalendarWindowOpen(false);
    setTimeout(() => {
      swapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };

  const handleChangeStartMonth = (nextStartMonth: string) => {
    const parsed = parseMonthKey(nextStartMonth);
    const maxDays = getDaysInMonth(parsed.yearBE, parsed.monthIndex);
    const clampedStartDay = Math.min(maxDays, Math.max(1, startDay));
    setStartMonthKey(nextStartMonth);
    setStartDay(clampedStartDay);

    if (compareMonthDay(nextStartMonth, clampedStartDay, safeEndMonthKey, safeEndDay) > 0) {
      setEndMonthKey(nextStartMonth);
      setEndDay(clampedStartDay);
    }
  };

  const handleChangeStartDay = (nextDay: number) => {
    setStartDay(nextDay);
    if (startMonthKey === activeMonth.key) {
      setSelectedDay(nextDay);
    }
    if (compareMonthDay(startMonthKey, nextDay, safeEndMonthKey, safeEndDay) > 0) {
      setEndMonthKey(startMonthKey);
      setEndDay(nextDay);
    }
  };

  const handleChangeEndMonth = (nextEndMonth: string) => {
    const normalizedEnd = nextEndMonth < startMonthKey ? startMonthKey : nextEndMonth;
    const parsed = parseMonthKey(normalizedEnd);
    const maxDays = getDaysInMonth(parsed.yearBE, parsed.monthIndex);
    const minDay = normalizedEnd === startMonthKey ? safeStartDay : 1;
    setEndMonthKey(normalizedEnd);
    setEndDay(Math.min(maxDays, Math.max(minDay, endDay)));
  };

  const handleSubmitRequest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStaff) return;

    if (formPolicyViolations.length > 0) {
      setPolicyPopupViolations(formPolicyViolations);
      return;
    }

    const cleanReason =
      reason.trim() ||
      (requestType === 'request_off'
        ? 'ขอวันหยุดประจำสัปดาห์ล่วงหน้า'
        : requestType === 'request_vacation'
        ? 'ขอลาพักผ่อนล่วงหน้า'
        : requestType === 'avoid_shift'
        ? `ขอเลี่ยงเวร ${avoidedShift}`
        : requestType === 'request_leave'
        ? `ขอ${desiredShift || 'ลาพักผ่อน'}ล่วงหน้า`
        : requestType === 'prefer_duty'
        ? `ขออาสาปฏิบัติหน้าที่ ${desiredDuty}`
        : `ขอขึ้นเวร ${desiredShift}`);

    const newReqPayload: Omit<ShiftRequest, 'id' | 'status' | 'createdAt'> = {
      unitId: activeUnit.id,
      staffId: selectedStaff.id,
      staffName: formatStaffShortName(selectedStaff),
      profession: selectedStaff.profession,
      monthKey: startMonthKey,
      endMonthKey: safeEndMonthKey,
      startDay: safeStartDay,
      endDay: safeEndDay,
      requestType,
      desiredShift:
        requestType === 'request_vacation'
          ? 'ล'
          : requestType === 'prefer_shift' ||
            requestType === 'request_leave' ||
            requestType === 'prefer_duty'
          ? desiredShift
          : undefined,
      avoidedShift: requestType === 'avoid_shift' ? avoidedShift : undefined,
      desiredDuty: requestType === 'prefer_duty' ? desiredDuty : undefined,
      priority,
      reason: cleanReason,
    };

    onCreateShiftRequest(newReqPayload, notifyLineGroup);

    // If the submitted request falls outside the currently viewed month, switch history scope to 'all' so user sees it immediately
    if (
      activeMonth.key < startMonthKey ||
      activeMonth.key > safeEndMonthKey
    ) {
      setMyScope('all');
    }

    setReason('');
    setNotifyLineGroup(false);
  };

  // Manager Queue list
  const scopedManagerRequests = managerScope === 'all' ? allRequestsForUnit : monthRequestsForUnit;

  const filteredManagerRequests = useMemo(() => {
    const q = managerSearch.trim().toLowerCase();
    return scopedManagerRequests.filter((r) => {
      if (managerStatusFilter !== 'all' && r.status !== managerStatusFilter) return false;
      if (q) {
        return (
          r.staffName.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q) ||
          r.profession.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [scopedManagerRequests, managerStatusFilter, managerSearch]);

  const getShiftCoverageOnDay = (day: number) => {
    const counts = { ช: 0, บ: 0, ด: 0 };
    for (const s of activeStaff) {
      const shs = getShiftsInCode(activeMonth.schedule[s.id]?.[day]?.code);
      for (const sh of shs) counts[sh]++;
    }
    const targetCh = criteria.rn.ช.total + criteria.paramedicAemt.ช + criteria.na.ช;
    const targetB = criteria.rn.บ.total + criteria.paramedicAemt.บ + criteria.na.บ;
    const targetD = criteria.rn.ด.total + criteria.paramedicAemt.ด + criteria.na.ด;
    return { counts, targets: { ช: targetCh, บ: targetB, ด: targetD } };
  };

  const getStaffTotalShifts = (staffId: string) => {
    let total = 0;
    const row = activeMonth.schedule[staffId] || {};
    for (let d = 1; d <= daysInMonth; d++) {
      total += getShiftsInCode(row[d]?.code).length;
    }
    return total;
  };

  const calendarCells = useMemo(() => {
    const blanks = Array.from({ length: firstWeekday }, () => null as number | null);
    const days = Array.from({ length: daysInMonth }, (_, i) => i + 1);
    return [...blanks, ...days];
  }, [firstWeekday, daysInMonth]);

  const isNextMonthView = activeMonth.key > '2569-12';

  return (
    <div className="space-y-5">
      {/* Workspace Header Bar */}
      <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span>พอร์ทัลผู้ใช้งาน</span>
              <span aria-hidden="true">/</span>
              <span>{activeUnit.name}</span>
              <span aria-hidden="true">·</span>
              <span>ดูตารางเวรและยื่นคำขอเวรล่วงหน้า</span>
            </div>
            <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
              {portalMode === 'staff'
                ? 'ตารางเวรส่วนตัว คำขอเวร และขอแลกเวร'
                : portalMode === 'scheduler_swap'
                ? 'จัดการรับแลกเวรและปรับเปลี่ยนเวร (ระดับ 2)'
                : 'คิวอนุมัติคำขอเวรและแลกเวร (ระดับ 3)'}
            </h1>
          </div>

          {/* Segmented Mode Switcher + Month Picker */}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
              <button
                type="button"
                onClick={() => setPortalMode('staff')}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  portalMode === 'staff'
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                ดูเวร / ขอเวร / ขอแลกเวร ({myMonthRequests.length})
              </button>
              {canAcceptSwap && (
                <button
                  type="button"
                  onClick={() => setPortalMode('scheduler_swap')}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    portalMode === 'scheduler_swap'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>รับแลกเวร / ปรับเวร</span>
                  {pendingPeerSwapCount > 0 && (
                    <span className="rounded bg-sky-600 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-white">
                      {pendingPeerSwapCount}
                    </span>
                  )}
                </button>
              )}
              {canApproveQueue && (
                <button
                  type="button"
                  onClick={() => setPortalMode('manager')}
                  className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    portalMode === 'manager'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  <span>คิวอนุมัติเวร</span>
                  {pendingUnitCount + pendingApproveSwapCount > 0 && (
                    <span className="rounded bg-amber-500 px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-white">
                      {pendingUnitCount + pendingApproveSwapCount}
                    </span>
                  )}
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-1 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => handleStepMonth(-1)}
                aria-label="เดือนก่อนหน้า"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[120px] px-2 text-center font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                {THAI_MONTHS[activeMonth.monthIndex]} {activeMonth.yearBE}
              </span>
              <button
                type="button"
                onClick={() => handleStepMonth(1)}
                aria-label="เดือนถัดไป"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {portalMode === 'staff' && selectedStaff && (
              <button
                type="button"
                onClick={() => setIsCalendarWindowOpen(true)}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <CalendarDays className="h-4 w-4" />
                <span>เปิดหน้าต่างปฏิทินดูเวร</span>
              </button>
            )}

            {!isNextMonthView && (
              <button
                type="button"
                onClick={() => {
                  onSelectMonth(2570, 0);
                  setSelectedDay(1);
                  setStartDay(1);
                  setEndDay(1);
                }}
                className="h-9 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-900/60"
              >
                เปิดขอเวรเดือนหน้า (ม.ค. 2570)
              </button>
            )}
          </div>
        </div>

        {/* Staff Identity Switcher (Staff Mode) */}
        {portalMode === 'staff' && selectedStaff && (
          <div className="flex flex-col gap-3 border-t border-slate-100 pt-3.5 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                  placeholder="ค้นหาชื่อบุคลากร..."
                  className="h-9 w-44 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <select
                value={selectedStaff.id}
                onChange={(e) => setSelectedStaffId(e.target.value)}
                aria-label="เลือกผู้ใช้งาน"
                className="h-9 min-w-[230px] rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                {filteredStaffOptions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {formatStaffShortName(s)} ({s.profession} · {s.experienceYears} ปี)
                  </option>
                ))}
              </select>
            </div>

            {/* Clean Unboxed Metadata + Rectangular Duty Badges */}
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <span className="font-semibold text-slate-900 dark:text-white">
                {formatStaffShortName(selectedStaff)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{selectedStaff.profession}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                ประสบการณ์ {selectedStaff.experienceYears} ปี
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {selectedStaff.bennerLevel || getBennerFromYears(selectedStaff.experienceYears)}
              </span>
              {(canPerformERRegistry(selectedStaff) ||
                canPerformEMS(selectedStaff) ||
                canPerform1669(selectedStaff)) && (
                <>
                  <span aria-hidden="true">·</span>
                  <div className="flex items-center gap-1">
                    {canPerformERRegistry(selectedStaff) && (
                      <span className="rounded-[4px] bg-cyan-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300">
                        RG
                      </span>
                    )}
                    {canPerformEMS(selectedStaff) && (
                      <span className="rounded-[4px] bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300">
                        EMS
                      </span>
                    )}
                    {canPerform1669(selectedStaff) && (
                      <span className="rounded-[4px] bg-indigo-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300">
                        1669
                      </span>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* STAFF PORTAL MODE */}
      {portalMode === 'staff' && selectedStaff && (
        <>
          {/* 4-Column Personal KPI Strip */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                เวรปฏิบัติงานที่จัดแล้ว
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {personalStats.total}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">เวร</span>
              </div>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                ช {personalStats.ช} · บ {personalStats.บ} · ด {personalStats.ด}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                วันว่าง / วันหยุดและวันลา
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {personalStats.offDays + personalStats.leaveDays}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">วัน</span>
              </div>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                วันว่าง {personalStats.offDays} · วันลา/ภารกิจ {personalStats.leaveDays}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                เวรวันหยุดเสาร์–อาทิตย์
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                  {personalStats.weekendShifts}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">เวร</span>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                ประเมินความสมดุลวันหยุดอัตโนมัติ
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                คำขอเวรล่วงหน้าเดือนนี้
              </p>
              <div className="mt-1 flex items-baseline gap-2">
                <span className="font-mono text-2xl font-bold tabular-nums text-teal-700 dark:text-teal-400">
                  {myMonthRequests.length}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">รายการ</span>
              </div>
              <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                อนุมัติ {myMonthRequests.filter((r) => r.status === 'approved').length} · รอพิจารณา{' '}
                {myMonthRequests.filter((r) => r.status === 'pending').length}
              </p>
            </div>
          </div>

          {/* Main 2-Column Workspace */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* LEFT: Personal Monthly Calendar & Team Preview */}
            <div className="space-y-5 lg:col-span-7">
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
                <div className="mb-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                        ปฏิทินตารางเวรประจำเดือน {THAI_MONTHS[activeMonth.monthIndex]}{' '}
                        {activeMonth.yearBE}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        กดเลือกวันที่บนปฏิทินเพื่อดูเพื่อนร่วมเวรและกรอกคำขอเวรล่วงหน้าได้ทันที
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setIsCalendarWindowOpen(true)}
                      className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-900/60"
                    >
                      <CalendarDays className="h-3.5 w-3.5" />
                      <span>ขยายหน้าต่างปฏิทิน</span>
                    </button>
                  </div>

                  {/* Shift Legend & Time Explanation */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border border-slate-200/80 bg-slate-50/80 px-3 py-2 text-[11px] text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      คำอธิบายเวร:
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] bg-blue-600 text-[10px] font-semibold text-white">
                        ด
                      </span>
                      <span>
                        เวรดึก{' '}
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          00:00-08:00 น.
                        </span>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] bg-amber-400 text-[10px] font-semibold text-amber-950">
                        ช
                      </span>
                      <span>
                        เวรเช้า{' '}
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          08:00-16:00 น.
                        </span>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] bg-orange-500 text-[10px] font-semibold text-white">
                        บ
                      </span>
                      <span>
                        เวรบ่าย{' '}
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          16:00-24:00 น.
                        </span>
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span className="inline-block h-2.5 w-2.5 rounded-[2px] border border-teal-500 bg-teal-50 dark:bg-teal-950" />
                      มีคำขอเวร
                    </span>
                  </div>
                </div>

                {/* Weekday Headers */}
                <div className="grid grid-cols-7 gap-1.5 text-center text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {THAI_WEEKDAYS_SHORT.map((wd, idx) => (
                    <div
                      key={wd}
                      className={`py-1.5 ${
                        idx === 0 || idx === 6 ? 'text-rose-600 dark:text-rose-400' : ''
                      }`}
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                {/* Calendar Days Grid */}
                <div className="mt-1 grid grid-cols-7 gap-1.5">
                  {calendarCells.map((day, idx) => {
                    if (day === null) {
                      return (
                        <div
                          key={`blank-${idx}`}
                          className="min-h-[82px] rounded-lg bg-slate-50/50 dark:bg-slate-900/30"
                        />
                      );
                    }

                    const cell = activeMonth.schedule[selectedStaff.id]?.[day];
                    const dayReqs = myRequestsByDay[day] || [];
                    const isSelected = day === safeSelectedDay;
                    const inSelectedRange =
                      compareMonthDay(startMonthKey, safeStartDay, activeMonth.key, day) <= 0 &&
                      compareMonthDay(activeMonth.key, day, safeEndMonthKey, safeEndDay) <= 0;
                    const wknd = isWeekend(activeMonth.yearBE, activeMonth.monthIndex, day);
                    const holidayName = getThaiPublicHolidayName(
                      activeMonth.yearBE,
                      activeMonth.monthIndex,
                      day
                    );
                    const isDayOffHighlight = wknd || Boolean(holidayName);

                    return (
                      <button
                        key={day}
                        type="button"
                        onClick={() => handleCalendarDayClick(day)}
                        title={`วันที่ ${day} ${THAI_MONTHS[activeMonth.monthIndex]}${
                          holidayName ? ` (${holidayName})` : ''
                        } · ${formatShiftDescription(cell?.code)}`}
                        className={`flex min-h-[82px] flex-col justify-between rounded-lg border p-1.5 text-left transition-colors ${
                          isSelected
                            ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-600 dark:border-teal-400 dark:bg-teal-950/30 dark:ring-teal-400'
                            : inSelectedRange
                            ? 'border-teal-300 bg-teal-50/30 dark:border-teal-700 dark:bg-teal-950/15'
                            : isDayOffHighlight
                            ? 'border-slate-200 bg-rose-50/30 hover:border-slate-300 dark:border-slate-800 dark:bg-rose-950/10 dark:hover:border-slate-700'
                            : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900/60 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1">
                          <span
                            className={`font-mono text-xs font-semibold tabular-nums ${
                              isDayOffHighlight
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-700 dark:text-slate-200'
                            }`}
                          >
                            {day}
                          </span>
                          {holidayName && !cell?.duty && (
                            <span className="truncate rounded-[3px] bg-rose-100 px-1 py-0.5 text-[9px] font-medium leading-none text-rose-700 dark:bg-rose-950/70 dark:text-rose-300">
                              หยุด
                            </span>
                          )}
                          {cell?.duty && (
                            <span
                              className={`rounded-[3px] px-1 py-0.5 font-mono text-[9px] font-bold leading-none ${getDutyTagStyle(
                                cell.duty
                              )}`}
                            >
                              {cell.duty}
                            </span>
                          )}
                        </div>

                        <div className="my-1 flex flex-col gap-1">
                          <span
                            className={`inline-flex w-fit items-center rounded-[4px] px-1.5 py-0.5 font-mono text-[11px] font-semibold leading-tight ${getShiftChipStyle(
                              cell?.code
                            )}`}
                          >
                            {cell?.code ? (cell.code === 'อบรม' ? 'ปช' : cell.code) : 'OFF'}
                          </span>
                        </div>

                        {dayReqs.length > 0 ? (
                          <div className="w-full truncate font-mono text-[10px] font-medium">
                            {dayReqs[0].status === 'approved' && (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                ✓ {dayReqs[0].requestType === 'request_off' ? 'หยุด' : dayReqs[0].desiredShift || dayReqs[0].avoidedShift || 'อนุมัติ'}
                              </span>
                            )}
                            {dayReqs[0].status === 'pending' && (
                              <span className="text-amber-700 dark:text-amber-400">
                                รอตรวจ
                              </span>
                            )}
                            {dayReqs[0].status === 'rejected' && (
                              <span className="text-rose-600 dark:text-rose-400">
                                ไม่อนุมัติ
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="h-3.5" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Selected Date Team Roster Lookup */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      ทีมผู้ปฏิบัติงานประจำวันที่ {safeSelectedDay}{' '}
                      {THAI_MONTHS[activeMonth.monthIndex]} {activeMonth.yearBE}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {SHIFT_TIME_DEFINITIONS[teamShiftTab].label} · ตรวจสอบอัตรากำลังและเพื่อนร่วมเวรก่อนขอสลับหรือขอเวรล่วงหน้า
                    </p>
                  </div>

                  <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                    {(['ช', 'บ', 'ด'] as const).map((sh) => {
                      const shDef = SHIFT_TIME_DEFINITIONS[sh];
                      const count = selectedDayTeam[sh].length;
                      return (
                        <button
                          key={sh}
                          type="button"
                          onClick={() => setTeamShiftTab(sh)}
                          title={shDef.label}
                          className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            teamShiftTab === sh
                              ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                          }`}
                        >
                          {shDef.shortName} (<span className="font-mono tabular-nums">{count}</span>)
                        </button>
                      );
                    })}
                  </div>
                </div>

                {selectedDayTeam[teamShiftTab].length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    ยังไม่มีการจัดตาราง{SHIFT_TIME_DEFINITIONS[teamShiftTab].label}ในวันนี้ (เปิดให้ยื่นคำขอเวรล่วงหน้าได้)
                  </div>
                ) : (
                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {selectedDayTeam[teamShiftTab].map(({ member, duty, code }) => {
                      const isMe = member.id === selectedStaff.id;
                      return (
                        <div
                          key={`${member.id}-${teamShiftTab}`}
                          className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs ${
                            isMe
                              ? 'border-teal-300 bg-teal-50/60 dark:border-teal-800 dark:bg-teal-950/30'
                              : 'border-slate-100 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-900/50'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                              {formatStaffShortName(member)}
                              {isMe && ' (คุณ)'}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {member.profession} · {member.experienceYears} ปี
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            {duty && (
                              <span
                                className={`rounded-[3px] px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getDutyTagStyle(
                                  duty
                                )}`}
                              >
                                {duty}
                              </span>
                            )}
                            <span
                              className={`rounded-[4px] px-1.5 py-0.5 font-mono text-[11px] font-semibold ${getShiftChipStyle(
                                code
                              )}`}
                            >
                              {code}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Shift Swap Request Section (Available to Level 1+ Staff) */}
              <section
                ref={swapSectionRef}
                className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="flex items-center gap-2">
                    <ArrowRightLeft className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                        ขอแลกเวรกับเพื่อนร่วมงาน (Shift Swap)
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        คำขอแลกเวรจะถูกส่งให้ผู้จัดเวร (ระดับ 2) ตรวจสอบปรับเปลี่ยน และผู้อนุมัติเวร (ระดับ 3) พิจารณาขั้นสุดท้าย
                      </p>
                    </div>
                  </div>
                  <span
                    className={`rounded border px-2 py-0.5 text-[10px] font-semibold ${ROLE_META[currentUser.role].badgeClass}`}
                  >
                    {ROLE_META[currentUser.role].shortLabel}
                  </span>
                </div>

                {(() => {
                  const safeSwapDay = Math.min(daysInMonth, Math.max(1, swapDay));
                  const mySwapCode: ShiftCode =
                    activeMonth.schedule[selectedStaff.id]?.[safeSwapDay]?.code || 'OFF';
                  const swapCandidates = activeStaff.filter((s) => s.id !== selectedStaff.id);
                  const chosenTarget =
                    swapCandidates.find((s) => s.id === swapTargetStaffId) || swapCandidates[0];
                  const targetCode: ShiftCode = chosenTarget
                    ? activeMonth.schedule[chosenTarget.id]?.[safeSwapDay]?.code || 'OFF'
                    : 'OFF';

                  return (
                    <div className="mt-3 space-y-3">
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                            วันที่ขอแลก ({THAI_MONTHS_SHORT[activeMonth.monthIndex]} {activeMonth.yearBE})
                          </label>
                          <select
                            value={safeSwapDay}
                            onChange={(e) => setSwapDay(Number(e.target.value))}
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => {
                              const c = activeMonth.schedule[selectedStaff.id]?.[d]?.code || 'OFF';
                              return (
                                <option key={d} value={d}>
                                  วันที่ {d} (เวรของคุณ: {c})
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                            แลกเวรกับเพื่อนร่วมงาน
                          </label>
                          <select
                            value={chosenTarget?.id || ''}
                            onChange={(e) => setSwapTargetStaffId(e.target.value)}
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {swapCandidates.map((cand) => {
                              const candCode =
                                activeMonth.schedule[cand.id]?.[safeSwapDay]?.code || 'OFF';
                              return (
                                <option key={cand.id} value={cand.id}>
                                  {formatStaffShortName(cand)} ({cand.profession}) — วันที่ {safeSwapDay}: {candCode}
                                </option>
                              );
                            })}
                          </select>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {formatStaffShortName(selectedStaff)}:
                        </span>
                        <span className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${getShiftChipStyle(mySwapCode)}`}>
                          {mySwapCode}
                        </span>
                        <ArrowRightLeft className="h-3.5 w-3.5 text-slate-400" />
                        <span className="font-medium text-slate-700 dark:text-slate-300">
                          {chosenTarget ? formatStaffShortName(chosenTarget) : '-'}:
                        </span>
                        <span className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${getShiftChipStyle(targetCode)}`}>
                          {targetCode}
                        </span>
                      </div>

                      <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={swapReason}
                          onChange={(e) => setSwapReason(e.target.value)}
                          placeholder="เหตุผลในการขอแลกเวร เช่น สลับเวรติดธุระครอบครัว..."
                          className="h-9 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          disabled={!chosenTarget}
                          onClick={() => {
                            if (!chosenTarget) return;
                            onCreateShiftSwap({
                              unitId: activeUnit.id,
                              monthKey: activeMonth.key,
                              day: safeSwapDay,
                              requesterStaffId: selectedStaff.id,
                              requesterName: formatStaffShortName(selectedStaff),
                              requesterShift: mySwapCode,
                              targetStaffId: chosenTarget.id,
                              targetName: formatStaffShortName(chosenTarget),
                              targetShift: targetCode,
                              reason: swapReason.trim() || 'ขอสลับเวรตามความสมัครใจทั้งสองฝ่าย',
                            });
                            setSwapReason('');
                          }}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-teal-600 dark:hover:bg-teal-500"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" />
                          ยื่นคำขอแลกเวร
                        </button>
                      </div>

                      {mySwaps.length > 0 && (
                        <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2 dark:divide-slate-800 dark:border-slate-800">
                          {mySwaps.slice(0, 5).map((sw) => (
                            <div key={sw.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-xs">
                              <div>
                                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                  วันที่ {sw.day} {getMonthLabel(sw.monthKey)}
                                </span>
                                <span className="mx-1.5 text-slate-400">·</span>
                                <span className="text-slate-700 dark:text-slate-300">
                                  {sw.requesterName} ({sw.requesterShift || 'OFF'}) ⇄ {sw.targetName} ({sw.targetShift || 'OFF'})
                                </span>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {sw.reason}
                                </div>
                              </div>
                              <span
                                className={`rounded px-2 py-0.5 text-[10px] font-semibold ${
                                  sw.status === 'approved'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                    : sw.status === 'accepted_by_scheduler'
                                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                    : sw.status === 'rejected'
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                }`}
                              >
                                {sw.status === 'pending_peer'
                                  ? 'รอระดับ 2 รับแลกเวร'
                                  : sw.status === 'accepted_by_scheduler'
                                  ? 'รับแลกแล้ว · รอระดับ 3 อนุมัติ'
                                  : sw.status === 'approved'
                                  ? 'อนุมัติแลกเวรแล้ว'
                                  : 'ไม่อนุมัติ'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })()}
              </section>
            </div>

            {/* RIGHT: Advance Shift Request Form & Personal History */}
            <div className="space-y-5 lg:col-span-5">
              {/* Advance Request Form */}
              <section
                ref={requestFormRef}
                className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]"
              >
                <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                    ส่งคำขอเวรล่วงหน้า (Shift Request)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    คำขอที่ได้รับการอนุมัติจะถูกกันสิทธิ์ในระบบจัดเวรอัตโนมัติและตารางเวรทันที
                  </p>
                </div>

                <form onSubmit={handleSubmitRequest} className="mt-4 space-y-4">
                  {/* Separate Month & Date Range Selectors (Supports Cross-Month Requests) */}
                  <div className="space-y-3">
                    <div>
                      <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        เริ่มต้น
                      </span>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                            เดือนเริ่มต้น
                          </label>
                          <select
                            value={startMonthKey}
                            onChange={(e) => handleChangeStartMonth(e.target.value)}
                            aria-label="เดือนเริ่มต้น"
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {monthOptions.map((m) => (
                              <option key={m.key} value={m.key}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                            วันที่เริ่มต้น
                          </label>
                          <select
                            value={safeStartDay}
                            onChange={(e) => handleChangeStartDay(Number(e.target.value))}
                            aria-label="วันที่เริ่มต้น"
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {Array.from({ length: daysInStartMonth }, (_, i) => i + 1).map((d) => (
                              <option key={d} value={d}>
                                วันที่ {d} ({THAI_WEEKDAYS_SHORT[getWeekdayIndex(startMonthParsed.yearBE, startMonthParsed.monthIndex, d)]})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div>
                      <span className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        สิ้นสุด
                      </span>
                      <div className="grid grid-cols-2 gap-2.5">
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                            เดือนสิ้นสุด
                          </label>
                          <select
                            value={safeEndMonthKey}
                            onChange={(e) => handleChangeEndMonth(e.target.value)}
                            aria-label="เดือนสิ้นสุด"
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {monthOptions
                              .filter((m) => m.key >= startMonthKey)
                              .map((m) => (
                                <option key={m.key} value={m.key}>
                                  {m.label}
                                </option>
                              ))}
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                            วันที่สิ้นสุด
                          </label>
                          <select
                            value={safeEndDay}
                            onChange={(e) => setEndDay(Number(e.target.value))}
                            aria-label="วันที่สิ้นสุด"
                            className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          >
                            {Array.from(
                              { length: daysInEndMonth - minEndDayForMonth + 1 },
                              (_, i) => minEndDayForMonth + i
                            ).map((d) => (
                              <option key={d} value={d}>
                                วันที่ {d} ({THAI_WEEKDAYS_SHORT[getWeekdayIndex(endMonthParsed.yearBE, endMonthParsed.monthIndex, d)]})
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
                      <span>
                        ช่วงที่ขอ:{' '}
                        <strong className="font-mono tabular-nums text-slate-900 dark:text-white">
                          {previewRangeText}
                        </strong>
                      </span>
                      <span className="font-mono tabular-nums text-teal-700 dark:text-teal-400">
                        รวม {previewTotalDays} วัน{isCrossMonthForm ? ' · ขอข้ามเดือน' : ''}
                      </span>
                    </div>
                  </div>

                  {/* Request Type Segmented Control */}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      ประเภทคำขอ
                    </label>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {(Object.keys(REQUEST_TYPE_LABELS) as ShiftRequestType[]).map((rt) => (
                        <button
                          key={rt}
                          type="button"
                          onClick={() => {
                            setRequestType(rt);
                            if (rt === 'request_leave' && !LEAVE_PICK_OPTIONS.some((o) => o.code === desiredShift)) {
                              setDesiredShift('ล');
                            } else if (
                              (rt === 'prefer_shift' || rt === 'prefer_duty') &&
                              isLeaveCode(desiredShift)
                            ) {
                              setDesiredShift('ช');
                            }
                          }}
                          className={`whitespace-nowrap rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors ${
                            requestType === rt
                              ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-300'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800'
                          }`}
                        >
                          {REQUEST_TYPE_LABELS[rt]}
                        </button>
                      ))}
                    </div>
                  </div>

                  {requestType === 'request_vacation' && (
                    <div className="space-y-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300">
                      <p>
                        ระบบจะบันทึกเป็นคำขอ{' '}
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          ล (ลาพักผ่อน)
                        </span>{' '}
                        และกันสิทธิ์ไม่ให้จัดเวรในช่วงวันที่เลือกเมื่อได้รับการอนุมัติ
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        ข้อตกลงกลุ่มภารกิจด้านการพยาบาล รพ.บุรีรัมย์: ขอพักผ่อนต้องไม่ตรงกับวันหยุด และขอหยุดติดต่อกันได้ไม่เกิน 4 วัน
                      </p>
                    </div>
                  )}

                  {/* Conditional Sub-Option */}
                  {requestType === 'prefer_shift' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        เวรที่ต้องการขึ้นปฏิบัติงาน
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        {SHIFT_PICK_OPTIONS.map((opt) => (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => setDesiredShift(opt.code)}
                            className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-colors ${
                              desiredShift === opt.code
                                ? 'border-teal-600 bg-teal-50 dark:border-teal-500 dark:bg-teal-950/40'
                                : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'
                            }`}
                          >
                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                              {opt.label}
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                              {opt.time}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {requestType === 'avoid_shift' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        ช่วงเวรที่ไม่สะดวกขึ้นปฏิบัติงาน
                      </label>
                      <div className="grid grid-cols-3 gap-2">
                        {(['ด', 'ช', 'บ'] as const).map((sh) => {
                          const shDef = SHIFT_TIME_DEFINITIONS[sh];
                          return (
                            <button
                              key={sh}
                              type="button"
                              onClick={() => setAvoidedShift(sh)}
                              className={`flex flex-col items-center rounded-lg border px-2.5 py-2 text-center transition-colors ${
                                avoidedShift === sh
                                  ? 'border-rose-500 bg-rose-50 text-rose-800 dark:border-rose-500 dark:bg-rose-950/40 dark:text-rose-200'
                                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                              }`}
                            >
                              <span className="text-xs font-semibold">
                                เลี่ยง{shDef.name} ({sh})
                              </span>
                              <span className="font-mono text-[10px] tabular-nums opacity-75">
                                {shDef.timeRange}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {requestType === 'request_leave' && (
                    <div>
                      <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                        ประเภทการลา / ภารกิจนอกหน่วย
                      </label>
                      <select
                        value={desiredShift}
                        onChange={(e) => setDesiredShift(e.target.value as ShiftCode)}
                        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                      >
                        {LEAVE_PICK_OPTIONS.map((opt) => (
                          <option key={opt.code} value={opt.code}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {requestType === 'prefer_duty' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          หน้าที่เสริมที่ขอรับผิดชอบ
                        </label>
                        <select
                          value={desiredDuty}
                          onChange={(e) => setDesiredDuty(e.target.value as SecondaryDuty)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="EMS">EMS (ทีมออกเหตุ)</option>
                          <option value="1669">1669 (ศูนย์สั่งการ)</option>
                          <option value="RG">RG (ER Registry)</option>
                          <option value="SV">SV (Service)</option>
                        </select>
                      </div>
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                          ช่วงเวร
                        </label>
                        <select
                          value={desiredShift}
                          onChange={(e) => setDesiredShift(e.target.value as ShiftCode)}
                          className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          <option value="ช">เวรเช้า (ช) · 08:00-16:00 น.</option>
                          <option value="บ">เวรบ่าย (บ) · 16:00-24:00 น.</option>
                          <option value="ด">เวรดึก (ด) · 00:00-08:00 น.</option>
                        </select>
                      </div>
                    </div>
                  )}

                  {/* Priority */}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      ระดับความจำเป็น
                    </label>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setPriority('hard')}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                          priority === 'hard'
                            ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        จำเป็นมาก (Hard Request)
                      </button>
                      <button
                        type="button"
                        onClick={() => setPriority('soft')}
                        className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                          priority === 'soft'
                            ? 'border-slate-900 bg-slate-900 text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                            : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                        }`}
                      >
                        ความต้องการทั่วไป (Soft)
                      </button>
                    </div>
                  </div>

                  {/* Reason & Quick Templates */}
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                      เหตุผล / รายละเอียดเพิ่มเติม
                    </label>
                    <textarea
                      rows={2}
                      value={reason}
                      onChange={(e) => setReason(e.target.value)}
                      placeholder="ระบุเหตุผลประกอบการพิจารณาของหัวหน้าเวร..."
                      className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {QUICK_REASONS.map((qr) => (
                        <button
                          key={qr}
                          type="button"
                          onClick={() => setReason(qr)}
                          className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                        >
                          {qr}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Guardrail Warning */}
                  {formGuardrail && (
                    <div
                      className={`flex items-start gap-2 rounded-lg border p-2.5 text-xs ${
                        formGuardrail.level === 'critical'
                          ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200'
                          : formGuardrail.level === 'warning'
                          ? 'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-200'
                          : 'border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900/70 dark:bg-sky-950/40 dark:text-sky-200'
                      }`}
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{formGuardrail.text}</span>
                    </div>
                  )}

                  {/* LINE Notify Option */}
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <input
                      type="checkbox"
                      checked={notifyLineGroup}
                      onChange={(e) => setNotifyLineGroup(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-600 focus:ring-teal-500"
                    />
                    <span>สร้างร่างข้อความ LINE แจ้งหัวหน้าเวรใน LineNotifyIntegration ด้วย</span>
                  </label>

                  <button
                    type="submit"
                    className="flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span className="truncate">
                      ส่งคำขอเวรล่วงหน้า ({previewRangeText})
                    </span>
                  </button>
                </form>
              </section>

              {/* My Request History */}
              <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
                <div className="flex flex-col gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                      สถานะคำขอของฉัน ({scopedMyRequests.length})
                    </h3>
                    <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setMyScope('month')}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                          myScope === 'month'
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                        }`}
                      >
                        เดือนนี้ ({myMonthRequests.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setMyScope('all')}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                          myScope === 'all'
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                        }`}
                      >
                        ทุกเดือน ({allMyRequests.length})
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 self-end rounded-lg bg-slate-100 p-0.5 dark:bg-slate-800">
                    {(
                      [
                        { id: 'all', label: 'ทั้งหมด' },
                        { id: 'pending', label: 'รอ' },
                        { id: 'approved', label: 'อนุมัติ' },
                        { id: 'rejected', label: 'ปฏิเสธ' },
                      ] as const
                    ).map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setMyStatusFilter(st.id)}
                        className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                          myStatusFilter === st.id
                            ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                            : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredMyRequests.length === 0 ? (
                  <div className="py-8 text-center">
                    <Calendar className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
                    <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                      ยังไม่มีคำขอเวรล่วงหน้าในหมวดนี้
                      {myScope === 'month' ? ` สำหรับเดือน ${getMonthLabel(activeMonth.key)}` : ''}
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredMyRequests.map((req) => {
                      const isSpanningMonths = Boolean(req.endMonthKey && req.endMonthKey !== req.monthKey);
                      return (
                      <div key={req.id} className="space-y-1.5 py-3">
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                              <span className="font-mono tabular-nums">
                                {formatRequestDateRange(req)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{describeRequestDetail(req)}</span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                              {countRequestTotalDays(req)} วัน{isSpanningMonths ? ' (ข้ามเดือน)' : ''} ·{' '}
                              {req.priority === 'hard' ? 'จำเป็นมาก' : 'ความต้องการทั่วไป'} · ส่งเมื่อ{' '}
                              <span className="font-mono tabular-nums">{req.createdAt}</span>
                            </p>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            {req.status === 'pending' && (
                              <>
                                <span className="inline-flex items-center gap-1 rounded-[4px] bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                                  <Clock className="h-3 w-3" />
                                  รอพิจารณา
                                </span>
                                <button
                                  type="button"
                                  onClick={() => onCancelShiftRequest(req.id)}
                                  title="ยกเลิกคำขอ"
                                  className="rounded-md p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50 dark:hover:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                            {req.status === 'approved' && (
                              <span className="inline-flex items-center gap-1 rounded-[4px] bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                                <CheckCircle2 className="h-3 w-3" />
                                อนุมัติแล้ว
                              </span>
                            )}
                            {req.status === 'rejected' && (
                              <span className="inline-flex items-center gap-1 rounded-[4px] bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                                <XCircle className="h-3 w-3" />
                                ไม่อนุมัติ
                              </span>
                            )}
                          </div>
                        </div>

                        <p className="text-xs text-slate-600 dark:text-slate-300">{req.reason}</p>

                        {req.reviewerNote && (
                          <p className="rounded-md bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                            หมายเหตุหัวหน้าเวร: {req.reviewerNote}
                          </p>
                        )}
                      </div>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}

      {/* SCHEDULER SHIFT SWAP MODE (LEVEL 2) */}
      {portalMode === 'scheduler_swap' && canAcceptSwap && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                คิวรับแลกเวรและปรับเปลี่ยนเวร (สิทธิ์ระดับ 2 · ผู้จัดเวร)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                เมื่อกด "รับแลกเวรและปรับตาราง" ระบบจะสลับช่องเวรระหว่างบุคลากรทั้งสองบนตารางจริงทันที และส่งต่อให้ผู้อนุมัติเวร (ระดับ 3) รับรองขั้นสุดท้าย
              </p>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
              {(
                [
                  { id: 'pending_peer', label: `รอรับแลกเวร (${unitSwaps.filter((s) => s.status === 'pending_peer').length})` },
                  { id: 'accepted_by_scheduler', label: `รับแลกแล้ว (${unitSwaps.filter((s) => s.status === 'accepted_by_scheduler').length})` },
                  { id: 'all', label: `ทั้งหมด (${unitSwaps.length})` },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSwapFilter(f.id)}
                  className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    swapFilter === f.id
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {(() => {
            const visibleSwaps = unitSwaps.filter((s) =>
              swapFilter === 'all' ? true : s.status === swapFilter
            );
            if (visibleSwaps.length === 0) {
              return (
                <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
                  ไม่มีรายการคำขอแลกเวรในสถานะที่เลือก
                </div>
              );
            }
            return (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleSwaps.map((sw) => {
                  const noteVal = swapNotes[sw.id] ?? sw.note ?? '';
                  return (
                    <div
                      key={sw.id}
                      className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                            วันที่ {sw.day} {getMonthLabel(sw.monthKey)}
                          </span>
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {sw.requesterName}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${getShiftChipStyle(sw.requesterShift)}`}>
                            {sw.requesterShift || 'OFF'}
                          </span>
                          <ArrowRightLeft className="h-3.5 w-3.5 text-slate-400" />
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {sw.targetName}
                          </span>
                          <span className={`rounded px-1.5 py-0.5 font-mono text-[11px] font-semibold ${getShiftChipStyle(sw.targetShift)}`}>
                            {sw.targetShift || 'OFF'}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          เหตุผล: {sw.reason} · ยื่นเมื่อ {sw.createdAt}
                        </p>
                      </div>

                      <div className="flex flex-col gap-2 lg:min-w-[340px]">
                        {sw.status === 'pending_peer' ? (
                          <>
                            <input
                              type="text"
                              value={noteVal}
                              onChange={(e) =>
                                setSwapNotes((prev) => ({ ...prev, [sw.id]: e.target.value }))
                              }
                              placeholder="บันทึกหมายเหตุการรับแลกเวร..."
                              className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                            />
                            <div className="flex flex-wrap items-center justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => onSchedulerExecuteSwap(sw.id, 'accept', noteVal)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                              >
                                <Check className="h-3.5 w-3.5" />
                                รับแลกเวรและปรับเปลี่ยนบนตาราง
                              </button>
                              <button
                                type="button"
                                onClick={() => onSchedulerExecuteSwap(sw.id, 'reject', noteVal)}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                              >
                                <X className="h-3.5 w-3.5" />
                                ปฏิเสธ
                              </button>
                            </div>
                          </>
                        ) : (
                          <div className="text-right text-xs">
                            <span
                              className={`inline-flex rounded px-2.5 py-1 font-semibold ${
                                sw.status === 'approved'
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                  : sw.status === 'accepted_by_scheduler'
                                  ? 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300'
                                  : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                              }`}
                            >
                              {sw.status === 'accepted_by_scheduler'
                                ? `รับแลกและปรับตารางแล้ว (${sw.acceptedBy || 'ผู้จัดเวร'}) · รอระดับ 3 อนุมัติ`
                                : sw.status === 'approved'
                                ? `อนุมัติขั้นสุดท้ายแล้ว (${sw.approvedBy || 'ผู้อนุมัติ'})`
                                : 'ไม่อนุมัติ'}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </section>
      )}

      {/* MANAGER APPROVAL QUEUE MODE (LEVEL 3 & 4) */}
      {portalMode === 'manager' && canApproveQueue && (
        <div className="space-y-5">
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
          <div className="flex flex-col gap-3 border-b border-slate-100 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  onClick={() => setManagerScope('month')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    managerScope === 'month'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  เดือนนี้ ({monthRequestsForUnit.length})
                </button>
                <button
                  type="button"
                  onClick={() => setManagerScope('all')}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    managerScope === 'all'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
                  }`}
                >
                  ทุกเดือน ({allRequestsForUnit.length})
                </button>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(
                  [
                    {
                      id: 'pending',
                      label: `รออนุมัติ (${scopedManagerRequests.filter((r) => r.status === 'pending').length})`,
                    },
                    { id: 'all', label: `ทั้งหมด (${scopedManagerRequests.length})` },
                    {
                      id: 'approved',
                      label: `อนุมัติแล้ว (${scopedManagerRequests.filter((r) => r.status === 'approved').length})`,
                    },
                    {
                      id: 'rejected',
                      label: `ไม่อนุมัติ (${scopedManagerRequests.filter((r) => r.status === 'rejected').length})`,
                    },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setManagerStatusFilter(f.id)}
                    className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      managerStatusFilter === f.id
                        ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={managerSearch}
                  onChange={(e) => setManagerSearch(e.target.value)}
                  placeholder="ค้นหาชื่อบุคลากร / เหตุผล..."
                  className="h-9 w-56 rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>

            {unappliedApprovedCount > 0 && (
              <button
                type="button"
                onClick={onApplyAllApprovedRequests}
                className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>
                  นำคำขอที่อนุมัติแล้วลงตารางเวร ({unappliedApprovedCount})
                </span>
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-slate-100 pb-3 text-[11px] text-slate-600 dark:border-slate-800 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">คำอธิบายเวร:</span>
            <span>
              <strong className="text-blue-700 dark:text-blue-400">ด</strong> เวรดึก{' '}
              <span className="font-mono tabular-nums">00:00-08:00 น.</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-amber-700 dark:text-amber-400">ช</strong> เวรเช้า{' '}
              <span className="font-mono tabular-nums">08:00-16:00 น.</span>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              <strong className="text-orange-700 dark:text-orange-400">บ</strong> เวรบ่าย{' '}
              <span className="font-mono tabular-nums">16:00-24:00 น.</span>
            </span>
          </div>

          {filteredManagerRequests.length === 0 ? (
            <div className="py-12 text-center">
              <Users className="mx-auto h-8 w-8 text-slate-300 dark:text-slate-600" />
              <p className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                ไม่มีรายการคำขอเวรล่วงหน้าในเงื่อนไขนี้
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                บุคลากรสามารถส่งคำขอจากหน้าต่างผู้ใช้งาน หรือสลับดูทุกเดือนได้จากตัวกรองด้านบน
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredManagerRequests.map((req) => {
                const coverageDay = doesRequestCoverMonth(req, activeMonth.key)
                  ? getRequestDaysInMonth(req, activeMonth.key, daysInMonth)[0] || req.startDay
                  : req.startDay;
                const coverage = getShiftCoverageOnDay(coverageDay);
                const requesterShifts = getStaffTotalShifts(req.staffId);
                const noteValue = reviewNotes[req.id] ?? req.reviewerNote ?? '';
                const canApplyToGrid = req.requestType !== 'avoid_shift';
                const isCross = Boolean(req.endMonthKey && req.endMonthKey !== req.monthKey);

                return (
                  <div
                    key={req.id}
                    className="flex flex-col gap-3 py-4 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="space-y-1.5 lg:max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="text-sm font-semibold text-slate-900 dark:text-white">
                          {req.staffName}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="text-slate-600 dark:text-slate-300">{req.profession}</span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          ขึ้นเวรเดือนนี้แล้ว {requesterShifts} กะ
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span
                          className={`font-medium ${
                            req.priority === 'hard'
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {req.priority === 'hard' ? 'จำเป็นมาก' : 'ทั่วไป'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded-[4px] bg-slate-100 px-2 py-0.5 font-mono font-semibold tabular-nums text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                          {formatRequestDateRange(req)}
                        </span>
                        <span className="font-semibold text-teal-700 dark:text-teal-400">
                          {describeRequestDetail(req)}
                        </span>
                        <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                          ({countRequestTotalDays(req)} วัน{isCross ? ' · ข้ามเดือน' : ''})
                        </span>
                        {req.appliedToSchedule && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400">
                            <UserCheck className="h-3 w-3" />
                            ลงตารางเวรแล้ว
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300">{req.reason}</p>

                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                        {doesRequestCoverMonth(req, activeMonth.key) && (
                          <>
                            <span>
                              อัตรากำลังวันที่ {coverageDay} ({THAI_MONTHS_SHORT[activeMonth.monthIndex]}): ช {coverage.counts.ช}/{coverage.targets.ช} · บ{' '}
                              {coverage.counts.บ}/{coverage.targets.บ} · ด {coverage.counts.ด}/{coverage.targets.ด}
                            </span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>ยื่นเมื่อ {req.createdAt}</span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 lg:min-w-[360px]">
                      {req.status === 'pending' ? (
                        <>
                          <input
                            type="text"
                            value={noteValue}
                            onChange={(e) =>
                              setReviewNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="ระบุหมายเหตุการพิจารณา (ถ้ามี)..."
                            className="h-8 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {canApplyToGrid && (
                              <button
                                type="button"
                                onClick={() =>
                                  onReviewShiftRequest(req.id, 'approved', noteValue, true)
                                }
                                className="flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                              >
                                <Check className="h-3.5 w-3.5" />
                                <span>อนุมัติและลงตาราง</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                onReviewShiftRequest(req.id, 'approved', noteValue, false)
                              }
                              className="flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-emerald-300 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              <ShieldAlert className="h-3.5 w-3.5" />
                              <span>อนุมัติไว้จัดเวรอัตโนมัติ</span>
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onReviewShiftRequest(req.id, 'rejected', noteValue, false)
                              }
                              className="flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>ไม่อนุมัติ</span>
                            </button>
                          </div>
                        </>
                      ) : (
                        <div className="flex flex-col items-start gap-1 lg:items-end">
                          {req.status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 rounded-[4px] bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              อนุมัติแล้ว {req.reviewedAt ? `· ${req.reviewedAt}` : ''}
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-[4px] bg-rose-100 px-2.5 py-1 text-xs font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                              <XCircle className="h-3.5 w-3.5" />
                              ไม่อนุมัติ {req.reviewedAt ? `· ${req.reviewedAt}` : ''}
                            </span>
                          )}
                          {req.reviewerNote && (
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              หมายเหตุ: {req.reviewerNote}
                            </p>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Level 3 Shift Swap Final Approval Queue */}
        <section className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]">
          <div className="border-b border-slate-100 pb-3 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              คิวอนุมัติการแลกเวรขั้นสุดท้าย (สิทธิ์ระดับ 3 · ผู้อนุมัติเวร)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              ตรวจสอบรายการรับแลกเวรที่ผู้จัดเวรปรับเปลี่ยนบนตารางแล้ว หรือพิจารณาอนุมัติ/ไม่อนุมัติขั้นสุดท้าย
            </p>
          </div>

          {unitSwaps.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              ยังไม่มีคำขอแลกเวรในหน่วยงานนี้
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {unitSwaps.map((sw) => {
                const noteVal = swapNotes[sw.id] ?? sw.note ?? '';
                const canDecide = sw.status === 'accepted_by_scheduler' || sw.status === 'pending_peer';
                return (
                  <div
                    key={sw.id}
                    className="flex flex-col gap-3 py-3.5 lg:flex-row lg:items-center lg:justify-between"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="rounded bg-slate-100 px-2 py-0.5 font-mono font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                          วันที่ {sw.day} {getMonthLabel(sw.monthKey)}
                        </span>
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {sw.requesterName} ({sw.requesterShift || 'OFF'}) ⇄ {sw.targetName} ({sw.targetShift || 'OFF'})
                        </span>
                        {sw.appliedToSchedule && (
                          <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-950/60 dark:text-sky-300">
                            ผู้จัดเวรปรับตารางแล้ว
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300">
                        เหตุผล: {sw.reason} {sw.acceptedBy ? `· รับแลกโดย: ${sw.acceptedBy}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {canDecide ? (
                        <>
                          <input
                            type="text"
                            value={noteVal}
                            onChange={(e) =>
                              setSwapNotes((prev) => ({ ...prev, [sw.id]: e.target.value }))
                            }
                            placeholder="หมายเหตุผู้อนุมัติ..."
                            className="h-8 w-44 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                          />
                          <button
                            type="button"
                            onClick={() => onApproverDecideSwap(sw.id, 'approved', noteVal)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600"
                          >
                            <Check className="h-3.5 w-3.5" />
                            อนุมัติแลกเวร
                          </button>
                          <button
                            type="button"
                            onClick={() => onApproverDecideSwap(sw.id, 'rejected', noteVal)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300"
                          >
                            <X className="h-3.5 w-3.5" />
                            ไม่อนุมัติ
                          </button>
                        </>
                      ) : (
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2.5 py-1 text-xs font-semibold ${
                            sw.status === 'approved'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          }`}
                        >
                          {sw.status === 'approved' ? (
                            <>
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              อนุมัติแลกเวรแล้ว {sw.approvedBy ? `โดย ${sw.approvedBy}` : ''}
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3.5 w-3.5" />
                              ไม่อนุมัติ
                            </>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
        </div>
      )}

      {/* Policy Violation Pop-up Modal (Buriram Nursing Department Rules) */}
      {policyPopupViolations && policyPopupViolations.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          onClick={() => setPolicyPopupViolations(null)}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="policy-popup-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-xl border border-rose-200 bg-white shadow-2xl dark:border-rose-900/70 dark:bg-[#111827]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-rose-100 bg-rose-50/90 px-5 py-4 dark:border-rose-900/60 dark:bg-rose-950/40">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-rose-600 text-white">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="policy-popup-title"
                    className="text-sm font-bold text-rose-950 dark:text-rose-100"
                  >
                    ไม่สามารถส่งคำขอได้ตามเงื่อนไขที่กำหนด
                  </h3>
                  <p className="mt-0.5 text-xs font-medium text-rose-700 dark:text-rose-300">
                    ข้อตกลงกลุ่มภารกิจด้านการพยาบาล โรงพยาบาลบุรีรัมย์
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPolicyPopupViolations(null)}
                aria-label="ปิดหน้าต่างแจ้งเตือน"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-rose-700 transition-colors hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-900/50"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-[60vh] space-y-3 overflow-y-auto px-5 py-4">
              {policyPopupViolations.map((violation) => (
                <div
                  key={violation.code}
                  className="rounded-lg border border-rose-200/80 bg-rose-50/40 p-3.5 dark:border-rose-900/50 dark:bg-rose-950/20"
                >
                  <p className="text-xs font-bold text-rose-900 dark:text-rose-200">
                    {violation.title}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                    {violation.description}
                  </p>
                  {violation.details.length > 0 && (
                    <ul className="mt-2 space-y-1 border-t border-rose-200/70 pt-2 text-[11px] text-rose-900 dark:border-rose-900/40 dark:text-rose-200">
                      {violation.details.map((line, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <span className="mt-0.5 text-rose-500">•</span>
                          <span>{line}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50 px-5 py-3 dark:border-slate-800 dark:bg-slate-900/60">
              <button
                type="button"
                onClick={() => setPolicyPopupViolations(null)}
                className="h-9 rounded-lg bg-rose-600 px-4 text-xs font-semibold text-white transition-colors hover:bg-rose-700 dark:bg-rose-600 dark:hover:bg-rose-500"
              >
                รับทราบ และแก้ไขวันที่
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Dedicated Full-Window Calendar Shift Viewer (Level 1+ Staff) */}
      {selectedStaff && (
        <StaffCalendarModal
          isOpen={isCalendarWindowOpen}
          onClose={() => setIsCalendarWindowOpen(false)}
          currentUser={currentUser}
          activeUnit={activeUnit}
          activeMonth={activeMonth}
          activeStaff={activeStaff}
          selectedStaff={selectedStaff}
          onSelectStaffId={setSelectedStaffId}
          selectedDay={safeSelectedDay}
          onSelectDay={setSelectedDay}
          onStepMonth={handleStepMonth}
          onSelectMonth={onSelectMonth}
          myRequestsByDay={myRequestsByDay}
          mySwaps={mySwaps}
          onQuickRequestForDay={handleQuickRequestFromCalendar}
          onQuickSwapForDay={handleQuickSwapFromCalendar}
        />
      )}
    </div>
  );
};
