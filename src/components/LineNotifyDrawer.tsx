import React, { useState } from 'react';
import {
  CheckCircle2,
  MessageSquare,
  Plus,
  Send,
  Settings,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  LineNotifyDraft,
  LineNotifyEventType,
  LineNotifySettings,
  LineNotifyState,
} from '../types/staffing';
import { buildAuthHeaders } from '../utils/rbac';

interface LineNotifyDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  state: LineNotifyState;
  memberCount: number;
  initialTab?: 'drafts' | 'chat' | 'settings';
  authToken?: string | null;
  onUpdateDraft: (draftId: string, patch: Partial<LineNotifyDraft>) => void;
  onDiscardDraft: (draftId: string) => void;
  onConfirmSendDraft: (draftId: string) => void;
  onCreateCustomDraft: (
    eventType: LineNotifyEventType,
    title: string,
    message: string
  ) => void;
  onUpdateSettings: (next: LineNotifySettings) => void;
  onClearMessages: () => void;
}

const EVENT_TYPE_LABELS: Record<LineNotifyEventType, string> = {
  call_in: 'เรียกเสริมเร่งด่วน',
  sudden_leave: 'แจ้งลา/ภารกิจกะทันหัน',
  red_alert: 'แจ้งเตือนภาวะวิกฤต (Red Alert)',
  shift_change: 'เปลี่ยนแปลงเวรด่วน',
  custom: 'ประกาศทั่วไปถึงกลุ่ม',
};

const EVENT_TYPE_TEXT_COLORS: Record<LineNotifyEventType, string> = {
  call_in: 'text-teal-700 dark:text-teal-400',
  sudden_leave: 'text-amber-700 dark:text-amber-400',
  red_alert: 'text-red-600 dark:text-red-400',
  shift_change: 'text-sky-700 dark:text-sky-400',
  custom: 'text-slate-600 dark:text-slate-400',
};

export const LineNotifyDrawer: React.FC<LineNotifyDrawerProps> = ({
  isOpen,
  onClose,
  state,
  memberCount,
  initialTab,
  authToken = null,
  onUpdateDraft,
  onDiscardDraft,
  onConfirmSendDraft,
  onCreateCustomDraft,
  onUpdateSettings,
  onClearMessages,
}) => {
  const [activeTab, setActiveTab] = useState<'drafts' | 'chat' | 'settings'>(
    initialTab || (state.drafts.length > 0 ? 'drafts' : 'chat')
  );
  const [summarizingId, setSummarizingId] = useState<string | null>(null);
  const [aiErrorById, setAiErrorById] = useState<Record<string, string>>({});
  const [aiKeyPointsById, setAiKeyPointsById] = useState<Record<string, string[]>>({});
  const [showComposer, setShowComposer] = useState(false);
  const [customType, setCustomType] = useState<LineNotifyEventType>('call_in');
  const [customTitle, setCustomTitle] = useState('');
  const [customMessage, setCustomMessage] = useState('');
  const [sentFeedback, setSentFeedback] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleAISummarize = async (draft: LineNotifyDraft) => {
    setSummarizingId(draft.id);
    setAiErrorById((prev) => {
      const copy = { ...prev };
      delete copy[draft.id];
      return copy;
    });
    try {
      const resp = await fetch('/api/ai/line-summarize', {
        method: 'POST',
        headers: buildAuthHeaders(authToken),
        body: JSON.stringify({
          title: draft.title,
          rawMessage: draft.message,
          eventType: EVENT_TYPE_LABELS[draft.eventType],
          groupName: state.settings.groupName,
          contextMetadata: draft.contextMetadata,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.result?.summarizedMessage) {
        throw new Error(data.error || 'ไม่สามารถให้ AI ช่วยสรุปข้อความได้');
      }
      onUpdateDraft(draft.id, {
        message: data.result.summarizedMessage,
        aiEnhanced: true,
      });
      if (Array.isArray(data.result.keyPoints)) {
        setAiKeyPointsById((prev) => ({
          ...prev,
          [draft.id]: data.result.keyPoints,
        }));
      }
    } catch (err) {
      setAiErrorById((prev) => ({
        ...prev,
        [draft.id]:
          err instanceof Error ? err.message : 'เกิดข้อผิดพลาดในการเชื่อมต่อ AI',
      }));
    } finally {
      setSummarizingId(null);
    }
  };

  const handleSendDraft = (draft: LineNotifyDraft) => {
    onConfirmSendDraft(draft.id);
    setSentFeedback(`ส่งข้อความ "${draft.title}" เข้ากลุ่ม ${state.settings.groupName} แล้ว`);
    setActiveTab('chat');
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customMessage.trim()) return;
    onCreateCustomDraft(
      customType,
      customTitle.trim() || EVENT_TYPE_LABELS[customType],
      customMessage.trim()
    );
    setCustomTitle('');
    setCustomMessage('');
    setShowComposer(false);
    setActiveTab('drafts');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="LineNotifyIntegration กลุ่มพยาบาล ER"
    >
      <aside
        className="flex h-full w-full max-w-[520px] flex-col border-l border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-[#0F172A]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#06C755] text-xs font-bold text-white">
                L
              </span>
              <h2 className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                LineNotifyIntegration · กลุ่มพยาบาล ER
              </h2>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 tabular-nums dark:text-slate-400">
              <span>{state.settings.groupName}</span>
              <span aria-hidden="true">·</span>
              <span>สมาชิก {memberCount} คน</span>
              <span aria-hidden="true">·</span>
              <span
                className={
                  state.settings.enabled
                    ? 'font-medium text-emerald-700 dark:text-emerald-400'
                    : 'text-slate-400'
                }
              >
                {state.settings.enabled ? 'เปิดรับร่างอัตโนมัติ' : 'ปิดการทริกเกอร์อัตโนมัติ'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง LINE Notify"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Tab Controls */}
        <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-2.5 dark:border-slate-800 dark:bg-[#111827]">
          <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-200/70 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('drafts')}
              className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'drafts'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              รออนุมัติส่ง ({state.drafts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'chat'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              ห้องแชทกลุ่ม ({state.messages.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className={`whitespace-nowrap rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                activeTab === 'settings'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-700 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
              }`}
            >
              ตั้งค่ากลุ่ม
            </button>
          </div>
        </div>

        {sentFeedback && (
          <div className="flex items-center justify-between gap-2 border-b border-emerald-200 bg-emerald-50 px-5 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
              {sentFeedback}
            </span>
            <button
              type="button"
              onClick={() => setSentFeedback(null)}
              className="shrink-0 underline"
            >
              ปิด
            </button>
          </div>
        )}

        {/* Drawer Body */}
        <div className="roster-scroll flex-1 overflow-y-auto p-5">
          {activeTab === 'drafts' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  ตรวจสอบ แก้ไข หรือกดให้ AI สรุปความก่อนยืนยันส่งจริงเข้ากลุ่ม LINE
                </p>
                <button
                  type="button"
                  onClick={() => setShowComposer((v) => !v)}
                  className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <Plus className="h-3.5 w-3.5" />
                  ร่างข้อความใหม่
                </button>
              </div>

              {showComposer && (
                <form
                  onSubmit={handleCreateSubmit}
                  className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#111827]"
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    สร้างข้อความร่างแจ้งเตือนกลุ่มพยาบาล
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <select
                      value={customType}
                      onChange={(e) => setCustomType(e.target.value as LineNotifyEventType)}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    >
                      <option value="call_in">เรียกเสริมเร่งด่วน</option>
                      <option value="sudden_leave">แจ้งลา/ภารกิจกะทันหัน</option>
                      <option value="red_alert">แจ้งเตือน Red Alert</option>
                      <option value="shift_change">เปลี่ยนแปลงเวรด่วน</option>
                      <option value="custom">ประกาศทั่วไปถึงกลุ่ม</option>
                    </select>
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="หัวข้อแจ้งเตือน..."
                      className="h-9 rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <textarea
                    rows={3}
                    required
                    value={customMessage}
                    onChange={(e) => setCustomMessage(e.target.value)}
                    placeholder="พิมพ์รายละเอียดการเปลี่ยนเวรหรือขอเสริมกำลัง เช่น วันที่ เวรที่ขาด และจุดปฏิบัติงาน..."
                    className="w-full rounded-lg border border-slate-200 bg-white p-2.5 text-xs leading-relaxed text-slate-900 focus:border-teal-600 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowComposer(false)}
                      className="h-8 rounded-lg px-3 text-xs text-slate-600 hover:bg-slate-200/70 dark:text-slate-400 dark:hover:bg-slate-800"
                    >
                      ยกเลิก
                    </button>
                    <button
                      type="submit"
                      className="h-8 rounded-lg bg-teal-700 px-3.5 text-xs font-semibold text-white hover:bg-teal-800"
                    >
                      บันทึกลงคิวรอยืนยัน
                    </button>
                  </div>
                </form>
              )}

              {state.drafts.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-10 text-center dark:border-slate-800">
                  <MessageSquare className="mx-auto h-7 w-7 text-slate-300 dark:text-slate-600" />
                  <div className="mt-2 text-sm font-medium text-slate-700 dark:text-slate-300">
                    ไม่มีข้อความร่างที่รออนุมัติส่ง
                  </div>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    เมื่อมีการเรียกเวรเสริม ลาป่วยกะทันหัน หรือแก้ไขเวรด่วน ระบบจะสร้างข้อความร่างที่นี่ให้อัตโนมัติ
                  </p>
                </div>
              ) : (
                state.drafts.map((draft) => {
                  const isSummarizing = summarizingId === draft.id;
                  const errMsg = aiErrorById[draft.id];
                  const keyPoints = aiKeyPointsById[draft.id];

                  return (
                    <div
                      key={draft.id}
                      className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                            <span
                              className={`font-semibold ${EVENT_TYPE_TEXT_COLORS[draft.eventType]}`}
                            >
                              {EVENT_TYPE_LABELS[draft.eventType]}
                            </span>
                            <span aria-hidden="true" className="text-slate-400">
                              ·
                            </span>
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              {draft.createdAt}
                            </span>
                            {draft.aiEnhanced && (
                              <>
                                <span aria-hidden="true" className="text-slate-400">
                                  ·
                                </span>
                                <span className="font-medium text-teal-700 dark:text-teal-400">
                                  สรุปโดย AI แล้ว
                                </span>
                              </>
                            )}
                          </div>
                          <input
                            type="text"
                            value={draft.title}
                            onChange={(e) =>
                              onUpdateDraft(draft.id, { title: e.target.value })
                            }
                            aria-label="หัวข้อข้อความร่าง"
                            className="mt-1 w-full bg-transparent text-xs font-semibold text-slate-900 focus:outline-none dark:text-slate-100"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() => onDiscardDraft(draft.id)}
                          aria-label="ลบข้อความร่าง"
                          className="rounded-md p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <textarea
                        rows={4}
                        value={draft.message}
                        onChange={(e) =>
                          onUpdateDraft(draft.id, {
                            message: e.target.value,
                            aiEnhanced: false,
                          })
                        }
                        aria-label="เนื้อหาข้อความ LINE Notify"
                        className="w-full rounded-lg border border-slate-200 bg-slate-50/70 p-2.5 text-xs leading-relaxed text-slate-800 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900/70 dark:text-slate-100"
                      />

                      {keyPoints && keyPoints.length > 0 && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            ประเด็นหลักที่ AI สกัดให้:{' '}
                          </span>
                          {keyPoints.join(' · ')}
                        </div>
                      )}

                      {errMsg && (
                        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300">
                          {errMsg}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isSummarizing}
                          onClick={() => handleAISummarize(draft)}
                          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg border border-teal-600/40 bg-teal-50 px-3 text-xs font-medium text-teal-800 transition-colors hover:bg-teal-100 disabled:opacity-60 dark:border-teal-500/40 dark:bg-teal-950/50 dark:text-teal-300 dark:hover:bg-teal-950"
                        >
                          <Sparkles
                            className={`h-3.5 w-3.5 ${isSummarizing ? 'animate-spin' : ''}`}
                          />
                          {isSummarizing ? 'AI กำลังสรุป...' : 'ให้ AI ช่วยสรุปข้อความ'}
                        </button>

                        <button
                          type="button"
                          onClick={() => handleSendDraft(draft)}
                          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#06C755] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#05b24c]"
                        >
                          <Send className="h-3.5 w-3.5" />
                          ยืนยันส่งเข้ากลุ่ม LINE
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {activeTab === 'chat' && (
            <div className="space-y-4">
              {/* Simulated LINE Group Header */}
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between bg-[#06C755] px-4 py-3 text-white">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <span className="truncate">{state.settings.groupName}</span>
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-white/90 tabular-nums">
                      <Users className="h-3 w-3" />
                      <span>สมาชิกในกลุ่ม {memberCount} คน</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowComposer(true);
                      setActiveTab('drafts');
                    }}
                    className="rounded-md bg-white/15 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-white/25"
                  >
                    + ร่างข้อความใหม่
                  </button>
                </div>

                {/* Chat Feed Canvas */}
                <div className="space-y-4 bg-[#8CABD9]/25 p-4 dark:bg-slate-900/90">
                  {state.messages.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                      ยังไม่มีข้อความแจ้งเตือนในห้องแชทจำลอง
                    </div>
                  ) : (
                    state.messages.map((msg) => (
                      <div key={msg.id} className="flex items-start gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-[11px] font-bold text-white">
                          AI
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              {msg.senderLabel}
                            </span>
                            <span aria-hidden="true" className="text-slate-400">
                              ·
                            </span>
                            <span className={EVENT_TYPE_TEXT_COLORS[msg.eventType]}>
                              {EVENT_TYPE_LABELS[msg.eventType]}
                            </span>
                            {msg.aiEnhanced && (
                              <>
                                <span aria-hidden="true" className="text-slate-400">
                                  ·
                                </span>
                                <span className="text-teal-700 dark:text-teal-400">
                                  AI สรุปข้อความ
                                </span>
                              </>
                            )}
                          </div>

                          <div className="inline-block max-w-full rounded-2xl rounded-tl-xs border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs leading-relaxed text-slate-900 shadow-2xs dark:border-slate-700 dark:bg-[#1E293B] dark:text-slate-100">
                            <div className="mb-1 font-semibold text-slate-900 dark:text-white">
                              {msg.title}
                            </div>
                            <div className="whitespace-pre-line text-slate-700 dark:text-slate-200">
                              {msg.message}
                            </div>
                          </div>

                          <div className="mt-1 flex items-center gap-2 font-mono text-[10px] tabular-nums text-slate-500 dark:text-slate-400">
                            <span>อ่านแล้ว {msg.readByCount}</span>
                            <span aria-hidden="true">·</span>
                            <span>{msg.sentAt}</span>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'settings' && (
            <div className="space-y-4">
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                  <Settings className="h-4 w-4 text-teal-700 dark:text-teal-400" />
                  ตั้งค่าการจำลอง LineNotifyIntegration
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700 dark:text-slate-300">
                    ชื่อกลุ่ม LINE ของแผนกพยาบาล
                  </label>
                  <input
                    type="text"
                    value={state.settings.groupName}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...state.settings,
                        groupName: e.target.value,
                      })
                    }
                    className="h-9 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs text-slate-900 focus:border-teal-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
                  />
                </div>

                <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div>
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      สร้างข้อความร่างอัตโนมัติเมื่อเวรเปลี่ยนกะทันหัน
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      สร้างรายการรอยืนยันทันทีเมื่อเรียกเสริม ลาป่วย หรือแก้เวรด่วนในตาราง
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={state.settings.enabled}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...state.settings,
                        enabled: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                </label>

                <label className="flex cursor-pointer items-start justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <div>
                    <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                      แนบสรุปยอดพยาบาลปฏิบัติงานจริง (เช้า/บ่าย/ดึก)
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      ระบุยอดบุคลากรล่าสุดในวันที่เกิดเหตุไว้ท้ายข้อความร่าง
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={state.settings.includeShiftSummary}
                    onChange={(e) =>
                      onUpdateSettings({
                        ...state.settings,
                        includeShiftSummary: e.target.checked,
                      })
                    }
                    className="mt-0.5 h-4 w-4 accent-teal-700"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#111827]">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    ล้างประวัติแชทจำลองในกลุ่ม
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    ลบข้อความที่ส่งแล้วทั้งหมด ({state.messages.length} ข้อความ) เพื่อเริ่มทดสอบใหม่
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onClearMessages}
                  className="h-8 rounded-lg border border-red-200 bg-red-50 px-3 text-xs font-medium text-red-700 hover:bg-red-100 dark:border-red-900/70 dark:bg-red-950/40 dark:text-red-300"
                >
                  ล้างประวัติ
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
};
