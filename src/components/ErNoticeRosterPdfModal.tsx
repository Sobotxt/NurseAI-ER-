import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import html2canvas from 'html2canvas-pro';
import { jsPDF } from 'jspdf';
import {
  CheckCircle2,
  FileDown,
  Loader2,
  Megaphone,
  Printer,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  MonthRecord,
  Profession,
  ShiftCode,
  StaffMember,
  UnitWorkspace,
} from '../types/staffing';
import {
  formatStaffShortName,
  getDaysInMonth,
  getShiftsInCode,
  getThaiPublicHolidayName,
  getWeekdayIndex,
  isLeaveCode,
  SHIFT_TIME_DEFINITIONS,
  THAI_MONTHS,
  THAI_MONTHS_SHORT,
  THAI_WEEKDAYS_SHORT,
} from '../utils/optimizer';

interface ErNoticeRosterPdfModalProps {
  activeUnit: UnitWorkspace;
  activeMonth: MonthRecord;
  initialAction?: 'preview' | 'download' | 'print';
  onClose: () => void;
}

type ProfessionScope = 'ALL' | 'RN' | 'MEDIC' | 'NA';
type DensityMode = 'standard' | 'compact';

interface PaginatedItem {
  kind: 'group' | 'staff';
  groupKey: 'RN' | 'MEDIC' | 'NA';
  groupTitle: string;
  member?: StaffMember;
  rowNo?: number;
}

function getProfessionGroup(profession: Profession): {
  key: 'RN' | 'MEDIC' | 'NA';
  title: string;
  shortRole: (m: StaffMember) => string;
} {
  if (profession === 'RN') {
    return {
      key: 'RN',
      title: 'พยาบาลวิชาชีพ (RN)',
      shortRole: (m) => (m.regCode ? `RN (${m.regCode})` : 'RN'),
    };
  }
  if (profession === 'Paramedic' || profession === 'AEMT') {
    return {
      key: 'MEDIC',
      title: 'นักปฏิบัติการฉุกเฉินการแพทย์ (Paramedic / AEMT)',
      shortRole: (m) => m.profession,
    };
  }
  return {
    key: 'NA',
    title: 'ผู้ช่วยเหลือคนไข้ (NA)',
    shortRole: () => 'NA',
  };
}

function getNoticeCellStyle(code: ShiftCode | ''): string {
  switch (code) {
    case 'ด':
      return 'bg-[#2563eb] text-white font-bold';
    case 'ช':
      return 'bg-[#fbbf24] text-[#451a03] font-bold';
    case 'บ':
      return 'bg-[#f97316] text-white font-bold';
    case 'ชบ':
      return 'bg-[#ea580c] text-white font-bold';
    case 'ดบ':
    case 'ดช':
      return 'bg-[#4f46e5] text-white font-bold';
    case 'OFF':
      return 'bg-[#dc2626] text-white font-bold';
    case 'ปช':
    case 'อบรม':
      return 'bg-[#0ea5e9] text-white font-bold';
    case 'ปฐม':
      return 'bg-[#ec4899] text-white font-bold';
    case 'ล':
    case 'ก':
      return 'bg-[#e2e8f0] text-[#334155] font-semibold';
    case 'ป':
      return 'bg-[#fee2e2] text-[#991b1b] font-semibold';
    case 'ว':
      return 'bg-[#ccfbf1] text-[#115e59] font-semibold';
    default:
      return 'text-[#cbd5e1]';
  }
}

export const ErNoticeRosterPdfModal: React.FC<ErNoticeRosterPdfModalProps> = ({
  activeUnit,
  activeMonth,
  initialAction = 'preview',
  onClose,
}) => {
  const previewPagesRef = useRef<HTMLDivElement | null>(null);
  const autoActionRanRef = useRef(false);

  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);
  const monthName = THAI_MONTHS[activeMonth.monthIndex];

  const [professionScope, setProfessionScope] = useState<ProfessionScope>('ALL');
  const [densityMode, setDensityMode] = useState<DensityMode>('standard');
  const [showDuties, setShowDuties] = useState(true);
  const [showShiftTotals, setShowShiftTotals] = useState(true);
  const [showDailySummary, setShowDailySummary] = useState(true);
  const [showSignatures, setShowSignatures] = useState(true);
  const [showOptionsPanel, setShowOptionsPanel] = useState(false);

  const [hospitalTitle, setHospitalTitle] = useState(
    'โรงพยาบาลบุรีรัมย์ · กลุ่มภารกิจด้านการพยาบาล'
  );
  const [noticeUnitTitle, setNoticeUnitTitle] = useState(activeUnit.name);
  const [noticeAnnouncement, setNoticeAnnouncement] = useState(
    'ติดประกาศประจำบอร์ดห้องฉุกเฉิน · กรณีขอแลกเวรหรือปรับเปลี่ยนเวร กรุณายื่นคำขอผ่านระบบล่วงหน้าเพื่อการรับรองตามลำดับขั้น'
  );
  const [headNurseName, setHeadNurseName] = useState('');
  const [approverName, setApproverName] = useState(
    activeMonth.approval?.approvedBy || ''
  );

  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const activeStaff = useMemo(
    () => activeUnit.staff.filter((s) => s.active),
    [activeUnit.staff]
  );

  const orderedScopedStaff = useMemo(() => {
    const filtered = activeStaff.filter((s) => {
      if (professionScope === 'RN') return s.profession === 'RN';
      if (professionScope === 'MEDIC') {
        return s.profession === 'Paramedic' || s.profession === 'AEMT';
      }
      if (professionScope === 'NA') return s.profession === 'NA';
      return true;
    });

    const rns = filtered.filter((s) => s.profession === 'RN');
    const medics = filtered.filter(
      (s) => s.profession === 'Paramedic' || s.profession === 'AEMT'
    );
    const nas = filtered.filter((s) => s.profession === 'NA');
    return [...rns, ...medics, ...nas];
  }, [activeStaff, professionScope]);

  const dayColumns = useMemo(
    () =>
      Array.from({ length: daysInMonth }, (_, i) => {
        const day = i + 1;
        const dow = getWeekdayIndex(activeMonth.yearBE, activeMonth.monthIndex, day);
        const holiday = getThaiPublicHolidayName(
          activeMonth.yearBE,
          activeMonth.monthIndex,
          day
        );
        return {
          day,
          weekday: THAI_WEEKDAYS_SHORT[dow],
          weekend: dow === 0 || dow === 6,
          holiday,
        };
      }),
    [daysInMonth, activeMonth.yearBE, activeMonth.monthIndex]
  );

  const monthHolidays = useMemo(
    () =>
      dayColumns
        .filter((c) => Boolean(c.holiday))
        .map((c) => `${c.day} ${THAI_MONTHS_SHORT[activeMonth.monthIndex]}: ${c.holiday}`),
    [dayColumns, activeMonth.monthIndex]
  );

  const dailyTotals = useMemo(() => {
    return Array.from({ length: daysInMonth }, (_, i) => {
      const day = i + 1;
      let dCount = 0;
      let cCount = 0;
      let bCount = 0;
      for (const member of orderedScopedStaff) {
        const code = activeMonth.schedule[member.id]?.[day]?.code || '';
        const shifts = getShiftsInCode(code);
        for (const sh of shifts) {
          if (sh === 'ด') dCount++;
          else if (sh === 'ช') cCount++;
          else if (sh === 'บ') bCount++;
        }
      }
      return { day, dCount, cCount, bCount };
    });
  }, [orderedScopedStaff, activeMonth.schedule, daysInMonth]);

  const staffTotalsMap = useMemo(() => {
    const map = new Map<
      string,
      { night: number; morning: number; afternoon: number; total: number; offOrLeave: number }
    >();
    let grandNight = 0;
    let grandMorning = 0;
    let grandAfternoon = 0;

    for (const member of orderedScopedStaff) {
      const row = activeMonth.schedule[member.id] || {};
      let night = 0;
      let morning = 0;
      let afternoon = 0;
      let offOrLeave = 0;
      for (let d = 1; d <= daysInMonth; d++) {
        const code = row[d]?.code || '';
        const shifts = getShiftsInCode(code);
        if (shifts.length === 0) {
          if (code === 'OFF' || isLeaveCode(code)) offOrLeave++;
        } else {
          for (const sh of shifts) {
            if (sh === 'ด') night++;
            else if (sh === 'ช') morning++;
            else if (sh === 'บ') afternoon++;
          }
        }
      }
      const total = night + morning + afternoon;
      grandNight += night;
      grandMorning += morning;
      grandAfternoon += afternoon;
      map.set(member.id, { night, morning, afternoon, total, offOrLeave });
    }

    return {
      map,
      grandNight,
      grandMorning,
      grandAfternoon,
      grandTotal: grandNight + grandMorning + grandAfternoon,
    };
  }, [orderedScopedStaff, activeMonth.schedule, daysInMonth]);

  // Paginate grouped staff list into A4 landscape pages so nothing overflows 794px height
  const pages = useMemo(() => {
    if (orderedScopedStaff.length === 0) return [] as PaginatedItem[][];

    // Weight-based page budget: each staff row = 1, group header = 0.85
    const normalPageUnits = densityMode === 'compact' ? 22 : 17.5;
    const footerReserveUnits =
      (showDailySummary ? 3.2 : 0) + (showSignatures ? 3.5 : 1.5);
    const lastPageUnits = Math.max(8, normalPageUnits - footerReserveUnits);

    const flatItems: PaginatedItem[] = [];
    let currentGroupKey: string | null = null;
    orderedScopedStaff.forEach((member, idx) => {
      const grp = getProfessionGroup(member.profession);
      if (professionScope === 'ALL' && grp.key !== currentGroupKey) {
        currentGroupKey = grp.key;
        flatItems.push({
          kind: 'group',
          groupKey: grp.key,
          groupTitle: grp.title,
        });
      }
      flatItems.push({
        kind: 'staff',
        groupKey: grp.key,
        groupTitle: grp.title,
        member,
        rowNo: idx + 1,
      });
    });

    const result: PaginatedItem[][] = [];
    let currentPage: PaginatedItem[] = [];
    let usedUnits = 0;

    for (let i = 0; i < flatItems.length; i++) {
      const item = flatItems[i];
      const weight = item.kind === 'group' ? 0.85 : 1;

      // Avoid stranding a group header alone as the very last item of a page
      const nextItem = flatItems[i + 1];
      const neededWithNext =
        item.kind === 'group' && nextItem ? weight + 1 : weight;

      if (currentPage.length > 0 && usedUnits + neededWithNext > normalPageUnits) {
        result.push(currentPage);
        currentPage = [];
        usedUnits = 0;
        // Repeat group banner on continued page if first item is a staff row
        if (item.kind === 'staff' && professionScope === 'ALL') {
          currentPage.push({
            kind: 'group',
            groupKey: item.groupKey,
            groupTitle: `${item.groupTitle} (ต่อ)`,
          });
          usedUnits += 0.85;
        }
      }

      currentPage.push(item);
      usedUnits += weight;
    }

    if (currentPage.length > 0) {
      result.push(currentPage);
    }

    // Check if the final page has enough space for the bottom summary + signatures; if not, split cleanly
    if (result.length > 0) {
      const lastIdx = result.length - 1;
      const lastUnits = result[lastIdx].reduce(
        (sum, it) => sum + (it.kind === 'group' ? 0.85 : 1),
        0
      );
      if (lastUnits > lastPageUnits && result[lastIdx].length > 3) {
        const overflowItems: PaginatedItem[] = [];
        let trimmedUnits = lastUnits;
        while (trimmedUnits > lastPageUnits && result[lastIdx].length > 2) {
          const popped = result[lastIdx].pop()!;
          overflowItems.unshift(popped);
          trimmedUnits -= popped.kind === 'group' ? 0.85 : 1;
        }
        // Clean trailing group header if left dangling on previous page
        const prevLast = result[lastIdx][result[lastIdx].length - 1];
        if (prevLast?.kind === 'group') {
          overflowItems.unshift(result[lastIdx].pop()!);
        }
        if (overflowItems.length > 0) {
          const firstOver = overflowItems[0];
          if (firstOver.kind === 'staff' && professionScope === 'ALL') {
            overflowItems.unshift({
              kind: 'group',
              groupKey: firstOver.groupKey,
              groupTitle: `${firstOver.groupTitle} (ต่อ)`,
            });
          }
          result.push(overflowItems);
        }
      }
    }

    return result;
  }, [
    orderedScopedStaff,
    professionScope,
    densityMode,
    showDailySummary,
    showSignatures,
  ]);

  const totalPages = pages.length;

  const printedTimestamp = useMemo(() => {
    const now = new Date();
    const d = now.getDate();
    const m = THAI_MONTHS_SHORT[now.getMonth()];
    const yBE = now.getFullYear() + 543;
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${d} ${m} ${yBE} · ${hh}:${mm} น.`;
  }, []);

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
      const pageNodes = Array.from(
        container.querySelectorAll<HTMLElement>('[data-notice-pdf-page]')
      );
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

      const safeUnit =
        noticeUnitTitle.trim().replace(/[\\/:*?"<>|]/g, '_') || 'ER';
      const fileName = `ตารางเวรติดประกาศ_${safeUnit}_${monthName}_${activeMonth.yearBE}.pdf`;
      pdf.save(fileName);
      setExportMessage(
        `ดาวน์โหลดไฟล์ ${fileName} (A4 แนวนอน · ${pageNodes.length} หน้า) เรียบร้อยแล้ว`
      );
    } catch (err) {
      console.error('Failed to generate ER notice PDF:', err);
      setExportMessage(
        'ไม่สามารถสร้างไฟล์ PDF อัตโนมัติได้ กรุณากดปุ่ม "พิมพ์ตารางเวร (A4 แนวนอน)" แล้วเลือกบันทึกเป็น PDF'
      );
    } finally {
      setIsExportingPdf(false);
    }
  };

  // Support 1-click Download or Print from toolbar
  useEffect(() => {
    if (autoActionRanRef.current || totalPages === 0) return;
    if (initialAction === 'download') {
      autoActionRanRef.current = true;
      const timer = window.setTimeout(() => {
        void handleDownloadPdf();
      }, 220);
      return () => window.clearTimeout(timer);
    }
    if (initialAction === 'print') {
      autoActionRanRef.current = true;
      const timer = window.setTimeout(() => {
        window.print();
      }, 220);
      return () => window.clearTimeout(timer);
    }
  }, [initialAction, totalPages]);

  // Escape closes modal
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const isCompact = densityMode === 'compact';
  const isApproved = activeMonth.approval?.status === 'approved';

  const renderNoticePages = (forPrint = false) =>
    pages.map((items, pageIdx) => {
      const isFirst = pageIdx === 0;
      const isLast = pageIdx === pages.length - 1;

      return (
        <section
          key={`notice-page-${pageIdx}`}
          data-notice-pdf-page={!forPrint ? `notice-${pageIdx}` : undefined}
          className="pdf-a4-page relative flex flex-col justify-between overflow-hidden bg-white text-[#0f172a] shadow-lg"
          style={
            forPrint
              ? undefined
              : {
                  width: '1122px',
                  height: '794px',
                  padding: '18px 22px',
                }
          }
        >
          <div>
            {/* ER Notice Board Official Header */}
            <header className="relative border-b-2 border-[#0f766e] pb-2">
              <div className="mb-1.5 flex h-1.5 w-full overflow-hidden rounded-full">
                <div className="w-3/4 bg-[#0f766e]" />
                <div className="w-1/4 bg-[#dc2626]" />
              </div>

              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="text-[10px] font-semibold tracking-wide text-[#0f766e]">
                    {hospitalTitle}
                  </div>
                  <h1 className="mt-0.5 text-[16px] font-bold tracking-tight text-[#0f172a]">
                    ประกาศตารางปฏิบัติงานประจำเดือน {monthName} พ.ศ. {activeMonth.yearBE}
                  </h1>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[10.5px] text-[#334155]">
                    <span className="font-semibold text-[#0f172a]">
                      หน่วยงาน: {noticeUnitTitle}
                    </span>
                    <span>·</span>
                    <span>บุคลากรในตาราง {orderedScopedStaff.length} คน</span>
                    <span>·</span>
                    <span>ปรับปรุงล่าสุด: {activeMonth.savedAt}</span>
                  </div>
                </div>

                <div className="text-right">
                  <div className="inline-flex items-center gap-2">
                    <span
                      className={`rounded px-2 py-0.5 text-[9.5px] font-bold ${
                        isApproved
                          ? 'border border-[#10b981] bg-[#ecfdf5] text-[#047857]'
                          : 'border border-[#f59e0b] bg-[#fffbeb] text-[#b45309]'
                      }`}
                    >
                      {isApproved ? '✓ อนุมัติรับรองแล้ว' : 'ฉบับจัดเตรียม'}
                    </span>
                    <span className="rounded bg-[#0f172a] px-2 py-0.5 font-mono text-[10px] font-bold text-white">
                      แผ่นที่ {pageIdx + 1} / {totalPages}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[9px] text-[#64748b]">
                    ออกประกาศ: {printedTimestamp}
                  </div>
                </div>
              </div>
            </header>

            {/* Clear Color & Shift Time Legend Strip for ER Bulletin Board */}
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-[#cbd5e1] bg-[#f8fafc] px-2.5 py-1 text-[8.5px] text-[#334155]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="font-bold text-[#0f172a]">เวลาเวร:</span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block rounded-[2px] bg-[#2563eb] px-1 py-0.2 font-mono font-bold text-white">
                    ด
                  </span>
                  {SHIFT_TIME_DEFINITIONS['ด'].label}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block rounded-[2px] bg-[#fbbf24] px-1 py-0.2 font-mono font-bold text-[#451a03]">
                    ช
                  </span>
                  {SHIFT_TIME_DEFINITIONS['ช'].label}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block rounded-[2px] bg-[#f97316] px-1 py-0.2 font-mono font-bold text-white">
                    บ
                  </span>
                  {SHIFT_TIME_DEFINITIONS['บ'].label}
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block rounded-[2px] bg-[#dc2626] px-1 py-0.2 font-mono font-bold text-white">
                    OFF
                  </span>
                  วันหยุด
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block rounded-[2px] bg-[#0ea5e9] px-1 py-0.2 font-bold text-white">
                    ปช
                  </span>
                  ประชุม/อบรม
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="inline-block rounded-[2px] bg-[#ec4899] px-1 py-0.2 font-bold text-white">
                    ปฐม
                  </span>
                  ปฐมพยาบาล
                </span>
                <span>ล=พักผ่อน · ป=ป่วย · ก=กิจ · ว=วิทยากร</span>
              </div>
              {showDuties && (
                <div className="font-mono text-[8px] font-medium text-[#475569]">
                  งานเสริม: RG=Registry · EMS=ทีมออกเหตุ · 1669=สั่งการ · SV=Service
                </div>
              )}
            </div>

            {/* Monthly Roster Matrix Table */}
            <div className="mt-2 overflow-hidden rounded border border-[#94a3b8]">
              <table className="w-full table-fixed border-collapse text-[8.5px]">
                <thead>
                  <tr className="border-b border-[#94a3b8] bg-[#e2e8f0]/80 text-[#0f172a]">
                    <th className="w-[24px] border-r border-[#cbd5e1] py-1 text-center font-bold">
                      #
                    </th>
                    <th className="w-[136px] border-r border-[#cbd5e1] px-1.5 py-1 text-left font-bold">
                      ชื่อ–นามสกุล
                    </th>
                    <th className="w-[46px] border-r border-[#cbd5e1] px-1 py-1 text-center font-bold">
                      ตำแหน่ง
                    </th>
                    {dayColumns.map((col) => (
                      <th
                        key={col.day}
                        className={`border-r border-[#cbd5e1] py-0.5 text-center leading-tight ${
                          col.holiday
                            ? 'bg-[#fecaca] text-[#991b1b]'
                            : col.weekend
                            ? 'bg-[#cbd5e1]/65 text-[#1e293b]'
                            : ''
                        }`}
                      >
                        <div className="font-mono text-[8.5px] font-bold">{col.day}</div>
                        <div className="text-[7px] font-medium opacity-85">
                          {col.weekday}
                        </div>
                      </th>
                    ))}
                    {showShiftTotals && (
                      <>
                        <th className="w-[22px] border-r border-[#cbd5e1] bg-[#dbeafe] py-1 text-center font-bold text-[#1e3a8a]">
                          ด
                        </th>
                        <th className="w-[22px] border-r border-[#cbd5e1] bg-[#fef3c7] py-1 text-center font-bold text-[#78350f]">
                          ช
                        </th>
                        <th className="w-[22px] border-r border-[#cbd5e1] bg-[#ffedd5] py-1 text-center font-bold text-[#9a3412]">
                          บ
                        </th>
                        <th className="w-[26px] bg-[#ccfbf1] py-1 text-center font-bold text-[#0f766e]">
                          รวม
                        </th>
                      </>
                    )}
                  </tr>
                </thead>

                <tbody className="divide-y divide-[#cbd5e1]">
                  {items.map((item, idx) => {
                    if (item.kind === 'group') {
                      const totalCols = 3 + daysInMonth + (showShiftTotals ? 4 : 0);
                      return (
                        <tr
                          key={`grp-${item.groupKey}-${idx}`}
                          className="bg-[#f1f5f9] text-[#0f766e]"
                        >
                          <td
                            colSpan={totalCols}
                            className={`px-2 font-bold tracking-wide ${
                              isCompact ? 'py-[2px] text-[8px]' : 'py-[3px] text-[8.5px]'
                            }`}
                          >
                            {item.groupTitle}
                          </td>
                        </tr>
                      );
                    }

                    const member = item.member!;
                    const scheduleRow = activeMonth.schedule[member.id] || {};
                    const st = staffTotalsMap.map.get(member.id) || {
                      night: 0,
                      morning: 0,
                      afternoon: 0,
                      total: 0,
                      offOrLeave: 0,
                    };
                    const grp = getProfessionGroup(member.profession);

                    return (
                      <tr
                        key={member.id}
                        className={idx % 2 === 1 ? 'bg-[#f8fafc]' : 'bg-white'}
                      >
                        <td
                          className={`border-r border-[#e2e8f0] text-center font-mono text-[#64748b] ${
                            isCompact ? 'py-[1.5px]' : 'py-[2.5px]'
                          }`}
                        >
                          {item.rowNo}
                        </td>
                        <td
                          className={`truncate border-r border-[#e2e8f0] px-1.5 font-semibold text-[#0f172a] ${
                            isCompact ? 'py-[1.5px] text-[8px]' : 'py-[2.5px] text-[8.5px]'
                          }`}
                        >
                          {formatStaffShortName(member)}
                        </td>
                        <td className="truncate border-r border-[#e2e8f0] px-1 text-center text-[7.5px] text-[#475569]">
                          {grp.shortRole(member)}
                        </td>

                        {dayColumns.map((col) => {
                          const cell = scheduleRow[col.day];
                          const code = cell?.code || '';
                          const duty = showDuties ? cell?.duty || '' : '';
                          return (
                            <td
                              key={col.day}
                              className={`border-r border-[#e2e8f0] text-center align-middle leading-none ${
                                col.holiday
                                  ? 'bg-[#fef2f2]'
                                  : col.weekend
                                  ? 'bg-[#f1f5f9]/70'
                                  : ''
                              } ${isCompact ? 'py-[1px]' : 'py-[2px]'}`}
                            >
                              {code ? (
                                <div
                                  className={`mx-[1px] rounded-[2px] ${
                                    isCompact ? 'py-[1.5px]' : 'py-[2px]'
                                  } ${getNoticeCellStyle(code)}`}
                                >
                                  <div className={isCompact ? 'text-[7.5px]' : 'text-[8px]'}>
                                    {code === 'อบรม' ? 'ปช' : code}
                                  </div>
                                  {duty && (
                                    <div className="mt-[0.5px] font-mono text-[5.5px] font-bold leading-none tracking-tight opacity-90">
                                      {duty}
                                    </div>
                                  )}
                                </div>
                              ) : (
                                <span className="text-[8px] text-[#cbd5e1]">·</span>
                              )}
                            </td>
                          );
                        })}

                        {showShiftTotals && (
                          <>
                            <td className="border-r border-[#e2e8f0] bg-[#eff6ff]/70 text-center font-mono text-[8px] font-semibold text-[#1e3a8a]">
                              {st.night}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#fffbeb]/80 text-center font-mono text-[8px] font-semibold text-[#78350f]">
                              {st.morning}
                            </td>
                            <td className="border-r border-[#e2e8f0] bg-[#fff7ed]/80 text-center font-mono text-[8px] font-semibold text-[#9a3412]">
                              {st.afternoon}
                            </td>
                            <td className="bg-[#f0fdfa]/80 text-center font-mono text-[8px] font-bold text-[#0f766e]">
                              {st.total}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>

                {isLast && showDailySummary && (
                  <tfoot className="border-t-2 border-[#64748b] font-mono text-[7.5px]">
                    <tr className="bg-[#eff6ff] text-[#1e3a8a]">
                      <td
                        colSpan={3}
                        className="border-r border-[#cbd5e1] px-1.5 py-[2px] text-right font-sans font-bold"
                      >
                        อัตรากำลัง ดึก (ด) / วัน
                      </td>
                      {dailyTotals.map((dt) => (
                        <td
                          key={`nd-${dt.day}`}
                          className="border-r border-[#cbd5e1] py-[2px] text-center font-bold"
                        >
                          {dt.dCount}
                        </td>
                      ))}
                      {showShiftTotals && (
                        <>
                          <td className="border-r border-[#cbd5e1] py-[2px] text-center font-bold">
                            {staffTotalsMap.grandNight}
                          </td>
                          <td colSpan={3} className="bg-white" />
                        </>
                      )}
                    </tr>
                    <tr className="bg-[#fffbeb] text-[#78350f]">
                      <td
                        colSpan={3}
                        className="border-r border-[#cbd5e1] px-1.5 py-[2px] text-right font-sans font-bold"
                      >
                        อัตรากำลัง เช้า (ช) / วัน
                      </td>
                      {dailyTotals.map((dt) => (
                        <td
                          key={`nc-${dt.day}`}
                          className="border-r border-[#cbd5e1] py-[2px] text-center font-bold"
                        >
                          {dt.cCount}
                        </td>
                      ))}
                      {showShiftTotals && (
                        <>
                          <td className="border-r border-[#cbd5e1] bg-white" />
                          <td className="border-r border-[#cbd5e1] py-[2px] text-center font-bold">
                            {staffTotalsMap.grandMorning}
                          </td>
                          <td colSpan={2} className="bg-white" />
                        </>
                      )}
                    </tr>
                    <tr className="bg-[#fff7ed] text-[#9a3412]">
                      <td
                        colSpan={3}
                        className="border-r border-[#cbd5e1] px-1.5 py-[2px] text-right font-sans font-bold"
                      >
                        อัตรากำลัง บ่าย (บ) / วัน
                      </td>
                      {dailyTotals.map((dt) => (
                        <td
                          key={`nb-${dt.day}`}
                          className="border-r border-[#cbd5e1] py-[2px] text-center font-bold"
                        >
                          {dt.bCount}
                        </td>
                      ))}
                      {showShiftTotals && (
                        <>
                          <td colSpan={2} className="border-r border-[#cbd5e1] bg-white" />
                          <td className="border-r border-[#cbd5e1] py-[2px] text-center font-bold">
                            {staffTotalsMap.grandAfternoon}
                          </td>
                          <td className="bg-[#ccfbf1] py-[2px] text-center font-bold text-[#0f766e]">
                            {staffTotalsMap.grandTotal}
                          </td>
                        </>
                      )}
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>

            {/* ER Notice Board Announcement & Signatures (Final Sheet) */}
            {isLast && (
              <div className="mt-2.5 grid grid-cols-12 gap-3 rounded border border-[#cbd5e1] bg-[#f8fafc] px-3 py-2">
                <div className={showSignatures ? 'col-span-6' : 'col-span-12'}>
                  {noticeAnnouncement.trim() && (
                    <div className="text-[9px] leading-snug text-[#1e293b]">
                      <span className="font-bold text-[#0f766e]">ประกาศแจ้งเจ้าหน้าที่: </span>
                      {noticeAnnouncement.trim()}
                    </div>
                  )}
                  {monthHolidays.length > 0 && (
                    <div className="mt-1 text-[8.5px] text-[#b91c1c]">
                      <span className="font-bold">วันหยุดราชการในเดือนนี้: </span>
                      {monthHolidays.join(' · ')}
                    </div>
                  )}
                </div>

                {showSignatures && (
                  <div className="col-span-6 grid grid-cols-2 gap-4 text-center text-[8.5px] text-[#334155]">
                    <div>
                      <div className="mb-3.5 text-[#64748b]">ผู้จัดทำ / หัวหน้างานห้องฉุกเฉิน</div>
                      <div className="mx-auto w-44 border-b border-dotted border-[#64748b] pb-0.5 font-semibold text-[#0f172a]">
                        {headNurseName.trim() || '\u00A0'}
                      </div>
                    </div>
                    <div>
                      <div className="mb-3.5 text-[#64748b]">ผู้อนุมัติตารางปฏิบัติงาน</div>
                      <div className="mx-auto w-44 border-b border-dotted border-[#64748b] pb-0.5 font-semibold text-[#0f172a]">
                        {approverName.trim() || '\u00A0'}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <footer className="mt-1.5 flex items-center justify-between border-t border-[#e2e8f0] pt-1 text-[8.5px] text-[#64748b]">
            <span>
              ตารางเวรติดประกาศหน้าห้องฉุกเฉิน · {noticeUnitTitle} · ประจำเดือน {monthName} {activeMonth.yearBE}
            </span>
            <span>
              {isFirst ? 'เรียงลำดับตามวิชาชีพ: พยาบาล ER (RN) · Paramedic/AEMT · ผู้ช่วยเหลือคนไข้ (NA)' : `หน้า ${pageIdx + 1} จาก ${totalPages}`}
            </span>
          </footer>
        </section>
      );
    });

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-[2px] sm:p-5 print:hidden"
        onClick={onClose}
      >
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="er-notice-pdf-title"
          className="flex max-h-[94vh] w-full max-w-[1260px] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#111827]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Modal Header */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                <Megaphone className="h-5 w-5" />
              </div>
              <div>
                <h2
                  id="er-notice-pdf-title"
                  className="text-sm font-semibold text-slate-900 sm:text-base dark:text-slate-100"
                >
                  ตารางเวรติดประกาศหน้าห้องฉุกเฉิน · PDF (A4 แนวนอน)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {monthName} {activeMonth.yearBE} · {orderedScopedStaff.length} คน · จัดหน้า A4 แนวนอน{' '}
                  {totalPages} แผ่น พร้อมสีเวรและวันหยุดราชการชัดเจน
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
                ปรับแต่งใบประกาศ
              </button>

              <button
                type="button"
                onClick={handlePrint}
                disabled={totalPages === 0}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                <Printer className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                พิมพ์ตารางเวร (A4 แนวนอน)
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

          {/* Layout Controls Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-slate-50/80 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={showDuties}
                  onChange={(e) => setShowDuties(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                งานเสริม (RG/EMS/1669)
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={showShiftTotals}
                  onChange={(e) => setShowShiftTotals(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                ยอดเวร ด/ช/บ ท้ายตาราง
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={showDailySummary}
                  onChange={(e) => setShowDailySummary(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                แถวสรุปกำลังคนรายวัน
              </label>
              <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  checked={showSignatures}
                  onChange={(e) => setShowSignatures(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-teal-600 focus:ring-teal-600"
                />
                ช่องลงนามรับรอง
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 rounded-lg bg-slate-200/75 p-0.5 dark:bg-slate-800">
                {(
                  [
                    ['standard', 'ตัวอักษรใหญ่ (อ่านง่าย)'],
                    ['compact', 'กระชับ (หลายราย/แผ่น)'],
                  ] as const
                ).map(([mode, lbl]) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDensityMode(mode)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      densityMode === mode
                        ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-200/75 p-0.5 dark:bg-slate-800">
                {(
                  [
                    ['ALL', 'ทั้งหมด'],
                    ['RN', 'พยาบาล (RN)'],
                    ['MEDIC', 'Paramedic/AEMT'],
                    ['NA', 'NA'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setProfessionScope(key)}
                    className={`whitespace-nowrap rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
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
          </div>

          {/* Optional Customizer Drawer */}
          {showOptionsPanel && (
            <div className="grid grid-cols-1 gap-3 border-b border-slate-200 bg-white px-5 py-3 sm:grid-cols-5 dark:border-slate-800 dark:bg-[#0F172A]">
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  หัวข้อโรงพยาบาล/กลุ่มงาน
                </label>
                <input
                  type="text"
                  value={hospitalTitle}
                  onChange={(e) => setHospitalTitle(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  ชื่อหน่วยงานบนประกาศ
                </label>
                <input
                  type="text"
                  value={noticeUnitTitle}
                  onChange={(e) => setNoticeUnitTitle(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  ข้อความประกาศหน้าห้องฉุกเฉิน
                </label>
                <input
                  type="text"
                  value={noticeAnnouncement}
                  onChange={(e) => setNoticeAnnouncement(e.target.value)}
                  className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    หัวหน้าเวร/จัดทำ
                  </label>
                  <input
                    type="text"
                    value={headNurseName}
                    onChange={(e) => setHeadNurseName(e.target.value)}
                    placeholder="ลงนามบนกระดาษ"
                    className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    ผู้อนุมัติ
                  </label>
                  <input
                    type="text"
                    value={approverName}
                    onChange={(e) => setApproverName(e.target.value)}
                    placeholder="ลงนามบนกระดาษ"
                    className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 px-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>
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
                ไม่พบรายชื่อบุคลากรในหมวดที่เลือก
              </div>
            ) : (
              <div
                ref={previewPagesRef}
                className="mx-auto flex w-[1122px] flex-col gap-6"
              >
                {renderNoticePages(false)}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Native Print Portal (A4 Landscape) */}
      {typeof document !== 'undefined' &&
        totalPages > 0 &&
        createPortal(
          <div className="pdf-print-portal hidden print:block">
            {renderNoticePages(true)}
          </div>,
          document.body
        )}
    </>
  );
};
