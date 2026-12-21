import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRightLeft,
  CheckCircle2,
  GripVertical,
  MessageSquare,
  Minus,
  Moon,
  Plus,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  Sunset,
  UserPlus,
} from 'lucide-react';
import type {
  AIStaffingAdvice,
  ERZoneId,
  LineNotifyDraft,
  LineNotifyEventType,
  LineNotifyState,
  MonthRecord,
  PatientLoadState,
  ShiftCell,
  ShiftCriteria,
  StaffMember,
} from '../types/staffing';
import {
  calculateERProductivity,
  formatStaffShortName,
  generate24HourForecast,
  getBennerFromYears,
  getDaysInMonth,
  getShiftsInCode,
  isLeaveCode,
  THAI_MONTHS,
} from '../utils/optimizer';
import { buildAuthHeaders } from '../utils/rbac';

interface RealTimeDashboardViewProps {
  staff: StaffMember[];
  activeMonth: MonthRecord;
  criteria: ShiftCriteria;
  patients: PatientLoadState;
  lineNotifyState: LineNotifyState;
  authToken?: string | null;
  canOperate?: boolean;
  onUpdatePatients: (next: PatientLoadState) => void;
  onUpdateCriteria: (next: ShiftCriteria) => void;
  onCallInStaff: (staffId: string, day: number, shift: 'ด' | 'ช' | 'บ') => void;
  onMarkSuddenLeave: (staffId: string, day: number) => void;
  onOpenLineDrawer: (tab?: 'drafts' | 'chat' | 'settings') => void;
  onCreateLineDraft: (
    eventType: LineNotifyEventType,
    title: string,
    message: string,
    contextMetadata?: LineNotifyDraft['contextMetadata']
  ) => void;
}

const ER_ZONES: Array<{
  id: ERZoneId;
  title: string;
  shortTitle: string;
  esiLabel: string;
  hoursPerCase: number;
  minBenner: string;
  accentDot: string;
}> = [
  {
    id: 'critical',
    title: 'โซนฉุกเฉินวิกฤต (Critical)',
    shortTitle: 'วิกฤต (ESI 1)',
    esiLabel: 'ESI 1 · แดง',
    hoursPerCase: 6.04,
    minBenner: 'Expert / ACLS',
    accentDot: 'bg-red-600',
  },
  {
    id: 'semi_critical',
    title: 'โซนฉุกเฉินหนัก (Semi-Critical)',
    shortTitle: 'ฉุกเฉินหนัก (ESI 2)',
    esiLabel: 'ESI 2 · ชมพู/ส้ม',
    hoursPerCase: 4.2,
    minBenner: 'Proficient+ / ACLS',
    accentDot: 'bg-orange-500',
  },
  {
    id: 'urgent',
    title: 'โซนฉุกเฉินเร่งด่วน (Urgent)',
    shortTitle: 'เร่งด่วน (ESI 3)',
    esiLabel: 'ESI 3 · เหลือง',
    hoursPerCase: 2.15,
    minBenner: 'Competent+',
    accentDot: 'bg-amber-400',
  },
  {
    id: 'non_urgent',
    title: 'โซนไม่รุนแรง (Moderate)',
    shortTitle: 'ไม่รุนแรง (ESI 4–5)',
    esiLabel: 'ESI 4–5 · เขียว',
    hoursPerCase: 1.0,
    minBenner: 'ทุกระดับ',
    accentDot: 'bg-emerald-600',
  },
  {
    id: 'observation',
    title: 'โซนสังเกตอาการ (Observation)',
    shortTitle: 'สังเกตอาการ',
    esiLabel: 'Observation · ฟ้า',
    hoursPerCase: 1.5,
    minBenner: 'Competent / NA',
    accentDot: 'bg-sky-600',
  },
];

const SHIFT_TIME_LABELS: Record<'ด' | 'ช' | 'บ', string> = {
  ด: 'เวรดึก (00:00–08:00 น.)',
  ช: 'เวรเช้า (08:00–16:00 น.)',
  บ: 'เวรบ่าย (16:00–24:00 น.)',
};

export const RealTimeDashboardView: React.FC<RealTimeDashboardViewProps> = ({
  staff,
  activeMonth,
  criteria,
  patients,
  lineNotifyState,
  authToken = null,
  canOperate = true,
  onUpdatePatients,
  onUpdateCriteria,
  onCallInStaff,
  onMarkSuddenLeave,
  onOpenLineDrawer,
  onCreateLineDraft,
}) => {
  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);
  const [selectedDay, setSelectedDay] = useState(14);
  const [selectedShift, setSelectedShift] = useState<'ด' | 'ช' | 'บ'>('บ');
  const [zoneOverrides, setZoneOverrides] = useState<Record<string, ERZoneId>>({});
  const [dragStaffId, setDragStaffId] = useState<string | null>(null);
  const [showCallInModal, setShowCallInModal] = useState(false);
  const [showThresholdEditor, setShowThresholdEditor] = useState(false);

  const [scenarioPrompt, setScenarioPrompt] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiAdvice, setAiAdvice] = useState<AIStaffingAdvice | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [actionToast, setActionToast] = useState<string | null>(null);

  useEffect(() => {
    if (selectedDay > daysInMonth) setSelectedDay(daysInMonth);
  }, [daysInMonth, selectedDay]);

  const activeStaff = useMemo(() => staff.filter((s) => s.active), [staff]);

  // Pull actual on-duty staff from active monthly roster for selectedDay & selectedShift
  const onDutyStaff = useMemo(() => {
    return activeStaff.filter((s) =>
      getShiftsInCode(activeMonth.schedule[s.id]?.[selectedDay]?.code).includes(selectedShift)
    );
  }, [activeStaff, activeMonth.schedule, selectedDay, selectedShift]);

  const onDutyRNs = useMemo(
    () => onDutyStaff.filter((s) => s.profession === 'RN'),
    [onDutyStaff]
  );

  // Off-duty staff available & rested for emergency call-in
  const availableOffDutyStaff = useMemo(() => {
    return activeStaff
      .filter((s) => {
        const cell: ShiftCell | undefined = activeMonth.schedule[s.id]?.[selectedDay];
        if (cell?.code) return false; // Already scheduled or on leave today
        // Avoid calling someone who worked night/afternoon right before
        if (selectedDay > 1 && selectedShift === 'ด') {
          const prev = getShiftsInCode(activeMonth.schedule[s.id]?.[selectedDay - 1]?.code);
          if (prev.includes('บ')) return false;
        }
        return true;
      })
      .map((s) => {
        let monthShifts = 0;
        for (let d = 1; d <= daysInMonth; d++) {
          monthShifts += getShiftsInCode(activeMonth.schedule[s.id]?.[d]?.code).length;
        }
        return { ...s, monthShifts };
      })
      .sort((a, b) => a.monthShifts - b.monthShifts);
  }, [activeStaff, activeMonth.schedule, selectedDay, selectedShift, daysInMonth]);

  // Automatic initial zone assignment by Benner/Skill Mix (with user Drag & Drop overrides)
  const staffByZone = useMemo(() => {
    const map: Record<ERZoneId, StaffMember[]> = {
      critical: [],
      semi_critical: [],
      urgent: [],
      non_urgent: [],
      observation: [],
    };

    const sortedRNs = [...onDutyRNs].sort((a, b) => b.experienceYears - a.experienceYears);
    const others = onDutyStaff.filter((s) => s.profession !== 'RN');

    sortedRNs.forEach((rn, idx) => {
      const override = zoneOverrides[rn.id];
      if (override) {
        map[override].push(rn);
        return;
      }
      const level = getBennerFromYears(rn.experienceYears);
      if (level === 'Expert' && idx % 2 === 0) map.critical.push(rn);
      else if (level === 'Expert' || level === 'Proficient') map.semi_critical.push(rn);
      else if (level === 'Competent') map.urgent.push(rn);
      else if (idx % 2 === 0) map.non_urgent.push(rn);
      else map.observation.push(rn);
    });

    others.forEach((m, idx) => {
      const override = zoneOverrides[m.id];
      if (override) {
        map[override].push(m);
        return;
      }
      if (m.profession === 'Paramedic') map.critical.push(m);
      else if (m.profession === 'AEMT') map.semi_critical.push(m);
      else if (idx % 2 === 0) map.observation.push(m);
      else map.urgent.push(m);
    });

    return map;
  }, [onDutyRNs, onDutyStaff, zoneOverrides]);

  const metrics = useMemo(
    () => calculateERProductivity(patients, onDutyStaff.length, 8),
    [patients, onDutyStaff.length]
  );

  const onDutyExperts = useMemo(
    () => onDutyRNs.filter((s) => getBennerFromYears(s.experienceYears) === 'Expert').length,
    [onDutyRNs]
  );
  const onDutyACLS = useMemo(
    () => onDutyStaff.filter((s) => s.skills.includes('ACLS')).length,
    [onDutyStaff]
  );

  // Per-shift actual staffing vs. minimum safety threshold (เช้า / บ่าย / ดึก)
  const shiftSafetySummary = useMemo(() => {
    const defs: Array<{
      code: 'ช' | 'บ' | 'ด';
      name: string;
      timeRange: string;
      accentBar: string;
    }> = [
      { code: 'ช', name: 'เวรเช้า', timeRange: '08:00–16:00 น.', accentBar: 'bg-amber-500' },
      { code: 'บ', name: 'เวรบ่าย', timeRange: '16:00–24:00 น.', accentBar: 'bg-orange-500' },
      { code: 'ด', name: 'เวรดึก', timeRange: '00:00–08:00 น.', accentBar: 'bg-blue-600' },
    ];

    return defs.map((def) => {
      const members = activeStaff.filter((s) =>
        getShiftsInCode(activeMonth.schedule[s.id]?.[selectedDay]?.code).includes(def.code)
      );
      const actualRN = members.filter((s) => s.profession === 'RN').length;
      const actualParaAemt = members.filter(
        (s) => s.profession === 'Paramedic' || s.profession === 'AEMT'
      ).length;
      const actualNA = members.filter((s) => s.profession === 'NA').length;
      const actualExperts = members.filter(
        (s) => s.profession === 'RN' && getBennerFromYears(s.experienceYears) === 'Expert'
      ).length;
      const actualTotal = members.length;

      const minRN = criteria.rn[def.code].total;
      const minParaAemt = criteria.paramedicAemt[def.code];
      const minNA = criteria.na[def.code];
      const minTotal = minRN + minParaAemt + minNA;

      const rnDeficit = Math.max(0, minRN - actualRN);
      const totalDeficit = Math.max(0, minTotal - actualTotal);
      const isBelowSafety = rnDeficit > 0 || totalDeficit > 0;
      const rnRatioPct = minRN > 0 ? Math.min(100, Math.round((actualRN / minRN) * 100)) : 100;

      return {
        ...def,
        actualRN,
        actualParaAemt,
        actualNA,
        actualExperts,
        actualTotal,
        minRN,
        minParaAemt,
        minNA,
        minTotal,
        rnDeficit,
        totalDeficit,
        isBelowSafety,
        rnRatioPct,
      };
    });
  }, [activeStaff, activeMonth.schedule, selectedDay, criteria]);

  const understaffedShifts = useMemo(
    () => shiftSafetySummary.filter((s) => s.isBelowSafety),
    [shiftSafetySummary]
  );

  const onLeaveTodayCount = useMemo(() => {
    return activeStaff.filter((s) => isLeaveCode(activeMonth.schedule[s.id]?.[selectedDay]?.code))
      .length;
  }, [activeStaff, activeMonth.schedule, selectedDay]);

  const updateShiftSafetyThreshold = (
    shiftCode: 'ช' | 'บ' | 'ด',
    field: 'rn' | 'paramedicAemt' | 'na',
    nextVal: number
  ) => {
    const safeVal = Math.max(0, Math.min(30, nextVal));
    if (field === 'rn') {
      onUpdateCriteria({
        ...criteria,
        rn: {
          ...criteria.rn,
          [shiftCode]: {
            ...criteria.rn[shiftCode],
            total: safeVal,
          },
        },
      });
    } else if (field === 'paramedicAemt') {
      onUpdateCriteria({
        ...criteria,
        paramedicAemt: {
          ...criteria.paramedicAemt,
          [shiftCode]: safeVal,
        },
      });
    } else {
      onUpdateCriteria({
        ...criteria,
        na: {
          ...criteria.na,
          [shiftCode]: safeVal,
        },
      });
    }
  };

  // Shift headcounts for selectedDay across ด/ช/บ for 24-hour forecast chart
  const dayShiftCounts = useMemo(() => {
    const byCode = Object.fromEntries(
      shiftSafetySummary.map((s) => [s.code, s.actualTotal])
    ) as Record<'ด' | 'ช' | 'บ', number>;
    return byCode;
  }, [shiftSafetySummary]);

  const forecast24h = useMemo(
    () => generate24HourForecast(patients, dayShiftCounts),
    [patients, dayShiftCounts]
  );

  const selectedShiftSafety = shiftSafetySummary.find((s) => s.code === selectedShift);

  const isRedAlert =
    metrics.status === 'UNDERSTAFFED' ||
    onDutyExperts < metrics.requiredExperts ||
    onDutyACLS < metrics.requiredACLS ||
    understaffedShifts.length > 0;

  const applyPreset = (preset: 'normal' | 'festival' | 'mci' | 'leave') => {
    if (preset === 'normal') {
      onUpdatePatients({ critical: 5, semi_critical: 9, urgent: 18, non_urgent: 7, observation: 10 });
      setActionToast('จำลองสถานการณ์: วันปกติ (ผู้ป่วย 49 ราย)');
    } else if (preset === 'festival') {
      onUpdatePatients({ critical: 9, semi_critical: 16, urgent: 29, non_urgent: 12, observation: 16 });
      setActionToast('จำลองสถานการณ์: ช่วงเทศกาล/วันหยุดยาว (ผู้ป่วย 82 ราย)');
    } else if (preset === 'mci') {
      onUpdatePatients({ critical: 14, semi_critical: 21, urgent: 26, non_urgent: 8, observation: 18 });
      setActionToast('จำลองสถานการณ์: อุบัติเหตุหมู่ (MCI) — แจ้งเตือน Red Alert');
    } else if (preset === 'leave') {
      const targetRNs = onDutyRNs.slice(0, 2);
      targetRNs.forEach((rn) => onMarkSuddenLeave(rn.id, selectedDay));
      setActionToast(
        targetRNs.length > 0
          ? `จำลองการลาป่วยกะทันหัน ${targetRNs.length} ราย (${targetRNs
              .map((r) => r.firstName)
              .join(', ')}) — ระบบอัปเดตตารางเวรและคำนวณ Productivity ใหม่แล้ว`
          : 'ไม่มีพยาบาลในเวรนี้ให้จำลองการลา'
      );
    }
  };

  const handleRequestAIAdvice = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const dateLabel = `วันที่ ${selectedDay} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`;
      const resp = await fetch('/api/ai/staffing-advice', {
        method: 'POST',
        headers: buildAuthHeaders(authToken),
        body: JSON.stringify({
          scenarioText: scenarioPrompt.trim(),
          shiftLabel: SHIFT_TIME_LABELS[selectedShift],
          dateLabel,
          patients,
          productivityPct: metrics.productivityPct,
          requiredHours: metrics.requiredHours,
          suppliedHours: metrics.suppliedHours,
          zoneSummary: ER_ZONES.map((z) => ({
            zone: z.title,
            patients: patients[z.id],
            assignedStaffCount: staffByZone[z.id].length,
          })),
          onDutyStaff: onDutyStaff.map((s) => ({
            id: s.id,
            name: formatStaffShortName(s),
            profession: s.profession,
            benner: s.profession === 'RN' ? getBennerFromYears(s.experienceYears) : s.profession,
            skills: s.skills,
          })),
          availableOffDutyStaff: availableOffDutyStaff.slice(0, 12).map((s) => ({
            id: s.id,
            name: formatStaffShortName(s),
            profession: s.profession,
            benner: s.profession === 'RN' ? getBennerFromYears(s.experienceYears) : s.profession,
            experienceYears: s.experienceYears,
            skills: s.skills,
            monthShifts: s.monthShifts,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'ไม่สามารถเชื่อมต่อระบบ AI ได้');
      }
      setAiAdvice(data.advice);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเรียกใช้ AI');
    } finally {
      setAiLoading(false);
    }
  };

  // SVG chart coordinate math for 24h Forecast (Page 74)
  const chartW = 680;
  const chartH = 220;
  const padL = 38;
  const padR = 16;
  const padT = 18;
  const padB = 32;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const maxY = Math.max(
    45,
    ...forecast24h.map((d) => Math.max(d.predictedPatients, d.staffCapacity))
  );

  const toX = (hour: number) => padL + (hour / 23) * plotW;
  const toY = (val: number) => padT + plotH - (val / maxY) * plotH;

  const patientPath = forecast24h
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${toX(d.hour).toFixed(1)} ${toY(d.predictedPatients).toFixed(1)}`)
    .join(' ');
  const capacityPath = forecast24h
    .map((d, i) => `${i === 0 ? 'M' : 'L'} ${toX(d.hour).toFixed(1)} ${toY(d.staffCapacity).toFixed(1)}`)
    .join(' ');

  return (
    <div className="space-y-6">
      {!canOperate && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/35 dark:text-amber-200">
          <span>
            โหมดติดตามสถานการณ์และตรวจสอบอัตรากำลัง (สิทธิ์ระดับ 3 · ผู้อนุมัติเวร) — การเรียกเวรเสริม/แก้เกณฑ์/ปรับตารางเวรสงวนสิทธิ์สำหรับผู้จัดเวร (ระดับ 2) หรือผู้ดูแลระบบ (ระดับ 4)
          </span>
        </div>
      )}
      {/* Conditional Red Alert Banner (Exact to Page 74 + Minimum Shift Safety Threshold) */}
      {isRedAlert && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-red-300 bg-red-50 px-5 py-3.5 dark:border-red-900/80 dark:bg-red-950/50">
          <div className="flex items-start gap-3">
            <AlertOctagon className="mt-0.5 h-5 w-5 shrink-0 text-red-600 dark:text-red-400" />
            <div>
              <div className="text-sm font-semibold text-red-900 dark:text-red-200">
                {understaffedShifts.length > 0
                  ? `แจ้งเตือนความปลอดภัย: บุคลากรต่ำกว่าเกณฑ์ขั้นต่ำ (${understaffedShifts
                      .map((s) => s.name)
                      .join(', ')})`
                  : `Red Alert: อัตรากำลังหรือสมรรถนะต่ำกว่าเกณฑ์มาตรฐาน (${SHIFT_TIME_LABELS[selectedShift]})`}
              </div>
              <div className="mt-0.5 text-xs text-red-700 tabular-nums dark:text-red-300">
                {understaffedShifts.length > 0 && (
                  <span>
                    {understaffedShifts
                      .map((s) =>
                        s.rnDeficit > 0
                          ? `${s.name} RN ${s.actualRN}/${s.minRN} คน (ขาด ${s.rnDeficit})`
                          : `${s.name} รวม ${s.actualTotal}/${s.minTotal} คน (ขาด ${s.totalDeficit})`
                      )
                      .join(' · ')}{' '}
                    |{' '}
                  </span>
                )}
                ค่าผลิตภาพเวรปัจจุบัน {metrics.productivityPct}% (มาตรฐาน 85%–115%) · Expert{' '}
                {onDutyExperts}/{metrics.requiredExperts} คน · ACLS {onDutyACLS}/{metrics.requiredACLS}{' '}
                คน
              </div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const deficitText =
                  understaffedShifts.length > 0
                    ? understaffedShifts
                        .map((s) =>
                          s.rnDeficit > 0
                            ? `${s.name} ขาด RN ${s.rnDeficit} คน (${s.actualRN}/${s.minRN})`
                            : `${s.name} ขาดกำลังคน ${s.totalDeficit} คน`
                        )
                        .join(', ')
                    : `ค่าผลิตภาพ ${metrics.productivityPct}% (แนะนำเสริม ${Math.max(1, -metrics.gap)} คน)`;
                onCreateLineDraft(
                  'red_alert',
                  `แจ้งเตือน Red Alert วันที่ ${selectedDay} ${THAI_MONTHS[activeMonth.monthIndex]}`,
                  `[NurseAI-ER แจ้งเตือนภาวะวิกฤต Red Alert]\nวันที่ ${selectedDay} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE} · ${SHIFT_TIME_LABELS[selectedShift]}\nสถานการณ์: ${deficitText}\nผู้ป่วยใน ER ปัจจุบัน ${metrics.totalPatients} ราย (ESI 1–2: ${patients.critical + patients.semi_critical} ราย) — ขอความร่วมมือพยาบาลนอกเวรที่สะดวกขึ้นเสริมด่วนแจ้งหัวหน้าเวรครับ`,
                  {
                    dateLabel: `${selectedDay} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`,
                    shiftLabel: SHIFT_TIME_LABELS[selectedShift],
                    deficitSummary: deficitText,
                  }
                );
                onOpenLineDrawer('drafts');
              }}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-red-300 bg-white px-3 text-xs font-semibold text-red-700 transition-colors hover:bg-red-100 dark:border-red-800 dark:bg-red-950/60 dark:text-red-200 dark:hover:bg-red-900/60"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              ร่างแจ้งเตือน LINE
            </button>
            {canOperate && (
              <button
                type="button"
                onClick={() => {
                  if (understaffedShifts.length > 0 && !selectedShiftSafety?.isBelowSafety) {
                    setSelectedShift(understaffedShifts[0].code);
                    setZoneOverrides({});
                  }
                  setShowCallInModal(true);
                }}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-red-600 px-3.5 text-xs font-semibold text-white transition-colors hover:bg-red-700"
              >
                <UserPlus className="h-3.5 w-3.5" />
                เรียกเวรแทนด่วน ({availableOffDutyStaff.length} คนพร้อม)
              </button>
            )}
          </div>
        </div>
      )}

      {/* Control Strip: Date, Shift, Quick Scenario Simulators */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-medium text-slate-500 dark:text-slate-400">วันที่ปฏิบัติงาน</span>
            <select
              value={selectedDay}
              onChange={(e) => {
                setSelectedDay(Number(e.target.value));
                setZoneOverrides({});
              }}
              className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-2.5 font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              {Array.from({ length: daysInMonth }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  {d} {THAI_MONTHS[activeMonth.monthIndex]} {activeMonth.yearBE}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            {(['ด', 'ช', 'บ'] as const).map((sh) => (
              <button
                key={sh}
                type="button"
                onClick={() => {
                  setSelectedShift(sh);
                  setZoneOverrides({});
                }}
                className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  selectedShift === sh
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                }`}
              >
                {sh === 'ด' ? 'ดึก (00–08)' : sh === 'ช' ? 'เช้า (08–16)' : 'บ่าย (16–24)'}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-slate-500 dark:text-slate-400">จำลองเหตุการณ์:</span>
          <button
            type="button"
            onClick={() => applyPreset('normal')}
            className="h-8 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            วันปกติ
          </button>
          <button
            type="button"
            onClick={() => applyPreset('festival')}
            className="h-8 whitespace-nowrap rounded-lg border border-amber-200 bg-amber-50 px-2.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200"
          >
            ช่วงเทศกาล
          </button>
          <button
            type="button"
            onClick={() => applyPreset('mci')}
            className="h-8 whitespace-nowrap rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-medium text-red-800 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200"
          >
            อุบัติเหตุหมู่ (MCI)
          </button>
          {canOperate && (
            <button
              type="button"
              onClick={() => applyPreset('leave')}
              className="h-8 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              ลาป่วยกะทันหัน (-2 RN)
            </button>
          )}
        </div>
      </div>

      {actionToast && (
        <div className="flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2 text-xs text-teal-900 dark:border-teal-900/60 dark:bg-teal-950/40 dark:text-teal-200">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            {actionToast}
          </span>
          <button type="button" onClick={() => setActionToast(null)} className="underline">
            ปิด
          </button>
        </div>
      )}

      {/* 4-Column KPI Strip (Clean flat hairline structure) */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            ผู้ป่วยในแผนก ER ปัจจุบัน
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="font-mono text-3xl font-semibold tabular-nums text-slate-900 dark:text-white">
              {metrics.totalPatients}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">ราย</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            วิกฤต+กึ่งวิกฤต {patients.critical + patients.semi_critical} ราย (
            {metrics.totalPatients > 0
              ? Math.round(((patients.critical + patients.semi_critical) / metrics.totalPatients) * 100)
              : 0}
            %)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            ชั่วโมงการพยาบาล (ต้องการ / มีจริง)
          </div>
          <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
            <span className="text-3xl font-semibold text-slate-900 dark:text-white">
              {metrics.requiredHours}
            </span>
            <span className="text-sm text-slate-400">/ {metrics.suppliedHours} ชม.</span>
          </div>
          <div className="mt-2 text-xs text-slate-500 tabular-nums dark:text-slate-400">
            ขึ้นเวรจริง {onDutyStaff.length} คน · แนะนำ {metrics.recommendedStaff} คน
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            ค่าผลิตภาพทางการพยาบาล (Productivity)
          </div>
          <div className="mt-2 flex items-baseline gap-2 font-mono tabular-nums">
            <span
              className={`text-3xl font-semibold ${
                metrics.status === 'UNDERSTAFFED'
                  ? 'text-red-600 dark:text-red-400'
                  : metrics.status === 'OVERSTAFFED'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {metrics.productivityPct}%
            </span>
          </div>
          <div className="mt-2 text-xs font-medium text-slate-600 dark:text-slate-300">
            {metrics.statusLabel}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            เกณฑ์สมรรถนะ Benner & Skill Mix
          </div>
          <div className="mt-2 space-y-1.5 text-xs tabular-nums">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300">Benner ระดับ Expert</span>
              <span
                className={`font-mono font-semibold ${
                  onDutyExperts < metrics.requiredExperts
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {onDutyExperts} / {metrics.requiredExperts} คน
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300">ทักษะ CPR / ACLS</span>
              <span
                className={`font-mono font-semibold ${
                  onDutyACLS < metrics.requiredACLS
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {onDutyACLS} / {metrics.requiredACLS} คน
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300">สัดส่วน RN : สนับสนุน</span>
              <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                {onDutyRNs.length} : {onDutyStaff.length - onDutyRNs.length}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Actual On-Duty Staffing Summary by Shift (เช้า / บ่าย / ดึก) with Safety Threshold Alerts */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                สรุปจำนวนพยาบาลปฏิบัติงานจริงแบ่งตามเวร (เช้า / บ่าย / ดึก)
              </h2>
              {understaffedShifts.length > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-300">
                  <AlertTriangle className="h-3 w-3" />
                  ต่ำกว่าเกณฑ์ปลอดภัย {understaffedShifts.length} เวร
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  ครบเกณฑ์ความปลอดภัยทั้ง 3 เวร
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              ข้อมูลจริงจากตารางเวรวันที่ {selectedDay} {THAI_MONTHS[activeMonth.monthIndex]}{' '}
              {activeMonth.yearBE} · ลา/ติดภารกิจวันนี้ {onLeaveTodayCount} คน ·
              เทียบกับเกณฑ์ความปลอดภัยขั้นต่ำของหน่วยงาน
            </p>
          </div>

          {canOperate && (
            <button
              type="button"
              onClick={() => setShowThresholdEditor((prev) => !prev)}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              {showThresholdEditor ? 'ซ่อนเกณฑ์ขั้นต่ำ' : 'ปรับเกณฑ์ความปลอดภัยขั้นต่ำ'}
            </button>
          )}
        </div>

        {/* Optional inline safety threshold adjuster */}
        {showThresholdEditor && (
          <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50/80 p-3.5 dark:border-slate-800 dark:bg-slate-900/60">
            <div className="mb-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
              กำหนดเกณฑ์จำนวนบุคลากรขั้นต่ำเพื่อความปลอดภัยรายเวร (ซิงก์กับเกณฑ์ภาระงานหลัก)
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {shiftSafetySummary.map((sh) => (
                <div
                  key={sh.code}
                  className="rounded-lg border border-slate-200 bg-white p-3 text-xs dark:border-slate-800 dark:bg-[#111827]"
                >
                  <div className="mb-2 font-semibold text-slate-900 dark:text-slate-100">
                    {sh.name} ({sh.timeRange})
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <label className="block">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">RN ขั้นต่ำ</span>
                      <input
                        type="number"
                        min={0}
                        max={30}
                        value={sh.minRN}
                        onChange={(e) =>
                          updateShiftSafetyThreshold(sh.code, 'rn', Number(e.target.value))
                        }
                        className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">Para/AEMT</span>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={sh.minParaAemt}
                        onChange={(e) =>
                          updateShiftSafetyThreshold(
                            sh.code,
                            'paramedicAemt',
                            Number(e.target.value)
                          )
                        }
                        className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </label>
                    <label className="block">
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">NA ขั้นต่ำ</span>
                      <input
                        type="number"
                        min={0}
                        max={20}
                        value={sh.minNA}
                        onChange={(e) =>
                          updateShiftSafetyThreshold(sh.code, 'na', Number(e.target.value))
                        }
                        className="mt-1 h-8 w-full rounded-md border border-slate-200 bg-slate-50 px-2 font-mono text-xs font-semibold tabular-nums text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 3 Shift Cards: เช้า / บ่าย / ดึก */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {shiftSafetySummary.map((sh) => {
            const isActiveShift = selectedShift === sh.code;
            const ShiftIcon = sh.code === 'ช' ? Sun : sh.code === 'บ' ? Sunset : Moon;
            const totalRatioPct =
              sh.minTotal > 0 ? Math.min(100, Math.round((sh.actualTotal / sh.minTotal) * 100)) : 100;

            return (
              <div
                key={sh.code}
                className={`flex flex-col justify-between rounded-xl border p-4 transition-colors ${
                  sh.isBelowSafety
                    ? 'border-red-300 bg-red-50/45 dark:border-red-900/80 dark:bg-red-950/25'
                    : isActiveShift
                    ? 'border-teal-500/70 bg-teal-50/25 dark:border-teal-600/70 dark:bg-teal-950/20'
                    : 'border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-slate-900/40'
                }`}
              >
                <div>
                  {/* Card Top Row */}
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedShift(sh.code);
                        setZoneOverrides({});
                      }}
                      className="flex items-center gap-2 text-left"
                    >
                      <span
                        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white ${
                          sh.isBelowSafety ? 'bg-red-600' : sh.accentBar
                        }`}
                      >
                        <ShiftIcon className="h-4 w-4" />
                      </span>
                      <div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
                          <span>{sh.name}</span>
                          {isActiveShift && (
                            <span className="rounded bg-teal-700/10 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-400/15 dark:text-teal-300">
                              เวรที่เลือก
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {sh.timeRange}
                        </div>
                      </div>
                    </button>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">พยาบาล RN</div>
                      <div
                        className={`text-xl font-bold leading-tight ${
                          sh.rnDeficit > 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {sh.actualRN}
                        <span className="text-xs font-normal text-slate-400">/{sh.minRN} คน</span>
                      </div>
                    </div>
                  </div>

                  {/* Safety Progress Bar */}
                  <div className="mt-3">
                    <div className="mb-1 flex items-center justify-between text-[11px] tabular-nums">
                      <span className="text-slate-600 dark:text-slate-300">
                        บุคลากรปฏิบัติงานจริงรวม
                      </span>
                      <span
                        className={`font-mono font-semibold ${
                          sh.totalDeficit > 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {sh.actualTotal} / {sh.minTotal} คน ({totalRatioPct}%)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          sh.isBelowSafety ? 'bg-red-600' : 'bg-emerald-600 dark:bg-emerald-500'
                        }`}
                        style={{ width: `${Math.min(100, Math.min(sh.rnRatioPct, totalRatioPct))}%` }}
                      />
                    </div>
                  </div>

                  {/* Profession Breakdown */}
                  <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-200/70 pt-2.5 text-[11px] tabular-nums dark:border-slate-800">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">RN (Expert)</div>
                      <div
                        className={`font-mono font-semibold ${
                          sh.rnDeficit > 0
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {sh.actualRN} ({sh.actualExperts})
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Para / AEMT</div>
                      <div
                        className={`font-mono font-semibold ${
                          sh.actualParaAemt < sh.minParaAemt
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {sh.actualParaAemt}/{sh.minParaAemt}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">NA</div>
                      <div
                        className={`font-mono font-semibold ${
                          sh.actualNA < sh.minNA
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        {sh.actualNA}/{sh.minNA}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Safety Alert Footer or Safe Confirmation */}
                <div className="mt-3 pt-2.5">
                  {sh.isBelowSafety ? (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-red-200 bg-red-100/75 px-3 py-2 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/60 dark:text-red-200">
                      <div className="flex items-center gap-1.5 font-medium">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-red-600 dark:text-red-400" />
                        <span>
                          ต่ำกว่าเกณฑ์:{' '}
                          {sh.rnDeficit > 0
                            ? `ขาด RN ${sh.rnDeficit} คน`
                            : `ขาดกำลังคน ${sh.totalDeficit} คน`}
                        </span>
                      </div>
                      {canOperate && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedShift(sh.code);
                            setZoneOverrides({});
                            setShowCallInModal(true);
                          }}
                          className="shrink-0 rounded-md bg-red-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-red-700"
                        >
                          เรียกเสริม
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300">
                      <span className="inline-flex items-center gap-1.5 font-medium">
                        <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        ผ่านเกณฑ์ความปลอดภัยขั้นต่ำ
                      </span>
                      {!isActiveShift && (
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedShift(sh.code);
                            setZoneOverrides({});
                          }}
                          className="text-[11px] font-medium text-teal-700 underline hover:text-teal-900 dark:text-teal-300"
                        >
                          ดูรายละเอียด
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* LineNotifyIntegration Summary Widget (Links to Global Slide-Over Drawer) */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#06C755] text-[11px] font-bold text-white">
                L
              </span>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                LineNotifyIntegration · แจ้งเตือนกลุ่ม LINE พยาบาล
              </h2>
              <span className="text-xs text-slate-500 tabular-nums dark:text-slate-400">
                กลุ่ม: {lineNotifyState.settings.groupName} ·{' '}
                {lineNotifyState.settings.enabled ? 'สร้างร่างอัตโนมัติเมื่อเวรเปลี่ยน' : 'โหมดกำหนดเอง'}
              </span>
            </div>

            <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    คิวข้อความร่างรออนุมัติส่ง
                  </span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      lineNotifyState.drafts.length > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-emerald-700 dark:text-emerald-400'
                    }`}
                  >
                    {lineNotifyState.drafts.length} รายการ
                  </span>
                </div>
                <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {lineNotifyState.drafts[0]
                    ? `ล่าสุด: ${lineNotifyState.drafts[0].title}`
                    : 'ไม่มีข้อความค้างส่ง — ทุกเหตุการณ์เร่งด่วนได้รับการยืนยันแล้ว'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/50">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-slate-600 dark:text-slate-300">
                    ข้อความที่ส่งเข้ากลุ่มแล้ว
                  </span>
                  <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {lineNotifyState.messages.length} ข้อความ
                  </span>
                </div>
                <div className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {lineNotifyState.messages[0]
                    ? `${lineNotifyState.messages[0].sentAt} · ${lineNotifyState.messages[0].title}`
                    : 'ยังไม่มีประวัติการส่งในกลุ่มจำลอง'}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                const sh = selectedShiftSafety;
                const summaryLine = sh
                  ? `เวร${sh.name.replace('เวร', '')}: RN ${sh.actualRN}/${sh.minRN} คน · รวม ${sh.actualTotal}/${sh.minTotal} คน`
                  : `ขึ้นเวร ${onDutyStaff.length} คน`;
                onCreateLineDraft(
                  sh?.isBelowSafety ? 'red_alert' : 'shift_change',
                  `แจ้งอัปเดตกำลังคน ${SHIFT_TIME_LABELS[selectedShift]} (${selectedDay} ${THAI_MONTHS[activeMonth.monthIndex]})`,
                  `[อัปเดตอัตรากำลัง ER · ${selectedDay} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}]\n${SHIFT_TIME_LABELS[selectedShift]} — ${summaryLine}\nผู้ป่วยในแผนก ${metrics.totalPatients} ราย (Productivity ${metrics.productivityPct}%)\n${
                    sh?.isBelowSafety
                      ? `ต้องการพยาบาลเสริม ${Math.max(1, sh.rnDeficit || sh.totalDeficit)} คน กรุณาแจ้งหัวหน้าเวรครับ`
                      : 'กำลังคนอยู่ในเกณฑ์ปลอดภัยพร้อมปฏิบัติงานครับ'
                  }`,
                  {
                    dateLabel: `${selectedDay} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`,
                    shiftLabel: SHIFT_TIME_LABELS[selectedShift],
                    deficitSummary: summaryLine,
                  }
                );
                onOpenLineDrawer('drafts');
              }}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <Sparkles className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              สร้างร่างสรุปเวรนี้
            </button>

            <button
              type="button"
              onClick={() =>
                onOpenLineDrawer(lineNotifyState.drafts.length > 0 ? 'drafts' : 'chat')
              }
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#06C755] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#05b24c]"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              เปิดลิ้นชัก LINE
              {lineNotifyState.drafts.length > 0 && (
                <span className="font-mono tabular-nums">
                  ({lineNotifyState.drafts.length})
                </span>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Middle 2-Column Split: Patient Triage Input + 24h Forecast Graph */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Interactive MOPH ED Triage / ESI 5-Zone Load Adjuster */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                ปรับจำนวนผู้ป่วยตามเกณฑ์คัดกรอง (MOPH ED Triage / ESI)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                คำนวณภาระงานตามเวลาการพยาบาลต่อราย (สุภาวดี วุฒิศิริ และคณะ, 2560)
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {ER_ZONES.map((z) => {
              const val = patients[z.id];
              const hrs = (val * z.hoursPerCase).toFixed(1);
              return (
                <div key={z.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-xs ${z.accentDot}`} />
                      <span className="truncate">{z.shortTitle}</span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                      {z.hoursPerCase} ชม./ราย · ต้องการ {hrs} ชม. · {z.minBenner}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePatients({ ...patients, [z.id]: Math.max(0, val - 1) })
                      }
                      aria-label={`ลดจำนวนผู้ป่วย ${z.shortTitle}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </button>
                    <span className="w-8 text-center font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                      {val}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdatePatients({ ...patients, [z.id]: Math.min(60, val + 1) })
                      }
                      aria-label={`เพิ่มจำนวนผู้ป่วย ${z.shortTitle}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Right: 24-Hour Workload Forecasting Graph (ARIMA/LSTM Curve — Page 74) */}
        <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-[#111827]">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                แบบจำลองพยากรณ์ปริมาณผู้ป่วยเทียบกับขีดความสามารถกำลังคน (24 ชั่วโมง)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                พยากรณ์แนวโน้มรายชั่วโมง (ARIMA / LSTM) เพื่อตรวจจับช่วงเวลาที่ผู้ป่วยหนาแน่นเกินกำลังคน
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-red-600" />
                ผู้ป่วยคาดการณ์
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-teal-600" />
                ขีดความสามารถกำลังคน
              </span>
            </div>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              viewBox={`0 0 ${chartW} ${chartH}`}
              className="h-auto w-full min-w-[500px]"
              role="img"
              aria-label="กราฟพยากรณ์ความหนาแน่นผู้ป่วยเทียบกับกำลังคน 24 ชั่วโมง"
            >
              {/* Shift background zones */}
              <rect
                x={padL}
                y={padT}
                width={(8 / 23) * plotW}
                height={plotH}
                className="fill-blue-500/[0.04] dark:fill-blue-400/[0.06]"
              />
              <rect
                x={toX(8)}
                y={padT}
                width={(8 / 23) * plotW}
                height={plotH}
                className="fill-amber-500/[0.04] dark:fill-amber-400/[0.05]"
              />
              <rect
                x={toX(16)}
                y={padT}
                width={(7 / 23) * plotW}
                height={plotH}
                className="fill-orange-500/[0.04] dark:fill-orange-400/[0.06]"
              />

              {/* Horizontal Grid Lines */}
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const val = Math.round(maxY * t);
                const y = toY(val);
                return (
                  <g key={t}>
                    <line
                      x1={padL}
                      x2={chartW - padR}
                      y1={y}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeDasharray={t === 0 ? undefined : '3 3'}
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-slate-400 font-mono text-[10px]"
                    >
                      {val}
                    </text>
                  </g>
                );
              })}

              {/* Surge points highlighting */}
              {forecast24h.map((d) =>
                d.isSurge ? (
                  <circle
                    key={d.hour}
                    cx={toX(d.hour)}
                    cy={toY(d.predictedPatients)}
                    r={4}
                    className="fill-red-600/20 stroke-red-600"
                    strokeWidth={1.5}
                  />
                ) : null
              )}

              {/* Lines */}
              <path
                d={capacityPath}
                fill="none"
                className="stroke-teal-600 dark:stroke-teal-400"
                strokeWidth={2.5}
                strokeLinejoin="round"
              />
              <path
                d={patientPath}
                fill="none"
                className="stroke-red-600 dark:stroke-red-400"
                strokeWidth={2.5}
                strokeLinejoin="round"
              />

              {/* X-axis ticks */}
              {[0, 4, 8, 12, 16, 20, 23].map((h) => (
                <text
                  key={h}
                  x={toX(h)}
                  y={chartH - 10}
                  textAnchor="middle"
                  className="fill-slate-500 font-mono text-[10px] dark:fill-slate-400"
                >
                  {String(h).padStart(2, '0')}:00
                </text>
              ))}
            </svg>
          </div>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 text-xs text-slate-500 tabular-nums dark:border-slate-800 dark:text-slate-400">
            <span>
              เวรดึก: {dayShiftCounts['ด']} คน · เวรเช้า: {dayShiftCounts['ช']} คน · เวรบ่าย:{' '}
              {dayShiftCounts['บ']} คน
            </span>
            <span>
              ช่วงเสี่ยงภาระงานล้น:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {forecast24h.filter((f) => f.isSurge).length > 0
                  ? forecast24h
                      .filter((f) => f.isSurge)
                      .map((f) => f.label)
                      .slice(0, 4)
                      .join(', ')
                  : 'ไม่มีช่วงเวลาที่เกินขีดความสามารถ'}
              </strong>
            </span>
          </div>
        </div>
      </div>

      {/* Gemini AI Real-Time Decision Support Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              ระบบสนับสนุนการตัดสินใจด้วยปัญญาประดิษฐ์ (NurseAI-ER Decision Support)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              วิเคราะห์อัตรากำลังแบบเรียลไทม์พร้อมเหตุผลที่โปร่งใส (Explainable AI) เพื่อช่วยหัวหน้าเวรเกลี่ยกำลังคนหรือเรียกเวรเสริมทันที
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="text"
            value={scenarioPrompt}
            onChange={(e) => setScenarioPrompt(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !aiLoading) handleRequestAIAdvice();
            }}
            placeholder="ระบุสถานการณ์เฉพาะหน้า เช่น มีอุบัติเหตุรถชนเข้าห้องฉุกเฉิน ESI 1 เพิ่ม 3 ราย ควรปรับกำลังคนโซนไหนและเรียกใครเสริม..."
            className="h-10 flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3.5 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <button
            type="button"
            onClick={handleRequestAIAdvice}
            disabled={aiLoading}
            className="inline-flex h-10 items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-teal-700 px-5 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            {aiLoading ? (
              <>
                <Sparkles className="h-4 w-4 animate-spin" />
                กำลังประมวลผล...
              </>
            ) : (
              <>
                <Send className="h-3.5 w-3.5" />
                วิเคราะห์และขอคำแนะนำจาก AI
              </>
            )}
          </button>
        </div>

        {aiError && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {aiError}
          </div>
        )}

        {aiAdvice && (
          <div className="mt-4 space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="max-w-3xl text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                <span className="mr-2 font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                  [{aiAdvice.riskLevel}]
                </span>
                {aiAdvice.executiveSummary}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {/* Zone Adjustments */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  แนวทางการเกลี่ยกำลังคนรายโซน
                </div>
                <div className="space-y-2.5 text-xs">
                  {aiAdvice.zoneAdjustments?.map((adj, idx) => (
                    <div key={idx} className="border-b border-slate-200/70 pb-2 last:border-0 last:pb-0 dark:border-slate-800">
                      <div className="font-semibold text-teal-800 dark:text-teal-300">
                        {adj.zone} — {adj.action}
                      </div>
                      <div className="mt-0.5 text-slate-600 dark:text-slate-400">{adj.reason}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Recommended Call-Ins */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60">
                <div className="mb-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  บุคลากรนอกเวรที่แนะนำให้เรียกเสริม
                </div>
                {!aiAdvice.recommendedCallIns || aiAdvice.recommendedCallIns.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    อัตรากำลังในเวรปัจจุบันเพียงพอ ไม่จำเป็นต้องเรียกเสริมจากนอกเวร
                  </p>
                ) : (
                  <div className="space-y-2.5 text-xs">
                    {aiAdvice.recommendedCallIns.map((rec, idx) => {
                      const alreadyIn = onDutyStaff.some((s) => s.id === rec.staffId);
                      return (
                        <div
                          key={idx}
                          className="flex items-start justify-between gap-2 border-b border-slate-200/70 pb-2 last:border-0 last:pb-0 dark:border-slate-800"
                        >
                          <div>
                            <div className="font-semibold text-slate-900 dark:text-slate-100">
                              {rec.staffName} · <span className="font-normal text-slate-500">{rec.role}</span>
                            </div>
                            <div className="mt-0.5 text-slate-600 dark:text-slate-400">
                              โซนเป้าหมาย: {rec.targetZone} — {rec.rationale}
                            </div>
                          </div>
                          {canOperate && rec.staffId && !alreadyIn && (
                            <button
                              type="button"
                              onClick={() => {
                                onCallInStaff(rec.staffId, selectedDay, selectedShift);
                                setActionToast(`เพิ่ม ${rec.staffName} ขึ้นเวร${selectedShift} วันที่ ${selectedDay} เรียบร้อยแล้ว`);
                              }}
                              className="shrink-0 rounded-md bg-teal-700 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-teal-800"
                            >
                              เรียกขึ้นเวร
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {aiAdvice.explainabilityNotes && aiAdvice.explainabilityNotes.length > 0 && (
              <div className="text-xs text-slate-500 dark:text-slate-400">
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  เหตุผลเชิงความโปร่งใส (Explainability):{' '}
                </span>
                {aiAdvice.explainabilityNotes.join(' · ')}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 5-Zone Live Drag & Drop Reassignment Board (Page 74) */}
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              การจัดวางบุคลากรประจำ 5 โซนบริการแบบเรียลไทม์ (ลากและวางเพื่อปรับโซนได้ทันที)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              ดึงข้อมูลจากตารางเวรจริงวันที่ {selectedDay} {THAI_MONTHS[activeMonth.monthIndex]} ·{' '}
              {SHIFT_TIME_LABELS[selectedShift]} ({onDutyStaff.length} คน)
            </p>
          </div>
          {canOperate && (
            <button
              type="button"
              onClick={() => setShowCallInModal(true)}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <UserPlus className="h-3.5 w-3.5" />
              เรียกบุคลากรเสริม ({availableOffDutyStaff.length})
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
          {ER_ZONES.map((zone) => {
            const members = staffByZone[zone.id];
            const ptCount = patients[zone.id];
            return (
              <div
                key={zone.id}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragStaffId) {
                    setZoneOverrides((prev) => ({ ...prev, [dragStaffId]: zone.id }));
                    setDragStaffId(null);
                  }
                }}
                className="flex flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]"
              >
                <div className="border-b border-slate-100 px-3.5 py-3 dark:border-slate-800">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-xs ${zone.accentDot}`} />
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {zone.shortTitle}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-slate-600 dark:text-slate-300">
                      {members.length} คน
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                    <span>ผู้ป่วย {ptCount} ราย</span>
                    <span>{zone.minBenner}</span>
                  </div>
                </div>

                <div className="flex-1 space-y-2 p-3">
                  {members.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-200 py-6 text-center text-xs text-slate-400 dark:border-slate-700">
                      วางบุคลากรที่นี่
                    </div>
                  ) : (
                    members.map((m) => (
                      <div
                        key={m.id}
                        draggable
                        onDragStart={() => setDragStaffId(m.id)}
                        onDragEnd={() => setDragStaffId(null)}
                        className="group flex cursor-grab items-start justify-between gap-2 rounded-lg border border-slate-200/80 bg-slate-50/70 p-2.5 text-xs transition-colors hover:border-teal-500/60 active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900/70"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 font-medium text-slate-900 dark:text-slate-100">
                            <GripVertical className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <span className="truncate">{formatStaffShortName(m)}</span>
                          </div>
                          <div className="mt-1 pl-5 text-[11px] text-slate-500 dark:text-slate-400">
                            {m.profession === 'RN' ? getBennerFromYears(m.experienceYears) : m.profession} ·{' '}
                            {m.skills.slice(0, 2).join(', ')}
                          </div>
                        </div>

                        <select
                          aria-label={`ย้ายโซนของ ${m.firstName}`}
                          value={zone.id}
                          onChange={(e) =>
                            setZoneOverrides((prev) => ({
                              ...prev,
                              [m.id]: e.target.value as ERZoneId,
                            }))
                          }
                          className="h-6 w-6 cursor-pointer rounded border border-transparent bg-transparent text-slate-400 opacity-70 hover:bg-slate-200/70 hover:opacity-100 dark:hover:bg-slate-800"
                          title="ย้ายไปโซนอื่น"
                        >
                          {ER_ZONES.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              → {opt.shortTitle}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Call-In Replacement Modal */}
      {showCallInModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4"
          onClick={() => setShowCallInModal(false)}
        >
          <div
            className="flex max-h-[82vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-[#111827]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เรียกบุคลากรนอกเวรเสริมกำลัง ({SHIFT_TIME_LABELS[selectedShift]})
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  คัดกรองเฉพาะผู้ที่ไม่ได้ขึ้นเวรวันนี้และพักผ่อนเพียงพอ เรียงจากจำนวนเวรสะสมน้อยที่สุดเพื่อความยุติธรรม
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCallInModal(false)}
                className="rounded-lg px-2.5 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ปิด
              </button>
            </div>
            <div className="roster-scroll flex-1 overflow-y-auto p-5">
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {availableOffDutyStaff.slice(0, 20).map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatStaffShortName(s)}
                      </div>
                      <div className="mt-0.5 text-slate-500 tabular-nums dark:text-slate-400">
                        {s.profession === 'RN' ? getBennerFromYears(s.experienceYears) : s.profession} ({s.experienceYears}{' '}
                        ปี) · สะสมเดือนนี้ {s.monthShifts} เวร · {s.skills.slice(0, 3).join(', ')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onCallInStaff(s.id, selectedDay, selectedShift);
                        setActionToast(
                          `เรียก ${formatStaffShortName(s)} ขึ้นเวร${selectedShift} วันที่ ${selectedDay} สำเร็จ`
                        );
                      }}
                      className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg bg-teal-700 px-3 text-xs font-medium text-white hover:bg-teal-800"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      เรียกขึ้นเวร
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
