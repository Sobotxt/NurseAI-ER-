import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightLeft,
  Calendar,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Send,
  Sparkles,
  UserCheck,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  AuthUser,
  MonthRecord,
  SecondaryDuty,
  ShiftCode,
  ShiftRequest,
  ShiftSwapRequest,
  StaffMember,
  UnitWorkspace,
} from '../types/staffing';
import {
  formatShiftDescription,
  formatStaffShortName,
  getDaysInMonth,
  getShiftsInCode,
  getThaiPublicHolidayName,
  getWeekdayIndex,
  isLeaveCode,
  isWeekend,
  SHIFT_TIME_DEFINITIONS,
  THAI_MONTHS,
  THAI_MONTHS_SHORT,
} from '../utils/optimizer';

interface StaffCalendarModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: AuthUser;
  activeUnit: UnitWorkspace;
  activeMonth: MonthRecord;
  activeStaff: StaffMember[];
  selectedStaff: StaffMember;
  onSelectStaffId: (staffId: string) => void;
  selectedDay: number;
  onSelectDay: (day: number) => void;
  onStepMonth: (delta: number) => void;
  onSelectMonth: (yearBE: number, monthIndex: number) => void;
  myRequestsByDay: Record<number, ShiftRequest[]>;
  mySwaps: ShiftSwapRequest[];
  onQuickRequestForDay: (monthKey: string, day: number) => void;
  onQuickSwapForDay: (day: number) => void;
}

type CalendarFilter = 'all' | 'working' | 'off_or_leave' | 'with_requests';

const THAI_WEEKDAYS_FULL = [
  'อาทิตย์',
  'จันทร์',
  'อังคาร',
  'พุธ',
  'พฤหัสบดี',
  'ศุกร์',
  'เสาร์',
];

const DUTY_DESCRIPTIONS: Record<Exclude<SecondaryDuty, ''>, string> = {
  RG: 'RG · ER Registry (บันทึกข้อมูล)',
  EMS: 'EMS · ทีมออกเหตุฉุกเฉิน',
  '1669': '1669 · ศูนย์รับแจ้งเหตุและสั่งการ',
  SV: 'SV · งานบริการ (Service)',
};

function getCalendarEventBarClass(code?: ShiftCode): string {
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
    case 'OFF':
      return 'bg-red-600 text-white';
    case 'ปช':
    case 'อบรม':
      return 'bg-sky-500 text-white';
    case 'ปฐม':
      return 'bg-pink-500 text-white';
    case 'ป':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/80 dark:text-rose-200';
    case 'ว':
      return 'bg-teal-100 text-teal-800 dark:bg-teal-950/80 dark:text-teal-200';
    case 'ล':
    case 'ก':
      return 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-100';
    default:
      return 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200';
  }
}

function getDutyBadgeClass(duty?: SecondaryDuty): string {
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

function getCompactEventLabel(code?: ShiftCode): { title: string; time?: string } {
  if (!code) return { title: 'ว่าง (ยังไม่ได้จัด)' };
  switch (code) {
    case 'ด':
      return { title: 'ด · เวรดึก', time: '00:00–08:00' };
    case 'ช':
      return { title: 'ช · เวรเช้า', time: '08:00–16:00' };
    case 'บ':
      return { title: 'บ · เวรบ่าย', time: '16:00–24:00' };
    case 'ชบ':
      return { title: 'ชบ · เช้า–บ่าย', time: '08:00–24:00' };
    case 'ดบ':
      return { title: 'ดบ · ดึก+บ่าย', time: '00–08, 16–24' };
    case 'ดช':
      return { title: 'ดช · ดึก–เช้า', time: '00:00–16:00' };
    case 'OFF':
      return { title: 'OFF · วันหยุด' };
    case 'ปช':
    case 'อบรม':
      return { title: 'ปช · ประชุม/อบรม' };
    case 'ปฐม':
      return { title: 'ปฐม · ปฐมพยาบาล' };
    case 'ล':
      return { title: 'ล · ลาพักผ่อน' };
    case 'ป':
      return { title: 'ป · ลาป่วย' };
    case 'ก':
      return { title: 'ก · ลากิจ' };
    case 'ว':
      return { title: 'ว · วิทยากร' };
    default:
      return { title: code };
  }
}

export const StaffCalendarModal: React.FC<StaffCalendarModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  activeUnit,
  activeMonth,
  activeStaff,
  selectedStaff,
  onSelectStaffId,
  selectedDay,
  onSelectDay,
  onStepMonth,
  onSelectMonth,
  myRequestsByDay,
  mySwaps,
  onQuickRequestForDay,
  onQuickSwapForDay,
}) => {
  const [calendarFilter, setCalendarFilter] = useState<CalendarFilter>('all');
  const [drawerShiftTab, setDrawerShiftTab] = useState<'ช' | 'บ' | 'ด'>('ช');

  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);
  const firstWeekday = getWeekdayIndex(activeMonth.yearBE, activeMonth.monthIndex, 1);
  const safeSelectedDay = Math.min(daysInMonth, Math.max(1, selectedDay));

  // Sync coworker shift tab to the selected staff's shift on the chosen day
  useEffect(() => {
    if (!isOpen) return;
    const cellCode = activeMonth.schedule[selectedStaff.id]?.[safeSelectedDay]?.code;
    const shifts = getShiftsInCode(cellCode);
    if (shifts.length > 0) {
      setDrawerShiftTab(shifts[0]);
    }
  }, [isOpen, selectedStaff.id, safeSelectedDay, activeMonth.schedule]);

  // Keyboard shortcuts inside calendar window (Esc to close, Left/Right arrows to move days)
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        onSelectDay(safeSelectedDay > 1 ? safeSelectedDay - 1 : daysInMonth);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        onSelectDay(safeSelectedDay < daysInMonth ? safeSelectedDay + 1 : 1);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose, onSelectDay, safeSelectedDay, daysInMonth]);

  const monthStats = useMemo(() => {
    const row = activeMonth.schedule[selectedStaff.id] || {};
    let total = 0;
    let ช = 0;
    let บ = 0;
    let ด = 0;
    let offCount = 0;
    let leaveOrTaskCount = 0;
    let weekendShifts = 0;

    for (let d = 1; d <= daysInMonth; d++) {
      const code = row[d]?.code || '';
      const shifts = getShiftsInCode(code);
      if (shifts.length === 0) {
        if (isLeaveCode(code) || code === 'ปช' || code === 'อบรม' || code === 'ปฐม') {
          leaveOrTaskCount++;
        } else {
          offCount++;
        }
      } else {
        for (const sh of shifts) {
          total++;
          if (sh === 'ช') ช++;
          if (sh === 'บ') บ++;
          if (sh === 'ด') ด++;
          if (isWeekend(activeMonth.yearBE, activeMonth.monthIndex, d)) {
            weekendShifts++;
          }
        }
      }
    }
    return { total, ช, บ, ด, offCount, leaveOrTaskCount, weekendShifts };
  }, [activeMonth, selectedStaff.id, daysInMonth]);

  const mySwapsByDay = useMemo(() => {
    const map: Record<number, ShiftSwapRequest[]> = {};
    for (const sw of mySwaps) {
      if (sw.monthKey !== activeMonth.key) continue;
      if (!map[sw.day]) map[sw.day] = [];
      map[sw.day].push(sw);
    }
    return map;
  }, [mySwaps, activeMonth.key]);

  const calendarGridCells = useMemo(() => {
    const cells: Array<{ day: number | null; key: string }> = [];
    for (let i = 0; i < firstWeekday; i++) {
      cells.push({ day: null, key: `pre-${i}` });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ day: d, key: `day-${d}` });
    }
    const trailing = (7 - (cells.length % 7)) % 7;
    for (let i = 0; i < trailing; i++) {
      cells.push({ day: null, key: `post-${i}` });
    }
    return cells;
  }, [firstWeekday, daysInMonth]);

  const selectedDayTeam = useMemo(() => {
    const byShift: Record<
      'ช' | 'บ' | 'ด',
      Array<{ member: StaffMember; duty?: SecondaryDuty; code: ShiftCode }>
    > = {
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

  if (!isOpen) return null;

  const selectedCell = activeMonth.schedule[selectedStaff.id]?.[safeSelectedDay];
  const selectedHolidayName = getThaiPublicHolidayName(
    activeMonth.yearBE,
    activeMonth.monthIndex,
    safeSelectedDay
  );
  const selectedWeekdayFull =
    THAI_WEEKDAYS_FULL[getWeekdayIndex(activeMonth.yearBE, activeMonth.monthIndex, safeSelectedDay)];
  const selectedDayRequests = myRequestsByDay[safeSelectedDay] || [];
  const selectedDaySwaps = mySwapsByDay[safeSelectedDay] || [];

  const linkedUserStaff = currentUser.staffId
    ? activeStaff.find((s) => s.id === currentUser.staffId)
    : undefined;
  const isViewingAnotherStaff =
    Boolean(linkedUserStaff) && linkedUserStaff?.id !== selectedStaff.id;

  const today = new Date();
  const realCurrentYearBE = today.getFullYear() + 543;
  const realCurrentMonthIndex = today.getMonth();
  const realCurrentDay = today.getDate();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-2 sm:p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-calendar-window-title"
        onClick={(e) => e.stopPropagation()}
        className="flex h-[94vh] w-full max-w-7xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0B1120]"
      >
        {/* Top Calendar Window Header */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 sm:px-6 dark:border-slate-800 dark:bg-[#0F172A]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-700 text-white dark:bg-teal-600">
              <CalendarDays className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>หน้าต่างดูเวรแบบปฏิทิน</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{activeUnit.name}</span>
                {activeMonth.approval?.status === 'approved' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-emerald-700 dark:text-emerald-400">
                      อนุมัติตารางเวรแล้ว
                    </span>
                  </>
                )}
              </div>
              <h2
                id="staff-calendar-window-title"
                className="truncate text-base font-bold tracking-tight text-slate-900 sm:text-lg dark:text-white"
              >
                ปฏิทินเวร {formatStaffShortName(selectedStaff)} · {THAI_MONTHS[activeMonth.monthIndex]}{' '}
                {activeMonth.yearBE}
              </h2>
            </div>
          </div>

          {/* Right Controls: Staff Switcher, Month Stepper, Close */}
          <div className="flex flex-wrap items-center gap-2">
            {isViewingAnotherStaff && linkedUserStaff && (
              <button
                type="button"
                onClick={() => onSelectStaffId(linkedUserStaff.id)}
                className="h-9 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-3 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300"
              >
                กลับไปดูเวรของฉัน
              </button>
            )}

            <select
              value={selectedStaff.id}
              onChange={(e) => onSelectStaffId(e.target.value)}
              aria-label="เลือกบุคลากรในปฏิทิน"
              className="h-9 max-w-[210px] rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs font-medium text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {activeStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatStaffShortName(s)} ({s.profession})
                </option>
              ))}
            </select>

            <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1 py-1 dark:border-slate-700 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => onStepMonth(-1)}
                aria-label="เดือนก่อนหน้า"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[116px] px-2 text-center font-mono text-xs font-semibold tabular-nums text-slate-900 dark:text-white">
                {THAI_MONTHS[activeMonth.monthIndex]} {activeMonth.yearBE}
              </span>
              <button
                type="button"
                onClick={() => onStepMonth(1)}
                aria-label="เดือนถัดไป"
                className="flex h-7 w-7 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-white hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            {activeMonth.key !== '2570-01' && (
              <button
                type="button"
                onClick={() => onSelectMonth(2570, 0)}
                className="hidden h-9 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:inline-flex sm:items-center dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                ม.ค. 2570
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดหน้าต่างปฏิทิน"
              className="flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <X className="h-4 w-4" />
              <span className="hidden sm:inline">ปิดหน้าต่าง</span>
            </button>
          </div>
        </header>

        {/* Summary Metrics & Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-4 py-2.5 sm:px-6 dark:border-slate-800 dark:bg-slate-900/60">
          {/* Unboxed Tabular Stats */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
            <span>
              ขึ้นเวรรวม{' '}
              <strong className="font-mono text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                {monthStats.total}
              </strong>{' '}
              เวร
            </span>
            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
              |
            </span>
            <span className="font-mono tabular-nums">
              เช้า <strong className="text-amber-700 dark:text-amber-400">{monthStats.ช}</strong> · บ่าย{' '}
              <strong className="text-orange-600 dark:text-orange-400">{monthStats.บ}</strong> · ดึก{' '}
              <strong className="text-blue-600 dark:text-blue-400">{monthStats.ด}</strong>
            </span>
            <span aria-hidden="true" className="hidden text-slate-300 sm:inline dark:text-slate-700">
              |
            </span>
            <span className="font-mono tabular-nums">
              หยุด/ว่าง <strong className="text-red-600 dark:text-red-400">{monthStats.offCount}</strong> วัน
              {monthStats.leaveOrTaskCount > 0 && (
                <>
                  {' '}
                  · ลา/ภารกิจ <strong>{monthStats.leaveOrTaskCount}</strong> วัน
                </>
              )}
            </span>
            <span aria-hidden="true" className="hidden text-slate-300 md:inline dark:text-slate-700">
              |
            </span>
            <span className="hidden font-mono tabular-nums md:inline">
              เสาร์–อาทิตย์ <strong>{monthStats.weekendShifts}</strong> เวร
            </span>
          </div>

          {/* Filter Mode */}
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800">
            {(
              [
                { id: 'all', label: 'ทั้งหมด' },
                { id: 'working', label: 'เฉพาะวันขึ้นเวร' },
                { id: 'off_or_leave', label: 'วันหยุด / ลา' },
                { id: 'with_requests', label: 'มีคำขอ / แลกเวร' },
              ] as const
            ).map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCalendarFilter(f.id)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  calendarFilter === f.id
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* Main Split Body: Full Calendar Grid + Right Day Detail Drawer */}
        <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-12">
          {/* Calendar Grid Column */}
          <div className="flex min-h-0 flex-col overflow-y-auto p-3 sm:p-5 lg:col-span-8 xl:col-span-9">
            {/* Compact Legend */}
            <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11px] text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-blue-600" />
                ด เวรดึก (00:00–08:00)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-amber-400" />
                ช เวรเช้า (08:00–16:00)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-orange-500" />
                บ เวรบ่าย (16:00–24:00)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-red-600" />
                OFF วันหยุด
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-sky-500" />
                ปช ประชุม/อบรม
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-[2px] bg-pink-500" />
                ปฐม ปฐมพยาบาล
              </span>
              <span className="ml-auto hidden text-[11px] text-slate-400 xl:inline">
                กดปุ่มลูกศร ◀ ▶ เพื่อเลื่อนดูรายวัน
              </span>
            </div>

            {/* Real Calendar Table Grid */}
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              {/* Weekday Header Row */}
              <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/90">
                {THAI_WEEKDAYS_FULL.map((wd, idx) => (
                  <div
                    key={wd}
                    className={`border-r border-slate-200 px-2 py-2 text-center text-xs font-semibold last:border-r-0 dark:border-slate-800 ${
                      idx === 0 || idx === 6
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <span className="hidden sm:inline">{wd}</span>
                    <span className="sm:hidden">{wd.slice(0, 2)}</span>
                  </div>
                ))}
              </div>

              {/* Calendar Day Cells */}
              <div className="grid grid-cols-7 bg-white dark:bg-[#0F172A]">
                {calendarGridCells.map(({ day, key }) => {
                  if (day === null) {
                    return (
                      <div
                        key={key}
                        className="min-h-[88px] border-b border-r border-slate-200/80 bg-slate-50/70 last:border-r-0 sm:min-h-[110px] dark:border-slate-800/80 dark:bg-slate-950/40"
                      />
                    );
                  }

                  const cell = activeMonth.schedule[selectedStaff.id]?.[day];
                  const code = cell?.code;
                  const shifts = getShiftsInCode(code);
                  const isWorking = shifts.length > 0;
                  const dayReqs = myRequestsByDay[day] || [];
                  const daySwaps = mySwapsByDay[day] || [];
                  const hasRequestsOrSwaps = dayReqs.length > 0 || daySwaps.length > 0;
                  const wknd = isWeekend(activeMonth.yearBE, activeMonth.monthIndex, day);
                  const holidayName = getThaiPublicHolidayName(
                    activeMonth.yearBE,
                    activeMonth.monthIndex,
                    day
                  );
                  const isSelected = day === safeSelectedDay;
                  const isToday =
                    activeMonth.yearBE === realCurrentYearBE &&
                    activeMonth.monthIndex === realCurrentMonthIndex &&
                    day === realCurrentDay;

                  const matchesFilter =
                    calendarFilter === 'all' ||
                    (calendarFilter === 'working' && isWorking) ||
                    (calendarFilter === 'off_or_leave' && !isWorking) ||
                    (calendarFilter === 'with_requests' && hasRequestsOrSwaps);

                  const eventInfo = getCompactEventLabel(code);

                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onSelectDay(day)}
                      className={`group relative flex min-h-[88px] flex-col justify-between border-b border-r border-slate-200/80 p-1.5 text-left transition-colors sm:min-h-[110px] sm:p-2 dark:border-slate-800/80 ${
                        isSelected
                          ? 'z-10 bg-teal-50/80 ring-2 ring-inset ring-teal-600 dark:bg-teal-950/35 dark:ring-teal-400'
                          : wknd || holidayName
                          ? 'bg-rose-50/25 hover:bg-rose-50/60 dark:bg-rose-950/10 dark:hover:bg-rose-950/25'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      } ${!matchesFilter ? 'opacity-30' : ''}`}
                    >
                      {/* Top row: Day number + Duty/Today */}
                      <div className="flex w-full items-start justify-between gap-1">
                        <div className="flex items-center gap-1">
                          <span
                            className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full px-1 font-mono text-xs font-bold tabular-nums ${
                              isSelected
                                ? 'bg-teal-700 text-white dark:bg-teal-500 dark:text-slate-950'
                                : isToday
                                ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900'
                                : wknd || holidayName
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {day}
                          </span>
                          {isToday && !isSelected && (
                            <span className="hidden text-[9px] font-semibold text-slate-600 sm:inline dark:text-slate-300">
                              วันนี้
                            </span>
                          )}
                        </div>

                        {cell?.duty && (
                          <span
                            className={`rounded-[3px] px-1 py-0.5 font-mono text-[9px] font-bold leading-none ${getDutyBadgeClass(
                              cell.duty
                            )}`}
                          >
                            {cell.duty}
                          </span>
                        )}
                      </div>

                      {/* Public Holiday Title */}
                      {holidayName && (
                        <p className="mt-0.5 w-full truncate text-[9px] font-medium leading-tight text-rose-600 sm:text-[10px] dark:text-rose-400">
                          {holidayName}
                        </p>
                      )}

                      {/* Calendar Event Bar */}
                      <div className="my-1 w-full">
                        <div
                          className={`w-full rounded-[5px] px-1.5 py-1 leading-tight ${getCalendarEventBarClass(
                            code
                          )}`}
                        >
                          <div className="truncate font-mono text-[10px] font-bold sm:text-[11px]">
                            {eventInfo.title}
                          </div>
                          {eventInfo.time && (
                            <div className="hidden truncate font-mono text-[9px] tabular-nums opacity-90 sm:block">
                              {eventInfo.time}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bottom Status / Request / Note Indicator */}
                      <div className="flex min-h-[14px] w-full items-center justify-between gap-1 text-[9px] sm:text-[10px]">
                        {dayReqs.length > 0 ? (
                          <span
                            className={`truncate font-medium ${
                              dayReqs[0].status === 'approved'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : dayReqs[0].status === 'pending'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {dayReqs[0].status === 'approved'
                              ? '✓ อนุมัติคำขอ'
                              : dayReqs[0].status === 'pending'
                              ? '⏳ รอพิจารณา'
                              : '✕ ไม่อนุมัติ'}
                          </span>
                        ) : daySwaps.length > 0 ? (
                          <span className="truncate font-medium text-sky-700 dark:text-sky-400">
                            ⇄ มีขอแลกเวร
                          </span>
                        ) : cell?.note ? (
                          <span className="truncate text-slate-500 dark:text-slate-400">
                            หมายเหตุ: {cell.note}
                          </span>
                        ) : (
                          <span />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right Day Detail Inspector Drawer */}
          <aside className="flex min-h-0 flex-col gap-4 overflow-y-auto border-t border-slate-200 bg-slate-50/70 p-4 sm:p-5 lg:col-span-4 lg:border-l lg:border-t-0 xl:col-span-3 dark:border-slate-800 dark:bg-slate-900/50">
            {/* Selected Date Title */}
            <div className="border-b border-slate-200 pb-3 dark:border-slate-800">
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                รายละเอียดประจำวัน
              </p>
              <h3 className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">
                วัน{selectedWeekdayFull}ที่ {safeSelectedDay} {THAI_MONTHS[activeMonth.monthIndex]}{' '}
                {activeMonth.yearBE}
              </h3>
              {selectedHolidayName && (
                <p className="mt-1 text-xs font-medium text-rose-600 dark:text-rose-400">
                  วันหยุดราชการ: {selectedHolidayName}
                </p>
              )}
            </div>

            {/* Selected Staff Shift Info */}
            <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0F172A]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  เวรของ {formatStaffShortName(selectedStaff)}
                </span>
                <span
                  className={`rounded-[5px] px-2 py-0.5 font-mono text-xs font-bold ${getCalendarEventBarClass(
                    selectedCell?.code
                  )}`}
                >
                  {selectedCell?.code ? (selectedCell.code === 'อบรม' ? 'ปช' : selectedCell.code) : 'ว่าง'}
                </span>
              </div>
              <p className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">
                {formatShiftDescription(selectedCell?.code)}
              </p>
              {selectedCell?.duty && (
                <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">
                  หน้าที่เสริม:{' '}
                  <span className="font-semibold">
                    {DUTY_DESCRIPTIONS[selectedCell.duty] || selectedCell.duty}
                  </span>
                </p>
              )}
              {selectedCell?.note && (
                <p className="mt-1.5 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                  บันทึก: {selectedCell.note}
                </p>
              )}

              {/* Quick Actions for Level 1 */}
              <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => onQuickRequestForDay(activeMonth.key, safeSelectedDay)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-2.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  <Send className="h-3.5 w-3.5" />
                  <span>ขอเวร/หยุดวันนี้</span>
                </button>
                <button
                  type="button"
                  onClick={() => onQuickSwapForDay(safeSelectedDay)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ArrowRightLeft className="h-3.5 w-3.5" />
                  <span>ขอแลกเวรวันนี้</span>
                </button>
              </div>
            </div>

            {/* Advance Requests & Swaps on Selected Day */}
            {(selectedDayRequests.length > 0 || selectedDaySwaps.length > 0) && (
              <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0F172A]">
                <h4 className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                  <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                  คำขอเวร / แลกเวรในวันนี้
                </h4>
                <div className="space-y-2">
                  {selectedDayRequests.map((req) => (
                    <div
                      key={req.id}
                      className="rounded-lg border border-slate-100 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {req.requestType === 'request_off'
                            ? 'ขอวันหยุด (OFF)'
                            : req.requestType === 'request_vacation'
                            ? 'ขอลาพักผ่อน'
                            : req.requestType === 'prefer_shift'
                            ? `ขอขึ้นเวร ${req.desiredShift}`
                            : req.requestType === 'avoid_shift'
                            ? `ขอเลี่ยงเวร ${req.avoidedShift}`
                            : `คำขอ ${req.desiredShift || ''}`}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 text-[10px] font-semibold ${
                            req.status === 'approved'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : req.status === 'pending'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-rose-600 dark:text-rose-400'
                          }`}
                        >
                          {req.status === 'approved' ? (
                            <>
                              <CheckCircle2 className="h-3 w-3" /> อนุมัติแล้ว
                            </>
                          ) : req.status === 'pending' ? (
                            <>
                              <Clock className="h-3 w-3" /> รอพิจารณา
                            </>
                          ) : (
                            <>
                              <XCircle className="h-3 w-3" /> ไม่อนุมัติ
                            </>
                          )}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                        {req.reason}
                      </p>
                    </div>
                  ))}
                  {selectedDaySwaps.map((sw) => (
                    <div
                      key={sw.id}
                      className="rounded-lg border border-sky-100 bg-sky-50/50 px-2.5 py-2 text-xs dark:border-sky-900/40 dark:bg-sky-950/20"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          แลกเวร: {sw.requesterName} ({sw.requesterShift || 'OFF'}) ⇄{' '}
                          {sw.targetName} ({sw.targetShift || 'OFF'})
                        </span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {sw.status === 'approved'
                          ? 'อนุมัติแลกเวรแล้ว'
                          : sw.status === 'accepted_by_scheduler'
                          ? 'ผู้จัดเวรรับแลกแล้ว · รออนุมัติ'
                          : sw.status === 'rejected'
                          ? 'ไม่อนุมัติ'
                          : 'รอผู้จัดเวรรับแลกเวร'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Coworkers on the Same Day */}
            <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-slate-200 bg-white p-3.5 dark:border-slate-800 dark:bg-[#0F172A]">
              <div className="flex items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-white">
                  <Users className="h-3.5 w-3.5 text-slate-500" />
                  เพื่อนร่วมเวรวันที่ {safeSelectedDay} {THAI_MONTHS_SHORT[activeMonth.monthIndex]}
                </h4>
              </div>

              <div className="mt-2.5 grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
                {(['ช', 'บ', 'ด'] as const).map((sh) => {
                  const def = SHIFT_TIME_DEFINITIONS[sh];
                  const count = selectedDayTeam[sh].length;
                  return (
                    <button
                      key={sh}
                      type="button"
                      onClick={() => setDrawerShiftTab(sh)}
                      className={`whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        drawerShiftTab === sh
                          ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-900 dark:text-white'
                          : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                      }`}
                    >
                      {def.shortName} (<span className="font-mono tabular-nums">{count}</span>)
                    </button>
                  );
                })}
              </div>

              <p className="mt-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {SHIFT_TIME_DEFINITIONS[drawerShiftTab].label}
              </p>

              <div className="mt-2 space-y-1.5 overflow-y-auto pr-0.5">
                {selectedDayTeam[drawerShiftTab].length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-400 dark:text-slate-500">
                    <Calendar className="mx-auto mb-1.5 h-5 w-5 opacity-60" />
                    ยังไม่มีผู้ปฏิบัติงานในกะนี้
                  </div>
                ) : (
                  selectedDayTeam[drawerShiftTab].map(({ member, duty, code }) => {
                    const isMe = member.id === selectedStaff.id;
                    return (
                      <div
                        key={`${member.id}-${drawerShiftTab}`}
                        className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                          isMe
                            ? 'border-teal-300 bg-teal-50/70 dark:border-teal-800 dark:bg-teal-950/30'
                            : 'border-slate-100 bg-slate-50/60 dark:border-slate-800 dark:bg-slate-900/40'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate font-medium text-slate-900 dark:text-slate-100">
                            {formatStaffShortName(member)}
                            {isMe && (
                              <span className="ml-1 inline-flex items-center gap-0.5 text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                                <UserCheck className="h-3 w-3" /> คุณ
                              </span>
                            )}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {member.profession} · {member.experienceYears} ปี
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {duty && (
                            <span
                              className={`rounded-[3px] px-1 py-0.5 font-mono text-[9px] font-bold ${getDutyBadgeClass(
                                duty
                              )}`}
                            >
                              {duty}
                            </span>
                          )}
                          <span
                            className={`rounded-[4px] px-1.5 py-0.5 font-mono text-[10px] font-semibold ${getCalendarEventBarClass(
                              code
                            )}`}
                          >
                            {code}
                          </span>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
};
