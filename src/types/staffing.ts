export type Profession = 'RN' | 'Paramedic' | 'AEMT' | 'NA';

export type BennerLevel =
  | 'Novice'
  | 'Advanced Beginner'
  | 'Competent'
  | 'Proficient'
  | 'Expert';

export type ShiftCode =
  | ''
  | 'OFF'
  | 'ด'
  | 'ช'
  | 'บ'
  | 'ชบ'
  | 'ดบ'
  | 'ดช'
  | 'ล'
  | 'ป'
  | 'ก'
  | 'ว'
  | 'ปฐม'
  | 'ปช'
  | 'อบรม';

export type SecondaryDuty = '' | 'EMS' | '1669' | 'SV' | 'RG';

export interface ShiftCell {
  code: ShiftCode;
  duty?: SecondaryDuty;
  note?: string;
}

export interface StaffMember {
  id: string;
  prefix: string;
  firstName: string;
  lastName: string;
  experienceYears: number;
  profession: Profession;
  bennerLevel?: BennerLevel;
  skills: string[];
  regCode?: string;
  canDoRegistry?: boolean;
  canDoEMS?: boolean;
  canDo1669?: boolean;
  active: boolean;
}

export interface TenureTierTargets {
  total: number;
  y0_1: number;
  y1_3: number;
  y3_5: number;
  y5_10: number;
  y10_plus: number;
}

export interface SecondaryTaskTargets {
  ems: number;
  call1669: number;
  service: number;
  registry: number;
}

export interface ShiftCriteria {
  rn: {
    ด: TenureTierTargets;
    ช: TenureTierTargets;
    บ: TenureTierTargets;
  };
  paramedicAemt: {
    ด: number;
    ช: number;
    บ: number;
  };
  na: {
    ด: number;
    ช: number;
    บ: number;
  };
  otherTasks: {
    ด: SecondaryTaskTargets;
    ช: SecondaryTaskTargets;
    บ: SecondaryTaskTargets;
  };
  maxShiftsPerPerson: number | null; // null = ไม่จำกัด
  minShiftsPerPerson: number | null; // null = ไม่จำกัด
  maxConsecutive: number;
}

// Schedule map: schedule[staffId][dayNumber (1..31)] = ShiftCell
export type MonthSchedule = Record<string, Record<number, ShiftCell>>;

export interface MonthApproval {
  status: 'draft' | 'approved';
  approvedBy?: string;
  approvedRole?: AuthRole;
  approvedAt?: string;
}

export interface MonthRecord {
  key: string; // e.g., "2569-12" (Buddhist year - 2-digit month)
  yearBE: number;
  monthIndex: number; // 0..11
  schedule: MonthSchedule;
  savedAt: string;
  checklistDone: Record<string, boolean>;
  approval?: MonthApproval;
}

export interface UnitWorkspace {
  id: string;
  name: string;
  staff: StaffMember[];
  criteria: ShiftCriteria;
  months: Record<string, MonthRecord>;
}

export interface OAIssue {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  category: 'hard_rule' | 'tenure' | 'balance' | 'double_shift' | 'registry' | 'ems_1669';
  title: string;
  detail: string;
  reason: string;
  remedy: string;
  staffId?: string;
  days?: number[];
  shift?: 'ด' | 'ช' | 'บ';
}

export interface OAReport {
  hardRuleViolations: number;
  registryViolations: number;
  ems1669Violations: number;
  tenureShortfalls: number;
  nightSpread: number;
  afternoonSpread: number;
  totalShiftSpread: number;
  weekendSpread: number;
  doubleShiftDays: number;
  cellViolations: Record<string, string[]>; // key `${staffId}-${day}`
  issues: OAIssue[];
  staffStats: StaffShiftSummary[];
  averageShifts: number;
}

export interface StaffShiftSummary {
  staffId: string;
  name: string;
  profession: Profession;
  experienceYears: number;
  night: number;
  morning: number;
  afternoon: number;
  doubleCount: number;
  leaveCount: number;
  weekendShifts: number;
  totalShifts: number;
  diffFromAvg: number;
  maxConsecutiveFound: number;
}

export type ERZoneId = 'critical' | 'semi_critical' | 'urgent' | 'non_urgent' | 'observation';

export interface PatientLoadState {
  critical: number;      // ESI 1 (แดง)
  semi_critical: number; // ESI 2 (ชมพู/ส้ม)
  urgent: number;        // ESI 3 (เหลือง)
  non_urgent: number;    // ESI 4-5 (เขียว)
  observation: number;   // สังเกตอาการ (ขาว)
}

export interface UnplannedEvent {
  id: string;
  dateKey: string; // YYYY-MM-DD or day in current month
  day: number;
  staffId: string;
  staffName: string;
  type: 'ลาป่วย' | 'ลากิจ' | 'วิทยากร' | 'ออกหน่วยปฐมพยาบาล';
  shiftAffected: 'ด' | 'ช' | 'บ';
  replacementStaffName?: string;
  status: 'รอดำเนินการ' | 'จัดเวรแทนแล้ว';
  note?: string;
}

export interface PSSUQSubmission {
  id: string;
  participantCode: string;
  role: string;
  submittedAt: string;
  scores: Record<number, number>; // item 1..15 -> 1..5
  comment: string;
}

export interface AIStaffingAdvice {
  riskLevel: 'NORMAL' | 'WARNING' | 'CRITICAL' | string;
  executiveSummary: string;
  zoneAdjustments: Array<{
    zone: string;
    action: string;
    reason: string;
  }>;
  recommendedCallIns: Array<{
    staffId: string;
    staffName: string;
    role: string;
    targetZone: string;
    rationale: string;
  }>;
  explainabilityNotes: string[];
}

export interface AIOAAnalysis {
  overallStatus: string;
  summary: string;
  prioritizedActions: Array<{
    title: string;
    impact: string;
    recommendation: string;
  }>;
}

export type AuthRole = 'user' | 'scheduler' | 'approver' | 'admin';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  email?: string;
  role: AuthRole;
  staffId?: string;
  photoURL?: string;
  active: boolean;
  createdAt: string;
  lastLoginAt?: string;
}

export interface RoleInvite {
  id: string;
  email: string;
  displayName: string;
  role: AuthRole;
  staffId?: string;
  createdByUid: string;
  createdAt: string;
}

export interface AuthAuditEntry {
  id: string;
  timestamp: string;
  actorUsername: string;
  actorName: string;
  actorRole: AuthRole;
  action: string;
  detail: string;
}

export type ActiveTab = 'roster' | 'portal' | 'realtime' | 'analytics' | 'pssuq' | 'admin';
export type ThemeMode = 'system' | 'light' | 'dark';

export type ShiftSwapStatus =
  | 'pending_peer'
  | 'accepted_by_scheduler'
  | 'approved'
  | 'rejected';

export interface ShiftSwapRequest {
  id: string;
  unitId: string;
  ownerUid?: string;
  monthKey: string;
  day: number;
  requesterStaffId: string;
  requesterName: string;
  requesterShift: ShiftCode;
  targetStaffId: string;
  targetName: string;
  targetShift: ShiftCode;
  reason: string;
  status: ShiftSwapStatus;
  createdAt: string;
  acceptedBy?: string;
  acceptedAt?: string;
  approvedBy?: string;
  approvedAt?: string;
  appliedToSchedule?: boolean;
  note?: string;
}

export type ShiftRequestType =
  | 'prefer_shift'
  | 'request_off'
  | 'request_vacation'
  | 'avoid_shift'
  | 'request_leave'
  | 'prefer_duty';

export type ShiftRequestPriority = 'hard' | 'soft';
export type ShiftRequestStatus = 'pending' | 'approved' | 'rejected';

export interface ShiftRequest {
  id: string;
  unitId: string;
  ownerUid?: string;
  staffId: string;
  staffName: string;
  profession: Profession;
  monthKey: string; // start month e.g., "2569-12" or "2570-01"
  endMonthKey?: string; // end month for cross-month requests; defaults to monthKey
  startDay: number;
  endDay: number;
  requestType: ShiftRequestType;
  desiredShift?: ShiftCode;
  avoidedShift?: 'ด' | 'ช' | 'บ';
  desiredDuty?: SecondaryDuty;
  priority: ShiftRequestPriority;
  reason: string;
  status: ShiftRequestStatus;
  createdAt: string;
  reviewedAt?: string;
  reviewedByUid?: string;
  reviewerNote?: string;
  appliedToSchedule?: boolean;
}

export type LineNotifyEventType =
  | 'call_in'
  | 'sudden_leave'
  | 'red_alert'
  | 'shift_change'
  | 'custom';

export interface LineNotifySettings {
  enabled: boolean;
  groupName: string;
  includeShiftSummary: boolean;
}

export interface LineNotifyDraft {
  id: string;
  createdAt: string;
  eventType: LineNotifyEventType;
  title: string;
  message: string;
  aiEnhanced?: boolean;
  contextMetadata?: {
    dateLabel?: string;
    shiftLabel?: string;
    staffName?: string;
    deficitSummary?: string;
  };
}

export interface LineChatMessage {
  id: string;
  sentAt: string;
  senderLabel: string;
  eventType: LineNotifyEventType;
  title: string;
  message: string;
  readByCount: number;
  aiEnhanced?: boolean;
}

export interface LineNotifyState {
  settings: LineNotifySettings;
  drafts: LineNotifyDraft[];
  messages: LineChatMessage[];
}

