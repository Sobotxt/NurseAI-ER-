import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  AIOAAnalysis,
  OAReport,
  Profession,
  ShiftCriteria,
  StaffMember,
} from '../types/staffing';
import { PRE_PUBLISH_CHECKLIST } from '../data/buriramData';
import {
  canPerform1669,
  canPerformEMS,
  canPerformERRegistry,
  getBennerFromYears,
  SHIFT_TIME_DEFINITIONS,
  with1669Eligibility,
  withEMSEligibility,
  withRegistryEligibility,
} from '../utils/optimizer';
import { buildAuthHeaders } from '../utils/rbac';

interface ModalShellProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}

const ModalShell: React.FC<ModalShellProps> = ({ title, subtitle, onClose, wide, children }) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className={`flex max-h-[88vh] w-full flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-[#111827] ${
          wide ? 'max-w-6xl' : 'max-w-2xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-6 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="roster-scroll flex-1 overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
};

/* =========================================================================
   1. STAFF LIST & EXCEL PASTE MODAL (Manual p.79)
   ========================================================================= */
interface StaffModalProps {
  staff: StaffMember[];
  onUpdateStaff: (next: StaffMember[]) => void;
  onClose: () => void;
  initialOpenAddForm?: boolean;
}

export const StaffListModal: React.FC<StaffModalProps> = ({
  staff,
  onUpdateStaff,
  onClose,
  initialOpenAddForm = false,
}) => {
  const [search, setSearch] = useState('');
  const [profFilter, setProfFilter] = useState<'ALL' | Profession>('ALL');
  const [dutyFilter, setDutyFilter] = useState<'ALL' | 'RG' | 'EMS' | '1669'>('ALL');
  const [showAddForm, setShowAddForm] = useState(initialOpenAddForm);
  const [showExcelPaste, setShowExcelPaste] = useState(false);
  const [excelText, setExcelText] = useState('');
  const [pasteNotice, setPasteNotice] = useState<string | null>(null);
  const [lastAddedId, setLastAddedId] = useState<string | null>(null);
  const lastAddedRowRef = useRef<HTMLTableRowElement | null>(null);

  // Add Staff Form State
  const [newPrefix, setNewPrefix] = useState('น.ส.');
  const [newFirstName, setNewFirstName] = useState('');
  const [newLastName, setNewLastName] = useState('');
  const [newProfession, setNewProfession] = useState<Profession>('RN');
  const [newYears, setNewYears] = useState<number>(1);
  const [newRegCode, setNewRegCode] = useState('');
  const [newCanRG, setNewCanRG] = useState(false);
  const [newCanEMS, setNewCanEMS] = useState(false);
  const [newCan1669, setNewCan1669] = useState(false);
  const [addFormError, setAddFormError] = useState<string | null>(null);

  const rgEligibleCount = useMemo(
    () => staff.filter((s) => s.active && canPerformERRegistry(s)).length,
    [staff]
  );
  const emsEligibleCount = useMemo(
    () => staff.filter((s) => s.active && canPerformEMS(s)).length,
    [staff]
  );
  const c1669EligibleCount = useMemo(
    () => staff.filter((s) => s.active && canPerform1669(s)).length,
    [staff]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return staff.filter((s) => {
      if (profFilter !== 'ALL' && s.profession !== profFilter) return false;
      if (dutyFilter === 'RG' && !canPerformERRegistry(s)) return false;
      if (dutyFilter === 'EMS' && !canPerformEMS(s)) return false;
      if (dutyFilter === '1669' && !canPerform1669(s)) return false;
      if (!q) return true;
      return `${s.prefix}${s.firstName} ${s.lastName} ${s.regCode || ''} ${
        canPerformERRegistry(s) ? 'rg registry' : ''
      } ${canPerformEMS(s) ? 'ems' : ''} ${canPerform1669(s) ? '1669' : ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [staff, search, profFilter, dutyFilter]);

  useEffect(() => {
    if (!lastAddedId) return;
    const timer = window.setTimeout(() => {
      lastAddedRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [lastAddedId, filtered.length]);

  const updateRow = (id: string, patch: Partial<StaffMember>) => {
    onUpdateStaff(
      staff.map((s) => {
        if (s.id !== id) return s;
        const merged = { ...s, ...patch };
        if (patch.experienceYears !== undefined && merged.profession === 'RN') {
          merged.bennerLevel = getBennerFromYears(merged.experienceYears);
        }
        return merged;
      })
    );
  };

  const toggleDutyPermission = (id: string, duty: 'RG' | 'EMS' | '1669') => {
    onUpdateStaff(
      staff.map((s) => {
        if (s.id !== id) return s;
        if (duty === 'RG') return withRegistryEligibility(s, !canPerformERRegistry(s));
        if (duty === 'EMS') return withEMSEligibility(s, !canPerformEMS(s));
        return with1669Eligibility(s, !canPerform1669(s));
      })
    );
  };

  const handleChangeNewProfession = (prof: Profession) => {
    setNewProfession(prof);
    setNewCanRG(prof === 'NA');
    setNewCanEMS(prof === 'Paramedic' || prof === 'AEMT');
    setNewCan1669(prof === 'Paramedic' || prof === 'AEMT');
  };

  const handleCreateStaff = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPrefix = newPrefix.trim() || 'น.ส.';
    const cleanFirst = newFirstName.trim();
    const cleanLast = newLastName.trim();
    if (!cleanFirst || !cleanLast) {
      setAddFormError('กรุณากรอกชื่อและนามสกุลเจ้าหน้าที่ให้ครบถ้วน');
      return;
    }

    const years = Math.max(0, Math.min(45, Number.isFinite(newYears) ? newYears : 0));
    const newId = `staff-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const baseSkills =
      newProfession === 'RN'
        ? years >= 10
          ? ['ACLS', 'Triage', 'Critical Care']
          : years >= 3
          ? ['ACLS', 'CPR/EKG']
          : ['Basic CPR', 'IV Access']
        : newProfession === 'Paramedic'
        ? ['ALS', 'ACLS']
        : newProfession === 'AEMT'
        ? ['BLS']
        : ['Patient Transfer'];

    let member: StaffMember = {
      id: newId,
      prefix: cleanPrefix,
      firstName: cleanFirst,
      lastName: cleanLast,
      experienceYears: years,
      profession: newProfession,
      bennerLevel: newProfession === 'RN' ? getBennerFromYears(years) : undefined,
      skills: baseSkills,
      regCode: newRegCode.trim(),
      canDoRegistry: newCanRG,
      canDoEMS: newCanEMS,
      canDo1669: newCan1669,
      active: true,
    };
    member = withRegistryEligibility(member, newCanRG);
    member = withEMSEligibility(member, newCanEMS);
    member = with1669Eligibility(member, newCan1669);

    onUpdateStaff([...staff, member]);
    setLastAddedId(newId);
    setSearch('');
    if (profFilter !== 'ALL' && profFilter !== newProfession) {
      setProfFilter('ALL');
    }
    if (
      (dutyFilter === 'RG' && !newCanRG) ||
      (dutyFilter === 'EMS' && !newCanEMS) ||
      (dutyFilter === '1669' && !newCan1669)
    ) {
      setDutyFilter('ALL');
    }
    setAddFormError(null);
    setPasteNotice(`เพิ่มรายชื่อ "${cleanPrefix}${cleanFirst} ${cleanLast}" (${newProfession}) ต่อท้ายรายการเรียบร้อยแล้ว`);
    setNewFirstName('');
    setNewLastName('');
    setNewRegCode('');
  };

  const removeStaffRow = (id: string) => {
    onUpdateStaff(staff.filter((s) => s.id !== id));
  };

  const handleExcelImport = () => {
    const lines = excelText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const imported: StaffMember[] = [];
    lines.forEach((line, idx) => {
      const cols = line.includes('\t') ? line.split('\t') : line.split(',');
      const prefix = (cols[0] || 'น.ส.').trim();
      const firstName = (cols[1] || '').trim();
      const lastName = (cols[2] || '').trim();
      if (!firstName) return;
      const years = Math.max(0, Number.parseInt(cols[3] || '0', 10) || 0);
      const rawProf = (cols[4] || 'RN').trim().toLowerCase();
      let profession: Profession = 'RN';
      if (rawProf.includes('paramedic') || rawProf.includes('นักปฏิบัติ')) profession = 'Paramedic';
      else if (rawProf.includes('aemt') || rawProf.includes('เจ้าพนักงาน')) profession = 'AEMT';
      else if (rawProf.includes('na') || rawProf.includes('ผู้ช่วย')) profession = 'NA';
      const regCode = (cols[5] || '').trim();
      const dutyCol = (cols[6] || '').trim().toLowerCase();
      const explicitFalse = ['no', 'false', '0', 'ไม่', 'ไม่มี'].includes(dutyCol);

      const hasRgToken =
        /\b(rg|registry)\b/i.test(dutyCol) ||
        ['yes', 'true', '1', 'ได้', 'ใช่'].includes(dutyCol) ||
        regCode.toUpperCase() === 'RG';
      const hasEmsToken = /\bems\b/i.test(dutyCol) || regCode.toUpperCase() === 'EMS';
      const has1669Token = /1669/.test(dutyCol) || regCode.trim() === '1669';

      const canDoRegistry = hasRgToken || (profession === 'NA' && !explicitFalse && !dutyCol);
      const canDoEMS =
        hasEmsToken ||
        ((profession === 'Paramedic' || profession === 'AEMT') && !explicitFalse && !dutyCol);
      const canDo1669 =
        has1669Token ||
        ((profession === 'Paramedic' || profession === 'AEMT') && !explicitFalse && !dutyCol);

      let member: StaffMember = {
        id: `imp-${Date.now()}-${idx}`,
        prefix,
        firstName,
        lastName,
        experienceYears: years,
        profession,
        bennerLevel: profession === 'RN' ? getBennerFromYears(years) : undefined,
        skills: profession === 'RN' && years >= 10 ? ['ACLS', 'Triage'] : ['Basic CPR'],
        regCode: ['RG', 'EMS', '1669'].includes(regCode.toUpperCase()) ? '' : regCode,
        canDoRegistry,
        canDoEMS,
        canDo1669,
        active: true,
      };
      member = withRegistryEligibility(member, canDoRegistry);
      member = withEMSEligibility(member, canDoEMS);
      member = with1669Eligibility(member, canDo1669);

      imported.push(member);
    });

    if (imported.length > 0) {
      onUpdateStaff([...staff, ...imported]);
      setPasteNotice(`นำเข้าข้อมูลบุคลากรสำเร็จ ${imported.length} รายชื่อ`);
      setExcelText('');
      setShowExcelPaste(false);
    } else {
      setPasteNotice('ไม่พบรูปแบบข้อมูลที่นำเข้าได้ กรุณาตรวจสอบคอลัมน์');
    }
  };

  return (
    <ModalShell
      title={`รายชื่อบุคลากร (${staff.length} คน · RG ${rgEligibleCount} · EMS ${emsEligibleCount} · 1669 ${c1669EligibleCount})`}
      subtitle="ตรวจสอบและแก้ไขข้อมูลบุคลากร กำหนดสิทธิ์หน้าที่เฉพาะทาง (RG, EMS, 1669) ได้ทุกวิชาชีพ และวางข้อมูลจาก Excel ได้โดยตรง"
      onClose={onClose}
      wide
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="ค้นหาชื่อ, Reg, RG, EMS, 1669..."
            className="h-9 w-52 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
          />
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800/80">
            {(
              [
                ['ALL', 'ทั้งหมด'],
                ['RN', 'พยาบาล ER'],
                ['Paramedic', 'Paramedic'],
                ['AEMT', 'AEMT'],
                ['NA', 'ผู้ช่วยเหลือคนไข้'],
              ] as const
            ).map(([val, lbl]) => (
              <button
                key={val}
                type="button"
                onClick={() => setProfFilter(val)}
                className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  profFilter === val
                    ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                {
                  key: 'RG' as const,
                  badge: 'RG',
                  count: rgEligibleCount,
                  activeClass:
                    'border-cyan-600 bg-cyan-50 text-cyan-800 dark:border-cyan-500 dark:bg-cyan-950/60 dark:text-cyan-200',
                  badgeClass: 'bg-cyan-600 text-white',
                },
                {
                  key: 'EMS' as const,
                  badge: 'EMS',
                  count: emsEligibleCount,
                  activeClass:
                    'border-emerald-600 bg-emerald-50 text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/60 dark:text-emerald-200',
                  badgeClass: 'bg-emerald-600 text-white',
                },
                {
                  key: '1669' as const,
                  badge: '1669',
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
                  className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-2.5 text-xs font-medium transition-colors ${
                    active
                      ? opt.activeClass
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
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
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setShowExcelPaste((v) => !v);
              setShowAddForm(false);
            }}
            className={`inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-xs font-medium transition-colors ${
              showExcelPaste
                ? 'border-teal-600 bg-teal-50 text-teal-800 dark:border-teal-500 dark:bg-teal-950/50 dark:text-teal-200'
                : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            วางจาก Excel
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddForm((v) => !v);
              setShowExcelPaste(false);
              setAddFormError(null);
            }}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 text-xs font-medium text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {showAddForm ? 'ซ่อนฟอร์มเพิ่มรายชื่อ' : 'เพิ่มรายชื่อเจ้าหน้าที่'}
          </button>
        </div>
      </div>

      {pasteNotice && (
        <div className="mb-4 flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2 text-xs text-teal-800 dark:border-teal-900/60 dark:bg-teal-950/50 dark:text-teal-200">
          <span>{pasteNotice}</span>
          <button type="button" onClick={() => setPasteNotice(null)} className="underline">
            ปิด
          </button>
        </div>
      )}

      {showAddForm && (
        <form
          onSubmit={handleCreateStaff}
          className="mb-4 rounded-xl border border-teal-200 bg-teal-50/40 p-4 dark:border-teal-900/60 dark:bg-teal-950/20"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                เพิ่มรายชื่อเจ้าหน้าที่ใหม่
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                กรอกข้อมูลเจ้าหน้าที่เพื่อเพิ่มเข้าตารางเวรและพอร์ทัลผู้ใช้งานทันที
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-md px-2 py-1 text-xs text-slate-500 hover:bg-white/70 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-800"
            >
              ปิดฟอร์ม
            </button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                คำนำหน้า
              </label>
              <input
                type="text"
                list="staff-prefix-suggestions"
                value={newPrefix}
                onChange={(e) => setNewPrefix(e.target.value)}
                placeholder="น.ส."
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
              <datalist id="staff-prefix-suggestions">
                <option value="น.ส." />
                <option value="นาง" />
                <option value="นาย" />
                <option value="พว." />
              </datalist>
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                ชื่อ <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={newFirstName}
                onChange={(e) => {
                  setNewFirstName(e.target.value);
                  if (addFormError) setAddFormError(null);
                }}
                placeholder="เช่น สมหญิง"
                autoFocus
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                นามสกุล <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                value={newLastName}
                onChange={(e) => {
                  setNewLastName(e.target.value);
                  if (addFormError) setAddFormError(null);
                }}
                placeholder="เช่น ใจดี"
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                วิชาชีพ
              </label>
              <select
                value={newProfession}
                onChange={(e) => handleChangeNewProfession(e.target.value as Profession)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="RN">พยาบาล (RN)</option>
                <option value="Paramedic">Paramedic</option>
                <option value="AEMT">AEMT</option>
                <option value="NA">ผู้ช่วยเหลือคนไข้</option>
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="mb-1 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
                อายุงาน (ปี)
              </label>
              <input
                type="number"
                min={0}
                max={45}
                value={newYears}
                onChange={(e) =>
                  setNewYears(Math.max(0, Number.parseInt(e.target.value, 10) || 0))
                }
                className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-right font-mono text-xs tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-teal-200/70 pt-3 dark:border-teal-900/40">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  Reg / บทบาท:
                </label>
                <input
                  type="text"
                  value={newRegCode}
                  onChange={(e) => setNewRegCode(e.target.value)}
                  placeholder="HN, CN หรือเว้นว่าง"
                  className="h-8 w-32 rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              {newProfession === 'RN' && (
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  ระดับ Benner:{' '}
                  <strong className="text-slate-800 dark:text-slate-200">
                    {getBennerFromYears(newYears)}
                  </strong>
                </span>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                  สิทธิ์หน้าที่:
                </span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={newCanRG}
                    onChange={(e) => setNewCanRG(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-cyan-600 focus:ring-cyan-500"
                  />
                  <span className="font-mono font-bold text-cyan-700 dark:text-cyan-300">RG</span>
                  <span>ER Registry</span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={newCanEMS}
                    onChange={(e) => setNewCanEMS(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-300">
                    EMS
                  </span>
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={newCan1669}
                    onChange={(e) => setNewCan1669(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="font-mono font-bold text-indigo-700 dark:text-indigo-300">
                    1669
                  </span>
                </label>
              </div>
            </div>

            <button
              type="submit"
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Plus className="h-3.5 w-3.5" />
              บันทึกรายชื่อเจ้าหน้าที่
            </button>
          </div>

          {addFormError && (
            <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">
              {addFormError}
            </p>
          )}
        </form>
      )}

      {showExcelPaste && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-900/70">
          <p className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300">
            คัดลอกแถวจาก Excel แล้ววางที่นี่ (คอลัมน์: คำนำหน้า, ชื่อ, นามสกุล, อายุงาน(ปี), วิชาชีพ [RN/Paramedic/AEMT/NA], Reg, สิทธิ์หน้าที่ [RG / EMS / 1669])
          </p>
          <textarea
            rows={4}
            value={excelText}
            onChange={(e) => setExcelText(e.target.value)}
            placeholder={'น.ส.\tสมหญิง\tใจดี\t12\tRN\tCN\tRG\nนาย\tสมชาย\tมั่นคง\t5\tParamedic\t\tEMS 1669'}
            className="w-full rounded-lg border border-slate-200 bg-white p-2.5 font-mono text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100"
          />
          <div className="mt-2.5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowExcelPaste(false)}
              className="rounded-lg px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-200/70 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              ยกเลิก
            </button>
            <button
              type="button"
              onClick={handleExcelImport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-teal-800"
            >
              <Upload className="h-3.5 w-3.5" />
              ยืนยันนำเข้าข้อมูล
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-800 dark:bg-slate-900/90 dark:text-slate-400">
              <th className="px-3 py-2.5 font-medium">#</th>
              <th className="px-3 py-2.5 font-medium">คำนำหน้า</th>
              <th className="px-3 py-2.5 font-medium">ชื่อ</th>
              <th className="px-3 py-2.5 font-medium">นามสกุล</th>
              <th className="px-3 py-2.5 text-right font-medium">อายุงาน (ปี)</th>
              <th className="px-3 py-2.5 font-medium">ระดับ Benner</th>
              <th className="px-3 py-2.5 font-medium">วิชาชีพ</th>
              <th className="px-3 py-2.5 font-medium">Reg / บทบาท</th>
              <th className="px-2.5 py-2.5 text-center font-medium whitespace-nowrap">ER Registry (RG)</th>
              <th className="px-2.5 py-2.5 text-center font-medium whitespace-nowrap">EMS</th>
              <th className="px-2.5 py-2.5 text-center font-medium whitespace-nowrap">1669</th>
              <th className="px-3 py-2.5 text-center font-medium">จัดการ</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
            {filtered.map((s, idx) => (
              <tr
                key={s.id}
                ref={s.id === lastAddedId ? lastAddedRowRef : undefined}
                className={`transition-colors hover:bg-slate-50/80 dark:hover:bg-slate-800/40 ${
                  s.id === lastAddedId
                    ? 'bg-teal-50/70 dark:bg-teal-950/30'
                    : 'bg-white dark:bg-[#111827]'
                }`}
              >
                <td className="px-3 py-2 font-mono tabular-nums text-slate-400">{idx + 1}</td>
                <td className="px-3 py-1.5">
                  <input
                    value={s.prefix}
                    onChange={(e) => updateRow(s.id, { prefix: e.target.value })}
                    className="w-14 rounded border border-transparent bg-transparent px-1.5 py-1 text-slate-900 focus:border-slate-300 focus:bg-white focus:outline-none dark:text-slate-100 dark:focus:border-slate-700 dark:focus:bg-slate-900"
                  />
                </td>
                <td className="px-3 py-1.5">
                  <input
                    value={s.firstName}
                    onChange={(e) => updateRow(s.id, { firstName: e.target.value })}
                    className="w-28 rounded border border-transparent bg-transparent px-1.5 py-1 font-medium text-slate-900 focus:border-slate-300 focus:bg-white focus:outline-none dark:text-slate-100 dark:focus:border-slate-700 dark:focus:bg-slate-900"
                  />
                </td>
                <td className="px-3 py-1.5">
                  <input
                    value={s.lastName}
                    onChange={(e) => updateRow(s.id, { lastName: e.target.value })}
                    className="w-32 rounded border border-transparent bg-transparent px-1.5 py-1 text-slate-900 focus:border-slate-300 focus:bg-white focus:outline-none dark:text-slate-100 dark:focus:border-slate-700 dark:focus:bg-slate-900"
                  />
                </td>
                <td className="px-3 py-1.5 text-right">
                  <input
                    type="number"
                    min={0}
                    max={45}
                    value={s.experienceYears}
                    onChange={(e) =>
                      updateRow(s.id, {
                        experienceYears: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                      })
                    }
                    className="w-16 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-right font-mono tabular-nums text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </td>
                <td className="px-3 py-2 text-slate-600 dark:text-slate-400">
                  {s.profession === 'RN' ? getBennerFromYears(s.experienceYears) : '—'}
                </td>
                <td className="px-3 py-1.5">
                  <select
                    value={s.profession}
                    onChange={(e) =>
                      updateRow(s.id, { profession: e.target.value as Profession })
                    }
                    className="rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="RN">พยาบาล</option>
                    <option value="Paramedic">Paramedic</option>
                    <option value="AEMT">AEMT</option>
                    <option value="NA">ผู้ช่วยเหลือคนไข้</option>
                  </select>
                </td>
                <td className="px-3 py-1.5">
                  <input
                    value={s.regCode || ''}
                    placeholder="—"
                    onChange={(e) => updateRow(s.id, { regCode: e.target.value })}
                    className="w-16 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-center text-xs text-slate-800 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </td>
                <td className="px-2.5 py-1.5 text-center">
                  {(() => {
                    const eligible = canPerformERRegistry(s);
                    return (
                      <button
                        type="button"
                        onClick={() => toggleDutyPermission(s.id, 'RG')}
                        aria-pressed={eligible}
                        title={
                          eligible
                            ? 'มีสิทธิ์ ER Registry (RG) — คลิกเพื่อยกเลิก'
                            : 'ยังไม่มีสิทธิ์ ER Registry (RG) — คลิกเพื่อเปิดสิทธิ์'
                        }
                        className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[5px] border px-2 text-[11px] font-medium transition-colors ${
                          eligible
                            ? 'border-cyan-300 bg-cyan-50 text-cyan-800 hover:bg-cyan-100 dark:border-cyan-700/80 dark:bg-cyan-950/60 dark:text-cyan-200 dark:hover:bg-cyan-900/60'
                            : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {eligible ? (
                          <>
                            <Check className="h-3 w-3 text-cyan-700 dark:text-cyan-300" />
                            <span className="font-mono font-bold">RG</span>
                            <span>ทำได้</span>
                          </>
                        ) : (
                          <span>ไม่ได้กำหนด</span>
                        )}
                      </button>
                    );
                  })()}
                </td>
                <td className="px-2.5 py-1.5 text-center">
                  {(() => {
                    const eligible = canPerformEMS(s);
                    return (
                      <button
                        type="button"
                        onClick={() => toggleDutyPermission(s.id, 'EMS')}
                        aria-pressed={eligible}
                        title={
                          eligible
                            ? 'มีสิทธิ์ทีมออกเหตุ EMS — คลิกเพื่อยกเลิก'
                            : 'ยังไม่มีสิทธิ์ทีมออกเหตุ EMS — คลิกเพื่อเปิดสิทธิ์'
                        }
                        className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[5px] border px-2 text-[11px] font-medium transition-colors ${
                          eligible
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-700/80 dark:bg-emerald-950/60 dark:text-emerald-200 dark:hover:bg-emerald-900/60'
                            : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {eligible ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-700 dark:text-emerald-300" />
                            <span className="font-mono font-bold">EMS</span>
                            <span>ทำได้</span>
                          </>
                        ) : (
                          <span>ไม่ได้กำหนด</span>
                        )}
                      </button>
                    );
                  })()}
                </td>
                <td className="px-2.5 py-1.5 text-center">
                  {(() => {
                    const eligible = canPerform1669(s);
                    return (
                      <button
                        type="button"
                        onClick={() => toggleDutyPermission(s.id, '1669')}
                        aria-pressed={eligible}
                        title={
                          eligible
                            ? 'มีสิทธิ์ศูนย์รับแจ้งเหตุ 1669 — คลิกเพื่อยกเลิก'
                            : 'ยังไม่มีสิทธิ์ศูนย์รับแจ้งเหตุ 1669 — คลิกเพื่อเปิดสิทธิ์'
                        }
                        className={`inline-flex h-7 items-center gap-1 whitespace-nowrap rounded-[5px] border px-2 text-[11px] font-medium transition-colors ${
                          eligible
                            ? 'border-indigo-300 bg-indigo-50 text-indigo-800 hover:bg-indigo-100 dark:border-indigo-700/80 dark:bg-indigo-950/60 dark:text-indigo-200 dark:hover:bg-indigo-900/60'
                            : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
                        }`}
                      >
                        {eligible ? (
                          <>
                            <Check className="h-3 w-3 text-indigo-700 dark:text-indigo-300" />
                            <span className="font-mono font-bold">1669</span>
                            <span>ทำได้</span>
                          </>
                        ) : (
                          <span>ไม่ได้กำหนด</span>
                        )}
                      </button>
                    );
                  })()}
                </td>
                <td className="px-3 py-1.5 text-center">
                  <button
                    type="button"
                    onClick={() => removeStaffRow(s.id)}
                    title="ลบรายชื่อ"
                    className="inline-flex h-7 w-7 items-center justify-center rounded text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/50 dark:hover:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && (
              <tr>
                <td
                  colSpan={12}
                  className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400"
                >
                  ไม่พบรายชื่อบุคลากรที่ตรงกับเงื่อนไขการกรอง
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </ModalShell>
  );
};

/* =========================================================================
   2. SHIFT CRITERIA & WORKLOAD TARGETS MODAL (Manual p.80)
   ========================================================================= */
interface CriteriaModalProps {
  criteria: ShiftCriteria;
  staff: StaffMember[];
  daysInMonth: number;
  onSaveCriteria: (next: ShiftCriteria) => void;
  onClose: () => void;
}

export const CriteriaModal: React.FC<CriteriaModalProps> = ({
  criteria,
  staff,
  daysInMonth,
  onSaveCriteria,
  onClose,
}) => {
  const [draft, setDraft] = useState<ShiftCriteria>(() => JSON.parse(JSON.stringify(criteria)));

  const rns = useMemo(() => staff.filter((s) => s.active && s.profession === 'RN'), [staff]);

  const updateRNField = (
    shift: 'ด' | 'ช' | 'บ',
    field: 'total' | 'y0_1' | 'y1_3' | 'y3_5' | 'y5_10' | 'y10_plus',
    value: number
  ) => {
    const safeVal = Math.max(0, Math.min(40, value));
    setDraft((prev) => ({
      ...prev,
      rn: {
        ...prev.rn,
        [shift]: {
          ...prev.rn[shift],
          [field]: safeVal,
        },
      },
    }));
  };

  const updateOtherTask = (
    shift: 'ด' | 'ช' | 'บ',
    field: 'ems' | 'call1669' | 'service' | 'registry',
    value: number
  ) => {
    setDraft((prev) => ({
      ...prev,
      otherTasks: {
        ...prev.otherTasks,
        [shift]: {
          ...prev.otherTasks[shift],
          [field]: Math.max(0, Math.min(15, value)),
        },
      },
    }));
  };

  // Monthly load summary (exact formula from Manual p.80)
  const loadSummary = useMemo(() => {
    const shifts: Array<'ด' | 'ช' | 'บ'> = ['ด', 'ช', 'บ'];
    const totalPerDay = shifts.reduce((s, sh) => s + draft.rn[sh].total, 0);
    const req1Plus =
      shifts.reduce(
        (s, sh) =>
          s +
          draft.rn[sh].y1_3 +
          draft.rn[sh].y3_5 +
          draft.rn[sh].y5_10 +
          draft.rn[sh].y10_plus,
        0
      ) * daysInMonth;
    const req3Plus =
      shifts.reduce(
        (s, sh) => s + draft.rn[sh].y3_5 + draft.rn[sh].y5_10 + draft.rn[sh].y10_plus,
        0
      ) * daysInMonth;
    const req5Plus =
      shifts.reduce((s, sh) => s + draft.rn[sh].y5_10 + draft.rn[sh].y10_plus, 0) * daysInMonth;
    const req10Plus =
      shifts.reduce((s, sh) => s + draft.rn[sh].y10_plus, 0) * daysInMonth;

    const avail1Plus = rns.filter((r) => r.experienceYears >= 1).length;
    const avail3Plus = rns.filter((r) => r.experienceYears >= 3).length;
    const avail5Plus = rns.filter((r) => r.experienceYears >= 5).length;
    const avail10Plus = rns.filter((r) => r.experienceYears >= 10).length;

    const avgAll = rns.length > 0 ? Math.round((totalPerDay * daysInMonth) / rns.length) : 0;

    return {
      rows: [
        { label: 'อายุงาน ≥1 ปี', req: req1Plus, avail: avail1Plus },
        { label: 'อายุงาน ≥3 ปี', req: req3Plus, avail: avail3Plus },
        { label: 'อายุงาน ≥5 ปี', req: req5Plus, avail: avail5Plus },
        { label: 'อายุงาน ≥10 ปี', req: req10Plus, avail: avail10Plus },
      ],
      avgAll,
      totalRN: rns.length,
    };
  }, [draft, rns, daysInMonth]);

  const shiftBadgeColor = (sh: 'ด' | 'ช' | 'บ') =>
    sh === 'ด'
      ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/60 dark:text-blue-200'
      : sh === 'ช'
      ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200'
      : 'bg-orange-100 text-orange-800 dark:bg-orange-900/60 dark:text-orange-200';

  return (
    <ModalShell
      title="ตั้งค่าเกณฑ์จำนวนคน / อายุงานขั้นต่ำต่อเวร"
      subtitle="กำหนดอัตรากำลังเป้าหมาย ภารกิจสนับสนุนของ ER และข้อจำกัดความปลอดภัยก่อนสั่งจัดเวร"
      onClose={onClose}
    >
      <div className="space-y-6">
        {/* Section 1: RN per shift & tenure */}
        <div>
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
            พยาบาล ER: จำนวนคน / อายุงานขั้นต่ำต่อเวร
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-center text-xs">
              <thead>
                <tr className="text-slate-500 dark:text-slate-400">
                  <th className="pb-2 text-left font-medium">เวร</th>
                  <th className="pb-2 font-medium">รวม</th>
                  <th className="pb-2 font-medium">0–1 ปี</th>
                  <th className="pb-2 font-medium">1–3 ปี</th>
                  <th className="pb-2 font-medium">3–5 ปี</th>
                  <th className="pb-2 font-medium">5–10 ปี</th>
                  <th className="pb-2 font-medium">≥10 ปี</th>
                  <th className="pb-2 text-right font-medium">ผลรวมเกณฑ์</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(['ด', 'ช', 'บ'] as const).map((sh) => {
                  const row = draft.rn[sh];
                  const tierSum =
                    row.y0_1 + row.y1_3 + row.y3_5 + row.y5_10 + row.y10_plus;
                  const mismatch = tierSum !== row.total;
                  return (
                    <tr key={sh}>
                      <td className="py-2 text-left">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md font-semibold ${shiftBadgeColor(
                              sh
                            )}`}
                          >
                            {sh}
                          </span>
                          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                            {SHIFT_TIME_DEFINITIONS[sh].timeRange}
                          </span>
                        </div>
                      </td>
                      {(['total', 'y0_1', 'y1_3', 'y3_5', 'y5_10', 'y10_plus'] as const).map(
                        (field) => (
                          <td key={field} className="px-1 py-2">
                            <input
                              type="number"
                              min={0}
                              max={35}
                              value={row[field]}
                              onChange={(e) =>
                                updateRNField(sh, field, Number.parseInt(e.target.value, 10) || 0)
                              }
                              className={`h-8 w-14 rounded-md border px-2 text-center font-mono tabular-nums focus:border-teal-600 focus:outline-none ${
                                field === 'total'
                                  ? 'border-slate-300 bg-slate-50 font-semibold text-slate-900 dark:border-slate-600 dark:bg-slate-800 dark:text-white'
                                  : 'border-slate-200 bg-white text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
                              }`}
                            />
                          </td>
                        )
                      )}
                      <td className="py-2 text-right font-mono tabular-nums">
                        <span
                          className={
                            mismatch
                              ? 'font-medium text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {mismatch ? `⚠ ${tierSum}` : `✓ ${tierSum}`}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            หมายเหตุ: อายุงานมากแทนอายุงานน้อยได้ แต่แทนกลับไม่ได้
          </p>
        </div>

        {/* Monthly load forecast summary (Page 80) */}
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="mb-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
            ภาระที่ค่านี้สร้าง (ต่อเดือน · {daysInMonth} วัน)
          </div>
          <ul className="space-y-1.5 text-xs tabular-nums">
            {loadSummary.rows.map((r) => {
              const perPerson = r.avail > 0 ? Math.round(r.req / r.avail) : 0;
              const isHigh = perPerson > 26;
              return (
                <li
                  key={r.label}
                  className={
                    isHigh
                      ? 'font-medium text-amber-700 dark:text-amber-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }
                >
                  {isHigh ? '⚠ ' : '• '}
                  {r.label}: ต้องการ <span className="font-mono font-medium">{r.req}</span> เวร · มี{' '}
                  <span className="font-mono font-medium">{r.avail}</span> คน → ~
                  <span className="font-mono font-medium">{perPerson}</span> เวร/คน
                </li>
              );
            })}
          </ul>
          <p className="mt-2.5 border-t border-slate-200 pt-2 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
            เฉลี่ยทั้งหน่วย พยาบาล ER{' '}
            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              ~{loadSummary.avgAll} เวร/คน
            </span>{' '}
            ({loadSummary.totalRN} คน)
          </p>
        </div>

        {/* Section 2: Support teams & ER other duties */}
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
          <div>
            <h3 className="mb-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              อัตรากำลังสายสนับสนุน (ต่อเวร)
            </h3>
            <table className="w-full text-center text-xs">
              <thead>
                <tr className="text-slate-500 dark:text-slate-400">
                  <th className="pb-2 text-left font-medium">เวร</th>
                  <th className="pb-2 font-medium">Paramedic/AEMT</th>
                  <th className="pb-2 font-medium">ผู้ช่วยเหลือคนไข้</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(['ด', 'ช', 'บ'] as const).map((sh) => (
                  <tr key={sh}>
                    <td className="py-1.5 text-left">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded font-semibold ${shiftBadgeColor(
                          sh
                        )}`}
                      >
                        {sh}
                      </span>
                    </td>
                    <td className="py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={12}
                        value={draft.paramedicAemt[sh]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            paramedicAemt: {
                              ...p.paramedicAemt,
                              [sh]: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                            },
                          }))
                        }
                        className="h-8 w-16 rounded-md border border-slate-200 bg-white px-2 text-center font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    </td>
                    <td className="py-1.5">
                      <input
                        type="number"
                        min={0}
                        max={12}
                        value={draft.na[sh]}
                        onChange={(e) =>
                          setDraft((p) => ({
                            ...p,
                            na: {
                              ...p.na,
                              [sh]: Math.max(0, Number.parseInt(e.target.value, 10) || 0),
                            },
                          }))
                        }
                        className="h-8 w-16 rounded-md border border-slate-200 bg-white px-2 text-center font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div>
            <h3 className="mb-2.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
              งานอื่นของ ER (ต่อเวร)
            </h3>
            <table className="w-full text-center text-xs">
              <thead>
                <tr className="text-slate-500 dark:text-slate-400">
                  <th className="pb-2 text-left font-medium">เวร</th>
                  <th className="pb-2 font-medium">EMS</th>
                  <th className="pb-2 font-medium">1669</th>
                  <th className="pb-2 font-medium">Service</th>
                  <th className="pb-2 font-medium">Registry</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(['ด', 'ช', 'บ'] as const).map((sh) => (
                  <tr key={sh}>
                    <td className="py-1.5 text-left">
                      <span
                        className={`inline-flex h-6 w-6 items-center justify-center rounded font-semibold ${shiftBadgeColor(
                          sh
                        )}`}
                      >
                        {sh}
                      </span>
                    </td>
                    {(['ems', 'call1669', 'service', 'registry'] as const).map((field) => (
                      <td key={field} className="px-0.5 py-1.5">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          value={draft.otherTasks[sh][field]}
                          onChange={(e) =>
                            updateOtherTask(sh, field, Number.parseInt(e.target.value, 10) || 0)
                          }
                          className="h-8 w-12 rounded-md border border-slate-200 bg-white px-1 text-center font-mono tabular-nums dark:border-slate-700 dark:bg-slate-900"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 3: Personal Limits */}
        <div className="grid grid-cols-3 gap-4 border-t border-slate-200 pt-4 dark:border-slate-800">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              เวรสูงสุด/คน
            </label>
            <input
              type="number"
              min={1}
              max={40}
              placeholder="ไม่จำกัด"
              value={draft.maxShiftsPerPerson ?? ''}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  maxShiftsPerPerson: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                }))
              }
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-center font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              เวรต่ำสุด/คน
            </label>
            <input
              type="number"
              min={1}
              max={31}
              placeholder="ไม่จำกัด"
              value={draft.minShiftsPerPerson ?? ''}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  minShiftsPerPerson: e.target.value ? Number.parseInt(e.target.value, 10) : null,
                }))
              }
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-center font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-600 dark:text-slate-400">
              ติดกันสูงสุด (เวร)
            </label>
            <input
              type="number"
              min={3}
              max={12}
              value={draft.maxConsecutive}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  maxConsecutive: Math.max(3, Number.parseInt(e.target.value, 10) || 6),
                }))
              }
              className="h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-center font-mono text-sm font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-slate-200 px-4 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            ยกเลิก
          </button>
          <button
            type="button"
            onClick={() => {
              onSaveCriteria(draft);
              onClose();
            }}
            className="h-9 rounded-lg bg-teal-700 px-4 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            บันทึกเกณฑ์ภาระงาน
          </button>
        </div>
      </div>
    </ModalShell>
  );
};

/* =========================================================================
   3. OA OPTIMIZATION ANALYSIS MODAL (Manual p.81 + Gemini Explainable AI)
   ========================================================================= */
interface OAModalProps {
  oa: OAReport;
  monthLabel: string;
  unitName: string;
  criteria: ShiftCriteria;
  authToken?: string | null;
  canRunAutoFill?: boolean;
  onRunAutoFill: () => void;
  onClose: () => void;
}

export const OAResultsModal: React.FC<OAModalProps> = ({
  oa,
  monthLabel,
  unitName,
  criteria,
  authToken = null,
  canRunAutoFill = true,
  onRunAutoFill,
  onClose,
}) => {
  const [expandedId, setExpandedId] = useState<string | null>(oa.issues[0]?.id || null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState<AIOAAnalysis | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const handleAnalyzeWithAI = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const resp = await fetch('/api/ai/analyze-oa', {
        method: 'POST',
        headers: buildAuthHeaders(authToken),
        body: JSON.stringify({
          monthLabel,
          unitName,
          oaSummary: {
            hardRuleViolations: oa.hardRuleViolations,
            tenureShortfalls: oa.tenureShortfalls,
            nightSpread: oa.nightSpread,
            afternoonSpread: oa.afternoonSpread,
            totalShiftSpread: oa.totalShiftSpread,
            weekendSpread: oa.weekendSpread,
            doubleShiftDays: oa.doubleShiftDays,
            averageShifts: oa.averageShifts,
          },
          criteriaSummary: {
            maxConsecutive: criteria.maxConsecutive,
            rnTargets: criteria.rn,
          },
          topIssues: oa.issues.map((i) => ({
            severity: i.severity,
            title: i.title,
            detail: i.detail,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'ไม่สามารถวิเคราะห์ผล OA ได้');
      }
      setAiResult(data.analysis);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเชื่อมต่อ AI');
    } finally {
      setAiLoading(false);
    }
  };

  const metricRows = [
    { label: 'กฎบังคับ', val: `${oa.hardRuleViolations} จุด`, warn: oa.hardRuleViolations > 0 },
    {
      label: 'มอบหมาย RG ไม่มีสิทธิ์',
      val: `${oa.registryViolations} จุด`,
      warn: oa.registryViolations > 0,
    },
    {
      label: 'มอบหมาย EMS/1669 ไม่มีสิทธิ์',
      val: `${oa.ems1669Violations} จุด`,
      warn: oa.ems1669Violations > 0,
    },
    { label: 'อายุงานไม่ครบ', val: `${oa.tenureShortfalls} ช่อง`, warn: oa.tenureShortfalls > 0 },
    { label: 'ส่วนต่างเวรดึก', val: `${oa.nightSpread} เวร`, warn: oa.nightSpread >= 4 },
    { label: 'ส่วนต่างเวรบ่าย', val: `${oa.afternoonSpread} เวร`, warn: oa.afternoonSpread >= 5 },
    { label: 'ส่วนต่างจำนวนเวร', val: `${oa.totalShiftSpread} เวร`, warn: oa.totalShiftSpread >= 6 },
    { label: 'ส่วนต่างเวร ส–อา', val: `${oa.weekendSpread} เวร`, warn: oa.weekendSpread >= 4 },
    { label: 'วันควบ 2 เวร', val: `${oa.doubleShiftDays} วัน`, warn: oa.doubleShiftDays > 0 },
  ];

  return (
    <ModalShell
      title={`ผลการจัด (OA) · ${monthLabel}`}
      subtitle="ตัวชี้วัดความสอดคล้องของตารางเวรตามกฎบังคับและสมดุลภาระงาน (ยิ่งน้อยยิ่งดี)"
      onClose={onClose}
    >
      <div className="space-y-5">
        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {metricRows.map((m) => (
            <div key={m.label} className="flex items-center justify-between px-4 py-2.5 text-sm">
              <span className="text-slate-700 dark:text-slate-300">{m.label}</span>
              <span
                className={`font-mono font-semibold tabular-nums ${
                  m.warn
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {m.val}
              </span>
            </div>
          ))}
        </div>

        {/* Action buttons */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-slate-500 dark:text-slate-400">
            เรียงตามความสำคัญ: กฎบังคับ → อายุงาน → สมดุลเวร
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleAnalyzeWithAI}
              disabled={aiLoading}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-200 bg-teal-50 px-3.5 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-100 disabled:opacity-60 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/60"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {aiLoading ? 'กำลังวิเคราะห์ด้วย AI...' : 'สรุปแนวทางแก้ด้วย AI'}
            </button>
            {canRunAutoFill && (
              <button
                type="button"
                onClick={() => {
                  onRunAutoFill();
                  onClose();
                }}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-3.5 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                จัดที่เหลือและปรับสมดุล
              </button>
            )}
          </div>
        </div>

        {/* Gemini AI OA Briefing */}
        {aiError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
            {aiError}
          </div>
        )}

        {aiResult && (
          <div className="rounded-lg border border-teal-200 bg-teal-50/60 p-4 dark:border-teal-900/60 dark:bg-teal-950/30">
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-xs font-semibold text-teal-900 dark:text-teal-200">
                บทวิเคราะห์เชิงบริหารโดย NurseAI-ER
              </span>
              <span className="text-xs text-teal-700 dark:text-teal-300">
                {aiResult.overallStatus}
              </span>
            </div>
            <p className="mb-3 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              {aiResult.summary}
            </p>
            <div className="space-y-2">
              {aiResult.prioritizedActions?.map((act, i) => (
                <div
                  key={i}
                  className="rounded-md border border-teal-200/70 bg-white/80 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-900/80"
                >
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {i + 1}. {act.title}
                  </div>
                  <div className="mt-0.5 text-slate-600 dark:text-slate-400">
                    {act.recommendation}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Issues list (matching Page 81 yellow & red expandable boxes) */}
        {oa.issues.length === 0 ? (
          <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <CheckCircle2 className="h-5 w-5 shrink-0" />
            <span>ตารางเวรเดือนนี้ผ่านเกณฑ์ความสมดุลและกฎบังคับครบถ้วน ไม่มีข้อขัดแย้งสำคัญ</span>
          </div>
        ) : (
          <div className="space-y-2.5">
            {oa.issues.map((issue) => {
              const isOpen = expandedId === issue.id;
              const isCritical = issue.severity === 'critical';
              return (
                <div
                  key={issue.id}
                  className={`overflow-hidden rounded-lg border ${
                    isCritical
                      ? 'border-red-200 bg-red-50/70 dark:border-red-900/60 dark:bg-red-950/30'
                      : 'border-amber-200 bg-amber-50/70 dark:border-amber-900/60 dark:bg-amber-950/25'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : issue.id)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <AlertTriangle
                        className={`h-4 w-4 shrink-0 ${
                          isCritical
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-amber-600 dark:text-amber-400'
                        }`}
                      />
                      <span
                        className={`truncate font-semibold ${
                          isCritical
                            ? 'text-red-900 dark:text-red-200'
                            : 'text-amber-950 dark:text-amber-200'
                        }`}
                      >
                        {issue.title}
                      </span>
                    </div>
                    <span className="flex shrink-0 items-center gap-1 font-medium text-slate-600 dark:text-slate-300">
                      ดูเหตุผลและแนวทางแก้
                      {isOpen ? (
                        <ChevronDown className="h-3.5 w-3.5" />
                      ) : (
                        <ChevronRight className="h-3.5 w-3.5" />
                      )}
                    </span>
                  </button>
                  {isOpen && (
                    <div className="border-t border-black/5 bg-white/80 px-4 py-3 text-xs leading-relaxed dark:border-white/5 dark:bg-slate-900/70">
                      <p className="text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-slate-900 dark:text-slate-100">
                          สาเหตุ:{' '}
                        </span>
                        {issue.reason}
                      </p>
                      <p className="mt-1.5 text-slate-600 dark:text-slate-300">
                        <span className="font-semibold text-teal-800 dark:text-teal-300">
                          แนวทางแก้ไข:{' '}
                        </span>
                        {issue.remedy}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalShell>
  );
};

/* =========================================================================
   4. SHIFT COUNTS PER PERSON CHART MODAL (Manual p.82)
   ========================================================================= */
interface ShiftCountsModalProps {
  oa: OAReport;
  onClose: () => void;
}

export const ShiftCountsModal: React.FC<ShiftCountsModalProps> = ({ oa, onClose }) => {
  const [group, setGroup] = useState<'ALL' | 'RN' | 'SUPPORT'>('RN');

  const rows = useMemo(() => {
    return oa.staffStats.filter((s) => {
      if (group === 'RN') return s.profession === 'RN';
      if (group === 'SUPPORT') return s.profession !== 'RN';
      return true;
    });
  }, [oa.staffStats, group]);

  const maxShifts = Math.max(24, ...rows.map((r) => r.totalShifts), Math.ceil(oa.averageShifts + 4));
  const avgPct = Math.min(100, (oa.averageShifts / maxShifts) * 100);

  return (
    <ModalShell
      title="กราฟจำนวนเวรต่อคน"
      subtitle="เปรียบเทียบยอดรวม ส่วนต่างจากค่าเฉลี่ย สัดส่วนเวร ดึก–เช้า–บ่าย และจำนวนเวรวันเสาร์–อาทิตย์"
      onClose={onClose}
      wide
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
          {(
            [
              ['RN', 'พยาบาล ER'],
              ['SUPPORT', 'Paramedic / AEMT / NA'],
              ['ALL', 'ทั้งหมด'],
            ] as const
          ).map(([val, lbl]) => (
            <button
              key={val}
              type="button"
              onClick={() => setGroup(val)}
              className={`whitespace-nowrap rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                group === val
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        {/* Exact legend from Page 82 */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-blue-500" />
            <span>ดึก ({SHIFT_TIME_DEFINITIONS['ด'].timeRange})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-amber-400" />
            <span>เช้า ({SHIFT_TIME_DEFINITIONS['ช'].timeRange})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-xs bg-orange-500" />
            <span>บ่าย ({SHIFT_TIME_DEFINITIONS['บ'].timeRange})</span>
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
            <span className="h-3 border-l border-dashed border-slate-500 dark:border-slate-400" />
            เฉลี่ย {oa.averageShifts} เวร
          </span>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <div className="grid grid-cols-[200px_1fr_84px_52px] items-center gap-3 border-b border-slate-200 pb-2 text-xs font-medium text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <div>ชื่อ–นามสกุล</div>
            <div>สัดส่วนเวร (ดึก / เช้า / บ่าย)</div>
            <div className="text-right">รวม (ต่าง)</div>
            <div className="text-right">ส–อา</div>
          </div>

          <div className="relative divide-y divide-slate-100 dark:divide-slate-800/70">
            {rows.map((r) => {
              const wNight = (r.night / maxShifts) * 100;
              const wMorning = (r.morning / maxShifts) * 100;
              const wAfternoon = (r.afternoon / maxShifts) * 100;
              const diffText =
                r.diffFromAvg > 0 ? `+${r.diffFromAvg}` : r.diffFromAvg < 0 ? `${r.diffFromAvg}` : '0';

              return (
                <div
                  key={r.staffId}
                  className="grid grid-cols-[200px_1fr_84px_52px] items-center gap-3 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-1 truncate pr-2">
                    <span className="truncate font-medium text-slate-800 dark:text-slate-200">
                      {r.name}
                    </span>
                    {r.leaveCount > 0 && (
                      <span className="shrink-0 font-mono text-[11px] text-slate-400">
                        ลา {r.leaveCount}
                      </span>
                    )}
                  </div>

                  {/* Stacked Horizontal Bar with dashed average line */}
                  <div className="relative flex h-6 w-full items-center rounded bg-slate-100/80 dark:bg-slate-800/70">
                    <div
                      style={{ left: `${avgPct}%` }}
                      className="pointer-events-none absolute top-0 bottom-0 z-10 border-l border-dashed border-slate-500/80 dark:border-slate-300/70"
                    />
                    {r.night > 0 && (
                      <div
                        style={{ width: `${wNight}%` }}
                        title={`เวรดึก ${r.night} เวร`}
                        className="flex h-full items-center justify-center bg-blue-500/85 font-mono text-[11px] font-medium text-white first:rounded-l"
                      >
                        {r.night >= 2 ? r.night : ''}
                      </div>
                    )}
                    {r.morning > 0 && (
                      <div
                        style={{ width: `${wMorning}%` }}
                        title={`เวรเช้า ${r.morning} เวร`}
                        className="flex h-full items-center justify-center bg-amber-400 font-mono text-[11px] font-semibold text-amber-950"
                      >
                        {r.morning >= 2 ? r.morning : ''}
                      </div>
                    )}
                    {r.afternoon > 0 && (
                      <div
                        style={{ width: `${wAfternoon}%` }}
                        title={`เวรบ่าย ${r.afternoon} เวร`}
                        className="flex h-full items-center justify-center bg-orange-500/90 font-mono text-[11px] font-medium text-white last:rounded-r"
                      >
                        {r.afternoon >= 2 ? r.afternoon : ''}
                      </div>
                    )}
                  </div>

                  <div className="text-right font-mono tabular-nums">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      {r.totalShifts}
                    </span>{' '}
                    <span
                      className={`text-[11px] ${
                        Math.abs(r.diffFromAvg) >= 4
                          ? 'font-medium text-amber-600 dark:text-amber-400'
                          : 'text-slate-400'
                      }`}
                    >
                      {diffText}
                    </span>
                  </div>

                  <div className="text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                    {r.weekendShifts}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </ModalShell>
  );
};

/* =========================================================================
   5. PRE-PUBLISH CHECKLIST & EXPORT MODAL (Manual p.85)
   ========================================================================= */
interface ChecklistModalProps {
  checklistDone: Record<string, boolean>;
  onToggleItem: (id: string) => void;
  onExportCSV: () => void;
  onExportPDF?: () => void;
  onClose: () => void;
}

export const ChecklistModal: React.FC<ChecklistModalProps> = ({
  checklistDone,
  onToggleItem,
  onExportCSV,
  onExportPDF,
  onClose,
}) => {
  const completedCount = PRE_PUBLISH_CHECKLIST.filter((c) => checklistDone[c.id]).length;
  const pct = Math.round((completedCount / PRE_PUBLISH_CHECKLIST.length) * 100);

  return (
    <ModalShell
      title="รายการตรวจสอบก่อนเผยแพร่ตารางเวร"
      subtitle={`ดำเนินการแล้ว ${completedCount} จาก ${PRE_PUBLISH_CHECKLIST.length} รายการ (${pct}%)`}
      onClose={onClose}
    >
      <div className="space-y-4">
        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
          <div
            style={{ width: `${pct}%` }}
            className="h-full rounded-full bg-teal-600 transition-all duration-200"
          />
        </div>

        <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
          {PRE_PUBLISH_CHECKLIST.map((item) => {
            const checked = Boolean(checklistDone[item.id]);
            return (
              <label
                key={item.id}
                className="flex cursor-pointer items-start gap-3 px-4 py-3 text-sm transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50"
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={checked}
                  onClick={() => onToggleItem(item.id)}
                  className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                    checked
                      ? 'border-teal-600 bg-teal-600 text-white'
                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                  }`}
                >
                  {checked && <Check className="h-3.5 w-3.5" />}
                </button>
                <span
                  className={
                    checked
                      ? 'text-slate-400 line-through dark:text-slate-500'
                      : 'text-slate-800 dark:text-slate-200'
                  }
                >
                  {item.label}
                </span>
              </label>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ตรวจสอบสิทธิ์และปกปิดข้อมูลส่วนบุคคลก่อนส่งออกตามแนวทางโรงพยาบาล
          </p>
          <div className="flex items-center gap-2">
            {onExportPDF && (
              <button
                type="button"
                onClick={onExportPDF}
                className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-600 bg-teal-50 px-3.5 text-xs font-medium text-teal-800 hover:bg-teal-100 dark:border-teal-500 dark:bg-teal-950/60 dark:text-teal-200 dark:hover:bg-teal-900/60"
              >
                <FileText className="h-3.5 w-3.5" />
                ออกรายงานสรุป PDF
              </button>
            )}
            <button
              type="button"
              onClick={onExportCSV}
              className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg bg-teal-700 px-4 text-xs font-medium text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
            >
              <Download className="h-3.5 w-3.5" />
              ส่งออกตารางเวร (.csv)
            </button>
          </div>
        </div>
      </div>
    </ModalShell>
  );
};
