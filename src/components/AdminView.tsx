import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  MailPlus,
  RefreshCw,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import type {
  AuthAuditEntry,
  AuthRole,
  AuthUser,
  RoleInvite,
  StaffMember,
} from '../types/staffing';
import { ROLE_LIST, ROLE_META } from '../utils/rbac';
import { formatStaffShortName } from '../utils/optimizer';
import {
  adminCreateRoleInvite,
  adminDeleteRoleInvite,
  adminDeleteUserProfile,
  adminFetchUsersAndLogs,
  adminUpdateUserProfile,
  BLUEPRINT_LIMITS,
  BOOTSTRAPPED_ADMIN_EMAILS,
  isBootstrappedOwnerEmail,
} from '../firebase';

interface AdminViewProps {
  currentUser: AuthUser;
  staff: StaffMember[];
}

export const AdminView: React.FC<AdminViewProps> = ({ currentUser, staff }) => {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [invites, setInvites] = useState<RoleInvite[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuthAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Pre-assigned email invite form
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteDisplayName, setInviteDisplayName] = useState('');
  const [inviteRole, setInviteRole] = useState<AuthRole>('scheduler');
  const [inviteStaffId, setInviteStaffId] = useState('');
  const [creating, setCreating] = useState(false);

  const [busyId, setBusyId] = useState<string | null>(null);

  const activeStaff = useMemo(() => staff.filter((s) => s.active), [staff]);

  const fetchAdminData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const data = await adminFetchUsersAndLogs();
      setUsers(data.users);
      setInvites(data.invites);
      setAuditLogs(data.auditLogs);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'ไม่สามารถโหลดข้อมูลผู้ใช้งานจาก Firestore ได้'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAdminData();
  }, [fetchAdminData]);

  const roleCounts = useMemo(() => {
    const counts: Record<AuthRole, number> = {
      user: 0,
      scheduler: 0,
      approver: 0,
      admin: 0,
    };
    for (const u of users) {
      counts[u.role] = (counts[u.role] || 0) + 1;
    }
    return counts;
  }, [users]);

  const handleSelectStaffForInvite = (staffId: string) => {
    setInviteStaffId(staffId);
    const matched = activeStaff.find((s) => s.id === staffId);
    if (matched && !inviteDisplayName.trim()) {
      setInviteDisplayName(formatStaffShortName(matched));
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setFeedbackMsg(null);

    const cleanEmail = inviteEmail.trim().toLowerCase();
    const cleanName = inviteDisplayName.trim();

    if (!BLUEPRINT_LIMITS.EMAIL_PATTERN.test(cleanEmail) || cleanEmail.length > BLUEPRINT_LIMITS.EMAIL_MAX) {
      setErrorMsg('กรุณากรอกอีเมล Google ที่ถูกต้อง');
      return;
    }
    if (isBootstrappedOwnerEmail(cleanEmail)) {
      setErrorMsg(`อีเมล ${cleanEmail} เป็นบัญชี Owner ระบบ (ระดับ 4) อัตโนมัติอยู่แล้ว สามารถเข้าสู่ระบบด้วย Google ได้ทันที`);
      return;
    }
    if (!cleanName || cleanName.length > BLUEPRINT_LIMITS.DISPLAY_NAME_MAX) {
      setErrorMsg('กรุณาระบุชื่อ–นามสกุลที่แสดง (ไม่เกิน 120 ตัวอักษร)');
      return;
    }

    setCreating(true);
    try {
      await adminCreateRoleInvite(currentUser, {
        email: cleanEmail,
        displayName: cleanName,
        role: inviteRole,
        staffId: inviteStaffId || undefined,
      });
      setInviteEmail('');
      setInviteDisplayName('');
      setInviteStaffId('');
      setFeedbackMsg(
        `กำหนดสิทธิ์ล่วงหน้าให้ ${cleanEmail} (${ROLE_META[inviteRole].shortLabel}) เรียบร้อยแล้ว`
      );
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถสร้างคำเชิญกำหนดสิทธิ์ได้');
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteInvite = async (invite: RoleInvite) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    setBusyId(invite.id);
    try {
      await adminDeleteRoleInvite(currentUser, invite);
      setFeedbackMsg(`ยกเลิกคำเชิญของ ${invite.email} เรียบร้อยแล้ว`);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถยกเลิกคำเชิญได้');
    } finally {
      setBusyId(null);
    }
  };

  const handleUpdateUser = async (
    target: AuthUser,
    patch: { role?: AuthRole; active?: boolean; staffId?: string },
    successText: string
  ) => {
    setErrorMsg(null);
    setFeedbackMsg(null);

    if (
      isBootstrappedOwnerEmail(target.email) &&
      ((patch.role !== undefined && patch.role !== 'admin') || patch.active === false)
    ) {
      setErrorMsg('ไม่สามารถลดระดับสิทธิ์หรือระงับใช้งานบัญชี Owner ระบบได้');
      return;
    }

    const activeAdminCount = users.filter((u) => u.role === 'admin' && u.active).length;
    const wouldRemoveLastAdmin =
      target.role === 'admin' &&
      target.active &&
      activeAdminCount <= 1 &&
      ((patch.role !== undefined && patch.role !== 'admin') || patch.active === false);

    if (wouldRemoveLastAdmin) {
      setErrorMsg('ต้องมีบัญชีผู้ดูแลระบบ (ระดับ 4) ที่เปิดใช้งานอย่างน้อย 1 บัญชีเสมอ');
      return;
    }

    setBusyId(target.id);
    try {
      await adminUpdateUserProfile(currentUser, target, patch);
      setFeedbackMsg(successText);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถอัปเดตข้อมูลบัญชีได้');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (target: AuthUser) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (isBootstrappedOwnerEmail(target.email)) {
      setErrorMsg('ไม่สามารถลบบัญชี Owner ระบบได้');
      return;
    }
    if (target.id === currentUser.id) {
      setErrorMsg('ไม่สามารถลบบัญชีที่กำลังเข้าสู่ระบบอยู่ได้');
      return;
    }
    setBusyId(target.id);
    try {
      await adminDeleteUserProfile(currentUser, target);
      setFeedbackMsg(`ลบบัญชี "${target.email || target.displayName}" ออกจากระบบเรียบร้อยแล้ว`);
      await fetchAdminData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'ไม่สามารถลบบัญชีได้');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F172A]">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-teal-400">
            <ShieldCheck className="h-4 w-4" />
            <span>ผู้ดูแลระบบ (Firebase RBAC ระดับ 4)</span>
          </div>
          <h1 className="mt-1 font-display text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            บริหารบัญชีผู้ใช้งานและระดับสิทธิ์ 4 ระดับ (Firestore)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            กำหนดสิทธิ์ล่วงหน้าด้วยอีเมล Google ปรับระดับสิทธิ์ (ระดับ 1–4) ผูกกับรายชื่อในตารางเวร ระงับใช้งาน และตรวจสอบ Audit Log
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              Owner ระบบ (สิทธิ์ระดับ 4 ถาวร):
            </span>
            {BOOTSTRAPPED_ADMIN_EMAILS.map((ownerEmail, idx) => (
              <span
                key={ownerEmail}
                className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-mono text-[11px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
              >
                {ownerEmail}
                <span className="font-sans text-[10px] text-emerald-700 dark:text-emerald-400">
                  ({idx === 0 ? 'Owner หลัก' : 'Owner ร่วม'})
                </span>
              </span>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={fetchAdminData}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          รีเฟรชข้อมูล
        </button>
      </div>

      {/* Role Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {ROLE_LIST.map((r) => (
          <div
            key={r.role}
            className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0F172A]"
          >
            <div className="flex items-center justify-between gap-2">
              <span
                className={`inline-flex rounded-md border px-2 py-0.5 text-[11px] font-semibold ${r.badgeClass}`}
              >
                ระดับ {r.level}
              </span>
              <span className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                {roleCounts[r.role]}
              </span>
            </div>
            <div className="mt-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
              {r.title}
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              {r.description}
            </p>
          </div>
        ))}
      </div>

      {errorMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {feedbackMsg && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {feedbackMsg}
          </span>
          <button type="button" onClick={() => setFeedbackMsg(null)} className="underline">
            ปิด
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left: Pre-Assign Role by Google Email */}
        <section className="space-y-5 rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-[#0F172A]">
          <div>
            <div className="mb-3 flex items-center gap-2">
              <MailPlus className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                กำหนดสิทธิ์ล่วงหน้าด้วยอีเมล Google
              </h2>
            </div>

            <form onSubmit={handleCreateInvite} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  ระดับสิทธิ์ Authentication
                </label>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as AuthRole)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  {ROLE_LIST.map((r) => (
                    <option key={r.role} value={r.role}>
                      {r.shortLabel} — {r.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  เชื่อมโยงกับรายชื่อบุคลากร (ถ้ามี)
                </label>
                <select
                  value={inviteStaffId}
                  onChange={(e) => handleSelectStaffForInvite(e.target.value)}
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                >
                  <option value="">-- ไม่ผูกกับรายชื่อ --</option>
                  {activeStaff.map((s) => (
                    <option key={s.id} value={s.id}>
                      {formatStaffShortName(s)} ({s.profession})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  อีเมล Google ของบุคลากร
                </label>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="nurse.er@gmail.com"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  ชื่อ–นามสกุลที่แสดง
                </label>
                <input
                  type="text"
                  required
                  value={inviteDisplayName}
                  onChange={(e) => setInviteDisplayName(e.target.value)}
                  placeholder="เช่น พว.กนกวรรณ หัวหน้าเวร"
                  className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                />
              </div>

              <button
                type="submit"
                disabled={creating}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-teal-700 px-4 text-xs font-semibold text-white transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <MailPlus className="h-4 w-4" />
                {creating ? 'กำลังบันทึก...' : 'บันทึกสิทธิ์ล่วงหน้า'}
              </button>
            </form>
          </div>

          {/* Pending Role Invites */}
          {invites.length > 0 && (
            <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
              <h3 className="mb-2 text-xs font-semibold text-slate-700 dark:text-slate-300">
                รอเข้าสู่ระบบครั้งแรก ({invites.length} อีเมล)
              </h3>
              <div className="space-y-2">
                {invites.map((inv) => (
                  <div
                    key={inv.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-slate-900 dark:text-slate-100">
                        {inv.displayName}
                      </div>
                      <div className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        {inv.email} · {ROLE_META[inv.role].shortLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => handleDeleteInvite(inv)}
                      title="ยกเลิกคำเชิญ"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Right: User Accounts Table */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-[#0F172A]">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                บัญชีผู้ใช้งานที่ลงทะเบียนผ่าน Firebase ({users.length} บัญชี)
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                ปรับระดับสิทธิ์ (1–4), เชื่อมโยงชื่อในตารางเวร หรือระงับ/เปิดใช้งานบัญชีได้ทันที
              </p>
            </div>
          </div>

          {users.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              {loading ? 'กำลังโหลดข้อมูลจาก Firestore...' : 'ยังไม่มีบัญชีผู้ใช้งาน'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const isBootstrappedOwner = isBootstrappedOwnerEmail(u.email);
                const isBusy = busyId === u.id;
                const roleMeta = ROLE_META[u.role];
                return (
                  <div key={u.id} className="space-y-2.5 py-3.5">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {u.displayName}
                          </span>
                          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {u.email || u.username}
                          </span>
                          <span
                            className={`inline-flex rounded border px-2 py-0.5 text-[10px] font-semibold ${roleMeta.badgeClass}`}
                          >
                            {roleMeta.shortLabel}
                          </span>
                          {isBootstrappedOwner && (
                            <span className="inline-flex rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                              {u.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAILS[0]
                                ? 'Owner ระบบ'
                                : 'Owner ร่วม'}
                            </span>
                          )}
                          {!u.active && (
                            <span className="rounded bg-red-100 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 dark:bg-red-950/60 dark:text-red-300">
                              ระงับใช้งาน
                            </span>
                          )}
                          {isSelf && (
                            <span className="rounded bg-teal-50 px-1.5 py-0.5 text-[10px] font-semibold text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
                              บัญชีปัจจุบัน
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>สร้างเมื่อ: {u.createdAt}</span>
                          {u.lastLoginAt && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>เข้าสู่ระบบล่าสุด: {u.lastLoginAt}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`ระดับสิทธิ์ของ ${u.email || u.displayName}`}
                          disabled={isBusy || isBootstrappedOwner}
                          title={
                            isBootstrappedOwner
                              ? 'บัญชี Owner ระบบได้รับสิทธิ์ระดับ 4 ถาวร'
                              : undefined
                          }
                          value={u.role}
                          onChange={(e) => {
                            const nextRole = e.target.value as AuthRole;
                            handleUpdateUser(
                              u,
                              { role: nextRole },
                              `เปลี่ยนสิทธิ์ของ ${u.displayName} เป็น ${ROLE_META[nextRole].shortLabel} แล้ว`
                            );
                          }}
                          className="h-8 rounded-lg border border-slate-200 bg-white px-2 text-xs font-medium text-slate-800 focus:border-teal-600 focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                        >
                          {ROLE_LIST.map((r) => (
                            <option key={r.role} value={r.role}>
                              ระดับ {r.level}: {r.title}
                            </option>
                          ))}
                        </select>

                        <select
                          aria-label={`เชื่อมโยงบุคลากรของ ${u.displayName}`}
                          disabled={isBusy}
                          value={u.staffId || ''}
                          onChange={(e) =>
                            handleUpdateUser(
                              u,
                              { staffId: e.target.value },
                              `อัปเดตการเชื่อมโยงบุคลากรของ ${u.displayName} แล้ว`
                            )
                          }
                          className="h-8 max-w-[170px] rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-700 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          <option value="">-- ไม่ผูกชื่อเวร --</option>
                          {activeStaff.map((s) => (
                            <option key={s.id} value={s.id}>
                              {formatStaffShortName(s)}
                            </option>
                          ))}
                        </select>

                        {!isSelf && !isBootstrappedOwner && (
                          <>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleUpdateUser(
                                  u,
                                  { active: !u.active },
                                  u.active
                                    ? `ระงับใช้งานบัญชี ${u.displayName} แล้ว`
                                    : `เปิดใช้งานบัญชี ${u.displayName} แล้ว`
                                )
                              }
                              title={u.active ? 'ระงับบัญชีชั่วคราว' : 'เปิดใช้งานบัญชี'}
                              className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2.5 text-xs font-medium ${
                                u.active
                                  ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-300'
                                  : 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-900/70 dark:bg-emerald-950/40 dark:text-emerald-300'
                              }`}
                            >
                              {u.active ? (
                                <>
                                  <UserX className="h-3.5 w-3.5" />
                                  <span>ระงับ</span>
                                </>
                              ) : (
                                <>
                                  <UserCheck className="h-3.5 w-3.5" />
                                  <span>เปิดใช้</span>
                                </>
                              )}
                            </button>

                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteUser(u)}
                              title="ลบบัญชีถาวร"
                              className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 bg-red-50 text-red-700 hover:bg-red-100 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Audit Log Panel */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0F172A]">
        <div className="mb-3 flex items-center gap-2">
          <Shield className="h-4 w-4 text-teal-700 dark:text-teal-400" />
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            บันทึกความปลอดภัยและประวัติการดำเนินการ (Firestore Audit Log · ล่าสุด {auditLogs.length} รายการ)
          </h2>
        </div>

        {auditLogs.length === 0 ? (
          <p className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
            ยังไม่มีประวัติบันทึกกิจกรรม
          </p>
        ) : (
          <div className="roster-scroll max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {auditLogs.map((log) => (
              <div
                key={log.id}
                className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    {log.action}
                  </span>
                  <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                  <span className="text-slate-600 dark:text-slate-300">{log.detail}</span>
                </div>
                <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  <span>
                    {log.actorName} ({log.actorUsername} · ระดับ {ROLE_META[log.actorRole]?.level || '-'})
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{log.timestamp}</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
