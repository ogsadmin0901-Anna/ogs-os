"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { answerAgentQuestion } from "@/actions/agent-questions";
import { actionErrorMessage } from "@/lib/action-error";
import { formatDate } from "@/lib/format-date";
import { answerLabel, readStoredPayload, type QuestionAnswers } from "@/lib/agent/question-format";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Bộ câu hỏi có lựa chọn của bot AI trong danh sách bình luận (thay cho nội dung chữ của bình luận đó). Người được hỏi bấm chọn
// 1 phương án mỗi câu (phương án AI đề xuất được chọn sẵn) hoặc ghi "Khác", rồi "Gửi trả lời" → actions/agent-questions.

export interface AgentQuestionData {
  id: string;
  payload: unknown;
  answers: unknown;
  answeredAt: Date | string | null;
  answeredBy: { name: string } | null;
}

const OTHER = "__other";

interface Props {
  question: AgentQuestionData;
  /** Người xem viết được bình luận trên task (trả lời được). */
  canAnswer: boolean;
  /** Gọi sau khi gửi xong (nạp lại bình luận). */
  onAnswered: () => void;
  /** Nội dung chữ của bình luận — hiện khi dữ liệu câu hỏi bị hỏng. */
  fallback: React.ReactNode;
}

export function AgentQuestionCard({ question, canAnswer, onAnswered, fallback }: Props) {
  const locale = useAppLocale();
  const t = useTranslations("components.agentQuestionCard");
  const payload = useMemo(() => readStoredPayload(question.payload), [question.payload]);
  const saved = (question.answers ?? null) as QuestionAnswers | null;
  const [choice, setChoice] = useState<Record<string, string>>(() =>
    Object.fromEntries((payload?.items ?? []).map((q) => [q.id, q.recommended ?? ""])),
  );
  const [other, setOther] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  if (!payload || payload.items.length === 0) return <>{fallback}</>;
  const answered = !!question.answeredAt && !!saved;
  const editable = canAnswer && !answered;
  const missing = payload.items.filter((q) => !choice[q.id] || (choice[q.id] === OTHER && !other[q.id]?.trim())).length;

  async function submit() {
    if (!payload) return;
    setSubmitting(true);
    try {
      const answers = Object.fromEntries(
        payload.items.map((q) => [q.id, choice[q.id] === OTHER ? { option: null, other: other[q.id] ?? "" } : { option: choice[q.id] || null, other: null }]),
      );
      await answerAgentQuestion(question.id, answers);
      toast.success(t("daGuiTraLoiAI"));
      onAnswered();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongGuiDuocCauTra")));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-3">
      <p className="text-[13px] text-slate-700">
        <span className="font-semibold">{t("aICanChotDiem", { length: payload.items.length })}</span>
        {payload.intro ? ` — ${payload.intro}` : ""}
      </p>
      {payload.items.map((q) => (
        <fieldset key={q.id} className="rounded-lg border border-slate-200 bg-slate-50/60 p-3">
          <legend className="sr-only">{`${q.id}. ${q.title}`}</legend>
          <p className="text-[13px] font-semibold text-slate-800">
            {q.id}. {q.title}
          </p>
          {q.context && <p className="mt-0.5 text-[12px] text-slate-500">{t("hienTrang", { context: q.context })}</p>}

          {answered ? (
            <p className="mt-2 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[13px] font-medium text-emerald-800">
              ✓ {answerLabel(q, saved?.[q.id])}
            </p>
          ) : (
            <div className="mt-2 space-y-1.5">
              {[...q.options, ...(q.allowOther ? [{ key: OTHER, label: t("khacGhiRo") }] : [])].map((o) => {
                const selected = choice[q.id] === o.key;
                return (
                  <label
                    key={o.key}
                    className={`flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[13px] transition-colors ${
                      selected ? "border-blue-500 bg-blue-50 text-slate-900" : "border-slate-200 bg-white text-slate-700"
                    } ${editable ? "cursor-pointer hover:border-blue-300" : "cursor-default opacity-80"}`}
                  >
                    <input
                      type="radio"
                      name={`${question.id}-${q.id}`}
                      value={o.key}
                      checked={selected}
                      disabled={!editable}
                      onChange={() => setChoice((c) => ({ ...c, [q.id]: o.key }))}
                      className="mt-0.5 accent-blue-600"
                    />
                    <span className="min-w-0 flex-1">
                      {o.key !== OTHER && <span className="font-semibold">{o.key}. </span>}
                      {o.label}
                      {o.key === q.recommended && (
                        <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">{t("aIDeXuat")}</span>
                      )}
                    </span>
                  </label>
                );
              })}
              {choice[q.id] === OTHER && editable && (
                <textarea
                  value={other[q.id] ?? ""}
                  onChange={(e) => setOther((v) => ({ ...v, [q.id]: e.target.value }))}
                  maxLength={1000}
                  rows={2}
                  placeholder={t("ghiYCuaBan")}
                  aria-label={t("yKhacCho", { id: q.id })}
                  className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-[13px] focus:border-blue-500 focus:outline-none"
                />
              )}
            </div>
          )}
        </fieldset>
      ))}

      {answered ? (
        <p className="text-[12px] text-slate-500">
          {t("traLoiLucMuonDoi", { value: question.answeredBy?.name ?? t("da"), value2: formatDate(new Date(question.answeredAt as string | Date), locale) })}
        </p>
      ) : editable ? (
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={submit}
            disabled={submitting || missing > 0}
            className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:opacity-40"
          >
            {submitting ? t("dangGui") : t("guiTraLoi")}
          </button>
          <span className="text-[12px] text-slate-500">
            {missing > 0 ? t("conCauChuaChon", { missing }) : t("daChonSanTheoDe")}
          </span>
        </div>
      ) : (
        <p className="text-[12px] text-slate-500">{t("dangChoNguoiLienQuan")}</p>
      )}
    </div>
  );
}
