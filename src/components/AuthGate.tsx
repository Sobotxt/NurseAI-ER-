import React, { useMemo, useState } from 'react';
import { signInWithPopup, signOut } from 'firebase/auth';
import {
  AlertCircle,
  CheckCircle2,
  LogIn,
  Moon,
  ShieldCheck,
  Sun,
  SunMoon,
  Users,
} from 'lucide-react';
import type { AuthUser, StaffMember, ThemeMode } from '../types/staffing';
import { ROLE_LIST } from '../utils/rbac';
import { formatStaffShortName } from '../utils/optimizer';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAILS,
  googleProvider,
  resolveOrCreateUserProfile,
} from '../firebase';

interface AuthGateProps {
  staff: StaffMember[];
  initialError?: string | null;
  themeMode: ThemeMode;
  onCycleTheme: () => void;
  onAuthenticated: (user: AuthUser, token: string) => void;
}

function mapFirebaseAuthErrorToThai(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    const code = String((err as { code?: string }).code || '');
    switch (code) {
      case 'auth/popup-closed-by-user':
        return 'คุณได้ปิดหน้าต่างเข้าสู่ระบบ Google ก่อนดำเนินการเสร็จสิ้น';
      case 'auth/popup-blocked':
        return 'เบราว์เซอร์บล็อกหน้าต่าง Popup ของ Google กรุณาอนุญาต Popup แล้วลองใหม่อีกครั้ง';
      case 'auth/cancelled-popup-request':
        return 'คำขอเข้าสู่ระบบถูกยกเลิก กรุณากดปุ่มเข้าสู่ระบบอีกครั้ง';
      case 'auth/network-request-failed':
        return 'ไม่สามารถเชื่อมต่อเครือข่าย Firebase ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
      case 'auth/unauthorized-domain':
        return 'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication';
      default:
        break;
    }
  }
  return err instanceof Error ? err.message : 'ไม่สามารถเข้าสู่ระบบด้วย Google ได้';
}

export const AuthGate: React.FC<AuthGateProps> = ({
  staff,
  initialError,
  themeMode,
  onCycleTheme,
  onAuthenticated,
}) => {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(initialError || null);
  const [preferredStaffId, setPreferredStaffId] = useState('');

  const activeStaff = useMemo(() => staff.filter((s) => s.active), [staff]);

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setLoading(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      if (!cred.user.emailVerified) {
        await signOut(auth);
        throw new Error('บัญชี Google นี้ยังไม่ได้ยืนยันอีเมล ไม่สามารถเข้าใช้งานระบบได้');
      }
      const profile = await resolveOrCreateUserProfile(
        cred.user,
        preferredStaffId || undefined
      );
      const token = await cred.user.getIdToken();
      onAuthenticated(profile, token);
    } catch (err) {
      setErrorMsg(mapFirebaseAuthErrorToThai(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900 dark:bg-[#0B1120] dark:text-slate-100">
      <header className="border-b border-slate-200 bg-white/95 dark:border-slate-800 dark:bg-[#0F172A]/95">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white">
              NurseAI-ER
            </span>
            <span className="hidden text-xs text-slate-500 sm:inline dark:text-slate-400">
              แผนกอุบัติเหตุและฉุกเฉิน โรงพยาบาลบุรีรัมย์
            </span>
          </div>

          <button
            type="button"
            onClick={onCycleTheme}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            {themeMode === 'dark' ? (
              <Moon className="h-3.5 w-3.5" />
            ) : themeMode === 'light' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <SunMoon className="h-3.5 w-3.5" />
            )}
            <span>
              {themeMode === 'dark' ? 'โหมดมืด' : themeMode === 'light' ? 'โหมดสว่าง' : 'ตามระบบ'}
            </span>
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 items-center px-4 py-8 sm:px-6">
        <div className="grid w-full grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left: 4-Level Access Matrix Overview */}
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-[#0F172A]">
              <div className="flex items-center gap-2 text-xs font-semibold text-teal-700 dark:text-teal-400">
                <ShieldCheck className="h-4 w-4" />
                <span>ระบบยืนยันตัวตน Firebase และกำหนดสิทธิ์ 4 ระดับ (RBAC)</span>
              </div>
              <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
                จัดการอัตรากำลังพยาบาล ER โรงพยาบาลบุรีรัมย์อย่างปลอดภัย
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                แยกสิทธิ์การเข้าถึงและบทบาทหน้าที่ชัดเจนบนมาตรฐาน Firebase Authentication และกฎความปลอดภัย Firestore ตั้งแต่การดูเวร/ขอเวรของผู้ปฏิบัติงาน ไปจนถึงการจัดเวร การอนุมัติเวร และการบริหารบัญชีผู้ใช้งาน
              </p>

              <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {ROLE_LIST.map((r) => (
                  <div
                    key={r.role}
                    className="rounded-xl border border-slate-200/90 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-900/60"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${r.badgeClass}`}
                      >
                        ระดับ {r.level}
                      </span>
                      <span className="text-xs font-semibold text-slate-900 dark:text-white">
                        {r.title}
                      </span>
                    </div>
                    <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {r.description}
                    </p>
                    <ul className="mt-2 space-y-1 border-t border-slate-200/70 pt-2 text-[11px] text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      {r.capabilities.slice(0, 3).map((cap, i) => (
                        <li key={i} className="flex items-start gap-1.5">
                          <CheckCircle2 className="mt-0.5 h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" />
                          <span>{cap}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Right: Firebase Google Authentication Card */}
          <div className="lg:col-span-5">
            <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#0F172A]">
              <div className="space-y-4">
                <div>
                  <span className="inline-flex items-center gap-1.5 rounded-md border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 dark:border-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Firebase Authentication · Cloud Firestore
                  </span>
                  <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
                    เข้าสู่ระบบ NurseAI-ER
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                    ยืนยันตัวตนด้วยบัญชี Google ของท่าน ระบบจะตรวจสอบสิทธิ์ระดับ 1–4 จากฐานข้อมูลและเปิดเมนูตามบทบาทหน้าที่โดยอัตโนมัติ
                  </p>
                </div>

                {errorMsg && (
                  <div className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                    <Users className="h-3.5 w-3.5 text-slate-400" />
                    ผูกกับรายชื่อในตารางเวรเมื่อเข้าใช้งานครั้งแรก (ไม่บังคับ)
                  </label>
                  <select
                    value={preferredStaffId}
                    onChange={(e) => setPreferredStaffId(e.target.value)}
                    disabled={loading}
                    className="h-10 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  >
                    <option value="">-- ใช้การตั้งค่าอัตโนมัติ / เลือกภายหลัง --</option>
                    {activeStaff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {formatStaffShortName(s)} ({s.profession})
                      </option>
                    ))}
                  </select>
                </div>

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={loading}
                  className="inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-lg bg-teal-700 px-4 text-sm font-semibold text-white shadow-xs transition-colors hover:bg-teal-800 disabled:opacity-60 dark:bg-teal-600 dark:hover:bg-teal-500"
                >
                  <LogIn className="h-4 w-4" />
                  {loading ? 'กำลังยืนยันตัวตนกับ Firebase...' : 'เข้าสู่ระบบด้วยบัญชี Google'}
                </button>

                <div className="space-y-2 rounded-xl border border-slate-200/80 bg-slate-50/80 p-3.5 text-[11px] leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/50 dark:text-slate-300">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    หลักการกำหนดสิทธิ์อัตโนมัติทั้ง 4 ระดับ:
                  </div>
                  <ul className="space-y-1">
                    <li>
                      • เจ้าหน้าที่ทั่วไปที่เข้าใช้งานครั้งแรกจะได้รับสิทธิ์{' '}
                      <span className="font-semibold">ระดับ 1 (ผู้ใช้งานทั่วไป)</span> ทันที
                    </li>
                    <li>
                      • หากผู้ดูแลระบบกำหนดสิทธิ์ล่วงหน้าให้อีเมล Google ของท่าน ระบบจะเปิดสิทธิ์ระดับ{' '}
                      <span className="font-semibold">2, 3 หรือ 4</span> ให้อัตโนมัติเมื่อเข้าสู่ระบบ
                    </li>
                    <li>
                      • บัญชีผู้ดูแลระบบหลัก / Owner ร่วม (
                      <span className="font-mono">{BOOTSTRAPPED_ADMIN_EMAILS.join(', ')}</span>) สามารถจัดการสิทธิ์ทั้ง 4 ระดับให้ทีมงานได้ในแท็บผู้ดูแลระบบ
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
