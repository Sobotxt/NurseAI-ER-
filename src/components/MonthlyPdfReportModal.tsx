import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  CheckCircle2,
  FileDown,
  FileText,
  Loader2,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  MonthRecord,
  OAReport,
  Profession,
  ShiftCode,
  StaffMember,
  UnitWorkspace,
} from '../types/staffing';
import {
  canPerform1669,
  canPerformEMS,
  canPerformERRegistry,
  formatStaffShortName,
  getBennerFromYears,
  getDaysInMonth,
  getShiftsInCode,
  getThaiPublicHolidayName,
  getWeekdayIndex,
  isDoubleShift,
  isLeaveCode,
  isWeekend,
  SHIFT_TIME_DEFINITIONS,
  THAI_MONTHS,
  THAI_WEEKDAYS_SHORT,
} from '../utils/optimizer';

interface MonthlyPdfReportModalProps {
  activeUnit: UnitWorkspace;
  activeMonth: MonthRecord;
  oa: OAReport;
  onClose: () => void;
}

interface StaffReportRow {
  member: StaffMember;
  shortName: string;
  fullName: string;
  roleLabel: string;
  permissionsLabel: string;
  night: number;
  morning: number;
  afternoon: number;
  doubleCount: number;
  totalShifts: number;
  totalHours: number;
  weekendShifts: number;
  leaveDays: number;
  offDays: number;
  maxConsecutive: number;
  diffFromAvg: number;
  rgDuties: number;
  emsDuties: number;
  c1669Duties: number;
}

type ProfessionScope = 'ALL' | 'RN' | 'MEDIC' | 'NA';

function chunkArray<T>(items: T[], firstChunkSize: number, nextChunkSize: number): T[][] {
  if (items.length === 0) return [[]];
  const chunks: T[][] = [];
  let cursor = 0;
  chunks.push(items.slice(0, firstChunkSize));
  cursor = firstChunkSize;
  while (cursor < items.length) {
    chunks.push(items.slice(cursor, cursor + nextChunkSize));
    cursor += nextChunkSize;
  }
  return chunks;
}

function getProfessionDisplay(member: StaffMember): string {
  if (member.profession === 'RN') {
    const benner = member.bennerLevel || getBennerFromYears(member.experienceYears);
    const shortBenner =
      benner === 'Advanced Beginner'
        ? 'Adv. Beg.'
        : benner;
    return member.regCode
      ? `RN (${member.regCode}) · ${shortBenner}`
      : `RN · ${shortBenner}`;
  }
  if (member.profession === 'Paramedic') return 'Paramedic';
  if (member.profession === 'AEMT') return 'AEMT';
  return 'ผู้ช่วยเหลือคนไข้ (NA)';
}

function getPaperCellClass(code: ShiftCode | ''): string {
  switch (code) {
    case 'ด':
      return 'bg-[#dbeafe] text-[#1e3a8a] font-bold';
    case 'ช':
      return 'bg-[#fef3c7] text-[#78350f] font-bold';
    case 'บ':
      return 'bg-[#ffedd5] text-[#9a3412] font-bold';
    case 'ชบ':
    case 'ดบ':
    case 'ดช':
      return 'bg-[#fee2e2] text-[#991b1b] font-bold';
    case 'ล':
    case 'ป':
    case 'ก':
    case 'ว':
      return 'bg-[#f1f5f9] text-[#475569] font-medium';
    case 'ปฐม':
      return 'bg-[#ec4899] text-white font-bold';
    case 'ปช':
    case 'อบรม':
      return 'bg-[#0ea5e9] text-white font-bold';
    case 'OFF':
      return 'bg-[#dc2626] text-white font-bold';
    default:
      return 'text-[#cbd5e1]';
  }
}

export const MonthlyPdfReportModal: React.FC<MonthlyPdfReportModalProps> = ({
  activeUnit,
  activeMonth,
  oa,
  onClose,
}) => {
  const previewPagesRef = useRef<HTMLDivElement | null>(null);
  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);
  const monthName = THAI_MONTHS[activeMonth.monthIndex];

  const [professionScope, setProfessionScope] = useState<ProfessionScope>('ALL');
  const [includeWorkloadSummary, setIncludeWorkloadSummary] = useState(true);
  const [includeRosterMatrix, setIncludeRosterMatrix] = useState(true);
  const [includeSignatures, setIncludeSignatures] = useState(true);
  const [showOptionsPanel, setShowOptionsPanel] = useState(false);

  const [reportUnitName, setReportUnitName] = useState(activeUnit.name);
  const [preparerName, setPreparerName] = useState('');
  const [headNurseName, setHeadNurseName] = useState('');
  const [directorName, setDirectorName] = useState('');
  const [reportNote, setReportNote] = useState('');

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const activeStaff = useMemo(
    () => activeUnit.staff.filter((s) => s.active),
    [activeUnit.staff]
  );

  const scopedStaff = useMemo(() => {
    return activeStaff.filter((s) => {
      if (professionScope === 'RN') return s.profession === 'RN';
      if (professionScope === 'MEDIC')
        return s.profession === 'Paramedic' || s.profession === 'AEMT';
      if (professionScope === 'NA') return s.profession === 'NA';
      return true;
    });
  }, [activeStaff, professionScope]);

  const oaStatMap = useMemo(() => {
    const map = new Map<string, (typeof oa.staffStats)[number]>();
    for (const st of oa.staffStats) {
      map.set(st.staffId, st);
    }
    return map;
  }, [oa.staffStats]);

  const reportRows: StaffReportRow[] = useMemo(() => {
    return scopedStaff.map((member) => {
      const row = activeMonth.schedule[member.id] || {};
      let night = 0;
      let morning = 0;
      let afternoon = 0;
      let doubleCount = 0;
      let leaveDays = 0;
      let workingDays = 0;
      let weekendShifts = 0;
      let rgDuties = 0;
      let emsDuties = 0;
      let c1669Duties = 0;

      for (let d = 1; d <= daysInMonth; d++) {
        const cell = row[d];
        const code = cell?.code || '';
        const shifts = getShiftsInCode(code);

        if (isLeaveCode(code)) {
          leaveDays++;
        }
        if (shifts.length > 0) {
          workingDays++;
          if (isDoubleShift(code)) doubleCount++;
          if (isWeekend(activeMonth.yearBE, activeMonth.monthIndex, d)) {
            weekendShifts += shifts.length;
          }
          for (const sh of shifts) {
            if (sh === 'ด') night++;
            else if (sh === 'ช') morning++;
            else if (sh === 'บ') afternoon++;
          }
          if (cell?.duty === 'RG') rgDuties++;
          if (cell?.duty === 'EMS') emsDuties++;
          if (cell?.duty === '1669') c1669Duties++;
        }
      }

      const totalShifts = night + morning + afternoon;
      const offDays = Math.max(0, daysInMonth - workingDays - leaveDays);
      const oaStat = oaStatMap.get(member.id);

      const perms: string[] = [];
      if (canPerformERRegistry(member)) perms.push('RG');
      if (canPerformEMS(member)) perms.push('EMS');
      if (canPerform1669(member)) perms.push('1669');

      return {
        member,
        shortName: formatStaffShortName(member),
        fullName: `${member.prefix}${member.firstName} ${member.lastName}`,
        roleLabel: getProfessionDisplay(member),
        permissionsLabel: perms.length > 0 ? perms.join(', ') : '—',
        night,
        morning,
        afternoon,
        doubleCount,
        totalShifts,
        totalHours: totalShifts * 8,
        weekendShifts,
        leaveDays,
        offDays,
        maxConsecutive: oaStat?.maxConsecutiveFound ?? 0,
        diffFromAvg: Number((totalShifts - oa.averageShifts).toFixed(1)),
        rgDuties,
        emsDuties,
        c1669Duties,
      };
    });
  }, [
    scopedStaff,
    activeMonth.schedule,
    activeMonth.yearBE,
    activeMonth.monthIndex,
    daysInMonth,
    oaStatMap,
    oa.averageShifts,
  ]);

  const totals = useMemo(() => {
    return reportRows.reduce(
      (acc, r) => ({
        staffCount: acc.staffCount + 1,
        night: acc.night + r.night,
        morning: acc.morning + r.morning,
        afternoon: acc.afternoon + r.afternoon,
        doubleCount: acc.doubleCount + r.doubleCount,
        totalShifts: acc.totalShifts + r.totalShifts,
        totalHours: acc.totalHours + r.totalHours,
        weekendShifts: acc.weekendShifts + r.weekendShifts,
        leaveDays: acc.leaveDays + r.leaveDays,
        offDays: acc.offDays + r.offDays,
      }),
      {
        staffCount: 0,
        night: 0,
        morning: 0,
        afternoon: 0,
        doubleCount: 0,
        totalShifts: 0,
        totalHours: 0,
        weekendShifts: 0,
        leaveDays: 0,
        offDays: 0,
      }
    );
  }, [reportRows]);

  const professionCounts = useMemo(() => {
    const count = (p: Profession) => scopedStaff.filter((s) => s.profession === p).length;
    return {
      rn: count('RN'),
      paramedic: count('Paramedic'),
      aemt: count('AEMT'),
      na: count('NA'),
    };
  }, [scopedStaff]);

  const dailyTotals = useMemo(() => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      let dCount = 0;
      let cCount = 0;
      let bCount = 0;
      let workingStaff = 0;
      for (const member of scopedStaff) {
        const code = activeMonth.schedule[member.id]?.[day]?.code || '';
        const shifts = getShiftsInCode(code);
        if (shifts.length > 0) workingStaff++;
        for (const sh of shifts) {
          if (sh === 'ด') dCount++;
          else if (sh === 'ช') cCount++;
          else if (sh === 'บ') bCount++;
        }
      }
      return { day, dCount, cCount, bCount, workingStaff };
    });
  }, [scopedStaff, activeMonth.schedule, daysInMonth]);

  const dayColumns = useMemo(
    () =>
      Array.from({ length: daysInMonth }, (_, i) => {
        const day = i + 1;
        const dow = getWeekdayIndex(activeMonth.yearBE, activeMonth.monthIndex, day);
        const holiday = getThaiPublicHolidayName(activeMonth.yearBE, activeMonth.monthIndex, day);
        return {
          day,
          weekday: THAI_WEEKDAYS_SHORT[dow],
          weekend: dow === 0 || dow === 6,
          holiday,
        };
      }),
    [daysInMonth, activeMonth.yearBE, activeMonth.monthIndex]
  );

  // Paginate cleanly so every A4 landscape page fits with zero overflow
  const summaryPages = useMemo(() => {
    if (!includeWorkloadSummary) return [];
    return chunkArray(reportRows, 13, 17);
  }, [includeWorkloadSummary, reportRows]);

  const matrixPages = useMemo(() => {
    if (!includeRosterMatrix) return [];
    return chunkArray(reportRows, 15, 16);
  }, [includeRosterMatrix, reportRows]);

  const totalPages = summaryPages.length + matrixPages.length;

  const printedTimestamp = useMemo(() => {
    const now = new Date();
    const d = now.getDate();
    const m = THAI_MONTHS[now.getMonth()];
    const yBE = now.getFullYear() + 543;
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${d} ${m} ${yBE} เวลา ${hh}:${mm} น.`;
  }, []);

  const scopeLabel =
    professionScope === 'ALL'
      ? 'บุคลากรทุกตำแหน่ง'
      : professionScope === 'RN'
      ? 'เฉพาะพยาบาลวิชาชีพ (RN)'
      : professionScope === 'MEDIC'
      ? 'เฉพาะ Paramedic / AEMT'
      : 'เฉพาะผู้ช่วยเหลือคนไข้ (NA)';

  const handlePrint = () => {
    window.print();
  };

  const handleDownloadPdf = async () => {
    if (totalPages === 0) return;
    setIsExportingPdf(true);
    setExportMessage(null);
    try {
      if ('fonts' in document) {
        await document.fonts.ready;
      }
      const container = previewPagesRef.current;
      if (!container) return;
      const pageNodes = Array.from(container.querySelectorAll<HTMLElement>('[data-pdf-page]'));
      if (pageNodes.length === 0) return;

      const pdf = new jsPDF({
        orientation: 'landscape',
        unit: 'mm',
        format: 'a4',
        compress: true,
      });

      for (let i = 0; i < pageNodes.length; i++) {
        const node = pageNodes[i];
        const canvas = await html2canvas(node, {
          scale: 2,
          useCORS: true,
          backgroundColor: '#ffffff',
          logging: false,
          width: node.offsetWidth,
          height: node.offsetHeight,
          windowWidth: node.offsetWidth,
        });
        const imgData = canvas.toDataURL('image/png');
        if (i > 0) pdf.addPage('a4', 'landscape');
        pdf.addImage(imgData, 'PNG', 0, 0, 297, 210, undefined, 'FAST');
      }

      const safeUnit = reportUnitName.trim().replace(/[\\/:*?"<>|]/g, '_') || 'ER';
      const fileName = `รายงานสรุปภาระงาน_${safeUnit}_${monthName}_${activeMonth.yearBE}.pdf`;
      pdf.save(fileName);
      setExportMessage(`สร้างและดาวน์โหลดไฟล์ ${fileName} สำเร็จ (${pageNodes.length} หน้า)`);
    } catch (err) {
      console.error('Failed to generate PDF:', err);
      setExportMessage('เกิดข้อผิดพลาดในการสร้างไฟล์ PDF อัตโนมัติ สามารถกดปุ่ม "พิมพ์ / Save as PDF" ได้ทันที');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const renderSignatureSection = (compact = false) => {
    if (!includeSignatures) return null;
    return (
      <div className={compact ? 'mt-3 pt-2 border-t border-[#cbd5e1]' : 'mt-5 pt-3 border-t border-[#cbd5e1]'}>
        {reportNote.trim() && (
          <div className="mb-3 rounded border border-[#cbd5e1] bg-[#f8fafc] px-3 py-1.5 text-[10px] text-[#334155]">
            <span className="font-semibold text-[#0f172a]">หมายเหตุหัวหน้าพยาบาล: </span>
            {reportNote.trim()}
          </div>
        )}
        <div className="grid grid-cols-3 gap-8 pt-1 text-center text-[10px] text-[#334155]">
          <div>
            <div className="mb-5 text-[#64748b]">ผู้จัดทำตารางเวร / หัวหน้าเวร</div>
            <div className="mx-auto w-52 border-b border-dotted border-[#64748b] pb-1 font-medium text-[#0f172a]">
              {preparerName.trim() || '\u00A0'}
            </div>
            <div className="mt-1 text-[9px] text-[#64748b]">(ลงชื่อ / ตำแหน่ง / วันที่)</div>
          </div>
          <div>
            <div className="mb-5 text-[#64748b]">ผู้ตรวจสอบ / หัวหน้าหอผู้ป่วย</div>
            <div className="mx-auto w-52 border-b border-dotted border-[#64748b] pb-1 font-medium text-[#0f172a]">
              {headNurseName.trim() || '\u00A0'}
            </div>
            <div className="mt-1 text-[9px] text-[#64748b]">(ลงชื่อ / หัวหน้าหอผู้ป่วย / วันที่)</div>
          </div>
          <div>
            <div className="mb-5 text-[#64748b]">ผู้อนุมัติ / หัวหน้ากลุ่มงานการพยาบาล</div>
            <div className="mx-auto w-52 border-b border-dotted border-[#64748b] pb-1 font-medium text-[#0f172a]">
              {directorName.trim() || '\u00A0'}
            </div>
            <div className="mt-1 text-[9px] text-[#64748b]">(ลงชื่อ / ผู้อนุมัติ / วันที่)</div>
          </div>
        </div>
      </div>
    );
  };

  const renderPages = (forPrint = false) => {
    let pageCounter = 0;
    const summaryStartRowOffset: number[] = [];
    summaryPages.reduce((acc, chunk) => {
      summaryStartRowOffset.push(acc);
      return acc + chunk.length;
    }, 0);

    const matrixStartRowOffset: number[] = [];
    matrixPages.reduce((acc, chunk) => {
      matrixStartRowOffset.push(acc);
      return acc + chunk.length;
    }, 0);

    return (
      <>
        {/* PART 1: MONTHLY WORKLOAD & SHIFT SUMMARY (ด/ช/บ) */}
        {summaryPages.map((chunk, pageIdx) => {
          pageCounter++;
          const currentPageNo = pageCounter;
          const isFirst = pageIdx === 0;
          const isLastSummary = pageIdx === summaryPages.length - 1;
          const showSigHere = isLastSummary && !includeRosterMatrix;
          const rowStart = summaryStartRowOffset[pageIdx];

          return (
            <section
              key={`summary-page-${pageIdx}`}
              data-pdf-page={!forPrint ? `summary-${pageIdx}` : undefined}
              className="pdf-a4-page relative flex flex-col justify-between bg-white text-[#0f172a] shadow-lg"
              style={
                forPrint
                  ? undefined
                  : {
                      width: '1122px',
                      height: '794px',
                      padding: '24px 28px',
                    }
              }
            >
              <div>
                {/* Official Document Header */}
                <header className="flex items-start justify-between border-b-2 border-[#0f766e] pb-2.5">
                  <div>
                    <div className="text-[10px] font-semibold tracking-wide text-[#0f766e]">
                      โรงพยาบาลบุรีรัมย์ · กลุ่มภารกิจด้านการพยาบาล · หน่วยงาน{reportUnitName}
                    </div>
                    <h1 className="mt-0.5 text-[16px] font-bold text-[#0f172a]">
                      รายงานสรุปภาระงานและจำนวนเวรปฏิบัติงานรายเดือน (ด / ช / บ)
                    </h1>
                    <div className="mt-0.5 text-[11px] text-[#475569]">
                      ประจำเดือน{' '}
                      <span className="font-semibold text-[#0f172a]">
                        {monthName} พ.ศ. {activeMonth.yearBE}
                      </span>{' '}
                      ({daysInMonth} วัน) · ขอบเขต: {scopeLabel} · บันทึกตารางเวรล่าสุด:{' '}
                      {activeMonth.savedAt}
                    </div>
                  </div>
                  <div className="text-right text-[10px] text-[#475569]">
                    <div className="font-semibold text-[#0f172a]">
                      หน้า {currentPageNo} / {totalPages}
                    </div>
                    <div>พิมพ์เมื่อ: {printedTimestamp}</div>
                    <div className="mt-0.5 text-[9px] text-[#64748b]">
                      ด {SHIFT_TIME_DEFINITIONS['ด'].timeRange} · ช {SHIFT_TIME_DEFINITIONS['ช'].timeRange} · บ {SHIFT_TIME_DEFINITIONS['บ'].timeRange}
                    </div>
                  </div>
                </header>

                {/* Executive KPI Strip on Page 1 */}
                {isFirst && (
                  <div className="mt-3 grid grid-cols-4 gap-2.5">
                    <div className="rounded-lg border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2">
                      <div className="text-[10px] font-medium text-[#64748b]">
                        บุคลากรปฏิบัติงานในรายงาน
                      </div>
                      <div className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#0f172a]">
                        {totals.staffCount} คน
                      </div>
                      <div className="mt-0.5 text-[9.5px] text-[#475569]">
                        RN {professionCounts.rn} · Paramedic {professionCounts.paramedic} · AEMT{' '}
                        {professionCounts.aemt} · NA {professionCounts.na}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2">
                      <div className="text-[10px] font-medium text-[#64748b]">
                        สรุปจำนวนเวร ด / ช / บ รวมทั้งเดือน
                      </div>
                      <div className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#0f766e]">
                        {totals.totalShifts.toLocaleString()} เวร{' '}
                        <span className="text-[11px] font-medium text-[#475569]">
                          ({totals.totalHours.toLocaleString()} ชม.)
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[9.5px] tabular-nums text-[#334155]">
                        ดึก {totals.night} · เช้า {totals.morning} · บ่าย {totals.afternoon}
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2">
                      <div className="text-[10px] font-medium text-[#64748b]">
                        ค่าเฉลี่ยภาระงานและความสมดุล
                      </div>
                      <div className="mt-0.5 font-mono text-[16px] font-bold tabular-nums text-[#0f172a]">
                        {oa.averageShifts.toFixed(1)} เวร/คน
                      </div>
                      <div className="mt-0.5 font-mono text-[9.5px] tabular-nums text-[#475569]">
                        ส่วนต่างเวรรวม {oa.totalShiftSpread} · ควบเวร {totals.doubleCount} วัน · ส–อา{' '}
                        {totals.weekendShifts} เวร
                      </div>
                    </div>

                    <div className="rounded-lg border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2">
                      <div className="text-[10px] font-medium text-[#64748b]">
                        ผลการตรวจสอบมาตรฐานความปลอดภัย (OA)
                      </div>
                      <div
                        className={`mt-0.5 text-[14px] font-bold ${
                          oa.hardRuleViolations === 0 ? 'text-[#047857]' : 'text-[#b91c1c]'
                        }`}
                      >
                        {oa.hardRuleViolations === 0
                          ? 'ผ่านเกณฑ์ความปลอดภัย'
                          : `พบจุดต้องตรวจสอบ ${oa.hardRuleViolations} จุด`}
                      </div>
                      <div className="mt-0.5 text-[9.5px] text-[#475569]">
                        ลา/ภารกิจ {totals.leaveDays} วัน · วันหยุด {totals.offDays} วัน
                      </div>
                    </div>
                  </div>
                )}

                {/* Workload Summary Table */}
                <div className="mt-3 overflow-hidden rounded-md border border-[#cbd5e1]">
                  <table className="w-full border-collapse text-left text-[10.5px]">
                    <thead>
                      <tr className="border-b border-[#94a3b8] bg-[#f1f5f9] text-[#1e293b]">
                        <th className="w-8 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          ลำดับ
                        </th>
                        <th className="border-r border-[#cbd5e1] px-2 py-1.5 font-semibold">
                          ชื่อ–นามสกุล
                        </th>
                        <th className="border-r border-[#cbd5e1] px-2 py-1.5 font-semibold">
                          ตำแหน่ง / ระดับ Benner
                        </th>
                        <th className="w-12 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          อายุงาน
                        </th>
                        <th className="w-24 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          สิทธิ์หน้าที่
                        </th>
                        <th className="w-14 border-r border-[#cbd5e1] bg-[#eff6ff] px-1.5 py-1.5 text-center font-bold text-[#1e3a8a]">
                          ดึก (ด)
                        </th>
                        <th className="w-14 border-r border-[#cbd5e1] bg-[#fffbeb] px-1.5 py-1.5 text-center font-bold text-[#78350f]">
                          เช้า (ช)
                        </th>
                        <th className="w-14 border-r border-[#cbd5e1] bg-[#fff7ed] px-1.5 py-1.5 text-center font-bold text-[#9a3412]">
                          บ่าย (บ)
                        </th>
                        <th className="w-12 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          ควบ
                        </th>
                        <th className="w-14 border-r border-[#cbd5e1] bg-[#f0fdfa] px-1.5 py-1.5 text-center font-bold text-[#0f766e]">
                          รวมเวร
                        </th>
                        <th className="w-16 border-r border-[#cbd5e1] px-1.5 py-1.5 text-right font-semibold">
                          ชม.งาน
                        </th>
                        <th className="w-12 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          ส–อา
                        </th>
                        <th className="w-14 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          ลา/ภารกิจ
                        </th>
                        <th className="w-12 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          OFF
                        </th>
                        <th className="w-14 border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-semibold">
                          ติดกัน
                        </th>
                        <th className="w-16 px-1.5 py-1.5 text-right font-semibold">เทียบเฉลี่ย</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#e2e8f0]">
                      {chunk.map((r, i) => {
                        const rowNo = rowStart + i + 1;
                        const diffStr =
                          r.diffFromAvg > 0
                            ? `+${r.diffFromAvg}`
                            : r.diffFromAvg < 0
                            ? `${r.diffFromAvg}`
                            : '0';
                        return (
                          <tr
                            key={r.member.id}
                            className={i % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white'}
                          >
                            <td className="border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono tabular-nums text-[#64748b]">
                              {rowNo}
                            </td>
                            <td className="border-r border-[#e2e8f0] px-2 py-1 font-medium text-[#0f172a]">
                              {r.fullName}
                            </td>
                            <td className="border-r border-[#e2e8f0] px-2 py-1 text-[10px] text-[#334155]">
                              {r.roleLabel}
                            </td>
                            <td className="border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono tabular-nums text-[#475569]">
                              {r.member.experienceYears} ปี
                            </td>
                            <td className="border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono text-[9.5px] text-[#334155]">
                              {r.permissionsLabel}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#eff6ff]/50 px-1.5 py-1 text-center font-mono font-semibold tabular-nums text-[#1e3a8a]">
                              {r.night}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#fffbeb]/60 px-1.5 py-1 text-center font-mono font-semibold tabular-nums text-[#78350f]">
                              {r.morning}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#fff7ed]/60 px-1.5 py-1 text-center font-mono font-semibold tabular-nums text-[#9a3412]">
                              {r.afternoon}
                            </td>
                            <td
                              className={`border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono tabular-nums ${
                                r.doubleCount > 0
                                  ? 'font-bold text-[#b91c1c]'
                                  : 'text-[#64748b]'
                              }`}
                            >
                              {r.doubleCount}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#f0fdfa]/70 px-1.5 py-1 text-center font-mono font-bold tabular-nums text-[#0f766e]">
                              {r.totalShifts}
                            </td>
                            <td className="border-r border-[#e2e8f0] px-1.5 py-1 text-right font-mono tabular-nums text-[#0f172a]">
                              {r.totalHours}
                            </td>
                            <td className="border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono tabular-nums text-[#334155]">
                              {r.weekendShifts}
                            </td>
                            <td className="border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono tabular-nums text-[#475569]">
                              {r.leaveDays}
                            </td>
                            <td className="border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono tabular-nums text-[#64748b]">
                              {r.offDays}
                            </td>
                            <td
                              className={`border-r border-[#e2e8f0] px-1.5 py-1 text-center font-mono tabular-nums ${
                                r.maxConsecutive > 6
                                  ? 'font-bold text-[#b91c1c]'
                                  : 'text-[#475569]'
                              }`}
                            >
                              {r.maxConsecutive}
                            </td>
                            <td
                              className={`px-1.5 py-1 text-right font-mono tabular-nums ${
                                Math.abs(r.diffFromAvg) >= 4
                                  ? 'font-semibold text-[#b45309]'
                                  : 'text-[#475569]'
                              }`}
                            >
                              {diffStr}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>

                    {isLastSummary && (
                      <tfoot>
                        <tr className="border-t-2 border-[#94a3b8] bg-[#f1f5f9] font-bold text-[#0f172a]">
                          <td colSpan={5} className="border-r border-[#cbd5e1] px-2 py-1.5 text-right">
                            รวมภาระงานทั้งหมด ({totals.staffCount} คน) / ค่าเฉลี่ย{' '}
                            {totals.staffCount > 0
                              ? (totals.totalShifts / totals.staffCount).toFixed(1)
                              : '0.0'}{' '}
                            เวรต่อคน
                          </td>
                          <td className="border-r border-[#cbd5e1] bg-[#dbeafe] px-1.5 py-1.5 text-center font-mono tabular-nums text-[#1e3a8a]">
                            {totals.night}
                          </td>
                          <td className="border-r border-[#cbd5e1] bg-[#fef3c7] px-1.5 py-1.5 text-center font-mono tabular-nums text-[#78350f]">
                            {totals.morning}
                          </td>
                          <td className="border-r border-[#cbd5e1] bg-[#ffedd5] px-1.5 py-1.5 text-center font-mono tabular-nums text-[#9a3412]">
                            {totals.afternoon}
                          </td>
                          <td className="border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-mono tabular-nums">
                            {totals.doubleCount}
                          </td>
                          <td className="border-r border-[#cbd5e1] bg-[#ccfbf1] px-1.5 py-1.5 text-center font-mono tabular-nums text-[#0f766e]">
                            {totals.totalShifts}
                          </td>
                          <td className="border-r border-[#cbd5e1] px-1.5 py-1.5 text-right font-mono tabular-nums">
                            {totals.totalHours.toLocaleString()}
                          </td>
                          <td className="border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-mono tabular-nums">
                            {totals.weekendShifts}
                          </td>
                          <td className="border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-mono tabular-nums">
                            {totals.leaveDays}
                          </td>
                          <td className="border-r border-[#cbd5e1] px-1.5 py-1.5 text-center font-mono tabular-nums">
                            {totals.offDays}
                          </td>
                          <td colSpan={2} className="px-1.5 py-1.5 text-center text-[9.5px] font-medium text-[#475569]">
                            เกณฑ์ 8 ชม./เวร
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                {showSigHere && renderSignatureSection(false)}
              </div>

              <footer className="mt-2 flex items-center justify-between border-t border-[#e2e8f0] pt-1.5 text-[9.5px] text-[#64748b]">
                <span>
                  NurseAI-ER โรงพยาบาลบุรีรัมย์ · เอกสารรายงานสรุปภาระงานรายเดือน
                </span>
                <span>
                  คำอธิบายเวร: ด = 00:00-08:00 น. | ช = 08:00-16:00 น. | บ = 16:00-24:00 น. | ชบ/ดบ/ดช = เวรควบ
                </span>
              </footer>
            </section>
          );
        })}

        {/* PART 2: FINALIZED MONTHLY ROSTER MATRIX (1..31) */}
        {matrixPages.map((chunk, pageIdx) => {
          pageCounter++;
          const currentPageNo = pageCounter;
          const isLastMatrix = pageIdx === matrixPages.length - 1;
          const rowStart = matrixStartRowOffset[pageIdx];

          return (
            <section
              key={`matrix-page-${pageIdx}`}
              data-pdf-page={!forPrint ? `matrix-${pageIdx}` : undefined}
              className="pdf-a4-page relative flex flex-col justify-between bg-white text-[#0f172a] shadow-lg"
              style={
                forPrint
                  ? undefined
                  : {
                      width: '1122px',
                      height: '794px',
                      padding: '20px 24px',
                    }
              }
            >
              <div>
                <header className="flex items-start justify-between border-b-2 border-[#0f766e] pb-2">
                  <div>
                    <div className="text-[10px] font-semibold tracking-wide text-[#0f766e]">
                      โรงพยาบาลบุรีรัมย์ · กลุ่มภารกิจด้านการพยาบาล · หน่วยงาน{reportUnitName}
                    </div>
                    <h1 className="mt-0.5 text-[15px] font-bold text-[#0f172a]">
                      ตารางเวรปฏิบัติงานรายเดือนฉบับสรุป ประจำเดือน {monthName} พ.ศ. {activeMonth.yearBE}
                    </h1>
                  </div>
                  <div className="text-right text-[10px] text-[#475569]">
                    <div className="font-semibold text-[#0f172a]">
                      หน้า {currentPageNo} / {totalPages}
                    </div>
                    <div>ขอบเขต: {scopeLabel} · พิมพ์เมื่อ: {printedTimestamp}</div>
                  </div>
                </header>

                <div className="mt-2.5 overflow-hidden rounded border border-[#cbd5e1]">
                  <table className="w-full table-fixed border-collapse text-[8.5px]">
                    <thead>
                      <tr className="border-b border-[#94a3b8] bg-[#f1f5f9] text-[#1e293b]">
                        <th className="w-6 border-r border-[#cbd5e1] py-1 text-center font-semibold">
                          #
                        </th>
                        <th className="w-[126px] border-r border-[#cbd5e1] px-1.5 py-1 text-left font-semibold">
                          ชื่อ–นามสกุล
                        </th>
                        <th className="w-[46px] border-r border-[#cbd5e1] px-1 py-1 text-center font-semibold">
                          ตำแหน่ง
                        </th>
                        {dayColumns.map((col) => (
                          <th
                            key={col.day}
                            className={`border-r border-[#cbd5e1] py-0.5 text-center leading-tight ${
                              col.holiday
                                ? 'bg-[#fee2e2] text-[#991b1b]'
                                : col.weekend
                                ? 'bg-[#e2e8f0] text-[#334155]'
                                : ''
                            }`}
                          >
                            <div className="font-mono text-[8.5px] font-bold">{col.day}</div>
                            <div className="text-[7px] font-normal opacity-80">{col.weekday}</div>
                          </th>
                        ))}
                        <th className="w-6 border-r border-[#cbd5e1] bg-[#eff6ff] py-1 text-center font-bold text-[#1e3a8a]">
                          ด
                        </th>
                        <th className="w-6 border-r border-[#cbd5e1] bg-[#fffbeb] py-1 text-center font-bold text-[#78350f]">
                          ช
                        </th>
                        <th className="w-6 border-r border-[#cbd5e1] bg-[#fff7ed] py-1 text-center font-bold text-[#9a3412]">
                          บ
                        </th>
                        <th className="w-7 border-r border-[#cbd5e1] bg-[#f0fdfa] py-1 text-center font-bold text-[#0f766e]">
                          รวม
                        </th>
                        <th className="w-8 py-1 text-center font-semibold">ชม.</th>
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-[#e2e8f0]">
                      {chunk.map((r, i) => {
                        const rowNo = rowStart + i + 1;
                        const scheduleRow = activeMonth.schedule[r.member.id] || {};
                        return (
                          <tr
                            key={r.member.id}
                            className={i % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white'}
                          >
                            <td className="border-r border-[#e2e8f0] py-1 text-center font-mono text-[#64748b]">
                              {rowNo}
                            </td>
                            <td className="truncate border-r border-[#e2e8f0] px-1.5 py-1 font-medium text-[#0f172a]">
                              {r.shortName}
                            </td>
                            <td className="truncate border-r border-[#e2e8f0] px-1 py-1 text-center text-[8px] text-[#475569]">
                              {r.member.profession === 'RN' && r.member.regCode
                                ? `RN(${r.member.regCode})`
                                : r.member.profession}
                            </td>
                            {dayColumns.map((col) => {
                              const cell = scheduleRow[col.day];
                              const code = cell?.code || '';
                              const duty = cell?.duty || '';
                              return (
                                <td
                                  key={col.day}
                                  className={`border-r border-[#e2e8f0] py-0.5 text-center align-middle leading-none ${
                                    col.holiday
                                      ? 'bg-[#fef2f2]'
                                      : col.weekend
                                      ? 'bg-[#f8fafc]'
                                      : ''
                                  }`}
                                >
                                  {code ? (
                                    <div
                                      className={`mx-[1px] rounded-[2px] py-[2px] text-[8px] ${getPaperCellClass(
                                        code
                                      )}`}
                                    >
                                      <div>{code === 'อบรม' ? 'ปช' : code}</div>
                                      {duty && (
                                        <div className="mt-[1px] font-mono text-[6px] font-bold tracking-tight opacity-85">
                                          {duty}
                                        </div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-[8px] text-[#cbd5e1]">-</span>
                                  )}
                                </td>
                              );
                            })}
                            <td className="border-r border-[#e2e8f0] bg-[#eff6ff]/60 py-1 text-center font-mono font-semibold text-[#1e3a8a]">
                              {r.night}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#fffbeb]/70 py-1 text-center font-mono font-semibold text-[#78350f]">
                              {r.morning}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#fff7ed]/70 py-1 text-center font-mono font-semibold text-[#9a3412]">
                              {r.afternoon}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#f0fdfa]/80 py-1 text-center font-mono font-bold text-[#0f766e]">
                              {r.totalShifts}
                            </td>
                            <td className="py-1 text-center font-mono text-[#334155]">
                              {r.totalHours}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>

                    {isLastMatrix && (
                      <tfoot className="border-t-2 border-[#94a3b8] font-mono text-[8px]">
                        <tr className="bg-[#eff6ff] text-[#1e3a8a]">
                          <td
                            colSpan={3}
                            className="border-r border-[#cbd5e1] px-1.5 py-1 text-right font-sans font-bold"
                          >
                            รวมเวรดึก (ด) / วัน
                          </td>
                          {dailyTotals.map((dt) => (
                            <td
                              key={`d-${dt.day}`}
                              className="border-r border-[#cbd5e1] py-1 text-center font-bold"
                            >
                              {dt.dCount}
                            </td>
                          ))}
                          <td className="border-r border-[#cbd5e1] py-1 text-center font-bold">
                            {totals.night}
                          </td>
                          <td colSpan={4} className="bg-white" />
                        </tr>
                        <tr className="bg-[#fffbeb] text-[#78350f]">
                          <td
                            colSpan={3}
                            className="border-r border-[#cbd5e1] px-1.5 py-1 text-right font-sans font-bold"
                          >
                            รวมเวรเช้า (ช) / วัน
                          </td>
                          {dailyTotals.map((dt) => (
                            <td
                              key={`c-${dt.day}`}
                              className="border-r border-[#cbd5e1] py-1 text-center font-bold"
                            >
                              {dt.cCount}
                            </td>
                          ))}
                          <td className="border-r border-[#cbd5e1] bg-white" />
                          <td className="border-r border-[#cbd5e1] py-1 text-center font-bold">
                            {totals.morning}
                          </td>
                          <td colSpan={3} className="bg-white" />
                        </tr>
                        <tr className="bg-[#fff7ed] text-[#9a3412]">
                          <td
                            colSpan={3}
                            className="border-r border-[#cbd5e1] px-1.5 py-1 text-right font-sans font-bold"
                          >
                            รวมเวรบ่าย (บ) / วัน
                          </td>
                          {dailyTotals.map((dt) => (
                            <td
                              key={`b-${dt.day}`}
                              className="border-r border-[#cbd5e1] py-1 text-center font-bold"
                            >
                              {dt.bCount}
                            </td>
                          ))}
                          <td colSpan={2} className="border-r border-[#cbd5e1] bg-white" />
                          <td className="border-r border-[#cbd5e1] py-1 text-center font-bold">
                            {totals.afternoon}
                          </td>
                          <td className="border-r border-[#cbd5e1] bg-[#ccfbf1] py-1 text-center font-bold text-[#0f766e]">
                            {totals.totalShifts}
                          </td>
                          <td className="bg-[#f1f5f9] py-1 text-center font-bold text-[#0f172a]">
                            {totals.totalHours}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>

                {isLastMatrix && renderSignatureSection(true)}
              </div>

              <footer className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e8f0] pt-1.5 text-[9px] text-[#64748b]">
                <span>
                  สัญลักษณ์เวร: ด=ดึก (00:00-08:00) · ช=เช้า (08:00-16:00) · บ=บ่าย (16:00-24:00) · ชบ/ดบ/ดช=ควบเวร · OFF=วันหยุด (ล็อก) · ล=พักผ่อน · ป=ป่วย · ก=กิจ · ว=วิทยากร · ปฐม=ออกหน่วยปฐมพยาบาล · ปช=ประชุม/อบรม
                </span>
                <span>
                  งานเสริม: RG=ER Registry · EMS=ชุดปฏิบัติการ · 1669=สั่งการ/กู้ชีพ · SV=Service
                </span>
              </footer>
            </section>
          );
        })}
      </>
    );
  };

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-[2px] sm:p-5 print:hidden"
        onClick={onClose}
      >
        <div
          className="flex max-h-[94vh] w-full max-w-[1260px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#111827]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header & Export Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                <FileText className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 sm:text-base">
                  รายงานสรุปภาระงานรายเดือนแบบ PDF ({monthName} {activeMonth.yearBE})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ดึงข้อมูลตารางเวรที่สรุปแล้วพร้อมยอดเวร ด / ช / บ รายบุคคล ({reportRows.length} คน ·{' '}
                  {totalPages} หน้า A4 แนวนอน)
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowOptionsPanel((v) => !v)}
                className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
                  showOptionsPanel
                    ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                ตั้งค่าเอกสาร
              </button>

              <button
                type="button"
                onClick={handlePrint}
                disabled={totalPages === 0}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Printer className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                พิมพ์เอกสาร / Save PDF
              </button>

              <button
                type="button"
                onClick={handleDownloadPdf}
                disabled={isExportingPdf || totalPages === 0}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                {isExportingPdf ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    กำลังสร้างไฟล์ PDF...
                  </>
                ) : (
                  <>
                    <FileDown className="h-4 w-4" />
                    ดาวน์โหลดไฟล์ PDF
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="ปิดหน้าต่าง"
                className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Quick Section Toggles & Profession Scope Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center gap-3">
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={includeWorkloadSummary}
                  onChange={(e) => setIncludeWorkloadSummary(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                สรุปจำนวนเวร ด/ช/บ รายบุคคล
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={includeRosterMatrix}
                  onChange={(e) => setIncludeRosterMatrix(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                ตารางเวรปฏิบัติงานรายเดือน (1–{daysInMonth})
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={includeSignatures}
                  onChange={(e) => setIncludeSignatures(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                ช่องลงนามหัวหน้าพยาบาล
              </label>
            </div>

            <div className="flex items-center gap-1 rounded-lg bg-slate-200/75 p-0.5 dark:bg-slate-800">
              {(
                [
                  ['ALL', 'ทั้งหมด'],
                  ['RN', 'พยาบาล (RN)'],
                  ['MEDIC', 'Paramedic/AEMT'],
                  ['NA', 'ผู้ช่วยเหลือคนไข้'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setProfessionScope(key)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    professionScope === key
                      ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Optional Metadata & Signatory Editor */}
          {showOptionsPanel && (
            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-white px-5 py-3 sm:grid-cols-5 dark:border-slate-800 dark:bg-[#0F172A]">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  ชื่อหน่วยงานบนหัวรายงาน
                </label>
                <input
                  type="text"
                  value={reportUnitName}
                  onChange={(e) => setReportUnitName(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  ชื่อผู้จัดทำ / หัวหน้าเวร
                </label>
                <input
                  type="text"
                  value={preparerName}
                  onChange={(e) => setPreparerName(e.target.value)}
                  placeholder="เว้นว่างเพื่อลงนามบนกระดาษ"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  ชื่อหัวหน้าหอผู้ป่วย
                </label>
                <input
                  type="text"
                  value={headNurseName}
                  onChange={(e) => setHeadNurseName(e.target.value)}
                  placeholder="เว้นว่างเพื่อลงนามบนกระดาษ"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  ชื่อหัวหน้ากลุ่มงานการพยาบาล
                </label>
                <input
                  type="text"
                  value={directorName}
                  onChange={(e) => setDirectorName(e.target.value)}
                  placeholder="เว้นว่างเพื่อลงนามบนกระดาษ"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  หมายเหตุท้ายรายงาน (ถ้ามี)
                </label>
                <input
                  type="text"
                  value={reportNote}
                  onChange={(e) => setReportNote(e.target.value)}
                  placeholder="เช่น สรุปเวรฉบับสมบูรณ์ประจำเดือน"
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          )}

          {exportMessage && (
            <div className="flex items-center justify-between border-b border-teal-200 bg-teal-50 px-5 py-2 text-xs text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/50 dark:text-teal-200">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                {exportMessage}
              </span>
              <button
                type="button"
                onClick={() => setExportMessage(null)}
                className="underline opacity-80 hover:opacity-100"
              >
                ปิด
              </button>
            </div>
          )}

          {/* A4 Landscape Preview Desk */}
          <div className="roster-scroll flex-1 overflow-auto bg-slate-200/80 p-5 dark:bg-slate-950">
            {totalPages === 0 ? (
              <div className="mx-auto max-w-md rounded-xl border border-slate-300 bg-white p-8 text-center text-sm text-slate-600 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300">
                กรุณาเลือกอย่างน้อย 1 ส่วนประกอบรายงาน (สรุปจำนวนเวร ด/ช/บ หรือ ตารางเวรรายเดือน) เพื่อแสดงตัวอย่างเอกสาร
              </div>
            ) : (
              <div ref={previewPagesRef} className="mx-auto flex w-[1122px] flex-col gap-6">
                {renderPages(false)}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Portal for crisp native browser print (@media print) */}
      {typeof document !== 'undefined' &&
        totalPages > 0 &&
        createPortal(
          <div className="pdf-print-portal hidden print:block">{renderPages(true)}</div>,
          document.body
        )}
    </>
  );
};
