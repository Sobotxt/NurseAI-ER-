import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, Send } from 'lucide-react';
import type { PSSUQSubmission } from '../types/staffing';
import { PSSUQ_ITEMS } from '../data/buriramData';
import { calculatePSSUQStats } from '../utils/optimizer';

interface PSSUQViewProps {
  submissions: PSSUQSubmission[];
  onSubmitSurvey: (submission: Omit<PSSUQSubmission, 'id' | 'submittedAt'>) => void;
}

const DIMENSIONS: Array<{
  key: 'usefulness' | 'info' | 'interface';
  title: string;
  desc: string;
}> = [
  {
    key: 'usefulness',
    title: 'ด้านที่ 1 ความเป็นประโยชน์ของระบบ (System Usefulness)',
    desc: 'ระดับการรับรู้ของผู้ใช้ระบบว่าระบบปัญญาประดิษฐ์ช่วยให้ทำงานได้เร็วขึ้น ลดข้อผิดพลาด และบรรลุเป้าหมายอย่างมีประสิทธิภาพ',
  },
  {
    key: 'info',
    title: 'ด้านที่ 2 คุณภาพข้อมูล (Information Quality)',
    desc: 'ระดับการรับรู้ของผู้ใช้ต่อข้อมูลที่แสดงผ่านระบบ ว่ามีความถูกต้อง ชัดเจน ครบถ้วน ทันสมัย และเกี่ยวข้องกับการทำงาน',
  },
  {
    key: 'interface',
    title: 'ด้านที่ 3 คุณภาพของการแสดงผล (Interface Quality)',
    desc: 'ระดับความพึงพอใจของผู้ใช้ต่อหน้าจอ เมนูการใช้งาน ความง่ายในการเรียนรู้ และการโต้ตอบที่เป็นธรรมชาติ',
  },
];

const INTERPRETATION_CRITERIA = [
  { range: '4.51 – 5.00', label: 'พึงพอใจมากที่สุด' },
  { range: '3.51 – 4.50', label: 'พึงพอใจมาก' },
  { range: '2.51 – 3.50', label: 'พึงพอใจปานกลาง' },
  { range: '1.51 – 2.50', label: 'ไม่พึงพอใจ' },
  { range: '1.00 – 1.50', label: 'ไม่พึงพอใจที่สุด' },
];

export const PSSUQView: React.FC<PSSUQViewProps> = ({ submissions, onSubmitSurvey }) => {
  const [subTab, setSubTab] = useState<'form' | 'results'>('results');
  const [participantCode, setParticipantCode] = useState(
    `ER-${String(submissions.length + 50).padStart(3, '0')}`
  );
  const [role, setRole] = useState('พยาบาลวิชาชีพ (Registered Nurse)');
  const [scores, setScores] = useState<Record<number, number>>(() => {
    const init: Record<number, number> = {};
    PSSUQ_ITEMS.forEach((item) => {
      init[item.id] = 5;
    });
    return init;
  });
  const [comment, setComment] = useState('');
  const [submittedNotice, setSubmittedNotice] = useState(false);

  const stats = useMemo(() => calculatePSSUQStats(submissions), [submissions]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSubmitSurvey({
      participantCode: participantCode.trim() || `ER-${Date.now().toString().slice(-3)}`,
      role,
      scores: { ...scores },
      comment: comment.trim(),
    });
    setComment('');
    setSubmittedNotice(true);
    setSubTab('results');
    setParticipantCode(`ER-${String(submissions.length + 51).padStart(3, '0')}`);
  };

  const handleExportSPSS = () => {
    const header = [
      'ParticipantCode',
      'Role',
      'Date',
      ...PSSUQ_ITEMS.map((i) => `Q${i.id}`),
      'Mean_Usefulness',
      'Mean_InfoQuality',
      'Mean_Interface',
      'Mean_Overall',
      'Comment',
    ];
    const rows = submissions.map((s) => {
      const u = ([1, 2, 3, 4, 5].reduce((a, id) => a + (s.scores[id] || 0), 0) / 5).toFixed(2);
      const inf = ([6, 7, 8, 9, 10].reduce((a, id) => a + (s.scores[id] || 0), 0) / 5).toFixed(2);
      const itf = ([11, 12, 13, 14, 15].reduce((a, id) => a + (s.scores[id] || 0), 0) / 5).toFixed(2);
      const ov = (
        PSSUQ_ITEMS.reduce((a, item) => a + (s.scores[item.id] || 0), 0) / PSSUQ_ITEMS.length
      ).toFixed(2);
      return [
        s.participantCode,
        `"${s.role}"`,
        `"${s.submittedAt}"`,
        ...PSSUQ_ITEMS.map((i) => s.scores[i.id] || ''),
        u,
        inf,
        itf,
        ov,
        `"${(s.comment || '').replace(/"/g, '""')}"`,
      ].join(',');
    });
    const blob = new Blob(['\uFEFF' + [header.join(','), ...rows].join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `PSSUQ-NurseAI-ER-Buriram.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Header & Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-800 dark:bg-[#111827]">
        <div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            แบบประเมินความพึงพอใจต่อการใช้งานระบบ (PSSUQ — Lewis, 2002)
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            เครื่องมือวิจัยมาตรฐาน 3 ด้าน 15 ข้อ (CVI = 1.0 · มาตรวัดลิเคิร์ต 5 ระดับ · เก็บข้อมูลด้วยรหัสแทนชื่อตามหลักจริยธรรมการวิจัย)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setSubTab('results')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                subTab === 'results'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              ผลวิเคราะห์สถิติ ({stats.count} ชุด)
            </button>
            <button
              type="button"
              onClick={() => setSubTab('form')}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                subTab === 'form'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              ตอบแบบสอบถามใหม่
            </button>
          </div>
          <button
            type="button"
            onClick={handleExportSPSS}
            className="inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            ส่งออก CSV (SPSS)
          </button>
        </div>
      </div>

      {submittedNotice && (
        <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            บันทึกแบบสอบถามความพึงพอใจและคำนวณค่าเฉลี่ย (Mean ± SD) ใหม่เรียบร้อยแล้ว
          </span>
          <button type="button" onClick={() => setSubmittedNotice(false)} className="underline">
            ปิด
          </button>
        </div>
      )}

      {subTab === 'results' ? (
        <div className="space-y-6">
          {/* 4-column summary strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
                ความพึงพอใจภาพรวม (n = {stats.count})
              </div>
              <div className="mt-2 font-mono text-3xl font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                {stats.overall.mean.toFixed(2)}
                <span className="ml-1.5 text-sm font-normal text-slate-400">
                  ± {stats.overall.sd.toFixed(2)}
                </span>
              </div>
              <div className="mt-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
                ระดับ: {stats.overall.label}
              </div>
            </div>

            {stats.dimensionStats.map((dim) => (
              <div
                key={dim.key}
                className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]"
              >
                <div className="truncate text-xs font-medium text-slate-500 dark:text-slate-400">
                  {dim.title}
                </div>
                <div className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
                  {dim.mean.toFixed(2)}
                  <span className="ml-1.5 text-xs font-normal text-slate-400">
                    ± {dim.sd.toFixed(2)}
                  </span>
                </div>
                <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300">{dim.label}</div>
              </div>
            ))}
          </div>

          {/* Detailed 15-Item Table + Interpretation Criteria */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-8 dark:border-slate-800 dark:bg-[#111827]">
              <h2 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                ตารางผลการวิเคราะห์ความพึงพอใจรายข้อ (Mean &amp; Standard Deviation)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                      <th className="w-10 pb-2 font-medium">ข้อ</th>
                      <th className="pb-2 font-medium">รายการประเมิน</th>
                      <th className="w-20 pb-2 text-right font-medium">ค่าเฉลี่ย (x̄)</th>
                      <th className="w-20 pb-2 text-right font-medium">S.D.</th>
                      <th className="w-32 pb-2 text-right font-medium">การแปลความหมาย</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                    {PSSUQ_ITEMS.map((item) => {
                      const st = stats.itemStats[item.id];
                      return (
                        <tr key={item.id}>
                          <td className="py-2.5 font-mono text-slate-400">{item.id}</td>
                          <td className="py-2.5 pr-4 text-slate-800 dark:text-slate-200">
                            {item.text}
                          </td>
                          <td className="py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-white">
                            {st.mean.toFixed(2)}
                          </td>
                          <td className="py-2.5 text-right font-mono text-slate-500 dark:text-slate-400">
                            {st.sd.toFixed(2)}
                          </td>
                          <td className="py-2.5 text-right font-medium text-teal-700 dark:text-teal-400">
                            {st.label}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-6 lg:col-span-4">
              {/* Criteria Table (Page 51) */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  เกณฑ์การแปลผลคะแนนเฉลี่ย
                </h3>
                <div className="divide-y divide-slate-100 text-xs dark:divide-slate-800">
                  {INTERPRETATION_CRITERIA.map((c) => (
                    <div key={c.range} className="flex items-center justify-between py-2">
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-400">
                        {c.range}
                      </span>
                      <span className="font-medium text-slate-900 dark:text-slate-100">
                        {c.label}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Qualitative Feedback */}
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
                <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  ข้อเสนอแนะจากผู้เข้าร่วมวิจัย
                </h3>
                <div className="space-y-3">
                  {submissions
                    .filter((s) => s.comment)
                    .slice(0, 6)
                    .map((s) => (
                      <div
                        key={s.id}
                        className="border-b border-slate-100 pb-3 text-xs last:border-0 last:pb-0 dark:border-slate-800"
                      >
                        <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono font-semibold text-slate-700 dark:text-slate-300">
                            {s.participantCode} · {s.role}
                          </span>
                          <span>{s.submittedAt}</span>
                        </div>
                        <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                          “{s.comment}”
                        </p>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Interactive 15-Item PSSUQ Form (Exact Appendix ข Pages 67–70) */
        <form onSubmit={handleSubmit} className="space-y-6">
          <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-2 dark:border-slate-800 dark:bg-[#111827]">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                รหัสแทนชื่อผู้เข้าร่วมวิจัย (ไม่เปิดเผยตัวตนตามหลักจริยธรรม)
              </label>
              <input
                type="text"
                required
                value={participantCode}
                onChange={(e) => setParticipantCode(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                บทบาทหน้าที่ในแผนกอุบัติเหตุและฉุกเฉิน
              </label>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value)}
                className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              >
                <option value="หัวหน้าแผนก / ผู้จัดตารางเวร">หัวหน้าแผนก / ผู้จัดตารางเวร</option>
                <option value="พยาบาลวิชาชีพ (Registered Nurse)">พยาบาลวิชาชีพ (Registered Nurse)</option>
                <option value="นักปฏิบัติการฉุกเฉินการแพทย์ (Paramedic)">
                  นักปฏิบัติการฉุกเฉินการแพทย์ (Paramedic)
                </option>
                <option value="เจ้าพนักงานฉุกเฉินการแพทย์ (AEMT)">
                  เจ้าพนักงานฉุกเฉินการแพทย์ (AEMT)
                </option>
                <option value="ผู้ช่วยเหลือคนไข้ (Nurse Aide)">ผู้ช่วยเหลือคนไข้ (Nurse Aide)</option>
              </select>
            </div>
          </div>

          {DIMENSIONS.map((dim) => {
            const dimItems = PSSUQ_ITEMS.filter((i) => i.dimension === dim.key);
            return (
              <div
                key={dim.key}
                className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]"
              >
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {dim.title}
                </h2>
                <p className="mt-0.5 mb-4 text-xs text-slate-500 dark:text-slate-400">
                  {dim.desc}
                </p>

                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 dark:border-slate-800 dark:text-slate-400">
                        <th className="pb-2 text-left font-medium">ข้อคำถาม</th>
                        {[
                          { v: 5, l: '5 (เห็นด้วยอย่างยิ่ง)' },
                          { v: 4, l: '4 (เห็นด้วย)' },
                          { v: 3, l: '3 (ปานกลาง)' },
                          { v: 2, l: '2 (ไม่เห็นด้วย)' },
                          { v: 1, l: '1 (ไม่เห็นด้วยอย่างยิ่ง)' },
                        ].map((col) => (
                          <th key={col.v} className="w-24 pb-2 text-center font-medium">
                            {col.v}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {dimItems.map((item) => (
                        <tr key={item.id}>
                          <td className="py-3 pr-4 text-sm text-slate-800 dark:text-slate-200">
                            {item.id}. {item.text}
                          </td>
                          {[5, 4, 3, 2, 1].map((val) => (
                            <td key={val} className="py-3 text-center">
                              <label className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full hover:bg-slate-100 dark:hover:bg-slate-800">
                                <input
                                  type="radio"
                                  name={`pssuq-${item.id}`}
                                  value={val}
                                  checked={scores[item.id] === val}
                                  onChange={() =>
                                    setScores((prev) => ({ ...prev, [item.id]: val }))
                                  }
                                  className="h-4 w-4 accent-teal-700"
                                />
                              </label>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}

          <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#111827]">
            <label className="mb-2 block text-sm font-semibold text-slate-900 dark:text-slate-100">
              ข้อเสนอแนะเพิ่มเติม
            </label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="ระบุข้อดี ข้อด้อย หรือข้อเสนอแนะเพื่อพัฒนาโปรแกรมจัดอัตรากำลังพยาบาลให้ดียิ่งขึ้น..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
            />
            <div className="mt-4 flex items-center justify-between">
              <span className="text-xs text-slate-500 dark:text-slate-400">
                5 = เห็นด้วยอย่างยิ่ง · 4 = เห็นด้วย · 3 = ปานกลาง · 2 = ไม่เห็นด้วย · 1 = ไม่เห็นด้วยอย่างยิ่ง
              </span>
              <button
                type="submit"
                className="inline-flex h-10 items-center gap-2 rounded-lg bg-teal-700 px-5 text-xs font-semibold text-white hover:bg-teal-800 dark:bg-teal-600 dark:hover:bg-teal-500"
              >
                <Send className="h-3.5 w-3.5" />
                ส่งแบบประเมินความพึงพอใจ
              </button>
            </div>
          </div>
        </form>
      )}
    </div>
  );
};
