import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Plus,
  Printer,
  UserCheck,
} from 'lucide-react';
import type {
  MonthRecord,
  OAReport,
  Profession,
  ShiftCriteria,
  StaffMember,
  UnitWorkspace,
  UnplannedEvent,
} from '../types/staffing';
import { MonthlyPdfReportModal } from './MonthlyPdfReportModal';
import { BURIRAM_HISTORICAL_2567 } from '../data/buriramData';
import {
  canPerform1669,
  canPerformEMS,
  canPerformERRegistry,
  formatStaffShortName,
  getBennerFromYears,
  getDaysInMonth,
  getShiftsInCode,
  THAI_MONTHS,
} from '../utils/optimizer';

interface AnalyticsViewProps {
  activeUnit?: UnitWorkspace;
  unitName?: string;
  staff: StaffMember[];
  criteria?: ShiftCriteria;
  activeMonth: MonthRecord;
  oa: OAReport;
  unplannedEvents: UnplannedEvent[];
  onLogUnplannedEvent: (event: Omit<UnplannedEvent, 'id' | 'status'>) => void;
  onAutoReplaceEvent: (eventId: string) => void;
}

export const AnalyticsView: React.FC<AnalyticsViewProps> = ({
  activeUnit,
  unitName = 'อุบัติเหตุและฉุกเฉิน',
  staff,
  criteria,
  activeMonth,
  oa,
  unplannedEvents,
  onLogUnplannedEvent,
  onAutoReplaceEvent,
}) => {
  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);
  const activeStaff = useMemo(() => staff.filter((s) => s.active), [staff]);
  const [expandedRole, setExpandedRole] = useState<Profession | null>(null);
  const [pdfReportOpen, setPdfReportOpen] = useState(false);

  // New unplanned event form state
  const [evStaffId, setEvStaffId] = useState(activeStaff[0]?.id || '');
  const [evDay, setEvDay] = useState(16);
  const [evType, setEvType] = useState<UnplannedEvent['type']>('ลาป่วย');
  const [evShift, setEvShift] = useState<'ด' | 'ช' | 'บ'>('ช');
  const [evNote, setEvNote] = useState('');

  // Benner Distribution across active RNs (Page 2)
  const bennerBreakdown = useMemo(() => {
    const rns = activeStaff.filter((s) => s.profession === 'RN');
    const levels: Array<{ key: string; label: string; color: string }> = [
      { key: 'Expert', label: 'Expert (ผู้เชี่ยวชาญ · ≥10 ปี)', color: 'bg-teal-700 dark:bg-teal-500' },
      { key: 'Proficient', label: 'Proficient (ชำนาญการ · 5–9 ปี)', color: 'bg-sky-600 dark:bg-sky-500' },
      { key: 'Competent', label: 'Competent (มีความสามารถ · 3–4 ปี)', color: 'bg-blue-600 dark:bg-blue-500' },
      { key: 'Advanced Beginner', label: 'Advanced Beginner (เริ่มต้น · 1–2 ปี)', color: 'bg-amber-500' },
      { key: 'Novice', label: 'Novice (ฝึกหัด · <1 ปี)', color: 'bg-slate-400 dark:bg-slate-500' },
    ];
    return levels.map((l) => {
      const count = rns.filter((r) => getBennerFromYears(r.experienceYears) === l.key).length;
      const pct = rns.length > 0 ? Math.round((count / rns.length) * 100) : 0;
      return { ...l, count, pct };
    });
  }, [activeStaff]);

  // Daily Productivity across the entire month (compared to 85%–115% optimal band)
  const dailyProductivitySeries = useMemo(() => {
    // Baseline daily nursing demand at Buriram ER (~408 hrs/day avg, slightly higher on Fri-Sun)
    return Array.from({ length: daysInMonth }, (_, idx) => {
      const day = idx + 1;
      let totalShiftsToday = 0;
      for (const s of activeStaff) {
        totalShiftsToday += getShiftsInCode(activeMonth.schedule[s.id]?.[day]?.code).length;
      }
      const suppliedHours = Math.max(8, totalShiftsToday * 8);
      const wave = 1 + Math.sin(day * 0.9) * 0.08 + (day % 7 === 0 || day % 7 === 6 ? 0.1 : 0);
      const demandHours = 435 * wave;
      const productivity = Number(((demandHours / suppliedHours) * 100).toFixed(1));
      return { day, totalShiftsToday, suppliedHours, productivity: Math.min(180, productivity) };
    });
  }, [activeStaff, activeMonth.schedule, daysInMonth]);

  const optimalDaysCount = dailyProductivitySeries.filter(
    (d) => d.productivity >= 85 && d.productivity <= 115
  ).length;

  const fatigueRisks = useMemo(() => {
    return oa.staffStats
      .filter((s) => s.maxConsecutiveFound >= 6 || s.doubleCount > 0)
      .sort((a, b) => b.maxConsecutiveFound - a.maxConsecutiveFound)
      .slice(0, 8);
  }, [oa.staffStats]);

  // Specialist duty readiness summary grouped by position (Registry, EMS, 1669)
  const roleReadinessSummary = useMemo(() => {
    const positions: Array<{
      profession: Profession;
      label: string;
      subtitle: string;
    }> = [
      {
        profession: 'RN',
        label: 'พยาบาลวิชาชีพ (RN)',
        subtitle: 'ดูแลผู้ป่วยวิกฤต คัดกรอง และปฏิบัติการฉุกเฉิน',
      },
      {
        profession: 'Paramedic',
        label: 'นักปฏิบัติการฉุกเฉินการแพทย์ (Paramedic)',
        subtitle: 'หัวหน้าทีมปฏิบัติการฉุกเฉินนอกโรงพยาบาล (ALS)',
      },
      {
        profession: 'AEMT',
        label: 'เจ้าพนักงานฉุกเฉินการแพทย์ (AEMT)',
        subtitle: 'ทีมกู้ชีพขั้นพื้นฐาน-ระดับกลาง และระบบสั่งการ',
      },
      {
        profession: 'NA',
        label: 'ผู้ช่วยเหลือคนไข้ (NA)',
        subtitle: 'งานบริการผู้ป่วย เคลื่อนย้าย และลงทะเบียนฉุกเฉิน',
      },
    ];

    const rows = positions.map((pos) => {
      const members = activeStaff.filter((s) => s.profession === pos.profession);
      const total = members.length;
      const rgMembers = members.filter((s) => canPerformERRegistry(s));
      const emsMembers = members.filter((s) => canPerformEMS(s));
      const c1669Members = members.filter((s) => canPerform1669(s));
      const anyMembers = members.filter(
        (s) => canPerformERRegistry(s) || canPerformEMS(s) || canPerform1669(s)
      );

      const pct = (count: number) => (total > 0 ? Math.round((count / total) * 100) : 0);

      return {
        ...pos,
        members,
        total,
        rgCount: rgMembers.length,
        rgPct: pct(rgMembers.length),
        emsCount: emsMembers.length,
        emsPct: pct(emsMembers.length),
        c1669Count: c1669Members.length,
        c1669Pct: pct(c1669Members.length),
        anyCount: anyMembers.length,
        anyPct: pct(anyMembers.length),
      };
    });

    const totals = rows.reduce(
      (acc, r) => ({
        total: acc.total + r.total,
        rgCount: acc.rgCount + r.rgCount,
        emsCount: acc.emsCount + r.emsCount,
        c1669Count: acc.c1669Count + r.c1669Count,
        anyCount: acc.anyCount + r.anyCount,
      }),
      { total: 0, rgCount: 0, emsCount: 0, c1669Count: 0, anyCount: 0 }
    );

    const dailyTargets = criteria
      ? {
          rg:
            criteria.otherTasks['ด'].registry +
            criteria.otherTasks['ช'].registry +
            criteria.otherTasks['บ'].registry,
          ems:
            criteria.otherTasks['ด'].ems +
            criteria.otherTasks['ช'].ems +
            criteria.otherTasks['บ'].ems,
          c1669:
            criteria.otherTasks['ด'].call1669 +
            criteria.otherTasks['ช'].call1669 +
            criteria.otherTasks['บ'].call1669,
        }
      : null;

    return { rows, totals, dailyTargets };
  }, [activeStaff, criteria]);

  const handleAddEvent = (e: React.FormEvent) => {
    e.preventDefault();
    const target = activeStaff.find((s) => s.id === evStaffId);
    if (!target) return;
    onLogUnplannedEvent({
      dateKey: `${activeMonth.yearBE}-${String(activeMonth.monthIndex + 1).padStart(2, '0')}-${String(evDay).padStart(2, '0')}`,
      day: evDay,
      staffId: target.id,
      staffName: formatStaffShortName(target),
      type: evType,
      shiftAffected: evShift,
      note: evNote.trim() || undefined,
    });
    setEvNote('');
  };

  const resolvedUnitForReport: UnitWorkspace = useMemo(() => {
    if (activeUnit) return activeUnit;
    return {
      id: 'unit-report',
      name: unitName,
      staff,
      criteria: criteria || {
        rn: {
          ด: { total: 6, y0_1: 1, y1_3: 2, y3_5: 1, y5_10: 1, y10_plus: 1 },
          ช: { total: 8, y0_1: 1, y1_3: 2, y3_5: 2, y5_10: 2, y10_plus: 1 },
          บ: { total: 8, y0_1: 1, y1_3: 2, y3_5: 2, y5_10: 2, y10_plus: 1 },
        },
        paramedicAemt: { ด: 2, ช: 2, บ: 2 },
        na: { ด: 2, ช: 3, บ: 2 },
        otherTasks: {
          ด: { ems: 1, call1669: 1, service: 1, registry: 1 },
          ช: { ems: 1, call1669: 1, service: 1, registry: 1 },
          บ: { ems: 1, call1669: 1, service: 1, registry: 1 },
        },
        maxShiftsPerPerson: null,
        minShiftsPerPerson: null,
        maxConsecutive: 6,
      },
      months: { [activeMonth.key]: activeMonth },
    };
  }, [activeUnit, unitName, staff, criteria, activeMonth]);

  return (
    <div className="space-y-6">
      {/* Monthly PDF Summary Report Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-teal-200/80 bg-white px-5 py-4 shadow-2xs dark:border-teal-900/60 dark:bg-[#111827]">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
            <FileText className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              รายงานสรุปภาระงานรายเดือนสำหรับหัวหน้าพยาบาล (PDF)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              ดึงข้อมูลตารางเวรที่สรุปแล้ว ประจำเดือน {THAI_MONTHS[activeMonth.monthIndex]}{' '}
              {activeMonth.yearBE} พร้อมจำนวนเวร ด / ช / บ ของบุคลากรแต่ละคนเพื่อพิมพ์หรือดาวน์โหลดเป็น PDF
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPdfReportOpen(true)}
          className="inline-flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
        >
          <Printer className="h-4 w-4" />
          พิมพ์ / ออกรายงานสรุป PDF
        </button>
      </div>

      {/* Top Row: Monthly Productivity Bar Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              แนวโน้มค่าผลิตภาพทางการพยาบาลรายวัน ({THAI_MONTHS[activeMonth.monthIndex]} {activeMonth.yearBE})
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              เกณฑ์มาตรฐาน 85%–115% (ผ่านเกณฑ์ {optimalDaysCount}/{daysInMonth} วัน) · สูงเกิน 115% เสี่ยงภาระงานล้น
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-teal-600" />
              เหมาะสม (85–115%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-red-500" />
              ขาดกำลังคน (&gt;115%)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-xs bg-amber-400" />
              เกินเกณฑ์ (&lt;85%)
            </span>
          </div>
        </div>

        <div className="overflow-x-auto">
          <div className="relative flex h-44 min-w-[680px] items-end gap-1.5 border-b border-slate-200 pb-6 pt-4 dark:border-slate-800">
            {/* Reference lines for 85% and 115% */}
            <div
              style={{ bottom: `${24 + (115 / 180) * 140}px` }}
              className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-red-400/70"
            >
              <span className="bg-white pr-1 font-mono text-[10px] text-red-500 dark:bg-[#111827]">
                115%
              </span>
            </div>
            <div
              style={{ bottom: `${24 + (85 / 180) * 140}px` }}
              className="pointer-events-none absolute right-0 left-0 border-t border-dashed border-teal-500/70"
            >
              <span className="bg-white pr-1 font-mono text-[10px] text-teal-600 dark:bg-[#111827]">
                85%
              </span>
            </div>

            {dailyProductivitySeries.map((d) => {
              const barH = Math.max(6, Math.round((d.productivity / 180) * 140));
              const color =
                d.productivity > 115
                  ? 'bg-red-500/85 hover:bg-red-600'
                  : d.productivity < 85
                  ? 'bg-amber-400/85 hover:bg-amber-500'
                  : 'bg-teal-600/85 hover:bg-teal-700';
              return (
                <div
                  key={d.day}
                  className="group relative flex flex-1 flex-col items-center justify-end"
                  title={`วันที่ ${d.day}: Productivity ${d.productivity}% (จัดเวร ${d.totalShiftsToday} คน / ${d.suppliedHours} ชม.)`}
                >
                  <div
                    style={{ height: `${barH}px` }}
                    className={`w-full max-w-[18px] rounded-t-xs transition-colors ${color}`}
                  />
                  <span className="mt-1.5 font-mono text-[10px] tabular-nums text-slate-400">
                    {d.day}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Specialist Capability Summary Table by Position (Registry, EMS, 1669) */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              สรุปความพร้อมบุคลากรเฉพาะทางแยกตามตำแหน่งงาน (ER Registry, EMS, 1669)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              ภาพรวมกำลังคนหน่วย{unitName} ทั้งหมด {roleReadinessSummary.totals.total} คน ·
              คลิกที่แถวตำแหน่งงานเพื่อดูรายชื่อผู้มีสิทธิ์แต่ละหน้าที่
            </p>
          </div>
          {roleReadinessSummary.dailyTargets && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400">ความต้องการรวม/วัน (3 เวร):</span>
              <span className="rounded-[4px] border border-cyan-300 bg-cyan-50 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-cyan-800 dark:border-cyan-800 dark:bg-cyan-950/60 dark:text-cyan-300">
                RG {roleReadinessSummary.dailyTargets.rg}
              </span>
              <span className="rounded-[4px] border border-emerald-300 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                EMS {roleReadinessSummary.dailyTargets.ems}
              </span>
              <span className="rounded-[4px] border border-indigo-300 bg-indigo-50 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-indigo-800 dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
                1669 {roleReadinessSummary.dailyTargets.c1669}
              </span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-400">
                <th className="px-4 py-2.5 font-medium">ตำแหน่งงาน</th>
                <th className="px-4 py-2.5 text-right font-medium">กำลังคนทั้งหมด</th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="rounded-[4px] bg-cyan-600 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-white">
                      RG
                    </span>
                    <span>ER Registry</span>
                  </span>
                </th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="rounded-[4px] bg-emerald-600 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-white">
                      EMS
                    </span>
                    <span>ทีมออกเหตุ EMS</span>
                  </span>
                </th>
                <th className="px-4 py-2.5 text-right font-medium">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="rounded-[4px] bg-indigo-600 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-white">
                      1669
                    </span>
                    <span>ศูนย์สั่งการ 1669</span>
                  </span>
                </th>
                <th className="px-4 py-2.5 text-right font-medium">พร้อมอย่างน้อย 1 หน้าที่</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800/80">
              {roleReadinessSummary.rows.map((r) => {
                const isOpen = expandedRole === r.profession;
                return (
                  <React.Fragment key={r.profession}>
                    <tr
                      onClick={() => setExpandedRole(isOpen ? null : r.profession)}
                      className="cursor-pointer bg-white transition-colors hover:bg-slate-50/90 dark:bg-[#111827] dark:hover:bg-slate-800/40"
                    >
                      <td className="px-4 py-3">
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 text-slate-400">
                            {isOpen ? (
                              <ChevronDown className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5" />
                            )}
                          </span>
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {r.label}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {r.subtitle}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {r.total} คน
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <span
                          className={`font-semibold ${
                            r.rgCount > 0
                              ? 'text-cyan-700 dark:text-cyan-300'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {r.rgCount} คน
                        </span>
                        <span className="ml-1 text-[11px] text-slate-400 dark:text-slate-500">
                          ({r.rgPct}%)
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <span
                          className={`font-semibold ${
                            r.emsCount > 0
                              ? 'text-emerald-700 dark:text-emerald-300'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {r.emsCount} คน
                        </span>
                        <span className="ml-1 text-[11px] text-slate-400 dark:text-slate-500">
                          ({r.emsPct}%)
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <span
                          className={`font-semibold ${
                            r.c1669Count > 0
                              ? 'text-indigo-700 dark:text-indigo-300'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {r.c1669Count} คน
                        </span>
                        <span className="ml-1 text-[11px] text-slate-400 dark:text-slate-500">
                          ({r.c1669Pct}%)
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-mono">
                        <span className="font-semibold text-teal-700 dark:text-teal-300">
                          {r.anyCount} คน
                        </span>
                        <span className="ml-1 text-[11px] text-slate-400 dark:text-slate-500">
                          ({r.anyPct}%)
                        </span>
                      </td>
                    </tr>

                    {isOpen && (
                      <tr className="bg-slate-50/80 dark:bg-slate-900/50">
                        <td colSpan={6} className="px-6 py-3">
                          {r.anyCount === 0 ? (
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              ยังไม่มีบุคลากรในตำแหน่ง {r.label} ที่ได้รับสิทธิ์ RG, EMS หรือ 1669 (สามารถตั้งค่าได้ที่หน้าตารางเวร → ปุ่ม "บุคลากร")
                            </p>
                          ) : (
                            <div className="flex flex-wrap gap-2">
                              {r.members
                                .filter(
                                  (m) =>
                                    canPerformERRegistry(m) ||
                                    canPerformEMS(m) ||
                                    canPerform1669(m)
                                )
                                .map((m) => (
                                  <div
                                    key={m.id}
                                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] dark:border-slate-700 dark:bg-slate-900"
                                  >
                                    <span className="font-medium text-slate-800 dark:text-slate-200">
                                      {formatStaffShortName(m)}
                                    </span>
                                    {canPerformERRegistry(m) && (
                                      <span className="rounded-[3px] bg-cyan-100 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-cyan-800 dark:bg-cyan-950/80 dark:text-cyan-300">
                                        RG
                                      </span>
                                    )}
                                    {canPerformEMS(m) && (
                                      <span className="rounded-[3px] bg-emerald-100 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300">
                                        EMS
                                      </span>
                                    )}
                                    {canPerform1669(m) && (
                                      <span className="rounded-[3px] bg-indigo-100 px-1 py-0.5 font-mono text-[9px] font-bold leading-none text-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300">
                                        1669
                                      </span>
                                    )}
                                  </div>
                                ))}
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-slate-200 bg-slate-50 font-semibold text-slate-900 tabular-nums dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-100">
                <td className="px-4 py-2.5">รวมทั้งหน่วยงาน</td>
                <td className="px-4 py-2.5 text-right font-mono">
                  {roleReadinessSummary.totals.total} คน
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-cyan-700 dark:text-cyan-300">
                  {roleReadinessSummary.totals.rgCount} คน
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-emerald-700 dark:text-emerald-300">
                  {roleReadinessSummary.totals.emsCount} คน
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-indigo-700 dark:text-indigo-300">
                  {roleReadinessSummary.totals.c1669Count} คน
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-teal-700 dark:text-teal-300">
                  {roleReadinessSummary.totals.anyCount} คน (
                  {roleReadinessSummary.totals.total > 0
                    ? Math.round(
                        (roleReadinessSummary.totals.anyCount /
                          roleReadinessSummary.totals.total) *
                          100
                      )
                    : 0}
                  %)
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      {/* Middle Row: Benner Competency Structure & Buriram FY 2567 Baseline */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* Benner & Skill Mix */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            โครงสร้างสมรรถนะพยาบาลตามบันไดวิชาชีพของ Benner (1984)
          </h2>
          <p className="mt-0.5 mb-4 text-xs text-slate-500 dark:text-slate-400">
            กำลังคนแผนก ER โรงพยาบาลบุรีรัมย์ ทั้งหมด {activeStaff.length} คน (RN{' '}
            {activeStaff.filter((s) => s.profession === 'RN').length} · Paramedic{' '}
            {activeStaff.filter((s) => s.profession === 'Paramedic').length} · AEMT{' '}
            {activeStaff.filter((s) => s.profession === 'AEMT').length} · NA{' '}
            {activeStaff.filter((s) => s.profession === 'NA').length})
          </p>

          <div className="space-y-3">
            {bennerBreakdown.map((b) => (
              <div key={b.key}>
                <div className="mb-1 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700 dark:text-slate-300">{b.label}</span>
                  <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {b.count} คน ({b.pct}%)
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div style={{ width: `${b.pct}%` }} className={`h-full rounded-full ${b.color}`} />
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Buriram Hospital FY 2567 Historical Triage Volume */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            ฐานข้อมูลสถิติผู้รับบริการแผนก ER โรงพยาบาลบุรีรัมย์ (ปี พ.ศ. 2567)
          </h2>
          <p className="mt-0.5 mb-4 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            รวม {BURIRAM_HISTORICAL_2567.totalAnnualVisits.toLocaleString()} ราย/ปี · เฉลี่ย{' '}
            {BURIRAM_HISTORICAL_2567.avgMonthlyVisits.toLocaleString()} ราย/เดือน (
            {BURIRAM_HISTORICAL_2567.avgDailyRange})
          </p>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                  <th className="pb-2 font-medium">ระดับความรุนแรง (MOPH ED Triage)</th>
                  <th className="pb-2 text-right font-medium">ราย/ปี</th>
                  <th className="pb-2 text-right font-medium">เฉลี่ย/เดือน</th>
                  <th className="pb-2 text-right font-medium">ชม./ราย</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                {BURIRAM_HISTORICAL_2567.triageAnnual.map((t) => (
                  <tr key={t.id}>
                    <td className="py-2.5 font-medium text-slate-800 dark:text-slate-200">
                      <span
                        style={{ backgroundColor: t.color }}
                        className="mr-2 inline-block h-2.5 w-2.5 rounded-xs"
                      />
                      {t.label}
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-700 dark:text-slate-300">
                      {t.annual.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white">
                      {t.monthly.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-500 dark:text-slate-400">
                      {t.hoursPerCase.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Bottom Row: Unplanned Events Manager (30/month from Page 2) + Fatigue Risk Watchlist */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-[#111827]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                บันทึกเหตุการณ์นอกเหนือแผนและการจัดเวรแทนอัตโนมัติ
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                รองรับเหตุการณ์เฉลี่ย 30 ครั้ง/เดือน (ลาป่วย 12 · ลากิจ 7 · ออกหน่วยปฐมพยาบาล 6 · วิทยากร 5)
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAddEvent}
            className="mb-4 grid grid-cols-1 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 sm:grid-cols-12 dark:border-slate-800 dark:bg-slate-900/60"
          >
            <select
              value={evStaffId}
              onChange={(e) => setEvStaffId(e.target.value)}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 sm:col-span-4 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {activeStaff.map((s) => (
                <option key={s.id} value={s.id}>
                  {formatStaffShortName(s)} ({s.profession})
                </option>
              ))}
            </select>
            <select
              value={evDay}
              onChange={(e) => setEvDay(Number(e.target.value))}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs font-mono text-slate-900 sm:col-span-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  วันที่ {d}
                </option>
              ))}
            </select>
            <select
              value={evType}
              onChange={(e) => setEvType(e.target.value as UnplannedEvent['type'])}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 sm:col-span-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="ลาป่วย">ลาป่วย</option>
              <option value="ลากิจ">ลากิจ</option>
              <option value="วิทยากร">วิทยากร</option>
              <option value="ออกหน่วยปฐมพยาบาล">ออกหน่วยปฐมพยาบาล</option>
            </select>
            <select
              value={evShift}
              onChange={(e) => setEvShift(e.target.value as 'ด' | 'ช' | 'บ')}
              className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 sm:col-span-2 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            >
              <option value="ด">เวรดึก</option>
              <option value="ช">เวรเช้า</option>
              <option value="บ">เวรบ่าย</option>
            </select>
            <button
              type="submit"
              className="inline-flex h-9 items-center justify-center gap-1 rounded-lg bg-teal-700 px-3 text-xs font-medium text-white hover:bg-teal-800 sm:col-span-2"
            >
              <Plus className="h-3.5 w-3.5" />
              บันทึก
            </button>
            <input
              type="text"
              value={evNote}
              onChange={(e) => setEvNote(e.target.value)}
              placeholder="หมายเหตุเพิ่มเติม (ไม่บังคับ) เช่น แจ้งล่วงหน้า 3 ชม."
              className="h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 sm:col-span-12 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
          </form>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {unplannedEvents.map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
              >
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    วันที่ {ev.day} · {ev.staffName} ·{' '}
                    <span className="text-amber-700 dark:text-amber-400">{ev.type}</span> (เวร{ev.shiftAffected})
                  </div>
                  <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                    {ev.note ? `${ev.note} · ` : ''}
                    {ev.replacementStaffName
                      ? `ผู้ขึ้นเวรแทน: ${ev.replacementStaffName}`
                      : 'ยังไม่ได้จัดผู้ขึ้นเวรแทน'}
                  </div>
                </div>
                {ev.status === 'จัดเวรแทนแล้ว' ? (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    จัดเวรแทนแล้ว
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => onAutoReplaceEvent(ev.id)}
                    className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3 text-xs font-medium text-white hover:bg-teal-800"
                  >
                    <UserCheck className="h-3.5 w-3.5" />
                    จัดเวรแทนอัตโนมัติ (AI)
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Burnout & Fatigue Risk Watchlist (Page 14 & 18) */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-[#111827]">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            เฝ้าระวังความเหนื่อยล้าสะสม (Staff Fatigue)
          </h2>
          <p className="mt-0.5 mb-4 text-xs text-slate-500 dark:text-slate-400">
            ติดตามบุคลากรที่ขึ้นเวรติดกันตั้งแต่ 6 เวรขึ้นไป หรือมีวันควบ 2 เวร
          </p>

          {fatigueRisks.length === 0 ? (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              ไม่พบบุคลากรที่มีความเสี่ยงภาวะเหนื่อยล้าเกินเกณฑ์ในเดือนนี้
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {fatigueRisks.map((r) => (
                <div key={r.staffId} className="flex items-center justify-between gap-2 py-2.5 text-xs">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-900 dark:text-slate-100">
                      {r.name}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      รวม {r.totalShifts} เวร · ส–อา {r.weekendShifts} เวร
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono tabular-nums">
                    <div
                      className={
                        r.maxConsecutiveFound > 6
                          ? 'font-semibold text-red-600 dark:text-red-400'
                          : 'font-medium text-amber-600 dark:text-amber-400'
                      }
                    >
                      ติดกัน {r.maxConsecutiveFound} เวร
                    </div>
                    {r.doubleCount > 0 && (
                      <div className="text-[11px] text-orange-600 dark:text-orange-400">
                        ควบเวร {r.doubleCount} วัน
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {pdfReportOpen && (
        <MonthlyPdfReportModal
          activeUnit={resolvedUnitForReport}
          activeMonth={activeMonth}
          oa={oa}
          onClose={() => setPdfReportOpen(false)}
        />
      )}
    </div>
  );
};
