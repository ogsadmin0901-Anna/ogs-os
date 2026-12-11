"use client";

import { useState } from "react";
import { Check, SendHorizontal } from "lucide-react";
import { pickedOption } from "@/lib/agent/chat-options-model";
import { isSubmitEnter } from "@/lib/submit-enter";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";

// Hộp chọn câu trả lời dưới câu hỏi của Agent (chat-options-model.ts): mỗi lựa chọn 1 dòng có chấm chọn, lựa chọn đầu là "Gợi ý" (đã chọn
// sẵn), dòng cuối "Khác" để tự gõ; bấm "Gửi" mới gửi (tránh bấm nhầm). Đã có câu trả lời (`answer`) → hộp khoá, tô lựa chọn đã chọn.

const OTHER = -1;

interface ChoiceBoxProps {
  /** Tên nhóm chấm chọn — ổn định giữa máy chủ và trình duyệt (vd theo mã tin nhắn). */
  name: string;
  options: readonly string[];
  /** undefined = đang chờ trả lời (chọn được). Chuỗi = câu người đã trả lời ngay sau câu hỏi ("" = không trả lời, hỏi đã qua) → khoá. */
  answer?: string;
  onSend?: (text: string) => void;
}

export function ChoiceBox({ name, options, answer, onSend }: ChoiceBoxProps) {
  const t = useTranslations("components.chat.choiceBox");
  const locked = answer !== undefined;
  const [selected, setSelected] = useState(0);
  const [other, setOther] = useState("");
  const [sent, setSent] = useState(false);
  const lockedPick = locked ? pickedOption(options, answer) : null;
  // Khoá: lựa chọn khớp câu trả lời; không khớp mà có chữ → "Khác"; không trả lời → không tô gì.
  const current = locked ? (lockedPick !== null ? lockedPick : answer.trim() ? OTHER : null) : selected;
  const disabled = locked || sent;
  const text = current === OTHER ? other.trim() : current !== null ? (options[current] ?? "") : "";

  function send() {
    if (disabled || !text || !onSend) return;
    setSent(true);
    onSend(text);
  }

  const row = (active: boolean) =>
    cn(
      "flex min-h-9 items-center gap-2.5 px-3 py-1.5 text-[13px] text-slate-800",
      !disabled && "cursor-pointer hover:bg-slate-50",
      active && "bg-blue-50 hover:bg-blue-50",
      disabled && !active && "text-slate-500",
    );
  const dot = (active: boolean) =>
    cn("flex size-4 shrink-0 items-center justify-center rounded-full border", active ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 bg-white");

  return (
    <fieldset disabled={disabled} className="mt-1.5 w-full max-w-md overflow-hidden rounded-lg border border-slate-200 bg-white">
      <legend className="sr-only">{t("chonCauTraLoi")}</legend>
      <div className="divide-y divide-slate-100">
        {options.map((option, i) => (
          <label key={option} className={row(current === i)}>
            <input type="radio" name={name} className="sr-only" checked={current === i} onChange={() => setSelected(i)} />
            <span aria-hidden className={dot(current === i)}>
              {current === i && <Check className="size-3" strokeWidth={3} />}
            </span>
            <span className="min-w-0 flex-1 break-words font-medium">{option}</span>
            {i === 0 && <span className="shrink-0 rounded-full bg-blue-100 px-2 py-0.5 text-[11px] font-semibold text-blue-700">{t("goiY")}</span>}
          </label>
        ))}
        <label className={row(current === OTHER)}>
          <input type="radio" name={name} className="sr-only" checked={current === OTHER} onChange={() => setSelected(OTHER)} />
          <span aria-hidden className={dot(current === OTHER)}>
            {current === OTHER && <Check className="size-3" strokeWidth={3} />}
          </span>
          {locked ? (
            <span className="min-w-0 flex-1 break-words">{current === OTHER ? answer : t("khac")}</span>
          ) : (
            <input
              type="text"
              aria-label={t("cauTraLoiKhac")}
              placeholder={t("khacTuGoCauTra")}
              value={other}
              maxLength={500}
              onFocus={() => setSelected(OTHER)}
              onChange={(e) => {
                setSelected(OTHER);
                setOther(e.target.value);
              }}
              onKeyDown={(e) => {
                if (isSubmitEnter(e)) {
                  e.preventDefault();
                  send();
                }
              }}
              className="h-7 min-w-0 flex-1 bg-transparent text-[13px] text-slate-800 outline-none placeholder:text-slate-400"
            />
          )}
        </label>
      </div>
      {!locked && (
        <div className="flex justify-end border-t border-slate-100 bg-slate-50 px-2 py-1.5">
          <button
            type="button"
            onClick={send}
            disabled={disabled || !text}
            className="inline-flex h-8 items-center gap-1.5 rounded-md bg-blue-600 px-3.5 text-[13px] font-semibold text-white transition-colors hover:bg-blue-700 focus-visible:ring-2 focus-visible:ring-blue-300 focus-visible:outline-none disabled:opacity-50"
          >
            <SendHorizontal className="size-3.5" aria-hidden />
            {t("gui")}
          </button>
        </div>
      )}
    </fieldset>
  );
}
