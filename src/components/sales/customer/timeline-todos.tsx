"use client";

import { useState } from "react";
import type { CustomerActivityItem } from "@/actions/crm-customer-activities";
import { Icon } from "@/components/sales/customer/customer-icons";
import { Avatar, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { TODO_LABEL, TODO_TITLE, activityMeta, dueState } from "@/components/sales/customer/timeline-meta";
import { useTranslations } from "next-intl";

// Khối "Việc cần làm" ghim trên Dòng thời gian: việc tiếp theo còn mở của khách (quá hạn đỏ, hôm nay vàng,
// sắp tới), tick để xong. Tick được: người tạo, người được giao, Admin (server kiểm lại).

const PREVIEW = 5;

const DUE_PILL = {
  overdue: "border-red-200 bg-red-50 text-red-700",
  today: "border-amber-200 bg-amber-50 text-amber-800",
  soon: "border-blue-200 bg-blue-50 text-blue-700",
  later: "border-slate-200 bg-slate-50 text-slate-600",
} as const;

interface TimelineTodosProps {
  items: CustomerActivityItem[];
  /** Việc vừa tick, đang chờ server lưu. */
  completing: ReadonlySet<string>;
  today: string;
  meId: string;
  onToggle: (item: CustomerActivityItem) => void;
  /** Bỏ trống = không có nút "+ Thêm việc" (không có quyền sửa khách này). */
  onAdd?: () => void;
}

export function TimelineTodos({ items, completing, today, meId, onToggle, onAdd }: TimelineTodosProps) {
  const t = useTranslations("components.sales.customer.timelineTodos");
  const [showAll, setShowAll] = useState(false);
  const overdue = items.filter((i) => i.followUpAt && i.followUpAt < today).length;

  if (items.length === 0) {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-dashed border-slate-300 bg-white/60 px-4 py-2.5">
        <Icon name="todo" size={16} className="shrink-0 text-slate-500" />
        <p className="min-w-0 flex-1 text-[13px] text-slate-600">{t("khongCoViecCanLam")}</p>
        {onAdd && (
          <button type="button" onClick={onAdd} className={`shrink-0 rounded-md px-2 py-1 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 ${FOCUS_RING}`}>
            {t("themViec")}
          </button>
        )}
      </div>
    );
  }

  const shown = showAll ? items : items.slice(0, PREVIEW);
  return (
    <section className={`${CARD} @container`} aria-label={t("viecCanLam")}>
      <header className="flex items-center gap-2 border-b border-slate-100 px-4 py-2.5">
        <Icon name="todo" size={15} className="text-blue-600" />
        <h2 className="text-[13px] font-semibold text-slate-800">{t("viecCanLam")}</h2>
        <span className="inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-slate-100 px-1.5 text-[11px] font-semibold text-slate-600">{items.length}</span>
        {overdue > 0 && <span className="inline-flex h-[18px] items-center rounded-full bg-red-600 px-1.5 text-[11px] font-semibold text-white">{t("quaHan", { overdue })}</span>}
        {onAdd && (
          <button type="button" onClick={onAdd} className={`ml-auto rounded-md px-2 py-1 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 ${FOCUS_RING}`}>
            {t("themViec")}
          </button>
        )}
      </header>
      <ul className="divide-y divide-slate-100" aria-label={t("danhSachViecCanLam")}>
        {shown.map((it) => (
          <TodoRow key={it.id} item={it} today={today} done={completing.has(it.id)} canToggle={it.canEdit || it.followUpBy?.id === meId} onToggle={() => onToggle(it)} />
        ))}
      </ul>
      {items.length > PREVIEW && (
        <button type="button" onClick={() => setShowAll((s) => !s)} className={`w-full border-t border-slate-100 py-2 text-[12px] font-semibold text-blue-700 hover:bg-slate-50 ${FOCUS_RING}`}>
          {showAll ? t("thuGon") : t("xemThemViec", { value: items.length - PREVIEW })}
        </button>
      )}
    </section>
  );
}

function TodoRow({ item, today, done, canToggle, onToggle }: { item: CustomerActivityItem; today: string; done: boolean; canToggle: boolean; onToggle: () => void }) {
  const tTimelineMeta = useTranslations("components.sales.customer.timelineMeta");
  const t = useTranslations("components.sales.customer.timelineTodos");
  const due = item.followUpAt ? dueState(tTimelineMeta, item.followUpAt, today) : null;
  const todoOnly = item.type === "NOTE" && item.title === TODO_TITLE && !item.note;
  const text = item.followUpNote || (todoOnly ? TODO_LABEL(tTimelineMeta) : item.title) || t("lienHeLaiKhach");
  const origin = todoOnly ? null : `${activityMeta(tTimelineMeta, item.type).label}${item.title ? `: ${item.title}` : ""}`;
  return (
    <li className={`flex items-start gap-3 px-4 py-2.5 transition-[background-color,opacity] hover:bg-slate-50/80 ${done ? "opacity-60" : due?.tone === "overdue" ? "bg-red-50/30" : ""}`}>
      <input
        type="checkbox"
        checked={done}
        disabled={!canToggle || done}
        onChange={onToggle}
        aria-label={t("danhDauXong", { text })}
        title={canToggle ? t("danhDauDaXong") : t("chiNguoiTaoNguoiDuoc")}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer rounded border-slate-300 accent-blue-600 disabled:cursor-not-allowed"
      />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5 @lg:flex-row @lg:items-start @lg:gap-3">
      <div className="min-w-0 flex-1">
        <p className={`break-words text-[13px] font-medium leading-5 text-slate-800 ${done ? "line-through decoration-slate-400" : ""}`}>{text}</p>
        {origin && <p className="truncate text-[12px] text-slate-500">{t("tu", { origin })}</p>}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {due && (
          <span className={`inline-flex h-6 items-center gap-1 whitespace-nowrap rounded-full border px-2 text-[11px] font-semibold ${DUE_PILL[due.tone]}`}>
            <Icon name="clock" size={11} />
            {due.label}
          </span>
        )}
        {item.followUpBy && (
          <span title={t("nguoiLam", { name: item.followUpBy.name })} className="inline-flex items-center gap-1.5">
            <Avatar name={item.followUpBy.name} avatarUrl={item.followUpBy.avatarUrl} size={22} />
            <span className="max-w-[120px] truncate text-[12px] text-slate-600 @lg:sr-only">{item.followUpBy.name}</span>
          </span>
        )}
      </div>
      </div>
    </li>
  );
}
