/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged, signOut, type User } from 'firebase/auth';
import { collection, doc, limit, onSnapshot, query, where } from 'firebase/firestore';
import { LogOut, MessageSquare, ShieldCheck, UserCheck } from 'lucide-react';
import type {
  ActiveTab,
  AuthUser,
  LineNotifyDraft,
  LineNotifyEventType,
  LineNotifySettings,
  LineNotifyState,
  MonthRecord,
  MonthSchedule,
  PatientLoadState,
  PSSUQSubmission,
  SecondaryDuty,
  ShiftCell,
  ShiftCriteria,
  ShiftRequest,
  ShiftSwapRequest,
  StaffMember,
  ThemeMode,
  UnitWorkspace,
  UnplannedEvent,
} from './types/staffing';
import {
  createInitialWorkspaces,
  DEFAULT_CRITERIA,
  EXTRA_NOVICE_RNS,
  INITIAL_LINE_NOTIFY_STATE,
  INITIAL_PATIENT_LOAD,
  INITIAL_PSSUQ_SUBMISSIONS,
  INITIAL_SHIFT_REQUESTS,
  INITIAL_UNPLANNED_EVENTS,
} from './data/buriramData';
import {
  analyzeRosterOA,
  autoFillRemainingShifts,
  canPerform1669,
  canPerformEMS,
  canPerformERRegistry,
  doesRequestCoverMonth,
  formatRequestDateRange,
  formatStaffShortName,
  getDaysInMonth,
  getRequestMonthSegments,
  getShiftsInCode,
  isLeaveCode,
  parseMonthKey,
  THAI_MONTHS,
  THAI_MONTHS_SHORT,
} from './utils/optimizer';
import {
  canAccessTab,
  canAdjustRealtimeOperations,
  canApproveMonthlyRoster,
  canEditRosterSchedule,
  canManageAuthAdmin,
  getDefaultTabForRole,
  ROLE_META,
} from './utils/rbac';
import {
  auth,
  createShiftRequestInFirestore,
  createShiftSwapInFirestore,
  db,
  deleteShiftRequestInFirestore,
  handleFirestoreError,
  loadWorkspacesFromFirestore,
  mapDocToAuthUser,
  OperationType,
  resolveOrCreateUserProfile,
  syncWorkspaceMonthToFirestore,
  syncWorkspaceUnitToFirestore,
  updateOwnUserProfile,
  updateShiftRequestInFirestore,
  updateShiftSwapInFirestore,
  writeAuditLog,
} from './firebase';
import { RosterView } from './components/RosterView';
import { UserPortalView } from './components/UserPortalView';
import { RealTimeDashboardView } from './components/RealTimeDashboardView';
import { AnalyticsView } from './components/AnalyticsView';
import { PSSUQView } from './components/PSSUQView';
import { LineNotifyDrawer } from './components/LineNotifyDrawer';
import { AuthGate } from './components/AuthGate';
import { AdminView } from './components/AdminView';

const STORAGE_KEY = 'nurseai_er_buriram_platform_v1';

interface PersistedPayload {
  units: UnitWorkspace[];
  activeUnitId: string;
  activeMonthKey: string;
  unplannedEvents: UnplannedEvent[];
  pssuqSubmissions: PSSUQSubmission[];
  themeMode: ThemeMode;
  lineNotifyState?: LineNotifyState;
  shiftRequests?: ShiftRequest[];
  shiftSwaps?: ShiftSwapRequest[];
}

function formatThaiTimeNow(): string {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  return `${hh}:${mm} น.`;
}

function loadInitialState(): PersistedPayload {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as PersistedPayload;
      if (Array.isArray(parsed.units) && parsed.units.length > 0) {
        let didMigrate = false;
        const migratedUnits = parsed.units.map((unit) => {
          let nextStaff = [...unit.staff];
          let unitChanged = false;

          if (unit.id === 'buriram-er') {
            const existingIds = new Set(nextStaff.map((s) => s.id));
            const missingNovices = EXTRA_NOVICE_RNS.filter((n) => !existingIds.has(n.id));
            if (missingNovices.length > 0) {
              unitChanged = true;
              let lastRnIndex = -1;
              nextStaff.forEach((s, idx) => {
                if (s.profession === 'RN') lastRnIndex = idx;
              });
              if (lastRnIndex >= 0) {
                nextStaff.splice(lastRnIndex + 1, 0, ...missingNovices);
              } else {
                nextStaff.push(...missingNovices);
              }
            }
          }

          nextStaff = nextStaff.map((s) => {
            const hasReg = typeof s.canDoRegistry === 'boolean';
            const hasEms = typeof s.canDoEMS === 'boolean';
            const has1669 = typeof s.canDo1669 === 'boolean';
            if (hasReg && hasEms && has1669) return s;

            unitChanged = true;
            const inferredReg = hasReg
              ? s.canDoRegistry
              : s.profession === 'NA' ||
                (s.skills?.some((sk) => /registry|\brg\b/i.test(sk)) ?? false);
            const inferredEms = hasEms
              ? s.canDoEMS
              : s.profession === 'Paramedic' ||
                s.profession === 'AEMT' ||
                (s.skills?.some((sk) => /\bems\b/i.test(sk)) ?? false);
            const inferred1669 = has1669
              ? s.canDo1669
              : s.profession === 'Paramedic' ||
                s.profession === 'AEMT' ||
                (s.skills?.some((sk) => /1669/.test(sk)) ?? false);

            return {
              ...s,
              canDoRegistry: inferredReg,
              canDoEMS: inferredEms,
              canDo1669: inferred1669,
            };
          });

          if (!unitChanged) return unit;
          didMigrate = true;
          return {
            ...unit,
            staff: nextStaff,
          };
        });

        const ensuredLineState = parsed.lineNotifyState || INITIAL_LINE_NOTIFY_STATE;
        const ensuredShiftRequests = Array.isArray(parsed.shiftRequests)
          ? parsed.shiftRequests
          : INITIAL_SHIFT_REQUESTS;
        const nextPayload = didMigrate
          ? {
              ...parsed,
              units: migratedUnits,
              lineNotifyState: ensuredLineState,
              shiftRequests: ensuredShiftRequests,
            }
          : {
              ...parsed,
              lineNotifyState: ensuredLineState,
              shiftRequests: ensuredShiftRequests,
            };
        if (didMigrate) {
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(nextPayload));
          } catch {
            // Ignore quota errors
          }
        }
        return nextPayload;
      }
    }
  } catch {
    // Fallback to fresh Buriram ER workspace
  }
  const units = createInitialWorkspaces();
  return {
    units,
    activeUnitId: units[0].id,
    activeMonthKey: '2569-12',
    unplannedEvents: INITIAL_UNPLANNED_EVENTS,
    pssuqSubmissions: INITIAL_PSSUQ_SUBMISSIONS,
    themeMode: 'light',
    lineNotifyState: INITIAL_LINE_NOTIFY_STATE,
    shiftRequests: INITIAL_SHIFT_REQUESTS,
  };
}

export default function App() {
  const initial = useMemo(() => loadInitialState(), []);

  const [activeTab, setActiveTab] = useState<ActiveTab>('roster');
  const [units, setUnits] = useState<UnitWorkspace[]>(initial.units);
  const [activeUnitId, setActiveUnitId] = useState<string>(initial.activeUnitId);
  const [activeMonthKey, setActiveMonthKey] = useState<string>(initial.activeMonthKey);
  const [patients, setPatients] = useState<PatientLoadState>(INITIAL_PATIENT_LOAD);
  const [unplannedEvents, setUnplannedEvents] = useState<UnplannedEvent[]>(
    initial.unplannedEvents
  );
  const [pssuqSubmissions, setPssuqSubmissions] = useState<PSSUQSubmission[]>(
    initial.pssuqSubmissions
  );
  const [themeMode, setThemeMode] = useState<ThemeMode>(initial.themeMode);
  const [lineNotifyState, setLineNotifyState] = useState<LineNotifyState>(
    initial.lineNotifyState || INITIAL_LINE_NOTIFY_STATE
  );
  const [shiftRequests, setShiftRequests] = useState<ShiftRequest[]>(
    initial.shiftRequests || INITIAL_SHIFT_REQUESTS
  );
  const [shiftSwaps, setShiftSwaps] = useState<ShiftSwapRequest[]>(
    Array.isArray(initial.shiftSwaps) ? initial.shiftSwaps : []
  );
  const [isLineDrawerOpen, setIsLineDrawerOpen] = useState(false);
  const [lineDrawerTab, setLineDrawerTab] = useState<'drafts' | 'chat' | 'settings'>('drafts');

  // Firebase Authentication & 4-Level RBAC State
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [authInitError, setAuthInitError] = useState<string | null>(null);
  const seededWorkspacesRef = useRef(false);

  // Profile / Staff Linkage Modal State
  const [showProfileModal, setShowProfileModal] = useState(false);
  const [profileDisplayName, setProfileDisplayName] = useState('');
  const [profileStaffId, setProfileStaffId] = useState('');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  // Undo / Redo stack for active schedule edits
  const [undoStack, setUndoStack] = useState<MonthSchedule[]>([]);
  const [redoStack, setRedoStack] = useState<MonthSchedule[]>([]);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setFirebaseUser(null);
        setAuthUser(null);
        setAuthToken(null);
        seededWorkspacesRef.current = false;
        setAuthReady(true);
        return;
      }

      if (!fbUser.emailVerified) {
        await signOut(auth).catch(() => {});
        setFirebaseUser(null);
        setAuthUser(null);
        setAuthToken(null);
        setAuthInitError('บัญชี Google นี้ยังไม่ได้ยืนยันอีเมล ไม่สามารถเข้าใช้งานได้');
        setAuthReady(true);
        return;
      }

      try {
        const [profile, token] = await Promise.all([
          resolveOrCreateUserProfile(fbUser),
          fbUser.getIdToken(),
        ]);
        setFirebaseUser(fbUser);
        setAuthUser(profile);
        setAuthToken(token);
        setAuthInitError(null);
        setActiveTab((prev) =>
          canAccessTab(profile.role, prev) ? prev : getDefaultTabForRole(profile.role)
        );
      } catch (err) {
        await signOut(auth).catch(() => {});
        setFirebaseUser(null);
        setAuthUser(null);
        setAuthToken(null);
        setAuthInitError(
          err instanceof Error ? err.message : 'ไม่สามารถตรวจสอบสิทธิ์ผู้ใช้งานจาก Firebase ได้'
        );
      } finally {
        setAuthReady(true);
      }
    });

    const unsubToken = onIdTokenChanged(auth, async (fbUser) => {
      if (!fbUser) {
        setAuthToken(null);
        return;
      }
      try {
        const nextToken = await fbUser.getIdToken();
        setAuthToken(nextToken);
      } catch {
        // Ignore transient token refresh error
      }
    });

    return () => {
      unsubAuth();
      unsubToken();
    };
  }, []);

  // Live Firestore subscriptions gated on Firebase Auth readiness
  const authUid = firebaseUser?.uid || null;
  const authRole = authUser?.role || null;
  const authActive = authUser?.active ?? false;

  useEffect(() => {
    if (!authReady || !authUid) return;
    const profileRef = doc(db, 'user_profiles', authUid);
    const unsub = onSnapshot(
      profileRef,
      (snap) => {
        if (!snap.exists()) return;
        const nextProfile = mapDocToAuthUser(snap.id, snap.data());
        if (!nextProfile.active) {
          void signOut(auth);
          setAuthInitError('บัญชีผู้ใช้งานนี้ถูกระงับการใช้งานชั่วคราว');
          return;
        }
        setAuthUser(nextProfile);
      },
      (err) => {
        handleFirestoreError(err, OperationType.GET, `user_profiles/${authUid}`);
      }
    );
    return unsub;
  }, [authReady, authUid]);

  useEffect(() => {
    if (!authReady || !authUid || !authRole || !authActive) return;
    const isOperator = authRole === 'scheduler' || authRole === 'approver' || authRole === 'admin';

    const reqQuery = isOperator
      ? query(collection(db, 'shift_requests'), limit(150))
      : query(collection(db, 'shift_requests'), where('ownerUid', '==', authUid), limit(100));

    const unsubReqs = onSnapshot(
      reqQuery,
      (snap) => {
        const loaded: ShiftRequest[] = snap.docs.map((d) => {
          const data = d.data() as ShiftRequest;
          return { ...data, id: data.id || d.id };
        });
        loaded.sort((a, b) => (a.id < b.id ? 1 : -1));
        setShiftRequests(loaded);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'shift_requests');
      }
    );

    const swapQuery = isOperator
      ? query(collection(db, 'shift_swaps'), limit(150))
      : query(collection(db, 'shift_swaps'), where('ownerUid', '==', authUid), limit(100));

    const unsubSwaps = onSnapshot(
      swapQuery,
      (snap) => {
        const loaded: ShiftSwapRequest[] = snap.docs.map((d) => {
          const data = d.data() as ShiftSwapRequest;
          return { ...data, id: data.id || d.id };
        });
        loaded.sort((a, b) => (a.id < b.id ? 1 : -1));
        setShiftSwaps(loaded);
      },
      (err) => {
        handleFirestoreError(err, OperationType.LIST, 'shift_swaps');
      }
    );

    return () => {
      unsubReqs();
      unsubSwaps();
    };
  }, [authReady, authUid, authRole, authActive]);

  useEffect(() => {
    if (!authReady || !authUid || !authRole || !authActive) return;
    let cancelled = false;

    (async () => {
      try {
        const remoteUnits = await loadWorkspacesFromFirestore();
        if (cancelled) return;
        if (remoteUnits.length > 0) {
          setUnits(remoteUnits);
          setActiveUnitId((cur) =>
            remoteUnits.some((u) => u.id === cur) ? cur : remoteUnits[0].id
          );
        } else if (
          (authRole === 'scheduler' || authRole === 'admin') &&
          !seededWorkspacesRef.current
        ) {
          seededWorkspacesRef.current = true;
          const seedUnits = createInitialWorkspaces();
          const primary = seedUnits[0];
          await syncWorkspaceUnitToFirestore(primary);
          const firstMonthKey = Object.keys(primary.months)[0];
          if (firstMonthKey && primary.months[firstMonthKey]) {
            await syncWorkspaceMonthToFirestore(primary.id, primary.months[firstMonthKey], 'full');
          }
        }
      } catch (err) {
        console.error('[Workspace Firestore Load Error]', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, authUid, authRole, authActive]);

  // Sync theme mode with <html class="dark">
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: dark)');

    const applyTheme = () => {
      const useDark =
        themeMode === 'dark' || (themeMode === 'system' && media.matches);
      root.classList.toggle('dark', useDark);
    };

    applyTheme();
    media.addEventListener('change', applyTheme);
    return () => media.removeEventListener('change', applyTheme);
  }, [themeMode]);

  const activeUnit = useMemo(
    () => units.find((u) => u.id === activeUnitId) || units[0],
    [units, activeUnitId]
  );

  const activeMonth: MonthRecord = useMemo(() => {
    if (activeUnit.months[activeMonthKey]) {
      return activeUnit.months[activeMonthKey];
    }
    const [yStr, mStr] = activeMonthKey.split('-');
    const yearBE = Number.parseInt(yStr, 10) || 2569;
    const monthIndex = Math.max(0, Math.min(11, (Number.parseInt(mStr, 10) || 12) - 1));
    return {
      key: activeMonthKey,
      yearBE,
      monthIndex,
      schedule: {},
      savedAt: 'ยังไม่บันทึก',
      checklistDone: {},
    };
  }, [activeUnit, activeMonthKey]);

  const daysInMonth = getDaysInMonth(activeMonth.yearBE, activeMonth.monthIndex);

  const oa = useMemo(
    () =>
      analyzeRosterOA(
        activeUnit.staff,
        activeMonth.schedule,
        daysInMonth,
        activeMonth.yearBE,
        activeMonth.monthIndex,
        activeUnit.criteria
      ),
    [activeUnit.staff, activeMonth.schedule, daysInMonth, activeMonth.yearBE, activeMonth.monthIndex, activeUnit.criteria]
  );

  const showToast = (msg: string) => {
    setStatusBanner(msg);
  };

  useEffect(() => {
    if (!statusBanner) return;
    const timer = window.setTimeout(() => setStatusBanner(null), 5000);
    return () => window.clearTimeout(timer);
  }, [statusBanner]);

  const persistAll = (
    nextUnits: UnitWorkspace[],
    nextUnitId = activeUnitId,
    nextMonthKey = activeMonthKey,
    nextEvents = unplannedEvents,
    nextPssuq = pssuqSubmissions,
    nextTheme = themeMode,
    nextLineState = lineNotifyState,
    nextShiftRequests = shiftRequests,
    nextShiftSwaps = shiftSwaps
  ) => {
    try {
      const payload: PersistedPayload = {
        units: nextUnits,
        activeUnitId: nextUnitId,
        activeMonthKey: nextMonthKey,
        unplannedEvents: nextEvents,
        pssuqSubmissions: nextPssuq,
        themeMode: nextTheme,
        lineNotifyState: nextLineState,
        shiftRequests: nextShiftRequests,
        shiftSwaps: nextShiftSwaps,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // Ignore storage quota issues gracefully
    }
  };

  const logServerAudit = (action: string, detail: string) => {
    if (!authUser) return;
    void writeAuditLog(authUser, action, detail).catch(() => {});
  };

  const buildDayShiftSummaryLine = (schedule: MonthSchedule, day: number) => {
    const active = activeUnit.staff.filter((s) => s.active);
    const countShiftRN = (sh: 'ด' | 'ช' | 'บ') =>
      active.filter(
        (s) =>
          s.profession === 'RN' &&
          getShiftsInCode(schedule[s.id]?.[day]?.code).includes(sh)
      ).length;
    return `ยอด RN วันที่ ${day}: เช้า ${countShiftRN('ช')}/${activeUnit.criteria.rn['ช'].total} · บ่าย ${countShiftRN('บ')}/${activeUnit.criteria.rn['บ'].total} · ดึก ${countShiftRN('ด')}/${activeUnit.criteria.rn['ด'].total} คน`;
  };

  const createLineDraftInternal = (
    eventType: LineNotifyEventType,
    title: string,
    message: string,
    contextMetadata?: LineNotifyDraft['contextMetadata'],
    forceCreate = false,
    scheduleForSummary?: MonthSchedule,
    dayForSummary?: number
  ) => {
    if (!forceCreate && !lineNotifyState.settings.enabled) return;
    const now = new Date();
    const createdAt = `${now.getDate()} ${THAI_MONTHS_SHORT[now.getMonth()]} ${now.getFullYear() + 543} · ${formatThaiTimeNow()}`;
    let finalMsg = message;
    if (
      lineNotifyState.settings.includeShiftSummary &&
      scheduleForSummary &&
      typeof dayForSummary === 'number'
    ) {
      finalMsg = `${message}\n(${buildDayShiftSummaryLine(scheduleForSummary, dayForSummary)})`;
    }
    const draft: LineNotifyDraft = {
      id: `ln-draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      createdAt,
      eventType,
      title,
      message: finalMsg,
      contextMetadata,
    };
    setLineNotifyState((prev) => {
      const next: LineNotifyState = {
        ...prev,
        drafts: [draft, ...prev.drafts],
      };
      persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, pssuqSubmissions, themeMode, next);
      return next;
    });
  };

  const openLineDrawer = (tab?: 'drafts' | 'chat' | 'settings') => {
    if (tab) setLineDrawerTab(tab);
    setIsLineDrawerOpen(true);
  };

  const handleUpdateLineDraft = (draftId: string, patch: Partial<LineNotifyDraft>) => {
    setLineNotifyState((prev) => {
      const next: LineNotifyState = {
        ...prev,
        drafts: prev.drafts.map((d) => (d.id === draftId ? { ...d, ...patch } : d)),
      };
      persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, pssuqSubmissions, themeMode, next);
      return next;
    });
  };

  const handleDiscardLineDraft = (draftId: string) => {
    setLineNotifyState((prev) => {
      const next: LineNotifyState = {
        ...prev,
        drafts: prev.drafts.filter((d) => d.id !== draftId),
      };
      persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, pssuqSubmissions, themeMode, next);
      return next;
    });
  };

  const handleConfirmSendLineDraft = (draftId: string) => {
    const target = lineNotifyState.drafts.find((d) => d.id === draftId);
    if (!target) return;
    const now = new Date();
    const sentAt = `${now.getDate()} ${THAI_MONTHS_SHORT[now.getMonth()]} ${now.getFullYear() + 543} · ${formatThaiTimeNow()}`;
    const totalMembers = Math.max(12, activeUnit.staff.filter((s) => s.active).length);
    const readByCount = Math.max(8, Math.round(totalMembers * 0.72));
    const nextMsg = {
      id: `ln-msg-${Date.now()}`,
      sentAt,
      senderLabel: 'NurseAI-ER Notify',
      eventType: target.eventType,
      title: target.title,
      message: target.message,
      readByCount,
      aiEnhanced: target.aiEnhanced,
    };
    setLineNotifyState((prev) => {
      const next: LineNotifyState = {
        ...prev,
        drafts: prev.drafts.filter((d) => d.id !== draftId),
        messages: [nextMsg, ...prev.messages],
      };
      persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, pssuqSubmissions, themeMode, next);
      return next;
    });
    showToast(`ส่งข้อความแจ้งเตือน "${target.title}" เข้ากลุ่ม LINE ${lineNotifyState.settings.groupName} แล้ว`);
  };

  const handleUpdateLineSettings = (nextSettings: LineNotifySettings) => {
    setLineNotifyState((prev) => {
      const next: LineNotifyState = { ...prev, settings: nextSettings };
      persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, pssuqSubmissions, themeMode, next);
      return next;
    });
  };

  const handleClearLineMessages = () => {
    setLineNotifyState((prev) => {
      const next: LineNotifyState = { ...prev, messages: [] };
      persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, pssuqSubmissions, themeMode, next);
      return next;
    });
  };

  const commitScheduleUpdate = (
    nextSchedule: MonthSchedule,
    recordHistory = true,
    autoPersist = false
  ) => {
    if (recordHistory) {
      setUndoStack((prev) => [...prev.slice(-24), activeMonth.schedule]);
      setRedoStack([]);
    }

    const updatedUnits = units.map((u) => {
      if (u.id !== activeUnit.id) return u;
      return {
        ...u,
        months: {
          ...u.months,
          [activeMonth.key]: {
            ...activeMonth,
            schedule: nextSchedule,
            savedAt: autoPersist ? formatThaiTimeNow() : activeMonth.savedAt,
          },
        },
      };
    });

    setUnits(updatedUnits);
    if (autoPersist) {
      setHasUnsavedChanges(false);
      persistAll(updatedUnits);
    } else {
      setHasUnsavedChanges(true);
    }
  };

  const handleUpdateCell = (staffId: string, day: number, cell: ShiftCell | null) => {
    const prevCell = activeMonth.schedule[staffId]?.[day];
    const nextSchedule: MonthSchedule = {
      ...activeMonth.schedule,
      [staffId]: { ...(activeMonth.schedule[staffId] || {}) },
    };
    if (!cell || !cell.code) {
      delete nextSchedule[staffId][day];
    } else {
      nextSchedule[staffId][day] = cell;
    }
    commitScheduleUpdate(nextSchedule, true);

    const prevCode = prevCell?.code || '';
    const nextCode = cell?.code || '';
    const isUrgentShiftModification =
      (prevCode !== '' && prevCode !== nextCode) || isLeaveCode(nextCode);

    if (isUrgentShiftModification) {
      const member = activeUnit.staff.find((s) => s.id === staffId);
      if (member) {
        const staffLabel = formatStaffShortName(member);
        const dateLabel = `${day} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`;
        const changeDesc =
          nextCode === ''
            ? `ยกเลิกเวรเดิม (${prevCode})`
            : prevCode === ''
            ? `กำหนดสถานะใหม่เป็น "${nextCode}"`
            : `เปลี่ยนจาก "${prevCode}" เป็น "${nextCode}"`;
        createLineDraftInternal(
          isLeaveCode(nextCode) ? 'sudden_leave' : 'shift_change',
          `ปรับเปลี่ยนเวรด่วน — ${staffLabel} (วันที่ ${day} ${THAI_MONTHS_SHORT[activeMonth.monthIndex]})`,
          `[แจ้งเปลี่ยนแปลงเวรด่วน · ${dateLabel}]\n${staffLabel} (${member.profession}): ${changeDesc}\nกรุณาตรวจสอบความพร้อมกำลังคนในเวรที่เกี่ยวข้องครับ`,
          {
            dateLabel,
            staffName: staffLabel,
            shiftLabel: nextCode || prevCode,
          },
          false,
          nextSchedule,
          day
        );
      }
    }
  };

  const handleAutoFillRemaining = () => {
    const approvedForMonth = shiftRequests.filter(
      (r) =>
        r.unitId === activeUnit.id &&
        doesRequestCoverMonth(r, activeMonth.key) &&
        r.status === 'approved'
    );
    const { schedule, assignedCount, fixedConflicts, skippedEditorShiftsCount } =
      autoFillRemainingShifts(
        activeUnit.staff,
        activeMonth.schedule,
        daysInMonth,
        activeMonth.yearBE,
        activeMonth.monthIndex,
        activeUnit.criteria,
        approvedForMonth
      );
    commitScheduleUpdate(schedule, true);
    showToast(
      `จัดเวรอัตโนมัติเรียบร้อย: เติมเวรใหม่ ${assignedCount} ช่อง` +
        (skippedEditorShiftsCount > 0
          ? ` (ข้ามเวรที่จัดไว้แล้ว ${skippedEditorShiftsCount} เวร · จัดเวร ด/บ เฉพาะส่วนที่ขาดคน)`
          : ' (จัดเวร ด/บ เฉพาะส่วนที่ขาดคน)') +
        (fixedConflicts > 0 ? ` และแก้ไขเวรติดกันเกินเกณฑ์ ${fixedConflicts} รายการ` : '') +
        (approvedForMonth.length > 0 ? ` · อ้างอิงคำขอเวรที่อนุมัติ ${approvedForMonth.length} รายการ` : '') +
        ' — กรุณาตรวจสอบผล OA ก่อนกดบันทึก'
    );
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevSchedule = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, activeMonth.schedule]);
    setUndoStack((u) => u.slice(0, -1));
    commitScheduleUpdate(prevSchedule, false);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextSchedule = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, activeMonth.schedule]);
    setRedoStack((r) => r.slice(0, -1));
    commitScheduleUpdate(nextSchedule, false);
  };

  const handleSave = () => {
    const nowText = formatThaiTimeNow();
    const updatedMonth: MonthRecord = {
      ...activeMonth,
      savedAt: nowText,
    };
    const updatedUnits = units.map((u) => {
      if (u.id !== activeUnit.id) return u;
      return {
        ...u,
        months: {
          ...u.months,
          [activeMonth.key]: updatedMonth,
        },
      };
    });
    setUnits(updatedUnits);
    setHasUnsavedChanges(false);
    persistAll(updatedUnits);
    if (authUser && canEditRosterSchedule(authUser.role)) {
      void syncWorkspaceUnitToFirestore(activeUnit).then(() =>
        syncWorkspaceMonthToFirestore(activeUnit.id, updatedMonth, 'schedule')
      ).catch(() => {});
      logServerAudit('บันทึกตารางเวรประจำเดือน', `${activeUnit.name} · ${activeMonth.key}`);
    }
    showToast(`บันทึกตารางเวร "${activeUnit.name}" เรียบร้อยแล้ว (${nowText})`);
  };

  const handleSelectMonth = (yearBE: number, monthIndex: number) => {
    const key = `${yearBE}-${String(monthIndex + 1).padStart(2, '0')}`;
    setActiveMonthKey(key);
    setUndoStack([]);
    setRedoStack([]);
    if (!activeUnit.months[key]) {
      const updatedUnits = units.map((u) => {
        if (u.id !== activeUnit.id) return u;
        return {
          ...u,
          months: {
            ...u.months,
            [key]: {
              key,
              yearBE,
              monthIndex,
              schedule: {},
              savedAt: 'ยังไม่บันทึก',
              checklistDone: {},
            },
          },
        };
      });
      setUnits(updatedUnits);
    }
  };

  const handleSelectUnit = (unitId: string) => {
    const target = units.find((u) => u.id === unitId);
    if (!target) return;
    setActiveUnitId(unitId);
    const keys = Object.keys(target.months).sort();
    const nextKey = target.months[activeMonthKey] ? activeMonthKey : keys[keys.length - 1] || '2569-12';
    setActiveMonthKey(nextKey);
    setUndoStack([]);
    setRedoStack([]);
  };

  const handleCreateUnit = (name: string, cloneFromCurrent: boolean) => {
    const newId = `unit-${Date.now()}`;
    const newUnit: UnitWorkspace = cloneFromCurrent
      ? {
          ...JSON.parse(JSON.stringify(activeUnit)),
          id: newId,
          name,
        }
      : {
          id: newId,
          name,
          staff: activeUnit.staff.slice(0, 15).map((s, idx) => ({ ...s, id: `${newId}-s-${idx + 1}` })),
          criteria: JSON.parse(JSON.stringify(DEFAULT_CRITERIA)),
          months: {
            [activeMonthKey]: {
              key: activeMonthKey,
              yearBE: activeMonth.yearBE,
              monthIndex: activeMonth.monthIndex,
              schedule: {},
              savedAt: formatThaiTimeNow(),
              checklistDone: {},
            },
          },
        };
    const nextUnits = [...units, newUnit];
    setUnits(nextUnits);
    setActiveUnitId(newId);
    persistAll(nextUnits, newId, activeMonthKey);
    if (authUser && canEditRosterSchedule(authUser.role)) {
      void syncWorkspaceUnitToFirestore(newUnit).catch(() => {});
    }
    showToast(`สร้างหน่วยงาน "${name}" เรียบร้อยแล้ว`);
  };

  const handleRenameUnit = (name: string) => {
    const updatedUnit = { ...activeUnit, name };
    const nextUnits = units.map((u) => (u.id === activeUnit.id ? updatedUnit : u));
    setUnits(nextUnits);
    persistAll(nextUnits);
    if (authUser && canEditRosterSchedule(authUser.role)) {
      void syncWorkspaceUnitToFirestore(updatedUnit).catch(() => {});
    }
    showToast(`เปลี่ยนชื่อหน่วยงานเป็น "${name}" แล้ว`);
  };

  const handleExportUnitJSON = () => {
    const blob = new Blob([JSON.stringify(activeUnit, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `สำรองข้อมูล-${activeUnit.name}-${activeMonth.key}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`ดาวน์โหลดไฟล์สำรองข้อมูลหน่วยงาน "${activeUnit.name}" เรียบร้อย`);
  };

  const handleImportUnitJSON = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as UnitWorkspace;
        if (!parsed.name || !Array.isArray(parsed.staff)) {
          throw new Error('Invalid format');
        }
        const importedUnit: UnitWorkspace = {
          ...parsed,
          id: `imp-${Date.now()}`,
        };
        const nextUnits = [...units, importedUnit];
        const firstMonthKey = Object.keys(importedUnit.months || {}).sort().pop() || activeMonthKey;
        setUnits(nextUnits);
        setActiveUnitId(importedUnit.id);
        setActiveMonthKey(firstMonthKey);
        persistAll(nextUnits, importedUnit.id, firstMonthKey);
        if (authUser && canEditRosterSchedule(authUser.role)) {
          void syncWorkspaceUnitToFirestore(importedUnit).catch(() => {});
        }
        showToast(`นำเข้าข้อมูลหน่วยงาน "${importedUnit.name}" สำเร็จ`);
      } catch {
        showToast('ไฟล์ JSON ไม่ถูกต้องตามรูปแบบของระบบ กรุณาตรวจสอบไฟล์อีกครั้ง');
      }
    };
    reader.readAsText(file);
  };

  const handleUpdateStaff = (nextStaff: StaffMember[]) => {
    const updatedUnit = { ...activeUnit, staff: nextStaff };
    const nextUnits = units.map((u) => (u.id === activeUnit.id ? updatedUnit : u));
    setUnits(nextUnits);
    setHasUnsavedChanges(true);
    persistAll(nextUnits);
    if (authUser && canEditRosterSchedule(authUser.role)) {
      void syncWorkspaceUnitToFirestore(updatedUnit).catch(() => {});
    }
  };

  const handleUpdateCriteria = (nextCriteria: ShiftCriteria) => {
    const updatedUnit = { ...activeUnit, criteria: nextCriteria };
    const nextUnits = units.map((u) =>
      u.id === activeUnit.id ? updatedUnit : u
    );
    setUnits(nextUnits);
    setHasUnsavedChanges(true);
    persistAll(nextUnits);
    if (authUser && canEditRosterSchedule(authUser.role)) {
      void syncWorkspaceUnitToFirestore(updatedUnit).catch(() => {});
    }
    showToast('บันทึกเกณฑ์ภาระงานใหม่เรียบร้อยแล้ว');
  };

  const handleToggleChecklist = (itemId: string) => {
    const nextChecklist = {
      ...(activeMonth.checklistDone || {}),
      [itemId]: !activeMonth.checklistDone?.[itemId],
    };
    const nextUnits = units.map((u) => {
      if (u.id !== activeUnit.id) return u;
      return {
        ...u,
        months: {
          ...u.months,
          [activeMonth.key]: {
            ...activeMonth,
            checklistDone: nextChecklist,
          },
        },
      };
    });
    setUnits(nextUnits);
    persistAll(nextUnits);
  };

  const handleCycleTheme = () => {
    const next: ThemeMode =
      themeMode === 'light' ? 'dark' : themeMode === 'dark' ? 'system' : 'light';
    setThemeMode(next);
    persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, pssuqSubmissions, next);
  };

  // Cross-tab actions: Real-time call-in & sudden leave
  const handleCallInStaff = (staffId: string, day: number, shift: 'ด' | 'ช' | 'บ') => {
    const nextSchedule: MonthSchedule = {
      ...activeMonth.schedule,
      [staffId]: {
        ...(activeMonth.schedule[staffId] || {}),
        [day]: { code: shift, note: 'เรียกเสริมเรียลไทม์' },
      },
    };
    commitScheduleUpdate(nextSchedule, true, true);

    const member = activeUnit.staff.find((s) => s.id === staffId);
    if (member) {
      const staffLabel = formatStaffShortName(member);
      const shiftName = shift === 'ช' ? 'เวรเช้า (08:00–16:00 น.)' : shift === 'บ' ? 'เวรบ่าย (16:00–24:00 น.)' : 'เวรดึก (00:00–08:00 น.)';
      const dateLabel = `${day} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`;
      createLineDraftInternal(
        'call_in',
        `เรียกเสริมกะทันหัน — ${staffLabel} (${shiftName})`,
        `[NurseAI-ER เรียกเสริมเร่งด่วน]\nวันที่ ${dateLabel} · ${shiftName}\nมอบหมาย ${staffLabel} (${member.profession}) ขึ้นปฏิบัติงานเสริมเรียบร้อยแล้วครับ ขอขอบคุณที่สละเวลามาช่วยทีมครับ`,
        {
          dateLabel,
          shiftLabel: shiftName,
          staffName: staffLabel,
        },
        false,
        nextSchedule,
        day
      );
      showToast(`เรียก ${staffLabel} ขึ้นเวร${shift} และสร้างร่างแจ้งเตือน LINE รอยืนยันแล้ว`);
    }
  };

  const handleMarkSuddenLeave = (staffId: string, day: number) => {
    const member = activeUnit.staff.find((s) => s.id === staffId);
    const prevShift = getShiftsInCode(activeMonth.schedule[staffId]?.[day]?.code)[0] || 'บ';
    const nextSchedule: MonthSchedule = {
      ...activeMonth.schedule,
      [staffId]: {
        ...(activeMonth.schedule[staffId] || {}),
        [day]: { code: 'ป', note: 'ลาป่วยกะทันหัน' },
      },
    };
    commitScheduleUpdate(nextSchedule, true, true);

    if (member) {
      const staffLabel = formatStaffShortName(member);
      const newEv: UnplannedEvent = {
        id: `ue-${Date.now()}-${staffId}`,
        dateKey: `${activeMonth.yearBE}-${String(activeMonth.monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
        day,
        staffId: member.id,
        staffName: staffLabel,
        type: 'ลาป่วย',
        shiftAffected: prevShift,
        status: 'รอดำเนินการ',
        note: 'บันทึกจากแดชบอร์ดเรียลไทม์',
      };
      const nextEvents = [newEv, ...unplannedEvents];
      setUnplannedEvents(nextEvents);
      persistAll(units, activeUnitId, activeMonthKey, nextEvents);

      const shiftName = prevShift === 'ช' ? 'เวรเช้า (08:00–16:00 น.)' : prevShift === 'บ' ? 'เวรบ่าย (16:00–24:00 น.)' : 'เวรดึก (00:00–08:00 น.)';
      const dateLabel = `${day} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`;
      createLineDraftInternal(
        'sudden_leave',
        `แจ้งลาป่วยกะทันหัน — ${staffLabel} (${shiftName})`,
        `[แจ้งลาป่วยกะทันหัน · ${dateLabel}]\n${staffLabel} (${member.profession}) แจ้งลาป่วย ไม่สามารถขึ้นปฏิบัติงานใน${shiftName}ได้\nขอความร่วมมือบุคลากรนอกเวรที่สะดวกขึ้นเวรแทนแจ้งหัวหน้าเวรครับ`,
        {
          dateLabel,
          shiftLabel: shiftName,
          staffName: staffLabel,
        },
        false,
        nextSchedule,
        day
      );
    }
  };

  const handleLogUnplannedEvent = (event: Omit<UnplannedEvent, 'id' | 'status'>) => {
    const codeMap: Record<UnplannedEvent['type'], ShiftCell['code']> = {
      ลาป่วย: 'ป',
      ลากิจ: 'ก',
      วิทยากร: 'ว',
      ออกหน่วยปฐมพยาบาล: 'ปฐม',
    };
    const nextSchedule: MonthSchedule = {
      ...activeMonth.schedule,
      [event.staffId]: {
        ...(activeMonth.schedule[event.staffId] || {}),
        [event.day]: { code: codeMap[event.type], note: event.note || event.type },
      },
    };
    commitScheduleUpdate(nextSchedule, true, true);

    const created: UnplannedEvent = {
      ...event,
      id: `ue-${Date.now()}`,
      status: 'รอดำเนินการ',
    };
    const nextEvents = [created, ...unplannedEvents];
    setUnplannedEvents(nextEvents);
    persistAll(units, activeUnitId, activeMonthKey, nextEvents);

    const shiftName = event.shiftAffected === 'ช' ? 'เวรเช้า' : event.shiftAffected === 'บ' ? 'เวรบ่าย' : 'เวรดึก';
    const dateLabel = `${event.day} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`;
    createLineDraftInternal(
      'sudden_leave',
      `แจ้ง${event.type} — ${event.staffName} (${shiftName} วันที่ ${event.day})`,
      `[แจ้งเปลี่ยนแปลงกำลังคน · ${dateLabel}]\n${event.staffName} ติดภารกิจ "${event.type}" ใน${shiftName}${event.note ? ` (${event.note})` : ''}\nอยู่ระหว่างประสานจัดผู้ปฏิบัติงานแทนครับ`,
      {
        dateLabel,
        shiftLabel: shiftName,
        staffName: event.staffName,
      },
      false,
      nextSchedule,
      event.day
    );
  };

  const handleAutoReplaceEvent = (eventId: string) => {
    const ev = unplannedEvents.find((e) => e.id === eventId);
    if (!ev) return;
    const orig = activeUnit.staff.find((s) => s.id === ev.staffId);
    const candidates = activeUnit.staff
      .filter((s) => {
        if (!s.active || s.id === ev.staffId) return false;
        if (orig && s.profession !== orig.profession) return false;
        if (activeMonth.schedule[s.id]?.[ev.day]?.code) return false;
        return true;
      })
      .map((s) => {
        let total = 0;
        for (let d = 1; d <= daysInMonth; d++) {
          total += getShiftsInCode(activeMonth.schedule[s.id]?.[d]?.code).length;
        }
        return { staff: s, total };
      })
      .sort((a, b) => a.total - b.total);

    const best = candidates[0]?.staff;
    if (!best) return;

    const nextSchedule: MonthSchedule = {
      ...activeMonth.schedule,
      [best.id]: {
        ...(activeMonth.schedule[best.id] || {}),
        [ev.day]: { code: ev.shiftAffected, note: `ขึ้นเวรแทน ${ev.staffName}` },
      },
    };
    commitScheduleUpdate(nextSchedule, true, true);

    const repName = formatStaffShortName(best);
    const nextEvents = unplannedEvents.map((e) =>
      e.id === eventId
        ? { ...e, status: 'จัดเวรแทนแล้ว' as const, replacementStaffName: repName }
        : e
    );
    setUnplannedEvents(nextEvents);
    persistAll(units, activeUnitId, activeMonthKey, nextEvents);

    const shiftName = ev.shiftAffected === 'ช' ? 'เวรเช้า' : ev.shiftAffected === 'บ' ? 'เวรบ่าย' : 'เวรดึก';
    const dateLabel = `${ev.day} ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE}`;
    createLineDraftInternal(
      'call_in',
      `จัดเวรแทนเรียบร้อย — ${repName} แทน ${ev.staffName}`,
      `[อัปเดตการจัดเวรแทน · ${dateLabel} · ${shiftName}]\n${repName} (${best.profession}) รับขึ้นเวรแทน ${ev.staffName} (${ev.type}) เรียบร้อยแล้วครับ อัตรากำลังคงความต่อเนื่องตามเกณฑ์ปลอดภัย`,
      {
        dateLabel,
        shiftLabel: shiftName,
        staffName: repName,
      },
      false,
      nextSchedule,
      ev.day
    );
  };

  const handleSubmitPSSUQ = (sub: Omit<PSSUQSubmission, 'id' | 'submittedAt'>) => {
    const now = new Date();
    const submittedAt = `${now.getDate()} ${THAI_MONTHS_SHORT[now.getMonth()]} ${now.getFullYear() + 543}`;
    const nextSubs: PSSUQSubmission[] = [
      { ...sub, id: `pssuq-${Date.now()}`, submittedAt },
      ...pssuqSubmissions,
    ];
    setPssuqSubmissions(nextSubs);
    persistAll(units, activeUnitId, activeMonthKey, unplannedEvents, nextSubs);
  };

  const applyRequestsToUnitMonths = (
    unit: UnitWorkspace,
    reqs: ShiftRequest[]
  ): UnitWorkspace => {
    const nextMonths = { ...unit.months };
    const nowText = formatThaiTimeNow();

    for (const req of reqs) {
      const member = unit.staff.find((s) => s.id === req.staffId);
      const segments = getRequestMonthSegments(req);

      for (const seg of segments) {
        const existingMonth = nextMonths[seg.monthKey];
        const { yearBE, monthIndex } = parseMonthKey(seg.monthKey);
        const baseMonth: MonthRecord = existingMonth || {
          key: seg.monthKey,
          yearBE,
          monthIndex,
          schedule: {},
          savedAt: nowText,
          checklistDone: {},
        };

        const nextSchedule: MonthSchedule = { ...baseMonth.schedule };
        const row = { ...(nextSchedule[req.staffId] || {}) };

        for (const d of seg.days) {
          if (req.requestType === 'request_off') {
            row[d] = {
              code: 'OFF',
              duty: '',
              note: `คำขอเวรล่วงหน้า: ${req.reason}`,
            };
          } else if (
            req.requestType === 'prefer_shift' ||
            req.requestType === 'request_leave' ||
            req.requestType === 'request_vacation' ||
            req.requestType === 'prefer_duty'
          ) {
            const targetCode =
              req.desiredShift || (req.requestType === 'request_vacation' ? 'ล' : undefined);
            if (!targetCode) continue;
            let safeDuty: SecondaryDuty = '';
            if (req.desiredDuty === 'RG' && member && canPerformERRegistry(member)) safeDuty = 'RG';
            else if (req.desiredDuty === 'EMS' && member && canPerformEMS(member)) safeDuty = 'EMS';
            else if (req.desiredDuty === '1669' && member && canPerform1669(member)) safeDuty = '1669';
            else if (req.desiredDuty === 'SV') safeDuty = 'SV';
            row[d] = {
              code: targetCode,
              duty: safeDuty,
              note: `คำขอเวรล่วงหน้า: ${req.reason}`,
            };
          }
        }

        nextSchedule[req.staffId] = row;
        nextMonths[seg.monthKey] = {
          ...baseMonth,
          schedule: nextSchedule,
          savedAt: nowText,
        };
      }
    }

    return {
      ...unit,
      months: nextMonths,
    };
  };

  const handleCreateShiftRequest = (
    reqInput: Omit<ShiftRequest, 'id' | 'status' | 'createdAt'>,
    notifyLineGroup: boolean
  ) => {
    const now = new Date();
    const createdAt = `${now.getDate()} ${THAI_MONTHS_SHORT[now.getMonth()]} ${now.getFullYear() + 543} · ${formatThaiTimeNow()}`;
    const newReq: ShiftRequest = {
      ...reqInput,
      id: `sr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerUid: firebaseUser?.uid,
      status: 'pending',
      createdAt,
    };
    const nextRequests = [newReq, ...shiftRequests];
    setShiftRequests(nextRequests);
    persistAll(
      units,
      activeUnitId,
      activeMonthKey,
      unplannedEvents,
      pssuqSubmissions,
      themeMode,
      lineNotifyState,
      nextRequests
    );
    void createShiftRequestInFirestore(newReq).catch(() => {});

    const dateRangeLabel = formatRequestDateRange(newReq);

    if (notifyLineGroup) {
      const reqSummary =
        reqInput.requestType === 'request_off'
          ? 'ขอวันหยุด (OFF)'
          : reqInput.requestType === 'request_vacation'
          ? 'ขอพักผ่อน (ล)'
          : reqInput.requestType === 'avoid_shift'
          ? `ขอเลี่ยงเวร "${reqInput.avoidedShift}"`
          : reqInput.requestType === 'prefer_duty'
          ? `ขอหน้าที่ ${reqInput.desiredDuty} (เวร ${reqInput.desiredShift})`
          : `ขอ "${reqInput.desiredShift}"`;
      createLineDraftInternal(
        'shift_change',
        `คำขอเวรล่วงหน้า — ${reqInput.staffName} (${dateRangeLabel})`,
        `[คำขอเวรล่วงหน้า · ${dateRangeLabel}]\n${reqInput.staffName} (${reqInput.profession}): ${reqSummary}\nเหตุผล: ${reqInput.reason}\n(รอหัวหน้าเวรพิจารณาในหน้าพอร์ทัลผู้ใช้งาน)`,
        {
          dateLabel: dateRangeLabel,
          staffName: reqInput.staffName,
          shiftLabel: reqSummary,
        },
        true
      );
    }

    showToast(
      `ส่งคำขอเวรล่วงหน้า (${dateRangeLabel}) เรียบร้อยแล้ว` +
        (notifyLineGroup ? ' และสร้างร่างแจ้งเตือน LINE แล้ว' : '')
    );
  };

  const handleCancelShiftRequest = (requestId: string) => {
    const nextRequests = shiftRequests.filter((r) => r.id !== requestId);
    setShiftRequests(nextRequests);
    persistAll(
      units,
      activeUnitId,
      activeMonthKey,
      unplannedEvents,
      pssuqSubmissions,
      themeMode,
      lineNotifyState,
      nextRequests
    );
    void deleteShiftRequestInFirestore(requestId).catch(() => {});
    showToast('ยกเลิกคำขอเวรล่วงหน้าเรียบร้อยแล้ว');
  };

  const handleReviewShiftRequest = (
    requestId: string,
    decision: 'approved' | 'rejected',
    reviewerNote: string,
    applyImmediately: boolean
  ) => {
    const target = shiftRequests.find((r) => r.id === requestId);
    if (!target) return;

    const now = new Date();
    const reviewedAt = `${now.getDate()} ${THAI_MONTHS_SHORT[now.getMonth()]} ${now.getFullYear() + 543} · ${formatThaiTimeNow()}`;

    let nextUnits = units;
    const shouldApply = decision === 'approved' && applyImmediately && target.requestType !== 'avoid_shift';

    if (shouldApply) {
      nextUnits = units.map((u) =>
        u.id === activeUnit.id ? applyRequestsToUnitMonths(u, [target]) : u
      );
      setUnits(nextUnits);
    }

    const nextRequests = shiftRequests.map((r) =>
      r.id === requestId
        ? {
            ...r,
            status: decision,
            reviewedAt,
            reviewedByUid: firebaseUser?.uid,
            reviewerNote: reviewerNote.trim() || r.reviewerNote,
            appliedToSchedule: shouldApply ? true : r.appliedToSchedule,
          }
        : r
    );

    setShiftRequests(nextRequests);
    persistAll(
      nextUnits,
      activeUnitId,
      activeMonthKey,
      unplannedEvents,
      pssuqSubmissions,
      themeMode,
      lineNotifyState,
      nextRequests
    );

    void updateShiftRequestInFirestore(requestId, {
      status: decision,
      reviewedAt,
      reviewedByUid: firebaseUser?.uid,
      reviewerNote: reviewerNote.trim() || target.reviewerNote,
      appliedToSchedule: shouldApply ? true : target.appliedToSchedule,
    }).catch(() => {});

    logServerAudit(
      decision === 'approved' ? 'อนุมัติคำขอเวรล่วงหน้า' : 'ไม่อนุมัติคำขอเวรล่วงหน้า',
      `${target.staffName} (${formatRequestDateRange(target)})`
    );

    showToast(
      decision === 'approved'
        ? shouldApply
          ? `อนุมัติคำขอของ ${target.staffName} และบันทึกลงตารางเวรแล้ว`
          : `อนุมัติคำขอของ ${target.staffName} แล้ว (ระบบจัดเวรอัตโนมัติจะกันสิทธิ์ให้)`
        : `บันทึกผลการไม่อนุมัติคำขอของ ${target.staffName} แล้ว`
    );
  };

  const handleApplyAllApprovedRequests = () => {
    const toApply = shiftRequests.filter(
      (r) =>
        r.unitId === activeUnit.id &&
        doesRequestCoverMonth(r, activeMonth.key) &&
        r.status === 'approved' &&
        !r.appliedToSchedule &&
        r.requestType !== 'avoid_shift'
    );
    if (toApply.length === 0) return;

    const nextUnits = units.map((u) =>
      u.id === activeUnit.id ? applyRequestsToUnitMonths(u, toApply) : u
    );

    const appliedIds = new Set(toApply.map((r) => r.id));
    const nextRequests = shiftRequests.map((r) =>
      appliedIds.has(r.id) ? { ...r, appliedToSchedule: true } : r
    );

    setUnits(nextUnits);
    setShiftRequests(nextRequests);
    persistAll(
      nextUnits,
      activeUnitId,
      activeMonthKey,
      unplannedEvents,
      pssuqSubmissions,
      themeMode,
      lineNotifyState,
      nextRequests
    );
    for (const r of toApply) {
      void updateShiftRequestInFirestore(r.id, { appliedToSchedule: true }).catch(() => {});
    }
    const updatedActiveUnit = nextUnits.find((u) => u.id === activeUnit.id);
    const updatedMonth = updatedActiveUnit?.months[activeMonth.key];
    if (updatedMonth && authUser && canEditRosterSchedule(authUser.role)) {
      void syncWorkspaceMonthToFirestore(activeUnit.id, updatedMonth, 'schedule').catch(() => {});
    }
    showToast(`นำคำขอเวรล่วงหน้าที่อนุมัติ ${toApply.length} รายการลงตารางเวรเรียบร้อยแล้ว`);
  };

  const applySwapCellsToUnit = (
    unit: UnitWorkspace,
    swap: ShiftSwapRequest,
    appliedNote: string
  ): UnitWorkspace => {
    const existingMonth = unit.months[swap.monthKey];
    const { yearBE, monthIndex } = parseMonthKey(swap.monthKey);
    const baseMonth: MonthRecord = existingMonth || {
      key: swap.monthKey,
      yearBE,
      monthIndex,
      schedule: {},
      savedAt: formatThaiTimeNow(),
      checklistDone: {},
    };

    const nextSchedule: MonthSchedule = { ...baseMonth.schedule };
    const reqRow = { ...(nextSchedule[swap.requesterStaffId] || {}) };
    const tgtRow = { ...(nextSchedule[swap.targetStaffId] || {}) };

    const reqCell = reqRow[swap.day];
    const tgtCell = tgtRow[swap.day];

    if (tgtCell && tgtCell.code) {
      reqRow[swap.day] = { ...tgtCell, note: appliedNote };
    } else {
      delete reqRow[swap.day];
    }

    if (reqCell && reqCell.code) {
      tgtRow[swap.day] = { ...reqCell, note: appliedNote };
    } else {
      delete tgtRow[swap.day];
    }

    nextSchedule[swap.requesterStaffId] = reqRow;
    nextSchedule[swap.targetStaffId] = tgtRow;

    return {
      ...unit,
      months: {
        ...unit.months,
        [swap.monthKey]: {
          ...baseMonth,
          schedule: nextSchedule,
          savedAt: formatThaiTimeNow(),
        },
      },
    };
  };

  const handleCreateShiftSwap = (
    swapInput: Omit<ShiftSwapRequest, 'id' | 'status' | 'createdAt'>
  ) => {
    const now = new Date();
    const createdAt = `${now.getDate()} ${THAI_MONTHS_SHORT[now.getMonth()]} ${now.getFullYear() + 543} · ${formatThaiTimeNow()}`;
    const newSwap: ShiftSwapRequest = {
      ...swapInput,
      id: `sw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      ownerUid: firebaseUser?.uid,
      status: 'pending_peer',
      createdAt,
    };
    const nextSwaps = [newSwap, ...shiftSwaps];
    setShiftSwaps(nextSwaps);
    persistAll(
      units,
      activeUnitId,
      activeMonthKey,
      unplannedEvents,
      pssuqSubmissions,
      themeMode,
      lineNotifyState,
      shiftRequests,
      nextSwaps
    );
    void createShiftSwapInFirestore(newSwap).catch(() => {});
    logServerAudit(
      'ยื่นคำขอแลกเวร',
      `${newSwap.requesterName} ขอแลกเวรวันที่ ${newSwap.day} (${newSwap.monthKey}) กับ ${newSwap.targetName}`
    );
    showToast(`ส่งคำขอแลกเวรวันที่ ${newSwap.day} เรียบร้อยแล้ว (รอผู้จัดเวรระดับ 2 รับแลกเวร)`);
  };

  const handleSchedulerExecuteSwap = (
    swapId: string,
    decision: 'accept' | 'reject',
    note?: string
  ) => {
    if (!authUser) return;
    const target = shiftSwaps.find((s) => s.id === swapId);
    if (!target) return;

    const nowText = formatThaiTimeNow();
    let nextUnits = units;

    if (decision === 'accept') {
      const swapNote = `รับแลกเวรโดย ${authUser.displayName} (${target.requesterName} ⇄ ${target.targetName})`;
      nextUnits = units.map((u) =>
        u.id === target.unitId ? applySwapCellsToUnit(u, target, swapNote) : u
      );
      setUnits(nextUnits);
      const updatedUnit = nextUnits.find((u) => u.id === target.unitId);
      const updatedMonth = updatedUnit?.months[target.monthKey];
      if (updatedMonth) {
        void syncWorkspaceMonthToFirestore(target.unitId, updatedMonth, 'schedule').catch(() => {});
      }
    }

    const nextStatus =
      decision === 'accept' ? ('accepted_by_scheduler' as const) : ('rejected' as const);
    const nextSwaps = shiftSwaps.map((s) =>
      s.id === swapId
        ? {
            ...s,
            status: nextStatus,
            acceptedBy: authUser.displayName,
            acceptedAt: nowText,
            appliedToSchedule: decision === 'accept' ? true : s.appliedToSchedule,
            note: note?.trim() || s.note,
          }
        : s
    );

    setShiftSwaps(nextSwaps);
    persistAll(
      nextUnits,
      activeUnitId,
      activeMonthKey,
      unplannedEvents,
      pssuqSubmissions,
      themeMode,
      lineNotifyState,
      shiftRequests,
      nextSwaps
    );

    void updateShiftSwapInFirestore(swapId, {
      status: nextStatus,
      acceptedBy: authUser.displayName,
      acceptedAt: nowText,
      appliedToSchedule: decision === 'accept' ? true : target.appliedToSchedule,
      note: note?.trim() || target.note,
    }).catch(() => {});

    if (decision === 'accept') {
      logServerAudit(
        'รับแลกเวรและปรับเปลี่ยนบนตาราง',
        `${target.requesterName} ⇄ ${target.targetName} วันที่ ${target.day} (${target.monthKey})`
      );
      showToast(
        `รับแลกเวรและปรับเปลี่ยนบนตารางเวรแล้ว (${target.requesterName} ⇄ ${target.targetName}) · รอระดับ 3 อนุมัติขั้นสุดท้าย`
      );
    } else {
      logServerAudit(
        'ปฏิเสธคำขอแลกเวร',
        `${target.requesterName} ⇄ ${target.targetName} วันที่ ${target.day}`
      );
      showToast(`ปฏิเสธคำขอแลกเวรของ ${target.requesterName} แล้ว`);
    }
  };

  const handleApproverDecideSwap = (
    swapId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => {
    if (!authUser) return;
    const target = shiftSwaps.find((s) => s.id === swapId);
    if (!target) return;

    const nowText = formatThaiTimeNow();
    let nextUnits = units;

    if (decision === 'approved' && !target.appliedToSchedule) {
      const swapNote = `อนุมัติแลกเวรโดย ${authUser.displayName}`;
      nextUnits = units.map((u) =>
        u.id === target.unitId ? applySwapCellsToUnit(u, target, swapNote) : u
      );
      setUnits(nextUnits);
    }

    const nextSwaps = shiftSwaps.map((s) =>
      s.id === swapId
        ? {
            ...s,
            status: decision,
            approvedBy: authUser.displayName,
            approvedAt: nowText,
            appliedToSchedule: decision === 'approved' ? true : s.appliedToSchedule,
            note: note?.trim() || s.note,
          }
        : s
    );

    setShiftSwaps(nextSwaps);
    persistAll(
      nextUnits,
      activeUnitId,
      activeMonthKey,
      unplannedEvents,
      pssuqSubmissions,
      themeMode,
      lineNotifyState,
      shiftRequests,
      nextSwaps
    );

    void updateShiftSwapInFirestore(swapId, {
      status: decision,
      approvedBy: authUser.displayName,
      approvedAt: nowText,
      appliedToSchedule: decision === 'approved' ? true : target.appliedToSchedule,
      note: note?.trim() || target.note,
    }).catch(() => {});

    logServerAudit(
      decision === 'approved' ? 'อนุมัติแลกเวรขั้นสุดท้าย' : 'ไม่อนุมัติแลกเวร',
      `${target.requesterName} ⇄ ${target.targetName} วันที่ ${target.day} (${target.monthKey})`
    );
    showToast(
      decision === 'approved'
        ? `อนุมัติการแลกเวรของ ${target.requesterName} ⇄ ${target.targetName} เรียบร้อยแล้ว`
        : `บันทึกผลการไม่อนุมัติแลกเวรของ ${target.requesterName} แล้ว`
    );
  };

  const handleToggleMonthApproval = () => {
    if (!authUser || !canApproveMonthlyRoster(authUser.role)) return;
    const currentlyApproved = activeMonth.approval?.status === 'approved';
    const nowText = formatThaiTimeNow();
    const nextApproval = currentlyApproved
      ? { status: 'draft' as const }
      : {
          status: 'approved' as const,
          approvedBy: authUser.displayName,
          approvedRole: authUser.role,
          approvedAt: nowText,
        };

    const nextMonth: MonthRecord = {
      ...activeMonth,
      approval: nextApproval,
    };

    const nextUnits = units.map((u) => {
      if (u.id !== activeUnit.id) return u;
      return {
        ...u,
        months: {
          ...u.months,
          [activeMonth.key]: nextMonth,
        },
      };
    });

    setUnits(nextUnits);
    persistAll(nextUnits);
    void syncWorkspaceMonthToFirestore(activeUnit.id, nextMonth, 'approval').catch(() => {});
    logServerAudit(
      currentlyApproved ? 'ยกเลิกการรับรองตารางเวรประจำเดือน' : 'อนุมัติรับรองตารางเวรประจำเดือน',
      `${activeUnit.name} · ${activeMonth.key}`
    );
    showToast(
      currentlyApproved
        ? `ยกเลิกสถานะรับรองตารางเวรเดือน ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE} แล้ว`
        : `อนุมัติรับรองตารางเวรเดือน ${THAI_MONTHS[activeMonth.monthIndex]} ${activeMonth.yearBE} เรียบร้อยแล้ว`
    );
  };

  const handleAuthenticated = (user: AuthUser, token: string) => {
    setAuthUser(user);
    setAuthToken(token);
    setActiveTab(getDefaultTabForRole(user.role));
    setStatusBanner(`เข้าสู่ระบบสำเร็จในสิทธิ์ ${ROLE_META[user.role].shortLabel} (${user.displayName})`);
  };

  const handleLogout = async () => {
    await signOut(auth).catch(() => {});
    setAuthUser(null);
    setAuthToken(null);
    setIsLineDrawerOpen(false);
    setShowProfileModal(false);
    setStatusBanner(null);
  };

  const handleSaveProfileLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authUser) return;
    setProfileErr(null);
    const cleanName = profileDisplayName.trim();
    if (!cleanName) {
      setProfileErr('กรุณาระบุชื่อ–นามสกุลที่แสดง');
      return;
    }
    setProfileBusy(true);
    try {
      await updateOwnUserProfile(authUser.id, {
        displayName: cleanName,
        staffId: profileStaffId,
      });
      setAuthUser((prev) =>
        prev
          ? {
              ...prev,
              displayName: cleanName,
              staffId: profileStaffId || undefined,
            }
          : prev
      );
      setShowProfileModal(false);
      showToast('อัปเดตข้อมูลโปรไฟล์และการเชื่อมโยงรายชื่อเรียบร้อยแล้ว');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'ไม่สามารถบันทึกโปรไฟล์ได้');
    } finally {
      setProfileBusy(false);
    }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600 dark:bg-[#0B1120] dark:text-slate-300">
        กำลังเชื่อมต่อ Firebase Authentication...
      </div>
    );
  }

  if (!authUser || !authToken) {
    return (
      <AuthGate
        staff={activeUnit.staff}
        initialError={authInitError}
        themeMode={themeMode}
        onCycleTheme={handleCycleTheme}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const allNavItems: Array<{ id: ActiveTab; label: string }> = [
    { id: 'roster', label: 'ตารางเวรพยาบาล' },
    { id: 'portal', label: 'ดูเวรและขอเวร' },
    { id: 'realtime', label: 'แดชบอร์ดเรียลไทม์' },
    { id: 'analytics', label: 'วิเคราะห์ภาระงาน' },
    { id: 'pssuq', label: 'ประเมิน PSSUQ' },
    { id: 'admin', label: 'ผู้ดูแลระบบ' },
  ];

  const navItems = allNavItems.filter((item) => canAccessTab(authUser.role, item.id));
  const currentTab: ActiveTab = canAccessTab(authUser.role, activeTab)
    ? activeTab
    : getDefaultTabForRole(authUser.role);
  const roleMeta = ROLE_META[authUser.role];
  const canUseLineDrawer = authUser.role !== 'user';

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      {/* Clean 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs dark:border-slate-800 dark:bg-[#0F172A]/95">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-6 px-4 sm:px-6">
          {/* Zone 1: Single-line Brand Wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab(getDefaultTabForRole(authUser.role))}
            className="shrink-0 whitespace-nowrap font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white"
          >
            NurseAI-ER
          </button>

          {/* Zone 2: Role-Filtered Single-Line Navigation Links */}
          <nav className="flex items-center gap-5 overflow-x-auto sm:gap-7" aria-label="เมนูหลัก">
            {navItems.map((item) => {
              const isActive = currentTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative h-14 shrink-0 whitespace-nowrap text-sm font-medium transition-colors ${
                    isActive
                      ? 'text-teal-700 dark:text-teal-400'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100'
                  }`}
                >
                  {item.label}
                  {isActive && (
                    <span className="absolute right-0 bottom-0 left-0 h-0.5 bg-teal-700 dark:bg-teal-400" />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Active Role Badge, Account Actions & Logout */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden items-center gap-2 md:flex">
              <span
                className={`inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-1 text-[11px] font-semibold ${roleMeta.badgeClass}`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {roleMeta.shortLabel}
              </span>
              <span className="max-w-[150px] truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                {authUser.displayName}
              </span>
            </div>

            <button
              type="button"
              onClick={() => {
                setProfileErr(null);
                setProfileDisplayName(authUser.displayName);
                setProfileStaffId(authUser.staffId || '');
                setShowProfileModal(true);
              }}
              title="ผูกชื่อกับตารางเวร / แก้ไขชื่อแสดงผล"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <UserCheck className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">ออกจากระบบ</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
        {statusBanner && currentTab !== 'roster' && (
          <div
            role="status"
            className="mb-4 flex items-center justify-between rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs font-medium text-teal-900 dark:border-teal-800/70 dark:bg-teal-950/50 dark:text-teal-200"
          >
            <span>{statusBanner}</span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="ml-4 text-teal-700 hover:text-teal-900 dark:text-teal-300 dark:hover:text-white"
            >
              ปิด
            </button>
          </div>
        )}

        {currentTab === 'roster' && (
          <RosterView
            units={units}
            activeUnit={activeUnit}
            activeMonth={activeMonth}
            oa={oa}
            currentUser={authUser}
            authToken={authToken}
            canUndo={undoStack.length > 0}
            canRedo={redoStack.length > 0}
            hasUnsavedChanges={hasUnsavedChanges}
            themeMode={themeMode}
            onSelectUnit={handleSelectUnit}
            onCreateUnit={handleCreateUnit}
            onRenameUnit={handleRenameUnit}
            onExportUnitJSON={handleExportUnitJSON}
            onImportUnitJSON={handleImportUnitJSON}
            onSelectMonth={handleSelectMonth}
            onUpdateCell={handleUpdateCell}
            onUpdateStaff={handleUpdateStaff}
            onUpdateCriteria={handleUpdateCriteria}
            onAutoFillRemaining={handleAutoFillRemaining}
            onUndo={handleUndo}
            onRedo={handleRedo}
            onSave={handleSave}
            onToggleMonthApproval={handleToggleMonthApproval}
            onToggleChecklist={handleToggleChecklist}
            onCycleTheme={handleCycleTheme}
            statusBanner={statusBanner}
          />
        )}

        {currentTab === 'portal' && (
          <UserPortalView
            currentUser={authUser}
            activeUnit={activeUnit}
            activeMonth={activeMonth}
            criteria={activeUnit.criteria}
            shiftRequests={shiftRequests}
            shiftSwaps={shiftSwaps}
            onSelectMonth={handleSelectMonth}
            onCreateShiftRequest={handleCreateShiftRequest}
            onCancelShiftRequest={handleCancelShiftRequest}
            onReviewShiftRequest={handleReviewShiftRequest}
            onApplyAllApprovedRequests={handleApplyAllApprovedRequests}
            onCreateShiftSwap={handleCreateShiftSwap}
            onSchedulerExecuteSwap={handleSchedulerExecuteSwap}
            onApproverDecideSwap={handleApproverDecideSwap}
          />
        )}

        {currentTab === 'realtime' && (
          <RealTimeDashboardView
            staff={activeUnit.staff}
            activeMonth={activeMonth}
            criteria={activeUnit.criteria}
            patients={patients}
            lineNotifyState={lineNotifyState}
            authToken={authToken}
            canOperate={canAdjustRealtimeOperations(authUser.role)}
            onUpdatePatients={setPatients}
            onUpdateCriteria={handleUpdateCriteria}
            onCallInStaff={handleCallInStaff}
            onMarkSuddenLeave={handleMarkSuddenLeave}
            onOpenLineDrawer={openLineDrawer}
            onCreateLineDraft={(eventType, title, message, contextMetadata) =>
              createLineDraftInternal(eventType, title, message, contextMetadata, true)
            }
          />
        )}

        {currentTab === 'analytics' && (
          <AnalyticsView
            activeUnit={activeUnit}
            unitName={activeUnit.name}
            staff={activeUnit.staff}
            criteria={activeUnit.criteria}
            activeMonth={activeMonth}
            oa={oa}
            unplannedEvents={unplannedEvents}
            onLogUnplannedEvent={handleLogUnplannedEvent}
            onAutoReplaceEvent={handleAutoReplaceEvent}
          />
        )}

        {currentTab === 'pssuq' && (
          <PSSUQView submissions={pssuqSubmissions} onSubmitSurvey={handleSubmitPSSUQ} />
        )}

        {currentTab === 'admin' && canManageAuthAdmin(authUser.role) && (
          <AdminView currentUser={authUser} staff={activeUnit.staff} />
        )}
      </main>

      {/* Quiet Institutional Footer */}
      <footer className="border-t border-slate-200 bg-white py-4 dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2 px-4 text-xs text-slate-500 sm:px-6 dark:text-slate-400">
          <span>
            แผนกอุบัติเหตุและฉุกเฉิน โรงพยาบาลบุรีรัมย์ · เขตบริการสุขภาพที่ 9
          </span>
          <span>
            โครงการวิจัยการพัฒนาโปรแกรมการจัดอัตรากำลังบุคลากรทางการพยาบาลแบบเรียลไทม์โดยใช้ปัญญาประดิษฐ์
          </span>
        </div>
      </footer>

      {/* Profile & Staff Linkage Modal */}
      {showProfileModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-[1px]"
          onClick={() => setShowProfileModal(false)}
        >
          <form
            onSubmit={handleSaveProfileLink}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xl dark:border-slate-700 dark:bg-[#111827]"
          >
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                ข้อมูลโปรไฟล์และการเชื่อมโยงรายชื่อ ({authUser.email || authUser.username})
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {roleMeta.shortLabel}
              </p>
            </div>

            {profileErr && (
              <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                {profileErr}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                ชื่อ–นามสกุลที่แสดงในระบบ
              </label>
              <input
                type="text"
                required
                value={profileDisplayName}
                onChange={(e) => setProfileDisplayName(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                เชื่อมโยงกับรายชื่อบุคลากรในตารางเวร
              </label>
              <select
                value={profileStaffId}
                onChange={(e) => setProfileStaffId(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="">-- ไม่ผูกกับรายชื่อ --</option>
                {activeUnit.staff
                  .filter((s) => s.active)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatStaffShortName(s)} ({s.profession})
                    </option>
                  ))}
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowProfileModal(false)}
                className="h-9 rounded-lg border border-slate-200 px-3.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
              >
                ยกเลิก
              </button>
              <button
                type="submit"
                disabled={profileBusy}
                className="h-9 rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white hover:bg-teal-800 disabled:opacity-60"
              >
                {profileBusy ? 'กำลังบันทึก...' : 'บันทึกโปรไฟล์'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Global Side-Edge Launcher for LineNotifyIntegration Drawer (Operational Levels 2-4) */}
      {canUseLineDrawer && (
        <>
          <button
            type="button"
            onClick={() =>
              openLineDrawer(lineNotifyState.drafts.length > 0 ? 'drafts' : 'chat')
            }
            aria-label="เปิดลิ้นชัก LineNotifyIntegration กลุ่ม LINE พยาบาล"
            className="fixed right-0 top-1/2 z-40 flex -translate-y-1/2 flex-col items-center gap-1.5 rounded-l-xl border border-r-0 border-slate-200 bg-white px-2.5 py-3 text-slate-800 shadow-lg transition-transform hover:-translate-x-0.5 dark:border-slate-700 dark:bg-[#111827] dark:text-slate-100"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#06C755] text-white">
              <MessageSquare className="h-3.5 w-3.5" />
            </span>
            <span className="text-[10px] font-semibold tracking-tight">LINE</span>
            {lineNotifyState.drafts.length > 0 && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-red-600 px-1 font-mono text-[10px] font-bold tabular-nums text-white">
                {lineNotifyState.drafts.length}
              </span>
            )}
          </button>

          <LineNotifyDrawer
            key={isLineDrawerOpen ? `open-${lineDrawerTab}` : 'closed'}
            isOpen={isLineDrawerOpen}
            onClose={() => setIsLineDrawerOpen(false)}
            state={lineNotifyState}
            memberCount={activeUnit.staff.filter((s) => s.active).length}
            initialTab={lineDrawerTab}
            authToken={authToken}
            onUpdateDraft={handleUpdateLineDraft}
            onDiscardDraft={handleDiscardLineDraft}
            onConfirmSendDraft={handleConfirmSendLineDraft}
            onCreateCustomDraft={(eventType, title, message) =>
              createLineDraftInternal(eventType, title, message, undefined, true)
            }
            onUpdateSettings={handleUpdateLineSettings}
            onClearMessages={handleClearLineMessages}
          />
        </>
      )}
    </div>
  );
}
