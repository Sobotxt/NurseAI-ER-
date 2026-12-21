import type { ActiveTab, AuthRole } from '../types/staffing';

export interface RoleMeta {
  role: AuthRole;
  level: 1 | 2 | 3 | 4;
  title: string;
  shortLabel: string;
  description: string;
  capabilities: string[];
  badgeClass: string;
}

export const ROLE_META: Record<AuthRole, RoleMeta> = {
  user: {
    role: 'user',
    level: 1,
    title: 'ผู้ใช้งานทั่วไป',
    shortLabel: 'ระดับ 1 · ผู้ใช้งานทั่วไป',
    description: 'เข้าใช้งานดูตารางเวรของตนเองและทีม ส่งคำขอเวรล่วงหน้า และยื่นคำขอแลกเวร',
    capabilities: [
      'ดูตารางเวรของตนเองและรายชื่อเพื่อนร่วมเวร',
      'ส่งคำขอเวรล่วงหน้า / ขอหยุด (OFF) / ขอพักผ่อน / ขอลา',
      'ยื่นคำขอแลกเวร และตอบรับคำขอแลกเวรที่ระบุชื่อตน',
      'ทำแบบประเมินความพึงพอใจ (PSSUQ)',
    ],
    badgeClass:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700',
  },
  scheduler: {
    role: 'scheduler',
    level: 2,
    title: 'ผู้จัดเวร / ปรับเปลี่ยนเวร / รับแลกเวร',
    shortLabel: 'ระดับ 2 · ผู้จัดเวร',
    description: 'จัดตารางเวร ปรับเปลี่ยนเวร รับแลกเวร สั่ง AI จัดเวร และบริหารอัตรากำลังเรียลไทม์',
    capabilities: [
      'สิทธิ์ทั้งหมดของระดับ 1 (ดูเวร / ขอเวร / แลกเวร)',
      'จัดตารางเวร แก้ไขช่องเวร และกำหนดวันหยุด (OFF)',
      'รับแลกเวรและปรับเปลี่ยนเวรบนตารางเวรจริง',
      'ใช้ระบบ AI จัดเวร แดชบอร์ดเรียลไทม์ และวิเคราะห์ภาระงาน',
    ],
    badgeClass:
      'bg-sky-50 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-200 dark:border-sky-800',
  },
  approver: {
    role: 'approver',
    level: 3,
    title: 'ผู้อนุมัติเวร',
    shortLabel: 'ระดับ 3 · ผู้อนุมัติเวร',
    description: 'พิจารณาอนุมัติคำขอเวรล่วงหน้า อนุมัติการแลกเวรขั้นสุดท้าย และอนุมัติรับรองตารางเวรประจำเดือน',
    capabilities: [
      'ตรวจสอบตารางเวร ผล OA และออกรายงานสรุปภาระงาน PDF',
      'อนุมัติ / ไม่อนุมัติคำขอเวรล่วงหน้าและคำขอลาของบุคลากร',
      'อนุมัติรายการรับแลกเวรขั้นสุดท้าย',
      'อนุมัติรับรองตารางเวรประจำเดือนก่อนเผยแพร่',
    ],
    badgeClass:
      'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-200 dark:border-amber-800',
  },
  admin: {
    role: 'admin',
    level: 4,
    title: 'ผู้ดูแลระบบ',
    shortLabel: 'ระดับ 4 · ผู้ดูแลระบบ',
    description: 'สิทธิ์สูงสุดในการบริหารระบบ จัดการบัญชีผู้ใช้งาน กำหนดสิทธิ์ทั้ง 4 ระดับ และตรวจสอบ Audit Log',
    capabilities: [
      'เข้าถึงได้ครบทุกความสามารถในระดับ 1, 2 และ 3',
      'สร้าง แก้ไข ปิดใช้งาน และรีเซ็ตรหัสผ่านบัญชีผู้ใช้งาน',
      'กำหนดและปรับเปลี่ยนระดับสิทธิ์ Authentication (ระดับ 1–4)',
      'ตรวจสอบบันทึกความปลอดภัยและประวัติการใช้งานระบบ (Audit Log)',
    ],
    badgeClass:
      'bg-teal-50 text-teal-800 border-teal-200 dark:bg-teal-950/60 dark:text-teal-200 dark:border-teal-800',
  },
};

export const ROLE_LIST: RoleMeta[] = [
  ROLE_META.user,
  ROLE_META.scheduler,
  ROLE_META.approver,
  ROLE_META.admin,
];

export function canAccessTab(role: AuthRole, tab: ActiveTab): boolean {
  switch (tab) {
    case 'portal':
    case 'pssuq':
      return true;
    case 'roster':
    case 'realtime':
    case 'analytics':
      return role === 'scheduler' || role === 'approver' || role === 'admin';
    case 'admin':
      return role === 'admin';
  }
}

export function getDefaultTabForRole(role: AuthRole): ActiveTab {
  if (role === 'user') return 'portal';
  if (role === 'approver') return 'portal';
  return 'roster';
}

export function canEditRosterSchedule(role: AuthRole): boolean {
  return role === 'scheduler' || role === 'admin';
}

export function canManageStaffAndCriteria(role: AuthRole): boolean {
  return role === 'scheduler' || role === 'admin';
}

export function canAcceptShiftSwap(role: AuthRole): boolean {
  return role === 'scheduler' || role === 'admin';
}

export function canApproveShiftRequests(role: AuthRole): boolean {
  return role === 'approver' || role === 'admin';
}

export function canApproveMonthlyRoster(role: AuthRole): boolean {
  return role === 'approver' || role === 'admin';
}

export function canManageAuthAdmin(role: AuthRole): boolean {
  return role === 'admin';
}

export function canAdjustRealtimeOperations(role: AuthRole): boolean {
  return role === 'scheduler' || role === 'admin';
}

export function buildAuthHeaders(token: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}
