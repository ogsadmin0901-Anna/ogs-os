"use client";

import { Fragment, useMemo, type ReactNode } from "react";
import Link from "next/link";
import type { CustomerEvent } from "@/actions/crm-customer-timeline";
import { Icon } from "@/components/sales/customer/customer-icons";
import { Avatar } from "@/components/sales/customer/customer-ui";
import { ActivityExtrasView, SourceBadge } from "@/components/sales/customer/customer-activity-extras";
import { dayLabel, dueState, eventMeta, isTodoEvent, timeOf, vnYmd, type EventMeta } from "@/components/sales/customer/timeline-meta";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Lịch sử trên Dòng thời gian (kiểu Bitrix24): đường dọc + icon tròn màu theo loại, nhóm theo ngày ("Hôm nay",
// "Hôm qua", "Thứ 3, 14/10/2026"); mỗi sự kiện 1 thẻ gọn (người làm, giờ, nội dung, link chứng từ, số tiền bên phải).
// Đổi thông tin / đổi trạng thái deal: dòng gọn không thẻ (đỡ nhiễu). OGS-65: mỗi dòng có nhãn "Ghi tay" / "Hệ thống"; tương tác hiện
// người tham gia, cam kết, link tài liệu (đã che tài liệu hạn chế ở máy chủ), task follow up.

interface TimelineFeedProps {
  items: CustomerEvent[];
  today: string;
  /** Tên thành viên space — tô xanh "@Tên" trong bình luận. */
  mentionNames: string[];
}

const DUE_TONE = {
  overdue: "border-red-200 bg-red-50 text-red-700",
  today: "border-amber-200 bg-amber-50 text-amber-800",
  soon: "border-blue-200 bg-blue-50 text-blue-700",
  later: "border-slate-200 bg-slate-50 text-slate-700",
} as const;

/** Bỏ tiền tố trùng nhãn loại: "Gọi: Hỏi thăm" → "Hỏi thăm"; "Bình luận deal SALES-1 …" → "SALES-1 …". */
function shortTitle(tr: Translate, e: CustomerEvent, meta: EventMeta): string | null {
  const t = e.title;
  if (t === meta.label || (e.kind === "comment" && t === "Bình luận")) return null;
  for (const sep of [": ", " · "]) if (t.startsWith(`${meta.label}${sep}`)) return t.slice(meta.label.length + sep.length);
  if (e.kind === "activity") {
    const idx = t.indexOf(": ");
    return idx > 0 ? t.slice(idx + 2) : null;
  }
  if (e.kind === "deal_comment" && t.startsWith("Bình luận deal ")) return t.slice(tr("binhLuanDeal").length);
  return t;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function useMentionRegex(names: string[]): RegExp | null {
  return useMemo(() => {
    const list = [...new Set(names.filter(Boolean))].sort((a, b) => b.length - a.length).map(escapeRegExp);
    return list.length ? new RegExp(`(@(?:${list.join("|")}))`, "g") : null;
  }, [names]);
}

function withMentions(text: string, re: RegExp | null): ReactNode {
  if (!re) return text;
  return text.split(re).map((part, i) =>
    i % 2 === 1 ? (
      <span key={i} className="rounded bg-blue-50 px-0.5 font-medium text-blue-700">{part}</span>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function TimelineFeed({ items, today, mentionNames }: TimelineFeedProps) {
  const tTimelineMeta = useTranslations("components.sales.customer.timelineMeta");
  const tr = useTranslations("components.sales.customer.timelineFeed");
  const mentionRe = useMentionRegex(mentionNames);
  const groups: { day: string; items: CustomerEvent[] }[] = [];
  for (const e of items) {
    const day = vnYmd(e.at);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(e);
    else groups.push({ day, items: [e] });
  }

  return (
    <div className="@container relative">
      <span aria-hidden className="absolute bottom-3 left-[15.5px] top-3 w-px bg-slate-300" />
      <ol className="relative space-y-5" aria-label={tr("dongThoiGianKhachHang")}>
        {groups.map((g) => (
          <li key={g.day}>
            <h3 className="relative z-10 mb-2.5">
              <span className="inline-flex h-6 items-center rounded-full border border-slate-200 bg-white px-2.5 text-[11px] font-semibold text-slate-700 shadow-[0_1px_1px_rgba(15,23,42,0.04)]">
                {dayLabel(tTimelineMeta, g.day, today)}
              </span>
            </h3>
            <ul className="space-y-2">
              {g.items.map((e) => (
                <FeedItem key={e.key} event={e} today={today} mentionRe={mentionRe} />
              ))}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  );
}

function FeedItem({ event: e, today, mentionRe }: { event: CustomerEvent; today: string; mentionRe: RegExp | null }) {
  const tTimelineMeta = useTranslations("components.sales.customer.timelineMeta");
  const tr = useTranslations("components.sales.customer.timelineFeed");
  const meta = eventMeta(tTimelineMeta, e);
  const todo = isTodoEvent(tTimelineMeta, e);
  const title = todo ? (e.followUp?.note ?? meta.label) : shortTitle(tr, e, meta);
  const linkCls = "rounded hover:text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

  if (meta.compact) {
    return (
      <li className="relative flex items-start gap-3">
        <span className="relative z-10 ml-[6px] mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white text-slate-500 ring-1 ring-slate-300">
          <Icon name={meta.icon} size={11} strokeWidth={2} />
        </span>
        <p className="min-w-0 flex-1 pl-1.5 pt-0.5 text-[12px] leading-5 text-slate-600">
          <SourceBadge source={e.source} />{" "}
          {e.kind === "deal_change" ? (
            <>
              {e.href ? <Link href={e.href} className={`font-semibold text-slate-700 ${linkCls}`}>{e.title.replace(/^Deal /, "")}</Link> : <span className="font-semibold text-slate-700">{e.title}</span>}
              {e.detail && <> · {e.detail}</>}
            </>
          ) : (
            <span className="text-slate-700">{e.title}</span>
          )}
          <span className="whitespace-nowrap text-slate-500"> · {e.actor ? `${e.actor} · ` : ""}{timeOf(e.at)}</span>
        </p>
      </li>
    );
  }

  const isComment = e.kind === "comment" || e.kind === "deal_comment";
  return (
    <li className="relative flex items-start gap-3">
      <span className={`relative z-10 mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white shadow-sm ring-4 ring-[#f1f3f5] ${meta.dot}`}>
        <Icon name={meta.icon} size={15} strokeWidth={2} />
      </span>
      <article className="min-w-0 flex-1 rounded-lg border border-slate-200/80 bg-white px-3.5 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition-shadow hover:shadow-[0_2px_6px_rgba(15,23,42,0.07)]">
        <header className="flex items-center gap-2 text-[12px]">
          <span className={`font-semibold uppercase tracking-wide ${meta.text} text-[11px]`}>{meta.label}</span>
          <span className="text-slate-500">· {timeOf(e.at)}</span>
          <SourceBadge source={e.source} />
          {e.actor && (
            <span className="ml-auto flex min-w-0 items-center gap-1.5 text-slate-600">
              <Avatar name={e.actor} avatarUrl={e.actorAvatarUrl} size={18} />
              <span className="max-w-[160px] truncate">{e.actor}</span>
            </span>
          )}
        </header>
        {title && (
          <p className={`mt-1 min-w-0 break-words text-[13px] font-semibold leading-5 text-slate-800 ${e.struck ? "text-slate-500 line-through" : ""}`}>
            {e.href ? <Link href={e.href} className={linkCls}>{title}</Link> : title}
          </p>
        )}
        {e.detail && (
          <p className={`mt-1 whitespace-pre-line break-words leading-5 ${isComment ? "text-[13px] text-slate-800" : "text-[13px] text-slate-600"}`}>
            {isComment ? withMentions(e.detail, mentionRe) : e.detail}
          </p>
        )}
        <ActivityExtrasView extras={e.extras} />
        {e.followUp && <FollowUpChip followUp={e.followUp} today={today} todo={todo} />}
      </article>
    </li>
  );
}

function FollowUpChip({ followUp: f, today, todo }: { followUp: NonNullable<CustomerEvent["followUp"]>; today: string; todo: boolean }) {
  const tTimelineMeta = useTranslations("components.sales.customer.timelineMeta");
  const tr = useTranslations("components.sales.customer.timelineFeed");
  const due = dueState(tTimelineMeta, f.at, today);
  const tone = f.done ? "border-slate-200 bg-slate-50 text-slate-500" : DUE_TONE[due.tone];
  return (
    <p className={`mt-2 inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-md border px-2 py-1 text-[12px] ${tone}`}>
      <Icon name={f.done ? "check" : "todo"} size={12} className="shrink-0" />
      <span className="font-semibold">{f.done ? tr("daXong") : due.label}</span>
      {!todo && f.note && <span className={f.done ? "line-through" : ""}>· {f.note}</span>}
      {f.by && <span>· {f.by}</span>}
    </p>
  );
}
