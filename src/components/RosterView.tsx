import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Download,
  FileDown,
  FileText,
  Gauge,
  Moon,
  Pencil,
  Plus,
  Printer,
  Redo2,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  SunMoon,
  Undo2,
  Upload,
  UserPlus,
  Users,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AuthUser,
  MonthRecord,
  OAReport,
  SecondaryDuty,
  ShiftCell,
  ShiftCode,
  ShiftCriteria,
  StaffMember,
  ThemeMode,
  UnitWorkspace,
} from '../types/staffing';
import {
  canApproveMonthlyRoster,
  canEditRosterSchedule,
  canManageStaffAndCriteria,
} from '../utils/rbac';
import {
  canPerform1669,
  canPerformEMS,
  canPerformERRegistry,
  checkRosterMinimumSafety,
  formatShiftDescription,
  formatStaffShortName,
  getBennerFromYears,
  getDaysInMonth,
  getShiftsInCode,
  getWeekdayIndex,
  isDoubleShift,
  isLeaveCode,
  isWeekend,
  SHIFT_TIME_DEFINITIONS,
  type ShiftSafetyDeficit,
  THAI_MONTHS,
  THAI_MONTHS_SHORT,
  THAI_WEEKDAYS_SHORT,
} from '../utils/optimizer';
import {
  ChecklistModal,
  CriteriaModal,
  OAResultsModal,
  ShiftCountsModal,
  StaffListModal,
} from './RosterModals';
import { MonthlyPdfReportModal } from './MonthlyPdfReportModal';
import { ErNoticeRosterPdfModal } from './ErNoticeRosterPdfModal';

interface RosterViewProps {
  units: UnitWorkspace[];
  activeUnit: UnitWorkspace;
  activeMonth: MonthRecord;
  oa: OAReport;
  currentUser: AuthUser;
  authToken: string | null;
  canUndo: boolean;
  canRedo: boolean;
  hasUnsavedChanges: boolean;
  themeMode: ThemeMode;
  onSelectUnit: (unitId: string) => void;
  onCreateUnit: (name: string, cloneFromCurrent: boolean) => void;
  onRenameUnit: (name: string) => void;
  onExportUnitJSON: () => void;
  onImportUnitJSON: (file: File) => void;
  onSelectMonth: (yearBE: number, monthIndex: number) => void;
  onUpdateCell: (staffId: string, day: number, cell: ShiftCell | null) => void;
  onUpdateStaff: (nextStaff: StaffMember[]) => void;
  onUpdateCriteria: (nextCriteria: ShiftCriteria) => void;
  onAutoFillRemaining: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onSave: () => void;
  onToggleMonthApproval: () => void;
  onToggleChecklist: (itemId: string) => void;
  onCycleTheme: () => void;
  statusBanner: string | null;
}

const SHIFT_OPTIONS: Array<{ code: ShiftCode; label: string; desc: string; style: string }> = [
  { code: 'ด', label: 'ด', desc: 'เวรดึก (00:00-08:00 น.)', style: 'bg-blue-600 text-white' },
  { code: 'ช', label: 'ช', desc: 'เวรเช้า (08:00-16:00 น.)', style: 'bg-amber-400 text-amber-950' },
  { code: 'บ', label: 'บ', desc: 'เวรบ่าย (16:00-24:00 น.)', style: 'bg-orange-500 text-white' },
  { code: 'ชบ', label: 'ชบ', desc: 'ควบเช้า–บ่าย (08:00-24:00)', style: 'bg-orange-600 text-white' },
  { code: 'ดบ', label: 'ดบ', desc: 'ควบดึก–บ่าย', style: 'bg-indigo-600 text-white' },
  { code: 'ล', label: 'ล', desc: 'ลาพักผ่อน', style: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200' },
  { code: 'ป', label: 'ป', desc: 'ลาป่วย', style: 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-200' },
  { code: 'ก', label: 'ก', desc: 'ลากิจ', style: 'bg-slate-200 text-slate-800 dark:bg-slate-700 dark:text-slate-200' },
  { code: 'ว', label: 'ว', desc: 'วิทยากร', style: 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-200' },
  { code: 'ปฐม', label: 'ปฐม', desc: 'ออกหน่วยปฐมพยาบาล', style: 'bg-pink-500 text-white font-semibold' },
  { code: 'ปช', label: 'ปช', desc: 'ประชุม / อบรม', style: 'bg-sky-500 text-white font-semibold' },
  { code: 'OFF', label: 'OFF', desc: 'วันหยุด (สีแดง · AI ไม่จัดทับ)', style: 'bg-red-600 text-white font-bold' },
  { code: '', label: 'ว่าง', desc: 'ล้างช่อง (ให้ AI จัดได้)', style: 'border border-slate-300 text-slate-600 dark:border-slate-600 dark:text-slate-300' },
];

const DUTY_OPTIONS: Array<{ duty: SecondaryDuty; label: string }> = [
  { duty: '', label: 'ไม่มีงานเสริม' },
  { duty: 'EMS', label: 'EMS (ทีม)' },
  { duty: '1669', label: '1669' },
  { duty: 'SV', label: 'SV (Service)' },
  { duty: 'RG', label: 'RG (Registry)' },
];

export const RosterView: React.FC<RosterViewProps> = ({
  units,
  activeUnit,
  activeMonth,
  oa,
  currentUser,
  authToken,
  canUndo,
  canRedo,
  hasUnsavedChanges,
  themeMode,
  onSelectUnit,
  onCreateUnit,
  onRenameUnit,
  onExportUnitJSON,
  onImportUnitJSON,
  onSelectMonth,
  onUpdateCell,
  onUpdateStaff,
  onUpdateCriteria,
  onAutoFillRemaining,
  onUndo,
  onRedo,
  onSave,
  onToggleMonthApproval,
  onToggleChecklist,
  onCycleTheme,
  statusBanner,
}) => {
  const canEditRoster = canEditRosterSchedule(currentUser.role);
  const canManageStaffCriteria = canManageStaffAndCriteria(currentUser.role);
  const canApproveMonth = canApproveMonthlyRoster(currentUser.role);
  const isMonthApproved = activeMonth.approval?.status === 'approved';
  const [unitMenuOpen, setUnitMenuOpen] = useState(false);
  const [monthMenuOpen, setMonthMenuOpen] = useState(false);
  const [pickerYearBE, setPickerYearBE] = useState(activeMonth.yearBE);
  const [activeModal, setActiveModal] = useState<
    null | 'staff' | 'staff-add' | 'criteria' | 'oa' | 'counts' | 'checklist' | 'pdf-report' | 'er-notice-pdf'
  >(null);
  const [erNoticePdfAction, setErNoticePdfAction] = useState<'preview' | 'download' | 'print'>('preview');
  const [unitNamePrompt, setUnitNamePrompt] = useState<{
    mode: 'new' | 'clone' | 'rename';
    value: string;
  } | null>(null);

  const [groupFilter, setGroupFilter] = useState<'ALL' | 'RN' | 'MEDIC' | 'NA'>('ALL');
  const [dutyFilter, setDutyFilter] = useState<'ALL' | 'RG' | 'EMS' | '1669'>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [offPaintMode, setOffPaintMode] = useState(false);
  const [selectedReadinessDay, setSelectedReadinessDay] = useState(1);
  const [editingCell, setEditingCell] = useState<{
    staffId: string;
    staffName: string;
    day: number;
    current: ShiftCell;
  } | null>(null);

  const [safetyToast, setSafetyToast] = useState<{
    id: number;
    deficits: ShiftSafetyDeficit[];
    prioritizedCount: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevStateRef = useRef<{
    unitId: string;
    monthKey: string;
    schedule: MonthRecord['schedule'];
    criteria: ShiftCriteria;
    staff: StaffMember[];
  } | null>(null);

  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);
  const daysArray = useMemo(() => Array.from({ length: daysInMonth }, (_, i) => i + 1), [daysInMonth]);
  const monthLabel = `${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`;
  const clampedReadinessDay = Math.min(Math.max(1, selectedReadinessDay), daysInMonth);

  const activeStaff = useMemo(() => activeUnit.staff.filter((s) => s.active), [activeUnit.staff]);
  const registryEligibleCount = useMemo(
    () => activeStaff.filter((s) => canPerformERRegistry(s)).length,
    [activeStaff]
  );
  const emsEligibleCount = useMemo(
    () => activeStaff.filter((s) => canPerformEMS(s)).length,
    [activeStaff]
  );
  const c1669EligibleCount = useMemo(
    () => activeStaff.filter((s) => canPerform1669(s)).length,
    [activeStaff]
  );

  // Check minimum safety criteria on every schedule / criteria / staff change
  useEffect(() => {
    const prev = prevStateRef.current;
    const nextSnapshot = {
      unitId: activeUnit.id,
      monthKey: activeMonth.key,
      schedule: activeMonth.schedule,
      criteria: activeUnit.criteria,
      staff: activeUnit.staff,
    };

    if (!prev || prev.unitId !== activeUnit.id || prev.monthKey !== activeMonth.key) {
      prevStateRef.current = nextSnapshot;
      setSafetyToast(null);
      return;
    }

    const hasChanged =
      prev.schedule !== activeMonth.schedule ||
      prev.criteria !== activeUnit.criteria ||
      prev.staff !== activeUnit.staff;

    prevStateRef.current = nextSnapshot;
    if (!hasChanged) return;

    const changedDays: number[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      let dayChanged = false;
      for (const s of activeStaff) {
        const oldCode = prev.schedule[s.id]?.[d]?.code || '';
        const newCode = activeMonth.schedule[s.id]?.[d]?.code || '';
        if (oldCode !== newCode) {
          dayChanged = true;
          break;
        }
      }
      if (dayChanged) changedDays.push(d);
    }

    const deficits = checkRosterMinimumSafety(
      activeUnit.staff,
      activeMonth.schedule,
      daysInMonth,
      activeUnit.criteria,
      changedDays
    );

    if (deficits.length > 0) {
      const changedSet = new Set(changedDays);
      const changedDeficits = deficits.filter((df) => changedSet.has(df.day));
      setSafetyToast({
        id: Date.now(),
        deficits,
        prioritizedCount: changedDeficits.length,
      });
    } else {
      setSafetyToast(null);
    }
  }, [activeUnit.id, activeUnit.staff, activeUnit.criteria, activeMonth.key, activeMonth.schedule, activeStaff, daysInMonth]);

  // Auto-dismiss Toast Notification after 8 seconds
  useEffect(() => {
    if (!safetyToast) return;
    const timer = window.setTimeout(() => setSafetyToast(null), 8000);
    return () => window.clearTimeout(timer);
  }, [safetyToast]);

  const staffGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const match = (s: StaffMember) => {
      if (dutyFilter === 'RG' && !canPerformERRegistry(s)) return false;
      if (dutyFilter === 'EMS' && !canPerformEMS(s)) return false;
      if (dutyFilter === '1669' && !canPerform1669(s)) return false;
      if (!q) return true;
      return `${s.prefix}${s.firstName} ${s.lastName} ${
        canPerformERRegistry(s) ? 'rg registry' : ''
      } ${canPerformEMS(s) ? 'ems' : ''} ${canPerform1669(s) ? '1669' : ''}`
        .toLowerCase()
        .includes(q);
    };

    const groups: Array<{ id: string; title: string; members: StaffMember[] }> = [];
    if (groupFilter === 'ALL' || groupFilter === 'RN') {
      groups.push({
        id: 'RN',
        title: 'พยาบาล ER',
        members: activeStaff.filter((s) => s.profession === 'RN' && match(s)),
      });
    }
    if (groupFilter === 'ALL' || groupFilter === 'MEDIC') {
      groups.push({
        id: 'MEDIC',
        title: 'Paramedic / AEMT',
        members: activeStaff.filter(
          (s) => (s.profession === 'Paramedic' || s.profession === 'AEMT') && match(s)
        ),
      });
    }
    if (groupFilter === 'ALL' || groupFilter === 'NA') {
      groups.push({
        id: 'NA',
        title: 'ผู้ช่วยเหลือคนไข้',
        members: activeStaff.filter((s) => s.profession === 'NA' && match(s)),
      });
    }
    return groups.filter((g) => g.members.length > 0);
  }, [activeStaff, groupFilter, dutyFilter, searchQuery]);

  // Daily headcount & capability readiness footer totals (Page 84 + EMS/1669/RG readiness)
  const dailyTotals = useMemo(() => {
    const result: Record<
      number,
      {
        rn: { ด: number; ช: number; บ: number };
        medic: { ด: number; ช: number; บ: number };
        na: { ด: number; ช: number; บ: number };
        ems: { ด: number; ช: number; บ: number };
        c1669: { ด: number; ช: number; บ: number };
        rg: { ด: number; ช: number; บ: number };
      }
    > = {};

    for (let d = 1; d <= daysInMonth; d++) {
      result[d] = {
        rn: { ด: 0, ช: 0, บ: 0 },
        medic: { ด: 0, ช: 0, บ: 0 },
        na: { ด: 0, ช: 0, บ: 0 },
        ems: { ด: 0, ช: 0, บ: 0 },
        c1669: { ด: 0, ช: 0, บ: 0 },
        rg: { ด: 0, ช: 0, บ: 0 },
      };
      for (const s of activeStaff) {
        const shifts = getShiftsInCode(activeMonth.schedule[s.id]?.[d]?.code);
        if (shifts.length === 0) continue;
        const canEms = canPerformEMS(s);
        const can1669 = canPerform1669(s);
        const canRg = canPerformERRegistry(s);
        for (const sh of shifts) {
          if (s.profession === 'RN') result[d].rn[sh]++;
          else if (s.profession === 'Paramedic' || s.profession === 'AEMT') result[d].medic[sh]++;
          else result[d].na[sh]++;

          if (canEms) result[d].ems[sh]++;
          if (can1669) result[d].c1669[sh]++;
          if (canRg) result[d].rg[sh]++;
        }
      }
    }
    return result;
  }, [activeStaff, activeMonth.schedule, daysInMonth]);

  const checklistDoneCount = Object.values(activeMonth.checklistDone || {}).filter(Boolean).length;

  const handleExportCSV = () => {
    const header = ['ลำดับ', 'ชื่อ-นามสกุล', 'วิชาชีพ', 'อายุงาน(ปี)', ...daysArray.map((d) => `${d}`), 'รวมเวร'];
    const lines = [header.join(',')];
    activeStaff.forEach((s, i) => {
      const row = activeMonth.schedule[s.id] || {};
      let total = 0;
      const dayCols = daysArray.map((d) => {
        const c = row[d];
        total += getShiftsInCode(c?.code).length;
        return c?.code ? `${c.code}${c.duty ? `(${c.duty})` : ''}` : '';
      });
      lines.push(
        [i + 1, `"${formatStaffShortName(s)}"`, s.profession, s.experienceYears, ...dayCols, total].join(',')
      );
    });
    const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ตารางเวร-${activeUnit.name}-${activeMonth.key}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const renderCellBadge = (cell?: ShiftCell, member?: StaffMember) => {
    if (!cell || !cell.code) return null;
    const code = cell.code;

    if (code === 'OFF') {
      return (
        <div className="flex h-full w-full items-center justify-center">
          <span className="inline-flex h-5 items-center justify-center rounded-[5px] bg-red-600 px-1.5 font-mono text-[10px] font-bold tracking-tight text-white shadow-2xs dark:bg-red-600">
            OFF
          </span>
        </div>
      );
    }

    if (code === 'ปช' || code === 'อบรม') {
      return (
        <div className="flex h-full w-full items-center justify-center">
          <span className="inline-flex h-5 items-center justify-center rounded-[5px] bg-sky-500 px-1.5 text-[10px] font-semibold leading-none text-white shadow-2xs dark:bg-sky-500">
            ปช
          </span>
        </div>
      );
    }

    if (code === 'ปฐม') {
      return (
        <div className="flex h-full w-full items-center justify-center">
          <span className="inline-flex h-5 items-center justify-center rounded-[5px] bg-pink-500 px-1 text-[9.5px] font-semibold leading-none text-white shadow-2xs dark:bg-pink-500">
            ปฐม
          </span>
        </div>
      );
    }

    if (isLeaveCode(code)) {
      return (
        <div className="leave-hatch flex h-full w-full flex-col items-center justify-center rounded-[5px] border border-slate-300/80 text-[10px] font-medium text-slate-600 dark:border-slate-700 dark:text-slate-300">
          <span>{code}</span>
        </div>
      );
    }

    let bg = 'bg-slate-600 text-white';
    if (code === 'ด') bg = 'bg-blue-600 text-white';
    else if (code === 'ช') bg = 'bg-amber-400 text-amber-950 font-semibold';
    else if (code === 'บ') bg = 'bg-orange-500 text-white';
    else if (isDoubleShift(code)) bg = 'bg-orange-600 text-white font-semibold';

    let dutyClass = 'text-slate-600 dark:text-slate-300';
    if (cell.duty === 'EMS') {
      dutyClass =
        member && !canPerformEMS(member)
          ? 'rounded-[3px] bg-red-100 px-1 text-red-700 dark:bg-red-950/70 dark:text-red-300'
          : 'rounded-[3px] bg-emerald-100 px-1 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300';
    } else if (cell.duty === '1669') {
      dutyClass =
        member && !canPerform1669(member)
          ? 'rounded-[3px] bg-red-100 px-1 text-red-700 dark:bg-red-950/70 dark:text-red-300'
          : 'rounded-[3px] bg-indigo-100 px-1 text-indigo-800 dark:bg-indigo-950/70 dark:text-indigo-300';
    } else if (cell.duty === 'RG') {
      dutyClass =
        member && !canPerformERRegistry(member)
          ? 'rounded-[3px] bg-red-100 px-1 text-red-700 dark:bg-red-950/70 dark:text-red-300'
          : 'rounded-[3px] bg-cyan-100 px-1 text-cyan-800 dark:bg-cyan-950/70 dark:text-cyan-300';
    }

    return (
      <div className="flex h-full w-full flex-col items-center justify-center">
        <span
          className={`flex h-5 w-6 items-center justify-center rounded-[5px] text-[11px] leading-none shadow-2xs ${bg}`}
        >
          {code}
        </span>
        {cell.duty && (
          <span
            className={`mt-0.5 font-mono text-[8.5px] font-bold leading-tight ${dutyClass}`}
          >
            {cell.duty}
          </span>
        )}
      </div>
    );
  };

  const themeLabel = themeMode === 'system' ? 'ตามระบบ' : themeMode === 'dark' ? 'โหมดมืด' : 'โหมดสว่าง';

  return (
    <div className="flex flex-col gap-4">
      {/* Workspace Toolbar (Directly matching Manual p.77-78) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-[#111827]">
        {/* Left group: Unit Selector + Month Selector */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Unit Dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setUnitMenuOpen((o) => !o);
                setMonthMenuOpen(false);
              }}
              className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <Building2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span className="text-slate-500 dark:text-slate-400">หน่วย</span>
              <span className="font-semibold">{activeUnit.name}</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {unitMenuOpen && (
              <div className="absolute left-0 z-40 mt-1.5 w-80 rounded-xl border border-slate-200 bg-white p-3 shadow-lg dark:border-slate-700 dark:bg-[#111827]">
                <div className="mb-2 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  เดือนที่บันทึกไว้ของ {activeUnit.name}
                </div>
                <div className="mb-3 flex flex-wrap gap-1.5">
                  {Object.values(activeUnit.months)
                    .sort((a, b) => a.key.localeCompare(b.key))
                    .map((m) => {
                      const isCur = m.key === activeMonth.key;
                      return (
                        <button
                          key={m.key}
                          type="button"
                          onClick={() => {
                            onSelectMonth(m.yearBE, m.monthIndex);
                            setUnitMenuOpen(false);
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            isCur
                              ? 'bg-teal-700 text-white dark:bg-teal-600'
                              : 'border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {THAI_MONTHS_SHORT[m.monthIndex]} {m.yearBE}
                        </button>
                      );
                    })}
                </div>

                <div className="mb-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  หน่วยทั้งหมด
                </div>
                <div className="mb-3 space-y-1">
                  {units.map((u) => {
                    const monthCount = Object.keys(u.months).length;
                    return (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => {
                          onSelectUnit(u.id);
                          setUnitMenuOpen(false);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors ${
                          u.id === activeUnit.id
                            ? 'bg-teal-50 font-semibold text-teal-800 dark:bg-teal-950/60 dark:text-teal-200'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        <span>{u.name}</span>
                        <span className="font-mono text-[11px] text-slate-400">
                          {monthCount} เดือน
                        </span>
                      </button>
                    );
                  })}
                </div>

                {canManageStaffCriteria && (
                  <div className="space-y-0.5 border-t border-slate-100 pt-2 text-xs dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setUnitNamePrompt({ mode: 'new', value: '' });
                        setUnitMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Plus className="h-3.5 w-3.5" /> สร้างหน่วยใหม่...
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUnitNamePrompt({ mode: 'clone', value: `${activeUnit.name} (สำเนา)` });
                        setUnitMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Copy className="h-3.5 w-3.5" /> บันทึกเป็นหน่วยใหม่ (คัดลอก)...
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setUnitNamePrompt({ mode: 'rename', value: activeUnit.name });
                        setUnitMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Pencil className="h-3.5 w-3.5" /> เปลี่ยนชื่อหน่วย...
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onExportUnitJSON();
                        setUnitMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Download className="h-3.5 w-3.5" /> ดาวน์โหลดไฟล์สำรองของหน่วยนี้ (.json)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        fileInputRef.current?.click();
                        setUnitMenuOpen(false);
                      }}
                      className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <Upload className="h-3.5 w-3.5" /> นำเข้าไฟล์หน่วย (.json)...
                    </button>
                  </div>
                )}
              </div>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onImportUnitJSON(f);
                e.target.value = '';
              }}
            />
          </div>

          {/* Month & Year Picker (Manual p.78) */}
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setPickerYearBE(activeMonth.yearBE);
                setMonthMenuOpen((o) => !o);
                setUnitMenuOpen(false);
              }}
              className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-100 dark:hover:bg-slate-800"
            >
              <Calendar className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
              <span className="text-slate-500 dark:text-slate-400">เดือนที่จัด</span>
              <span className="font-semibold tabular-nums">{monthLabel}</span>
              <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
            </button>

            {monthMenuOpen && (
              <div className="absolute left-0 z-40 mt-1.5 w-72 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg dark:border-slate-700 dark:bg-[#111827]">
                <div className="mb-3 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => setPickerYearBE((y) => y - 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="ปีก่อนหน้า"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    พ.ศ. {pickerYearBE}
                  </span>
                  <button
                    type="button"
                    onClick={() => setPickerYearBE((y) => y + 1)}
                    className="flex h-7 w-7 items-center justify-center rounded-md hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="ปีถัดไป"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {THAI_MONTHS.map((mName, idx) => {
                    const isSelected =
                      pickerYearBE === activeMonth.yearBE && idx === activeMonth.monthIndex;
                    const key = `${pickerYearBE}-${String(idx + 1).padStart(2, '0')}`;
                    const hasSaved = Boolean(activeUnit.months[key]);
                    return (
                      <button
                        key={mName}
                        type="button"
                        onClick={() => {
                          onSelectMonth(pickerYearBE, idx);
                          setMonthMenuOpen(false);
                        }}
                        className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                          isSelected
                            ? 'bg-teal-700 text-white dark:bg-teal-600'
                            : hasSaved
                            ? 'bg-teal-50 text-teal-900 hover:bg-teal-100 dark:bg-teal-950/50 dark:text-teal-200'
                            : 'text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
                        }`}
                      >
                        {mName}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* 5 Core Tool Buttons (Page 77) */}
          <div className="flex items-center gap-1 border-l border-slate-200 pl-2 dark:border-slate-800">
            {canManageStaffCriteria && (
              <>
                <button
                  type="button"
                  onClick={() => setActiveModal('staff')}
                  title="รายชื่อบุคลากร (นำเข้าจาก Excel ได้)"
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Users className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  <span className="hidden xl:inline">บุคลากร</span>
                  <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                    {activeStaff.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('staff-add')}
                  title="เพิ่มรายชื่อเจ้าหน้าที่ใหม่เข้าสู่ตารางเวร"
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-50 px-2.5 text-xs font-semibold text-teal-800 ring-1 ring-teal-200 transition-colors hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-200 dark:ring-teal-800/70 dark:hover:bg-teal-900/60"
                >
                  <UserPlus className="h-3.5 w-3.5 text-teal-700 dark:text-teal-300" />
                  <span className="hidden sm:inline">เพิ่มเจ้าหน้าที่</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveModal('criteria')}
                  title="ตั้งค่าเกณฑ์จำนวนคนและอายุงานขั้นต่ำ"
                  className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <SlidersHorizontal className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                  <span className="hidden xl:inline">เกณฑ์เวร</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => setActiveModal('oa')}
              title="ผลการจัด (OA) — ตรวจกฎบังคับและความสมดุล"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <Gauge
                className={`h-4 w-4 ${
                  oa.hardRuleViolations > 0
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-teal-600 dark:text-teal-400'
                }`}
              />
              <span className="hidden xl:inline">ผล OA</span>
              {oa.issues.length > 0 && (
                <span className="font-mono text-[11px] font-semibold tabular-nums text-red-600 dark:text-red-400">
                  {oa.issues.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveModal('counts')}
              title="กราฟจำนวนเวรต่อคน"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <BarChart3 className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span className="hidden xl:inline">จำนวนเวร</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveModal('checklist')}
              title="รายการตรวจสอบก่อนเผยแพร่และส่งออก CSV"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <ClipboardCheck className="h-4 w-4 text-slate-500 dark:text-slate-400" />
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                {checklistDoneCount}/8
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveModal('pdf-report')}
              title="รายงานสรุปภาระงานรายเดือนและจำนวนเวร ด/ช/บ แบบ PDF สำหรับพิมพ์"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-teal-500 dark:hover:bg-teal-950/50 dark:hover:text-teal-200"
            >
              <FileText className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span className="hidden sm:inline">รายงาน PDF</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setErNoticePdfAction('download');
                setActiveModal('er-notice-pdf');
              }}
              title="ดาวน์โหลดตารางเวรประจำเดือนเป็นไฟล์ PDF รูปแบบ A4 แนวนอน สำหรับติดประกาศหน้าห้องฉุกเฉิน"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-2.5 text-xs font-semibold text-teal-800 transition-colors hover:bg-teal-100 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-200 dark:hover:bg-teal-900/60"
            >
              <FileDown className="h-3.5 w-3.5 text-teal-700 dark:text-teal-300" />
              <span className="hidden sm:inline">ดาวน์โหลด PDF ตารางเวร</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setErNoticePdfAction('preview');
                setActiveModal('er-notice-pdf');
              }}
              title="จัดหน้าและพิมพ์ตารางเวรประจำเดือน A4 แนวนอน สำหรับติดประกาศหน้าห้องฉุกเฉิน"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:border-teal-500 hover:bg-teal-50 hover:text-teal-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-teal-500 dark:hover:bg-teal-950/50 dark:hover:text-teal-200"
            >
              <Printer className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span className="hidden sm:inline">พิมพ์ติดประกาศ A4</span>
            </button>
          </div>
        </div>

        {/* Right group: Auto-fill Remaining, Undo/Redo, Save, Month Approval, Theme */}
        <div className="flex flex-wrap items-center gap-2">
          {canEditRoster && (
            <>
              <button
                type="button"
                onClick={onAutoFillRemaining}
                title="จัดเวรอัตโนมัติเฉพาะส่วนที่ยังว่าง (ไม่จัดเพิ่มในเวรที่หัวหน้าจัดไว้แล้ว และจัดเวร ด/บ เฉพาะกรณีขาดคน)"
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Wand2 className="h-3.5 w-3.5" />
                จัดที่เหลือ
              </button>

              <div className="flex items-center gap-0.5 border-l border-slate-200 pl-2 dark:border-slate-800">
                <button
                  type="button"
                  onClick={onUndo}
                  disabled={!canUndo}
                  title="ย้อนกลับ (Undo)"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Undo2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={onRedo}
                  disabled={!canRedo}
                  title="ทำซ้ำ (Redo)"
                  className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <Redo2 className="h-4 w-4" />
                </button>
              </div>
            </>
          )}

          <div className="flex items-center gap-2 border-l border-slate-200 pl-2 dark:border-slate-800">
            <span className="hidden text-xs tabular-nums text-slate-500 sm:inline dark:text-slate-400">
              {hasUnsavedChanges ? 'มีการแก้ไขยังไม่บันทึก' : `✓ บันทึกแล้ว ${activeMonth.savedAt}`}
            </span>
            {canEditRoster && (
              <button
                type="button"
                onClick={onSave}
                className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
                  hasUnsavedChanges
                    ? 'border-teal-600 bg-teal-50 text-teal-800 hover:bg-teal-100 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                }`}
              >
                <Save className="h-3.5 w-3.5" />
                บันทึก
              </button>
            )}
            {canApproveMonth && (
              <button
                type="button"
                onClick={onToggleMonthApproval}
                className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg px-3.5 text-xs font-semibold transition-colors ${
                  isMonthApproved
                    ? 'border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200'
                    : 'bg-amber-600 text-white hover:bg-amber-700 dark:bg-amber-600 dark:hover:bg-amber-500'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {isMonthApproved ? 'รับรองตารางเวรแล้ว (ยกเลิก)' : 'อนุมัติรับรองตารางเวร'}
              </button>
            )}
            <button
              type="button"
              onClick={onCycleTheme}
              title="เปลี่ยนรูปแบบสว่าง / มืด / ตามระบบ"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              {themeMode === 'dark' ? (
                <Moon className="h-3.5 w-3.5" />
              ) : themeMode === 'light' ? (
                <Sun className="h-3.5 w-3.5" />
              ) : (
                <SunMoon className="h-3.5 w-3.5" />
              )}
              <span className="hidden lg:inline">{themeLabel}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Month Approval & Role Mode Strip */}
      {(isMonthApproved || !canEditRoster) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-xs ${
            isMonthApproved
              ? 'border-emerald-200 bg-emerald-50/80 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200'
              : 'border-amber-200 bg-amber-50/80 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200'
          }`}
        >
          <div className="flex items-center gap-2 font-medium">
            {isMonthApproved ? (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>
                  ตารางเวรเดือน {monthLabel} ได้รับการอนุมัติรับรองแล้ว โดย{' '}
                  <strong>{activeMonth.approval?.approvedBy || 'ผู้อนุมัติเวร'}</strong>{' '}
                  {activeMonth.approval?.approvedAt ? `(${activeMonth.approval.approvedAt})` : ''}
                </span>
              </>
            ) : (
              <>
                <ShieldCheck className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                <span>
                  โหมดตรวจสอบและอนุมัติตารางเวร (สิทธิ์ระดับ 3 · ผู้อนุมัติเวร) — ตรวจสอบผล OA, จำนวนเวร, Checklist และสั่งพิมพ์รายงาน PDF ได้ (การแก้ไขช่องเวรสงวนสิทธิ์ระดับ 2/4)
                </span>
              </>
            )}
          </div>
        </div>
      )}

      {/* Inline Unit Name Prompt (for Create / Clone / Rename — avoids window.prompt!) */}
      {unitNamePrompt && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-teal-200 bg-teal-50/70 px-4 py-3 dark:border-teal-900/60 dark:bg-teal-950/40">
          <div className="flex flex-1 items-center gap-3">
            <span className="whitespace-nowrap text-xs font-semibold text-teal-900 dark:text-teal-200">
              {unitNamePrompt.mode === 'new'
                ? 'สร้างหน่วยงานใหม่:'
                : unitNamePrompt.mode === 'clone'
                ? 'คัดลอกเป็นหน่วยงานใหม่:'
                : 'เปลี่ยนชื่อหน่วยงาน:'}
            </span>
            <input
              type="text"
              autoFocus
              value={unitNamePrompt.value}
              onChange={(e) =>
                setUnitNamePrompt({ ...unitNamePrompt, value: e.target.value })
              }
              placeholder="ระบุชื่อหน่วยงาน เช่น ER โซนวิกฤต..."
              className="h-8 max-w-xs flex-1 rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setUnitNamePrompt(null)}
              className="h-8 rounded-lg px-3 text-xs text-slate-600 hover:bg-white/60 dark:text-slate-300"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={() => {
                const cleaned = unitNamePrompt.value.trim();
                if (!cleaned) return;
                if (unitNamePrompt.mode === 'rename') onRenameUnit(cleaned);
                else onCreateUnit(cleaned, unitNamePrompt.mode === 'clone');
                setUnitNamePrompt(null);
              }}
              className="h-8 rounded-lg bg-teal-700 px-3.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              ยืนยัน
            </button>
          </div>
        </div>
      )}

      {/* Operation Feedback Banner */}
      {statusBanner && (
        <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs font-medium text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/50 dark:text-teal-200">
          <span className="inline-flex items-center gap-2">
            <Check className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            {statusBanner}
          </span>
        </div>
      )}

      {/* Secondary Filter & Legend Row */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-0.5">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="ค้นหาชื่อบุคลากร..."
            className="h-8 w-48 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-800 dark:bg-[#111827] dark:text-slate-100"
          />
          <div className="flex items-center gap-1 rounded-lg bg-slate-200/70 p-0.5 dark:bg-slate-800/80">
            {(
              [
                ['ALL', `ทั้งหมด (${activeStaff.length})`],
                ['RN', `พยาบาล ER (${activeStaff.filter((s) => s.profession === 'RN').length})`],
                [
                  'MEDIC',
                  `Paramedic/AEMT (${
                    activeStaff.filter((s) => s.profession === 'Paramedic' || s.profession === 'AEMT')
                      .length
                  })`,
                ],
                ['NA', `ผู้ช่วยเหลือคนไข้ (${activeStaff.filter((s) => s.profession === 'NA').length})`],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setGroupFilter(val)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  groupFilter === val
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                {
                  key: 'RG' as const,
                  badge: 'RG',
                  label: 'ER Registry',
                  count: registryEligibleCount,
                  activeClass:
                    'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200',
                  badgeClass: 'bg-cyan-600 text-white',
                },
                {
                  key: 'EMS' as const,
                  badge: 'EMS',
                  label: 'EMS',
                  count: emsEligibleCount,
                  activeClass:
                    'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200',
                  badgeClass: 'bg-emerald-600 text-white',
                },
                {
                  key: '1669' as const,
                  badge: '1669',
                  label: '1669',
                  count: c1669EligibleCount,
                  activeClass:
                    'border-indigo-600 bg-indigo-50 text-indigo-800 dark:border-indigo-500 dark:bg-indigo-950/60 dark:text-indigo-200',
                  badgeClass: 'bg-indigo-600 text-white',
                },
              ]
            ).map((opt) => {
              const active = dutyFilter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setDutyFilter((cur) => (cur === opt.key ? 'ALL' : opt.key))}
                  aria-pressed={active}
                  title={`กรองแสดงเฉพาะผู้ที่มีสิทธิ์ปฏิบัติหน้าที่ ${opt.label}`}
                  className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? opt.activeClass
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-300 dark:hover:bg-slate-800'
                  }`}
                >
                  <span
                    className={`rounded-[4px] px-1 py-0.5 font-mono text-[10px] font-bold leading-none ${opt.badgeClass}`}
                  >
                    {opt.badge}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums opacity-80">
                    ({opt.count})
                  </span>
                </button>
              );
            })}
            {canEditRoster && (
              <button
                type="button"
                onClick={() => setOffPaintMode((v) => !v)}
                aria-pressed={offPaintMode}
                title="เปิดโหมดคลิกกำหนดวันหยุด (OFF) สีแดงอย่างรวดเร็ว — AI จะไม่จัดเวรทับวันที่กำหนดไว้"
                className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                  offPaintMode
                    ? 'border-red-600 bg-red-50 text-red-700 ring-1 ring-red-500/30 dark:border-red-500 dark:bg-red-950/60 dark:text-red-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-red-300 hover:bg-red-50/60 hover:text-red-700 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-300 dark:hover:border-red-800 dark:hover:bg-red-950/40 dark:hover:text-red-300'
                }`}
              >
                <span className="rounded-[4px] bg-red-600 px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none text-white">
                  OFF
                </span>
                <span>{offPaintMode ? 'กำลังกำหนดวันหยุด (คลิกช่อง)' : 'กำหนดวันหยุด (OFF)'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Clean Shift Legend & Time Explanation */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-slate-600 dark:text-slate-400">
          <span className="font-semibold text-slate-700 dark:text-slate-300">คำอธิบายเวร:</span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] bg-blue-600 text-[10px] font-medium text-white">
              ด
            </span>
            <span>
              เวรดึก <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">00:00-08:00 น.</span>
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] bg-amber-400 text-[10px] font-semibold text-amber-950">
              ช
            </span>
            <span>
              เวรเช้า <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">08:00-16:00 น.</span>
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 w-4 items-center justify-center rounded-[3px] bg-orange-500 text-[10px] font-medium text-white">
              บ
            </span>
            <span>
              เวรบ่าย <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">16:00-24:00 น.</span>
            </span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 items-center justify-center rounded-[3px] bg-red-600 px-1 font-mono text-[9px] font-bold text-white">
              OFF
            </span>
            <span>วันหยุด (Editor กำหนด · AI ไม่จัดทับ)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 items-center justify-center rounded-[3px] bg-sky-500 px-1 text-[9px] font-semibold text-white">
              ปช
            </span>
            <span>ประชุม/อบรม</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-flex h-4 items-center justify-center rounded-[3px] bg-pink-500 px-1 text-[9px] font-semibold text-white">
              ปฐม
            </span>
            <span>หน่วยปฐมพยาบาล</span>
          </span>
          <span aria-hidden="true">·</span>
          <span>ล/ป/ก วันลา</span>
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-3.5 w-3.5 rounded-[3px] ring-2 ring-red-500" />
            เตือนกฎบังคับ (คลิกช่องเพื่อแก้ไข)
          </span>
        </div>
      </div>

      {/* Shift-by-Shift Specialist Readiness Summary Strip (EMS / 1669 / RG) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-2.5 dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
            ความพร้อมบุคลากรเฉพาะทางรายเวร
          </span>
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-1.5 py-0.5 dark:border-slate-700 dark:bg-slate-900">
            <button
              type="button"
              onClick={() => setSelectedReadinessDay((d) => Math.max(1, d - 1))}
              disabled={clampedReadinessDay <= 1}
              aria-label="วันก่อนหน้า"
              className="rounded p-0.5 text-slate-500 hover:bg-slate-200/70 disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="px-1 font-mono text-xs font-semibold tabular-nums text-teal-800 dark:text-teal-300">
              วันที่ {clampedReadinessDay} {THAI_MONTHS_SHORT[activeMonth.monthIndex]}
            </span>
            <button
              type="button"
              onClick={() => setSelectedReadinessDay((d) => Math.min(daysInMonth, d + 1))}
              disabled={clampedReadinessDay >= daysInMonth}
              aria-label="วันถัดไป"
              className="rounded p-0.5 text-slate-500 hover:bg-slate-200/70 disabled:opacity-35 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <span className="hidden text-[11px] text-slate-400 sm:inline dark:text-slate-500">
            (คลิกเลขวันที่ในตารางเพื่อสลับวัน)
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {(['ด', 'ช', 'บ'] as const).map((sh) => {
            const dTot = dailyTotals[clampedReadinessDay];
            const req = activeUnit.criteria.otherTasks[sh];
            const shColor =
              sh === 'ด'
                ? 'bg-blue-600 text-white'
                : sh === 'ช'
                ? 'bg-amber-400 text-amber-950'
                : 'bg-orange-500 text-white';
            const shMeta = SHIFT_TIME_DEFINITIONS[sh];
            const shTitle = shMeta.shortName;
            const emsCount = dTot?.ems[sh] ?? 0;
            const c1669Count = dTot?.c1669[sh] ?? 0;
            const rgCount = dTot?.rg[sh] ?? 0;

            return (
              <div
                key={sh}
                title={shMeta.label}
                className="flex items-center gap-1.5 rounded-lg border border-slate-200/80 bg-slate-50/70 px-2.5 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-900/60"
              >
                <span
                  className={`inline-flex h-4 w-4 items-center justify-center rounded-[3px] text-[10px] font-semibold ${shColor}`}
                >
                  {sh}
                </span>
                <span className="font-medium text-slate-700 dark:text-slate-300">{shTitle}:</span>
                <span
                  title={`มีสิทธิ์ EMS ขึ้นเวร${shTitle} ${emsCount} คน (เกณฑ์ ${req.ems})`}
                  className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                    emsCount < req.ems
                      ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300'
                      : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-300'
                  }`}
                >
                  EMS {emsCount}/{req.ems}
                </span>
                <span
                  title={`มีสิทธิ์ 1669 ขึ้นเวร${shTitle} ${c1669Count} คน (เกณฑ์ ${req.call1669})`}
                  className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                    c1669Count < req.call1669
                      ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300'
                      : 'border-indigo-300 bg-indigo-50 text-indigo-800 dark:border-indigo-800/80 dark:bg-indigo-950/60 dark:text-indigo-300'
                  }`}
                >
                  1669 {c1669Count}/{req.call1669}
                </span>
                <span
                  title={`มีสิทธิ์ ER Registry (RG) ขึ้นเวร${shTitle} ${rgCount} คน (เกณฑ์ ${req.registry})`}
                  className={`inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                    rgCount < req.registry
                      ? 'border-red-300 bg-red-50 text-red-700 dark:border-red-800 dark:bg-red-950/60 dark:text-red-300'
                      : 'border-cyan-300 bg-cyan-50 text-cyan-800 dark:border-cyan-800/80 dark:bg-cyan-950/60 dark:text-cyan-300'
                  }`}
                >
                  RG {rgCount}/{req.registry}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Main Interactive Roster Matrix (Pages 83–84) */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="roster-scroll max-h-[66vh] overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0 z-20 bg-slate-100 dark:bg-[#111827]">
              <tr>
                <th className="sticky left-0 z-30 min-w-[260px] border-r border-b border-slate-200 bg-slate-100 px-3 py-2 text-left font-semibold text-slate-700 dark:border-slate-800 dark:bg-[#111827] dark:text-slate-200">
                  <div className="flex items-center justify-between">
                    <span>บุคลากร</span>
                    <span className="font-normal text-slate-400">อายุงาน / รวม</span>
                  </div>
                </th>
                {daysArray.map((day) => {
                  const dow = getWeekdayIndex(activeMonth.yearBE, activeMonth.monthIndex, day);
                  const wknd = dow === 0 || dow === 6;
                  const isFocusDay = day === clampedReadinessDay;
                  return (
                    <th
                      key={day}
                      onClick={() => setSelectedReadinessDay(day)}
                      title={`คลิกเพื่อดูความพร้อม EMS / 1669 / RG วันที่ ${day}`}
                      className={`min-w-[38px] cursor-pointer border-r border-b border-slate-200/80 px-1 py-1.5 text-center font-mono tabular-nums transition-colors hover:bg-teal-50/70 dark:border-slate-800/80 dark:hover:bg-teal-950/40 ${
                        isFocusDay
                          ? 'bg-teal-50/90 text-teal-900 shadow-[inset_0_2px_0_0_#0f766e] dark:bg-teal-950/60 dark:text-teal-200 dark:shadow-[inset_0_2px_0_0_#2dd4bf]'
                          : wknd
                          ? 'bg-slate-200/60 text-slate-800 dark:bg-slate-800/80 dark:text-slate-200'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <div className="text-[11px] font-semibold leading-tight">{day}</div>
                      <div
                        className={`text-[10px] font-normal ${
                          dow === 0
                            ? 'text-red-600 dark:text-red-400'
                            : dow === 6
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {THAI_WEEKDAYS_SHORT[dow]}
                      </div>
                    </th>
                  );
                })}
              </tr>
            </thead>

            <tbody>
              {staffGroups.map((group) => (
                <React.Fragment key={group.id}>
                  {/* Group Sub-header Row */}
                  <tr className="bg-slate-50 dark:bg-slate-900/90">
                    <td
                      colSpan={daysInMonth + 1}
                      className="sticky left-0 border-b border-slate-200 px-3 py-1.5 text-[11px] font-semibold text-teal-800 dark:border-slate-800 dark:text-teal-300"
                    >
                      {group.title} ({group.members.length} คน)
                    </td>
                  </tr>

                  {group.members.map((member) => {
                    const row = activeMonth.schedule[member.id] || {};
                    const stat = oa.staffStats.find((st) => st.staffId === member.id);
                    const totalShifts = stat?.totalShifts ?? 0;

                    return (
                      <tr
                        key={member.id}
                        className="group transition-colors hover:bg-slate-50/90 dark:hover:bg-slate-800/40"
                      >
                        {/* Sticky Left Staff Name Cell */}
                        <td className="sticky left-0 z-10 border-r border-b border-slate-200/80 bg-white px-3 py-1.5 group-hover:bg-slate-50 dark:border-slate-800/80 dark:bg-[#0F172A] dark:group-hover:bg-[#172136]">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex min-w-0 flex-wrap items-center gap-1">
                                <span className="truncate font-medium text-slate-900 dark:text-slate-100">
                                  {formatStaffShortName(member)}
                                </span>
                                {canPerformERRegistry(member) && (
                                  <span
                                    title="มีสิทธิ์ปฏิบัติหน้าที่ ER Registry (RG)"
                                    className="inline-flex shrink-0 items-center rounded-[4px] border border-cyan-300 bg-cyan-50 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-cyan-800 dark:border-cyan-700/80 dark:bg-cyan-950/70 dark:text-cyan-300"
                                  >
                                    RG
                                  </span>
                                )}
                                {canPerformEMS(member) && (
                                  <span
                                    title="มีสิทธิ์ปฏิบัติหน้าที่ทีม EMS"
                                    className="inline-flex shrink-0 items-center rounded-[4px] border border-emerald-300 bg-emerald-50 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-emerald-800 dark:border-emerald-700/80 dark:bg-emerald-950/70 dark:text-emerald-300"
                                  >
                                    EMS
                                  </span>
                                )}
                                {canPerform1669(member) && (
                                  <span
                                    title="มีสิทธิ์ปฏิบัติหน้าที่ศูนย์รับแจ้งเหตุ 1669"
                                    className="inline-flex shrink-0 items-center rounded-[4px] border border-indigo-300 bg-indigo-50 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-indigo-800 dark:border-indigo-700/80 dark:bg-indigo-950/70 dark:text-indigo-300"
                                  >
                                    1669
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] text-slate-400 dark:text-slate-500">
                                {member.profession === 'RN'
                                  ? getBennerFromYears(member.experienceYears)
                                  : member.profession}
                                {member.regCode ? ` · ${member.regCode}` : ''}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono tabular-nums">
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                {member.experienceYears} ปี
                              </div>
                              <div className="text-[10px] font-semibold text-teal-700 dark:text-teal-400">
                                {totalShifts} เวร
                              </div>
                            </div>
                          </div>
                        </td>

                        {/* Day Cells */}
                        {daysArray.map((day) => {
                          const cell = row[day];
                          const wknd = isWeekend(activeMonth.yearBE, activeMonth.monthIndex, day);
                          const vKey = `${member.id}-${day}`;
                          const violations = oa.cellViolations[vKey];
                          const hasWarn = Boolean(violations && violations.length > 0);

                          return (
                            <td
                              key={day}
                              onClick={() => {
                                if (!canEditRoster) return;
                                if (offPaintMode) {
                                  if (cell?.code === 'OFF') {
                                    onUpdateCell(member.id, day, null);
                                  } else {
                                    onUpdateCell(member.id, day, {
                                      code: 'OFF',
                                      duty: '',
                                    });
                                  }
                                  return;
                                }
                                setEditingCell({
                                  staffId: member.id,
                                  staffName: formatStaffShortName(member),
                                  day,
                                  current: cell || { code: '' },
                                });
                              }}
                              title={
                                hasWarn
                                  ? violations.join('\n')
                                  : !canEditRoster
                                  ? `${formatStaffShortName(member)} · วันที่ ${day} ${monthLabel} · ${formatShiftDescription(
                                      cell?.code
                                    )}`
                                  : offPaintMode
                                  ? `${formatStaffShortName(member)} · วันที่ ${day} ${monthLabel} — คลิกเพื่อ${
                                      cell?.code === 'OFF' ? 'ยกเลิก OFF' : 'กำหนดวันหยุด (OFF)'
                                    }`
                                  : `${formatStaffShortName(member)} · วันที่ ${day} ${monthLabel} · ${formatShiftDescription(
                                      cell?.code
                                    )}`
                              }
                              className={`h-10 border-r border-b border-slate-100 p-1 text-center align-middle transition-colors ${
                                !canEditRoster
                                  ? 'cursor-default'
                                  : offPaintMode
                                  ? 'cursor-pointer hover:bg-red-50/80 dark:hover:bg-red-950/35'
                                  : 'cursor-pointer hover:bg-teal-50/70 dark:hover:bg-teal-950/40'
                              } dark:border-slate-800/60 ${
                                wknd ? 'bg-slate-50/70 dark:bg-slate-900/45' : ''
                              }`}
                            >
                              <div
                                className={`flex h-full w-full items-center justify-center rounded-[5px] ${
                                  hasWarn ? 'ring-2 ring-red-500 ring-offset-0' : ''
                                }`}
                              >
                                {renderCellBadge(cell, member)}
                              </div>
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </React.Fragment>
              ))}
              {staffGroups.length === 0 && (
                <tr>
                  <td
                    colSpan={daysInMonth + 1}
                    className="px-4 py-10 text-center text-xs text-slate-500 dark:text-slate-400"
                  >
                    ไม่พบบุคลากรที่ตรงกับเงื่อนไขการกรอง
                    {dutyFilter !== 'ALL'
                      ? ' (สามารถกำหนดสิทธิ์ RG, EMS, 1669 ได้ในหน้าต่าง "บุคลากร")'
                      : ''}
                  </td>
                </tr>
              )}
            </tbody>

            {/* Sticky Bottom Daily Coverage Summary Footer (Exact to Manual p.84!) */}
            <tfoot className="sticky bottom-0 z-20 bg-slate-100 shadow-[0_-1px_0_0_rgba(148,163,184,0.25)] dark:bg-[#0B1221]">
              {(
                [
                  {
                    key: 'rn-ด',
                    sh: 'ด' as const,
                    label: `พยาบาล ER (ต้องการ ${activeUnit.criteria.rn['ด'].total})`,
                    target: activeUnit.criteria.rn['ด'].total,
                    getVal: (d: number) => dailyTotals[d].rn['ด'],
                  },
                  {
                    key: 'rn-ช',
                    sh: 'ช' as const,
                    label: `พยาบาล ER (ต้องการ ${activeUnit.criteria.rn['ช'].total})`,
                    target: activeUnit.criteria.rn['ช'].total,
                    getVal: (d: number) => dailyTotals[d].rn['ช'],
                  },
                  {
                    key: 'rn-บ',
                    sh: 'บ' as const,
                    label: `พยาบาล ER (ต้องการ ${activeUnit.criteria.rn['บ'].total})`,
                    target: activeUnit.criteria.rn['บ'].total,
                    getVal: (d: number) => dailyTotals[d].rn['บ'],
                  },
                  {
                    key: 'med-ด',
                    sh: 'ด' as const,
                    label: `Paramedic / AEMT (ต้องการ ${activeUnit.criteria.paramedicAemt['ด']})`,
                    target: activeUnit.criteria.paramedicAemt['ด'],
                    getVal: (d: number) => dailyTotals[d].medic['ด'],
                  },
                  {
                    key: 'med-ช',
                    sh: 'ช' as const,
                    label: `Paramedic / AEMT (ต้องการ ${activeUnit.criteria.paramedicAemt['ช']})`,
                    target: activeUnit.criteria.paramedicAemt['ช'],
                    getVal: (d: number) => dailyTotals[d].medic['ช'],
                  },
                  {
                    key: 'med-บ',
                    sh: 'บ' as const,
                    label: `Paramedic / AEMT (ต้องการ ${activeUnit.criteria.paramedicAemt['บ']})`,
                    target: activeUnit.criteria.paramedicAemt['บ'],
                    getVal: (d: number) => dailyTotals[d].medic['บ'],
                  },
                  {
                    key: 'na-ด',
                    sh: 'ด' as const,
                    label: `ผู้ช่วยเหลือคนไข้ (ต้องการ ${activeUnit.criteria.na['ด']})`,
                    target: activeUnit.criteria.na['ด'],
                    getVal: (d: number) => dailyTotals[d].na['ด'],
                  },
                  {
                    key: 'na-ช',
                    sh: 'ช' as const,
                    label: `ผู้ช่วยเหลือคนไข้ (ต้องการ ${activeUnit.criteria.na['ช']})`,
                    target: activeUnit.criteria.na['ช'],
                    getVal: (d: number) => dailyTotals[d].na['ช'],
                  },
                  {
                    key: 'na-บ',
                    sh: 'บ' as const,
                    label: `ผู้ช่วยเหลือคนไข้ (ต้องการ ${activeUnit.criteria.na['บ']})`,
                    target: activeUnit.criteria.na['บ'],
                    getVal: (d: number) => dailyTotals[d].na['บ'],
                  },
                ]
              ).map((fRow) => {
                const badgeBg =
                  fRow.sh === 'ด'
                    ? 'bg-blue-600 text-white'
                    : fRow.sh === 'ช'
                    ? 'bg-amber-400 text-amber-950'
                    : 'bg-orange-500 text-white';
                return (
                  <tr key={fRow.key}>
                    <td className="sticky left-0 z-30 border-r border-b border-slate-200 bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:bg-[#0B1221] dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] text-[10px] font-semibold ${badgeBg}`}
                        >
                          {fRow.sh}
                        </span>
                        <span className="truncate">{fRow.label}</span>
                      </div>
                    </td>
                    {daysArray.map((day) => {
                      const val = fRow.getVal(day);
                      const isShort = val < fRow.target;
                      return (
                        <td
                          key={day}
                          className={`border-r border-b border-slate-200/70 px-1 py-1 text-center font-mono text-[11px] font-semibold tabular-nums dark:border-slate-800/70 ${
                            isShort
                              ? 'bg-red-50 text-red-600 dark:bg-red-950/45 dark:text-red-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          }`}
                        >
                          {val}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
              {(['ด', 'ช', 'บ'] as const).map((sh) => {
                const badgeBg =
                  sh === 'ด'
                    ? 'bg-blue-600 text-white'
                    : sh === 'ช'
                    ? 'bg-amber-400 text-amber-950'
                    : 'bg-orange-500 text-white';
                const req = activeUnit.criteria.otherTasks[sh];
                return (
                  <tr key={`ready-${sh}`}>
                    <td className="sticky left-0 z-30 border-r border-b border-slate-200 bg-slate-100 px-3 py-1 text-[11px] font-medium text-slate-700 dark:border-slate-800 dark:bg-[#0B1221] dark:text-slate-300">
                      <div className="flex items-center gap-2">
                        <span
                          className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[3px] text-[10px] font-semibold ${badgeBg}`}
                        >
                          {sh}
                        </span>
                        <span className="truncate">
                          พร้อม EMS·1669·RG ({req.ems}·{req.call1669}·{req.registry})
                        </span>
                      </div>
                    </td>
                    {daysArray.map((day) => {
                      const dTot = dailyTotals[day];
                      const emsC = dTot?.ems[sh] ?? 0;
                      const c1669C = dTot?.c1669[sh] ?? 0;
                      const rgC = dTot?.rg[sh] ?? 0;
                      const isShort =
                        emsC < req.ems || c1669C < req.call1669 || rgC < req.registry;
                      return (
                        <td
                          key={day}
                          onClick={() => setSelectedReadinessDay(day)}
                          title={`วันที่ ${day} ${SHIFT_TIME_DEFINITIONS[sh].label}: EMS ${emsC}/${req.ems} · 1669 ${c1669C}/${req.call1669} · RG ${rgC}/${req.registry}`}
                          className={`cursor-pointer border-r border-b border-slate-200/70 px-0.5 py-1 text-center font-mono text-[9.5px] font-semibold tabular-nums dark:border-slate-800/70 ${
                            isShort
                              ? 'bg-red-50 text-red-600 dark:bg-red-950/45 dark:text-red-400'
                              : 'text-teal-700 dark:text-teal-400'
                          }`}
                        >
                          {emsC}/{c1669C}/{rgC}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tfoot>
          </table>
        </div>
      </div>

      {/* Inline Cell Shift Editor Dialog */}
      {editingCell && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 p-4"
          onClick={() => setEditingCell(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-[#111827]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                แก้ไขรายการเวร · วันที่ {editingCell.day} {monthLabel}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {editingCell.staffName}
              </p>
            </div>

            {oa.cellViolations[`${editingCell.staffId}-${editingCell.day}`] && (
              <div className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {oa.cellViolations[`${editingCell.staffId}-${editingCell.day}`].map((v, i) => (
                  <div key={i}>• {v}</div>
                ))}
              </div>
            )}

            <div className="mb-4">
              <div className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                เลือกรหัสเวรหรือวันลา
              </div>
              <div className="grid grid-cols-3 gap-2">
                {SHIFT_OPTIONS.map((opt) => {
                  const selected =
                    editingCell.current.code === opt.code ||
                    (opt.code === 'ปช' && editingCell.current.code === 'อบรม');
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() => {
                        if (opt.code === '') {
                          onUpdateCell(editingCell.staffId, editingCell.day, null);
                          setEditingCell(null);
                        } else {
                          const nextCell: ShiftCell = {
                            code: opt.code,
                            duty:
                              isLeaveCode(opt.code) || opt.code === 'OFF'
                                ? ''
                                : editingCell.current.duty || '',
                          };
                          setEditingCell({ ...editingCell, current: nextCell });
                          onUpdateCell(editingCell.staffId, editingCell.day, nextCell);
                        }
                      }}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-left text-xs transition-colors ${
                        selected
                          ? 'border-teal-600 bg-teal-50 dark:border-teal-500 dark:bg-teal-950/50'
                          : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span
                        className={`inline-flex h-6 min-w-7 shrink-0 items-center justify-center rounded px-1 text-[11px] font-semibold ${opt.style}`}
                      >
                        {opt.label}
                      </span>
                      <span className="truncate text-[11px] text-slate-700 dark:text-slate-300">
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {editingCell.current.code &&
              !isLeaveCode(editingCell.current.code) &&
              editingCell.current.code !== 'OFF' &&
              (() => {
                const editingMember = activeStaff.find((s) => s.id === editingCell.staffId);
                const canDoRG = editingMember ? canPerformERRegistry(editingMember) : false;
                const canDoEMS = editingMember ? canPerformEMS(editingMember) : false;
                const canDo1669 = editingMember ? canPerform1669(editingMember) : false;

                const isDutyIneligible = (duty: SecondaryDuty): boolean => {
                  if (duty === 'RG') return !canDoRG;
                  if (duty === 'EMS') return !canDoEMS;
                  if (duty === '1669') return !canDo1669;
                  return false;
                };

                const selectedDuty = editingCell.current.duty || '';
                const selectedIneligible = isDutyIneligible(selectedDuty);

                return (
                  <div className="mb-4">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                      <span>ภารกิจเสริมของ ER (ถ้ามี)</span>
                      <div className="flex items-center gap-1">
                        {canDoRG && (
                          <span className="rounded-[4px] bg-cyan-600 px-1.5 py-0.5 font-mono text-[9px] font-bold leading-none text-white">
                            RG
                          </span>
                        )}
                        {canDoEMS && (
                          <span className="rounded-[4px] bg-emerald-600 px-1.5 py-0.5 font-mono text-[9px] font-bold leading-none text-white">
                            EMS
                          </span>
                        )}
                        {canDo1669 && (
                          <span className="rounded-[4px] bg-indigo-600 px-1.5 py-0.5 font-mono text-[9px] font-bold leading-none text-white">
                            1669
                          </span>
                        )}
                        {!canDoRG && !canDoEMS && !canDo1669 && (
                          <span className="text-[11px] text-slate-400 dark:text-slate-500">
                            ยังไม่มีสิทธิ์ RG / EMS / 1669
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {DUTY_OPTIONS.map((dOpt) => {
                        const active = selectedDuty === dOpt.duty;
                        const dutyIneligible = isDutyIneligible(dOpt.duty);
                        return (
                          <button
                            key={dOpt.label}
                            type="button"
                            onClick={() => {
                              const nextCell: ShiftCell = {
                                ...editingCell.current,
                                duty: dOpt.duty,
                              };
                              setEditingCell({ ...editingCell, current: nextCell });
                              onUpdateCell(editingCell.staffId, editingCell.day, nextCell);
                            }}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                              active
                                ? dutyIneligible
                                  ? 'border-red-600 bg-red-600 text-white'
                                  : 'border-teal-600 bg-teal-700 text-white dark:bg-teal-600'
                                : dutyIneligible
                                ? 'border-amber-300/80 bg-amber-50/70 text-amber-800 hover:bg-amber-100 dark:border-amber-800/70 dark:bg-amber-950/30 dark:text-amber-300'
                                : 'border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800'
                            }`}
                          >
                            {dOpt.label}
                            {dutyIneligible ? ' (ไม่มีสิทธิ์)' : ''}
                          </button>
                        );
                      })}
                    </div>
                    {selectedIneligible && (
                      <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
                        บุคลากรรายนี้ยังไม่ได้รับสิทธิ์หน้าที่{' '}
                        <span className="font-mono font-bold">{selectedDuty}</span>{' '}
                        — ระบบจะแสดงคำเตือนในผลวิเคราะห์ OA จนกว่าจะเปลี่ยนผู้รับผิดชอบหรือเปิดสิทธิ์ในหน้าต่าง "บุคลากร"
                      </div>
                    )}
                  </div>
                );
              })()}

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setEditingCell(null)}
                className="h-9 rounded-lg bg-slate-900 px-4 text-xs font-medium text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white"
              >
                เสร็จสิ้น
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Modals */}
      {(activeModal === 'staff' || activeModal === 'staff-add') && (
        <StaffListModal
          staff={activeUnit.staff}
          initialOpenAddForm={activeModal === 'staff-add'}
          onUpdateStaff={onUpdateStaff}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'criteria' && (
        <CriteriaModal
          criteria={activeUnit.criteria}
          staff={activeUnit.staff}
          daysInMonth={daysInMonth}
          onSaveCriteria={onUpdateCriteria}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'oa' && (
        <OAResultsModal
          oa={oa}
          monthLabel={monthLabel}
          unitName={activeUnit.name}
          criteria={activeUnit.criteria}
          authToken={authToken}
          canRunAutoFill={canEditRoster}
          onRunAutoFill={onAutoFillRemaining}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'counts' && (
        <ShiftCountsModal oa={oa} onClose={() => setActiveModal(null)} />
      )}
      {activeModal === 'checklist' && (
        <ChecklistModal
          checklistDone={activeMonth.checklistDone || {}}
          onToggleItem={onToggleChecklist}
          onExportCSV={handleExportCSV}
          onExportPDF={() => setActiveModal('pdf-report')}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'pdf-report' && (
        <MonthlyPdfReportModal
          activeUnit={activeUnit}
          activeMonth={activeMonth}
          oa={oa}
          onClose={() => setActiveModal(null)}
        />
      )}
      {activeModal === 'er-notice-pdf' && (
        <ErNoticeRosterPdfModal
          activeUnit={activeUnit}
          activeMonth={activeMonth}
          initialAction={erNoticePdfAction}
          onClose={() => setActiveModal(null)}
        />
      )}

      {/* Immediate Toast Notification for Minimum Safety Criteria Violations */}
      {safetyToast && (
        <div
          role="alert"
          aria-live="assertive"
          className="fixed right-5 bottom-5 z-[60] w-full max-w-md rounded-xl border border-red-300 bg-white p-4 shadow-xl dark:border-red-900/80 dark:bg-[#111827]"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-red-100 text-red-600 dark:bg-red-950/70 dark:text-red-400">
                <AlertTriangle className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-red-800 dark:text-red-300">
                  แจ้งเตือนความปลอดภัยขั้นต่ำ ({safetyToast.deficits.length} เวรต่ำกว่าเกณฑ์)
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300">
                  พบจำนวนบุคลากรต่ำกว่าเกณฑ์มาตรฐานหลังปรับข้อมูลตารางเวร:
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setSafetyToast(null)}
              aria-label="ปิดการแจ้งเตือน"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="mt-2.5 space-y-1 rounded-lg border border-red-200/70 bg-red-50/70 px-3 py-2 text-[11px] tabular-nums text-red-900 dark:border-red-900/50 dark:bg-red-950/35 dark:text-red-200">
            {safetyToast.deficits.slice(0, 3).map((df) => (
              <div key={`${df.day}-${df.shift}`} className="flex items-center justify-between gap-2">
                <span className="font-medium">
                  วันที่ {df.day} {THAI_MONTHS_SHORT[activeMonth.monthIndex]} · {df.shiftName}
                </span>
                <span className="font-mono font-semibold text-red-700 dark:text-red-300">
                  {df.reasons.join(' · ')}
                </span>
              </div>
            ))}
            {safetyToast.deficits.length > 3 && (
              <div className="pt-0.5 text-[10px] text-red-700/80 dark:text-red-300/80">
                และอีก {safetyToast.deficits.length - 3} เวรที่มีบุคลากรต่ำกว่าเกณฑ์ขั้นต่ำ
              </div>
            )}
          </div>

          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSafetyToast(null)}
              className="h-7 rounded-md px-2.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              รับทราบ
            </button>
            <button
              type="button"
              onClick={() => {
                setSafetyToast(null);
                setActiveModal('oa');
              }}
              className="h-7 rounded-md bg-red-600 px-3 text-[11px] font-semibold text-white hover:bg-red-700"
            >
              ตรวจสอบผล OA
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
