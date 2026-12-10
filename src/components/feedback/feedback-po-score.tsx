"use client";

import { useState } from "react";
import { Bot } from "lucide-react";
import type { FeedbackItem } from "@/actions/feedback";
import { RichTextEditor } from "@/components/rich-text-editor";
import { markdownToHtml } from "@/lib/agent/markdown";
import { SCORE_FIELDS } from "./feedback-view";
import { useTranslations } from "next-intl";

// Phần Agent PO trên bảng Feedback (docs/superpowers/specs/2026-11-11-feedback-po-score-design.md — "Giao diện bảng Feedback"):
//  - PoScoredMark: robot nhỏ cạnh ô Score khi lần chấm cuối là Agent PO;
//  - PoScoreBlock: dưới 3 điểm trong khung chi tiết — lý do từng điểm, spec PO viết (thu gọn khi dài), dòng "Đã chỉnh tay" khi người
//    chấm lại sau PO.
// Tách khỏi feedback-board.tsx (file đã ~1000 dòng) — board chỉ gắn vào.

/** Spec dài hơn chừng này (ký tự / dòng) thì thu gọn sẵn, bấm "Xem thêm" mới mở hết. */
const SPEC_COLLAPSE_CHARS = 700;
const SPEC_COLLAPSE_LINES = 14;

/** Giờ Việt Nam cố định (server render và trình duyệt ra cùng 1 chuỗi — không lệch hydrate). */
function formatWhen(d: Date | string): string {
  return new Date(d).toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/** Lần chấm cuối là Agent PO. */
function scoredByPo(f: FeedbackItem): boolean {
  return Boolean(f.scoredAt && f.scoredBy?.isBot);
}

export function PoScoredMark({ f }: { f: FeedbackItem }) {
  const t = useTranslations("components.feedback.feedbackPoScore");
  if (!scoredByPo(f) || !f.scoredAt) return null;
  const label = t("agentPOCham", { value: formatWhen(f.scoredAt) });
  return (
    <span title={label} aria-label={label} className="inline-flex shrink-0 items-center text-violet-500">
      <Bot size={13} aria-hidden />
    </span>
  );
}

export function PoScoreBlock({ f }: { f: FeedbackItem }) {
  const tFeedbackView = useTranslations("components.feedback.feedbackView");
  const t = useTranslations("components.feedback.feedbackPoScore");
  const [expanded, setExpanded] = useState(false);
  const reasons = f.scoreReasons;
  const spec = f.specMd?.trim() || null;
  if (!reasons && !spec) return null;
  // Người chỉnh tay sau khi PO chấm: điểm đang hiện là của người, lý do / spec bên dưới vẫn là của PO.
  const humanEdited = f.scoredAt && f.scoredBy && !f.scoredBy.isBot;
  const long = spec !== null && (spec.length > SPEC_COLLAPSE_CHARS || spec.split("\n").length > SPEC_COLLAPSE_LINES);
  const collapsed = long && !expanded;

  return (
    <div className="col-span-2 mt-1 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
        <span className="flex items-center gap-1.5 font-medium text-slate-700">
          <Bot size={14} aria-hidden className="text-violet-500" />
          {t("agentPO")}
        </span>
        {humanEdited && f.scoredAt && (
          <span className="text-[12px] text-slate-500">
            {t("daChinhTay", { value: f.scoredBy?.name ?? t("nguoiDung"), value2: formatWhen(f.scoredAt) })}
          </span>
        )}
      </div>

      {reasons && (
        <dl className="mt-2 space-y-1 text-[12px] leading-snug">
          {SCORE_FIELDS(tFeedbackView).map(({ field, label }) => (
            <div key={field} className="flex gap-2">
              <dt className="w-[52px] shrink-0 text-slate-500">{label}</dt>
              <dd className="min-w-0 whitespace-pre-wrap break-words text-slate-600">{reasons[field]}</dd>
            </div>
          ))}
        </dl>
      )}

      {spec && (
        <div className="mt-3">
          <div className="mb-1.5 flex items-baseline gap-2 text-[12px]">
            <span className="font-semibold text-slate-700">{t("spec")}</span>
            {f.specAt && <span className="text-slate-400">{t("vietLuc", { value: formatWhen(f.specAt) })}</span>}
          </div>
          <div className={`relative ${collapsed ? "max-h-64 overflow-hidden" : ""}`}>
            <RichTextEditor value={markdownToHtml(spec)} readOnly />
            {collapsed && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-white to-transparent" />}
          </div>
          {long && (
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              className="mt-1.5 rounded text-[12px] font-medium text-blue-600 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-100"
            >
              {expanded ? t("thuGon") : t("xemThem")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
