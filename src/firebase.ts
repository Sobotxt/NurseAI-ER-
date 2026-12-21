import { getApp, getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getFirestore,
  initializeFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type DocumentData,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';
import type {
  AuthAuditEntry,
  AuthRole,
  AuthUser,
  MonthRecord,
  RoleInvite,
  ShiftRequest,
  ShiftSwapRequest,
  UnitWorkspace,
} from './types/staffing';
import { THAI_MONTHS_SHORT } from './utils/optimizer';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'ifree4guy@gmail.com';
export const BOOTSTRAPPED_ADMIN_EMAILS = [
  'ifree4guy@gmail.com',
  'patcharapong502@gmail.com',
] as const;

export function isBootstrappedOwnerEmail(email?: string | null): boolean {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) return false;
  return BOOTSTRAPPED_ADMIN_EMAILS.some((ownerEmail) => ownerEmail === normalized);
}

// Synced verbatim with firebase-blueprint.json constraints
export const BLUEPRINT_LIMITS = {
  ID_PATTERN: /^[a-zA-Z0-9_-]+$/,
  EMAIL_PATTERN: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  MONTH_KEY_PATTERN: /^[0-9]{4}-[0-9]{2}$/,
  ID_MAX: 128,
  STAFF_ID_MAX: 64,
  EMAIL_MAX: 160,
  DISPLAY_NAME_MAX: 120,
  LABEL_MAX: 64,
  PHOTO_URL_MAX: 500,
  REASON_MAX: 500,
  NOTE_MAX: 300,
  ACTION_MAX: 100,
  DETAIL_MAX: 300,
  UNIT_NAME_MAX: 120,
  STAFF_LIST_MAX: 150,
} as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);

function initFirestoreSafely(): Firestore {
  try {
    return initializeFirestore(
      app,
      {
        experimentalForceLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

export const db = initFirestoreSafely();
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!firebaseConfig.projectId || !firebaseConfig.firestoreDatabaseId) {
    console.error('Please check your Firebase configuration.');
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return;
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await getDocFromServer(doc(db, 'test', 'connection'));
      return;
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      const isOfflineErr =
        msg.includes('the client is offline') || msg.includes('unavailable');
      if (!isOfflineErr) {
        // Reaching server and receiving permission-denied confirms live connectivity
        return;
      }
      if (attempt === 0) {
        await new Promise((resolve) => setTimeout(resolve, 1500));
      } else {
        console.error('Please check your Firebase configuration.');
      }
    }
  }
}
void testConnection();

export function formatThaiDateTimeLabel(date = new Date()): string {
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${date.getDate()} ${THAI_MONTHS_SHORT[date.getMonth()]} ${date.getFullYear() + 543} · ${hh}:${mm} น.`;
}

export function clampStr(val: string | undefined | null, maxLen: number): string {
  if (!val) return '';
  return val.trim().slice(0, maxLen);
}

export function sanitizeIdSegment(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_');
  return (cleaned || `id_${Date.now()}`).slice(0, BLUEPRINT_LIMITS.ID_MAX);
}

/**
 * Recursively strips `undefined` values so Firestore receives clean maps/lists
 * without violating strict schema key checks or throwing on undefined fields.
 */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function mapDocToAuthUser(id: string, data: DocumentData): AuthUser {
  const email = typeof data.email === 'string' ? data.email : undefined;
  const isCoOwner = isBootstrappedOwnerEmail(email);
  return {
    id,
    username: String(email || id).split('@')[0],
    email,
    displayName: String(data.displayName || email || 'ผู้ใช้งาน'),
    role: isCoOwner ? 'admin' : ((data.role as AuthRole) || 'user'),
    staffId: typeof data.staffId === 'string' && data.staffId ? data.staffId : undefined,
    photoURL: typeof data.photoURL === 'string' && data.photoURL ? data.photoURL : undefined,
    active: isCoOwner ? true : data.active !== false,
    createdAt: String(data.createdAt || ''),
    lastLoginAt: typeof data.lastLoginAt === 'string' ? data.lastLoginAt : undefined,
  };
}

export async function writeAuditLog(
  actor: Pick<AuthUser, 'id' | 'email' | 'displayName' | 'role'>,
  action: string,
  detail: string
): Promise<void> {
  if (!auth.currentUser || !actor.email) return;
  const logId = sanitizeIdSegment(`aud_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const path = `audit_logs/${logId}`;
  try {
    await setDoc(doc(db, 'audit_logs', logId), {
      actorUid: auth.currentUser.uid,
      actorEmail: clampStr(actor.email.toLowerCase(), BLUEPRINT_LIMITS.EMAIL_MAX),
      actorName: clampStr(actor.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'ผู้ใช้งาน',
      actorRole: actor.role,
      action: clampStr(action, BLUEPRINT_LIMITS.ACTION_MAX) || 'ดำเนินการ',
      detail: clampStr(detail, BLUEPRINT_LIMITS.DETAIL_MAX) || action,
      timestamp: clampStr(formatThaiDateTimeLabel(), BLUEPRINT_LIMITS.LABEL_MAX),
      createdAtTs: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resolveOrCreateUserProfile(
  firebaseUser: User,
  preferredStaffId?: string
): Promise<AuthUser> {
  const uid = firebaseUser.uid;
  const email = (firebaseUser.email || '').trim().toLowerCase();
  const profilePath = `user_profiles/${uid}`;

  let snap;
  try {
    snap = await getDoc(doc(db, 'user_profiles', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, profilePath);
  }

  const nowLabel = clampStr(formatThaiDateTimeLabel(), BLUEPRINT_LIMITS.LABEL_MAX);

  const isBootstrappedAdminEmail = isBootstrappedOwnerEmail(email);

  if (snap.exists()) {
    const data = snap.data();
    const mapped = mapDocToAuthUser(uid, data);
    if (!mapped.active) {
      throw new Error('บัญชีผู้ใช้งานนี้ถูกระงับการใช้งานชั่วคราว กรุณาติดต่อผู้ดูแลระบบ');
    }

    const patch: Record<string, unknown> = {
      lastLoginAt: nowLabel,
      updatedAtTs: serverTimestamp(),
    };
    const storedRole = data.role as AuthRole | undefined;
    const storedActive = data.active !== false;
    if (isBootstrappedAdminEmail && (storedRole !== 'admin' || !storedActive)) {
      patch.role = 'admin';
      patch.active = true;
    }
    if (firebaseUser.photoURL) {
      patch.photoURL = clampStr(firebaseUser.photoURL, BLUEPRINT_LIMITS.PHOTO_URL_MAX);
    }
    if (preferredStaffId && !mapped.staffId) {
      patch.staffId = clampStr(preferredStaffId, BLUEPRINT_LIMITS.STAFF_ID_MAX);
      mapped.staffId = String(patch.staffId);
    }

    try {
      await updateDoc(doc(db, 'user_profiles', uid), patch);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, profilePath);
    }

    if (isBootstrappedAdminEmail && (storedRole !== 'admin' || !storedActive)) {
      await writeAuditLog(
        mapped,
        'ยกระดับสิทธิ์ Owner ร่วมอัตโนมัติ',
        `${email} ได้รับสิทธิ์ผู้ดูแลระบบสูงสุด (Owner ร่วม · ระดับ 4)`
      ).catch(() => {});
    }

    return {
      ...mapped,
      lastLoginAt: nowLabel,
      photoURL: (patch.photoURL as string | undefined) || mapped.photoURL,
    };
  }

  // First-time sign-in: check for a pre-assigned role invitation matching this verified Google email
  let matchedInvite: (RoleInvite & { id: string }) | null = null;

  if (!isBootstrappedAdminEmail && email) {
    try {
      const q = query(
        collection(db, 'role_invites'),
        where('email', '==', email),
        limit(1)
      );
      const inviteSnap = await getDocs(q);
      if (!inviteSnap.empty) {
        const d = inviteSnap.docs[0];
        const invData = d.data();
        matchedInvite = {
          id: d.id,
          email: String(invData.email || email),
          displayName: String(invData.displayName || ''),
          role: (invData.role as AuthRole) || 'user',
          staffId: typeof invData.staffId === 'string' ? invData.staffId : undefined,
          createdByUid: String(invData.createdByUid || ''),
          createdAt: String(invData.createdAt || ''),
        };
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'role_invites');
    }
  }

  const assignedRole: AuthRole = isBootstrappedAdminEmail
    ? 'admin'
    : matchedInvite?.role || 'user';
  const resolvedDisplayName =
    clampStr(
      matchedInvite?.displayName || firebaseUser.displayName || email.split('@')[0],
      BLUEPRINT_LIMITS.DISPLAY_NAME_MAX
    ) || 'ผู้ใช้งานใหม่';
  const resolvedStaffId = clampStr(
    preferredStaffId || matchedInvite?.staffId,
    BLUEPRINT_LIMITS.STAFF_ID_MAX
  );

  const newProfilePayload: Record<string, unknown> = {
    uid,
    email: clampStr(email, BLUEPRINT_LIMITS.EMAIL_MAX),
    displayName: resolvedDisplayName,
    role: assignedRole,
    active: true,
    createdAt: nowLabel,
    lastLoginAt: nowLabel,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  };

  if (resolvedStaffId) {
    newProfilePayload.staffId = resolvedStaffId;
  }
  if (firebaseUser.photoURL) {
    newProfilePayload.photoURL = clampStr(firebaseUser.photoURL, BLUEPRINT_LIMITS.PHOTO_URL_MAX);
  }
  if (matchedInvite?.id) {
    newProfilePayload.inviteId = matchedInvite.id;
  }

  try {
    await setDoc(doc(db, 'user_profiles', uid), newProfilePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, profilePath);
  }

  if (matchedInvite?.id) {
    try {
      await deleteDoc(doc(db, 'role_invites', matchedInvite.id));
    } catch {
      // Non-blocking cleanup after invite claim
    }
  }

  const createdUser = mapDocToAuthUser(uid, newProfilePayload);
  await writeAuditLog(
    createdUser,
    isBootstrappedAdminEmail ? 'ตั้งค่าบัญชีผู้ดูแลระบบครั้งแรก' : 'ลงทะเบียนเข้าใช้งานผ่าน Google',
    `${createdUser.email} เข้าใช้งานครั้งแรกในสิทธิ์ ${createdUser.role}`
  ).catch(() => {});

  return createdUser;
}

export async function updateOwnUserProfile(
  uid: string,
  patch: { displayName?: string; staffId?: string }
): Promise<void> {
  const path = `user_profiles/${uid}`;
  const payload: Record<string, unknown> = {
    updatedAtTs: serverTimestamp(),
  };
  if (patch.displayName !== undefined) {
    payload.displayName =
      clampStr(patch.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || 'ผู้ใช้งาน';
  }
  if (patch.staffId !== undefined) {
    payload.staffId = clampStr(patch.staffId, BLUEPRINT_LIMITS.STAFF_ID_MAX);
  }
  try {
    await updateDoc(doc(db, 'user_profiles', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminFetchUsersAndLogs(): Promise<{
  users: AuthUser[];
  invites: RoleInvite[];
  auditLogs: AuthAuditEntry[];
}> {
  const users: AuthUser[] = [];
  const invites: RoleInvite[] = [];
  const auditLogs: AuthAuditEntry[] = [];

  try {
    const usersSnap = await getDocs(
      query(collection(db, 'user_profiles'), orderBy('createdAtTs', 'desc'), limit(100))
    );
    for (const d of usersSnap.docs) {
      users.push(mapDocToAuthUser(d.id, d.data()));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'user_profiles');
  }

  try {
    const invSnap = await getDocs(
      query(collection(db, 'role_invites'), orderBy('createdAtTs', 'desc'), limit(100))
    );
    for (const d of invSnap.docs) {
      const data = d.data();
      invites.push({
        id: d.id,
        email: String(data.email || ''),
        displayName: String(data.displayName || ''),
        role: (data.role as AuthRole) || 'user',
        staffId: typeof data.staffId === 'string' && data.staffId ? data.staffId : undefined,
        createdByUid: String(data.createdByUid || ''),
        createdAt: String(data.createdAt || ''),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'role_invites');
  }

  try {
    const logsSnap = await getDocs(
      query(collection(db, 'audit_logs'), orderBy('createdAtTs', 'desc'), limit(60))
    );
    for (const d of logsSnap.docs) {
      const data = d.data();
      auditLogs.push({
        id: d.id,
        timestamp: String(data.timestamp || ''),
        actorUsername: String(data.actorEmail || data.actorUid || ''),
        actorName: String(data.actorName || ''),
        actorRole: (data.actorRole as AuthRole) || 'user',
        action: String(data.action || ''),
        detail: String(data.detail || ''),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'audit_logs');
  }

  return { users, invites, auditLogs };
}

export async function adminCreateRoleInvite(
  actor: AuthUser,
  input: { email: string; displayName: string; role: AuthRole; staffId?: string }
): Promise<RoleInvite> {
  const emailClean = clampStr(input.email.toLowerCase(), BLUEPRINT_LIMITS.EMAIL_MAX);
  const inviteId = sanitizeIdSegment(
    `inv_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const path = `role_invites/${inviteId}`;
  const nowLabel = clampStr(formatThaiDateTimeLabel(), BLUEPRINT_LIMITS.LABEL_MAX);

  const payload: Record<string, unknown> = {
    email: emailClean,
    displayName: clampStr(input.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || emailClean,
    role: input.role,
    createdByUid: auth.currentUser?.uid || actor.id,
    createdAt: nowLabel,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  };
  if (input.staffId) {
    payload.staffId = clampStr(input.staffId, BLUEPRINT_LIMITS.STAFF_ID_MAX);
  }

  try {
    await setDoc(doc(db, 'role_invites', inviteId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  await writeAuditLog(
    actor,
    'กำหนดสิทธิ์ล่วงหน้าตามอีเมล',
    `เชิญ ${emailClean} (${payload.displayName}) สิทธิ์ ${input.role}`
  ).catch(() => {});

  return {
    id: inviteId,
    email: emailClean,
    displayName: String(payload.displayName),
    role: input.role,
    staffId: input.staffId || undefined,
    createdByUid: String(payload.createdByUid),
    createdAt: nowLabel,
  };
}

export async function adminDeleteRoleInvite(actor: AuthUser, invite: RoleInvite): Promise<void> {
  const path = `role_invites/${invite.id}`;
  try {
    await deleteDoc(doc(db, 'role_invites', invite.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await writeAuditLog(
    actor,
    'ยกเลิกคำเชิญกำหนดสิทธิ์',
    `ยกเลิกคำเชิญของ ${invite.email} (${invite.role})`
  ).catch(() => {});
}

export async function adminUpdateUserProfile(
  actor: AuthUser,
  target: AuthUser,
  patch: { role?: AuthRole; active?: boolean; staffId?: string; displayName?: string }
): Promise<void> {
  const path = `user_profiles/${target.id}`;
  const payload: Record<string, unknown> = {
    updatedAtTs: serverTimestamp(),
  };
  if (patch.role !== undefined) payload.role = patch.role;
  if (patch.active !== undefined) payload.active = patch.active;
  if (patch.staffId !== undefined) {
    payload.staffId = clampStr(patch.staffId, BLUEPRINT_LIMITS.STAFF_ID_MAX);
  }
  if (patch.displayName !== undefined) {
    payload.displayName =
      clampStr(patch.displayName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) || target.displayName;
  }

  try {
    await updateDoc(doc(db, 'user_profiles', target.id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await writeAuditLog(
    actor,
    'อัปเดตสิทธิ์/บัญชีผู้ใช้',
    `อัปเดต ${target.email || target.displayName}: role=${patch.role ?? target.role}, active=${patch.active ?? target.active}`
  ).catch(() => {});
}

export async function adminDeleteUserProfile(actor: AuthUser, target: AuthUser): Promise<void> {
  const path = `user_profiles/${target.id}`;
  try {
    await deleteDoc(doc(db, 'user_profiles', target.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  await writeAuditLog(
    actor,
    'ลบบัญชีผู้ใช้งาน',
    `ลบบัญชี ${target.email || target.displayName} (${target.role})`
  ).catch(() => {});
}

// =========================================================================
// Shared Workspaces & Monthly Roster Persistence
// =========================================================================
export async function syncWorkspaceUnitToFirestore(unit: UnitWorkspace): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const unitId = sanitizeIdSegment(unit.id);
  const unitRef = doc(db, 'workspaces', unitId);
  const unitPath = `workspaces/${unitId}`;

  const boundedStaff = stripUndefinedDeep(unit.staff.slice(0, BLUEPRINT_LIMITS.STAFF_LIST_MAX));
  const cleanCriteria = stripUndefinedDeep(unit.criteria);

  try {
    const existingSnap = await getDoc(unitRef);
    if (existingSnap.exists()) {
      await updateDoc(unitRef, {
        name: clampStr(unit.name, BLUEPRINT_LIMITS.UNIT_NAME_MAX) || 'หน่วยงาน ER',
        staff: boundedStaff,
        criteria: cleanCriteria,
        updatedByUid: uid,
        updatedAtTs: serverTimestamp(),
      });
    } else {
      await setDoc(unitRef, {
        id: unitId,
        name: clampStr(unit.name, BLUEPRINT_LIMITS.UNIT_NAME_MAX) || 'หน่วยงาน ER',
        staff: boundedStaff,
        criteria: cleanCriteria,
        updatedByUid: uid,
        createdAtTs: serverTimestamp(),
        updatedAtTs: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, unitPath);
  }
}

export async function syncWorkspaceMonthToFirestore(
  unitIdRaw: string,
  month: MonthRecord,
  mode: 'schedule' | 'approval' | 'full' = 'schedule'
): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const unitId = sanitizeIdSegment(unitIdRaw);
  const monthKey = sanitizeIdSegment(month.key);
  const monthRef = doc(db, 'workspaces', unitId, 'months', monthKey);
  const monthPath = `workspaces/${unitId}/months/${monthKey}`;

  // Convert numeric day keys in schedule map to string keys for Firestore native map
  const cleanSchedule: Record<string, Record<string, unknown>> = {};
  for (const [staffId, daysMap] of Object.entries(month.schedule || {})) {
    const cleanDays: Record<string, unknown> = {};
    for (const [dKey, cell] of Object.entries(daysMap || {})) {
      if (cell && cell.code) {
        cleanDays[String(dKey)] = stripUndefinedDeep(cell);
      }
    }
    if (Object.keys(cleanDays).length > 0) {
      cleanSchedule[staffId] = cleanDays;
    }
  }

  try {
    const existingSnap = await getDoc(monthRef);
    if (existingSnap.exists()) {
      if (mode === 'approval') {
        await updateDoc(monthRef, {
          approval: stripUndefinedDeep(month.approval || { status: 'draft' }),
          updatedByUid: uid,
          updatedAtTs: serverTimestamp(),
        });
      } else {
        await updateDoc(monthRef, {
          schedule: cleanSchedule,
          savedAt: clampStr(month.savedAt || formatThaiDateTimeLabel(), BLUEPRINT_LIMITS.LABEL_MAX),
          checklistDone: stripUndefinedDeep(month.checklistDone || {}),
          updatedByUid: uid,
          updatedAtTs: serverTimestamp(),
        });
      }
    } else {
      await setDoc(monthRef, {
        key: monthKey,
        yearBE: month.yearBE,
        monthIndex: month.monthIndex,
        schedule: cleanSchedule,
        savedAt: clampStr(month.savedAt || formatThaiDateTimeLabel(), BLUEPRINT_LIMITS.LABEL_MAX),
        checklistDone: stripUndefinedDeep(month.checklistDone || {}),
        ...(month.approval ? { approval: stripUndefinedDeep(month.approval) } : {}),
        updatedByUid: uid,
        createdAtTs: serverTimestamp(),
        updatedAtTs: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, monthPath);
  }
}

export async function loadWorkspacesFromFirestore(): Promise<UnitWorkspace[]> {
  try {
    const wsSnap = await getDocs(query(collection(db, 'workspaces'), limit(20)));
    const result: UnitWorkspace[] = [];
    for (const d of wsSnap.docs) {
      const data = d.data();
      const monthsSnap = await getDocs(
        query(collection(db, 'workspaces', d.id, 'months'), limit(36))
      );
      const months: Record<string, MonthRecord> = {};
      for (const md of monthsSnap.docs) {
        const mData = md.data();
        const convertedSchedule: MonthRecord['schedule'] = {};
        const rawSched = (mData.schedule || {}) as Record<string, Record<string, unknown>>;
        for (const [staffId, dayEntries] of Object.entries(rawSched)) {
          const row: Record<number, any> = {};
          for (const [dayKey, cellVal] of Object.entries(dayEntries || {})) {
            const dayNum = Number.parseInt(dayKey, 10);
            if (!Number.isNaN(dayNum)) {
              row[dayNum] = cellVal;
            }
          }
          convertedSchedule[staffId] = row;
        }
        months[md.id] = {
          key: String(mData.key || md.id),
          yearBE: Number(mData.yearBE) || 2569,
          monthIndex: Number(mData.monthIndex) || 0,
          schedule: convertedSchedule,
          savedAt: String(mData.savedAt || 'ยังไม่บันทึก'),
          checklistDone: (mData.checklistDone || {}) as Record<string, boolean>,
          approval: mData.approval as MonthRecord['approval'] | undefined,
        };
      }
      result.push({
        id: String(data.id || d.id),
        name: String(data.name || 'หน่วยงาน ER'),
        staff: Array.isArray(data.staff) ? data.staff : [],
        criteria: data.criteria,
        months,
      });
    }
    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'workspaces');
  }
}

// =========================================================================
// Shift Requests & Shift Swaps Firestore Operations
// =========================================================================
export async function createShiftRequestInFirestore(req: ShiftRequest): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const reqId = sanitizeIdSegment(req.id);
  const path = `shift_requests/${reqId}`;
  const payload = stripUndefinedDeep({
    ...req,
    id: reqId,
    unitId: sanitizeIdSegment(req.unitId),
    ownerUid: uid,
    staffName: clampStr(req.staffName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    reason: clampStr(req.reason, BLUEPRINT_LIMITS.REASON_MAX) || 'คำขอเวรล่วงหน้า',
    createdAt: clampStr(req.createdAt, BLUEPRINT_LIMITS.LABEL_MAX),
    status: 'pending' as const,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'shift_requests', reqId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShiftRequestInFirestore(
  requestId: string,
  patch: {
    status?: 'approved' | 'rejected';
    reviewedAt?: string;
    reviewedByUid?: string;
    reviewerNote?: string;
    appliedToSchedule?: boolean;
  }
): Promise<void> {
  const reqId = sanitizeIdSegment(requestId);
  const path = `shift_requests/${reqId}`;
  const payload = stripUndefinedDeep({
    ...patch,
    ...(patch.reviewedAt ? { reviewedAt: clampStr(patch.reviewedAt, BLUEPRINT_LIMITS.LABEL_MAX) } : {}),
    ...(patch.reviewerNote ? { reviewerNote: clampStr(patch.reviewerNote, BLUEPRINT_LIMITS.NOTE_MAX) } : {}),
    updatedAtTs: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'shift_requests', reqId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteShiftRequestInFirestore(requestId: string): Promise<void> {
  const reqId = sanitizeIdSegment(requestId);
  const path = `shift_requests/${reqId}`;
  try {
    await deleteDoc(doc(db, 'shift_requests', reqId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createShiftSwapInFirestore(swap: ShiftSwapRequest): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const swapId = sanitizeIdSegment(swap.id);
  const path = `shift_swaps/${swapId}`;
  const payload = stripUndefinedDeep({
    ...swap,
    id: swapId,
    unitId: sanitizeIdSegment(swap.unitId),
    ownerUid: uid,
    requesterName: clampStr(swap.requesterName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    targetName: clampStr(swap.targetName, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX),
    reason: clampStr(swap.reason, BLUEPRINT_LIMITS.REASON_MAX) || 'ขอแลกเวร',
    createdAt: clampStr(swap.createdAt, BLUEPRINT_LIMITS.LABEL_MAX),
    status: 'pending_peer' as const,
    createdAtTs: serverTimestamp(),
    updatedAtTs: serverTimestamp(),
  });
  try {
    await setDoc(doc(db, 'shift_swaps', swapId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateShiftSwapInFirestore(
  swapIdRaw: string,
  patch: Partial<ShiftSwapRequest>
): Promise<void> {
  const swapId = sanitizeIdSegment(swapIdRaw);
  const path = `shift_swaps/${swapId}`;
  const payload = stripUndefinedDeep({
    ...patch,
    ...(patch.acceptedBy ? { acceptedBy: clampStr(patch.acceptedBy, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) } : {}),
    ...(patch.acceptedAt ? { acceptedAt: clampStr(patch.acceptedAt, BLUEPRINT_LIMITS.LABEL_MAX) } : {}),
    ...(patch.approvedBy ? { approvedBy: clampStr(patch.approvedBy, BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) } : {}),
    ...(patch.approvedAt ? { approvedAt: clampStr(patch.approvedAt, BLUEPRINT_LIMITS.LABEL_MAX) } : {}),
    ...(patch.note ? { note: clampStr(patch.note, BLUEPRINT_LIMITS.NOTE_MAX) } : {}),
    updatedAtTs: serverTimestamp(),
  });
  try {
    await updateDoc(doc(db, 'shift_swaps', swapId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
