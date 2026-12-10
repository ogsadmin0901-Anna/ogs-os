"use client";

import { useId, useState, type ReactNode } from "react";
import { RotateCw } from "lucide-react";
import {
  hasDescription,
  isLongDescription,
  type DiscussionSource,
  type DiscussionWork,
} from "@/lib/calendar-discussion";
import { DiscussionComments, RichTextView } from "./calendar-discussion-comments";
import { Section } from "./task-detail-sections";
import { useCalendarDiscussion } from "./use-calendar-discussion";
import { useTranslations } from "next-intl";

// Phần "Mô tả" + "Bình luận" của popup Calendar (popup sự kiện trên lưới, tab "Theo sản phẩm", popup chi tiết việc).
// Tự tải theo khối (blockId) hoặc theo việc (task) khi popup mở — không cần dữ liệu lưới:
//  - Sự kiện gắn Story / Task / subtask → mô tả + bình luận của việc đó (subtask: kèm mô tả việc cha, thu gọn).
//  - Sự kiện riêng → mô tả = ghi chú của sự kiện, bình luận của chính sự kiện.

const TOGGLE_CLASS =
  "rounded text-[12px] font-medium text-blue-700 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40";

/** Nội dung dài → thu gọn (cao tối đa ~7 dòng, mờ dần) + nút Xem thêm / Thu gọn. */
function Collapsible({ long, children }: { long: boolean; children: ReactNode }) {
  const t = useTranslations("components.spaces.calendar.calendarDiscussion");
  const [open, setOpen] = useState(false);
  const contentId = useId();
  if (!long) return <>{children}</>;
  return (
    <div>
      <div id={contentId} className={open ? "" : "relative max-h-36 overflow-hidden"}>
        {children}
        {!open && <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 h-8 bg-gradient-to-t from-white" />}
      </div>
      <button type="button" aria-expanded={open} aria-controls={contentId} onClick={() => setOpen((v) => !v)} className={`mt-1 ${TOGGLE_CLASS}`}>
        {open ? t("thuGon") : t("xemThem")}
      </button>
    </div>
  );
}

function Description({ value, format, empty }: { value: string | null; format: "html" | "text"; empty: string }) {
  if (!hasDescription(value, format)) return <p className="text-[12px] text-slate-500">{empty}</p>;
  return (
    <Collapsible long={isLongDescription(value, format)}>
      {format === "html" ? (
        <div data-discussion-description className="break-words text-[13px] text-slate-700">
          <RichTextView value={value} />
        </div>
      ) : (
        <p data-discussion-description className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-slate-700">
          {value}
        </p>
      )}
    </Collapsible>
  );
}


/** Mô tả của việc cha (đang xem subtask) — mở khi cần. */
function ParentDescription({ parent }: { parent: DiscussionWork }) {
  const t = useTranslations("components.spaces.calendar.calendarDiscussion");
  if (!hasDescription(parent.description, "html")) return null;
  return (
    <details className="rounded-lg border border-slate-200">
      <summary className="cursor-pointer select-none truncate rounded-lg px-2.5 py-2 text-[12px] font-medium text-slate-600 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40">
        {t("moTaViecCha", { title: parent.title })}
      </summary>
      <div className="border-t border-slate-100 px-2.5 py-2">
        <Description value={parent.description} format="html" empty="" />
      </div>
    </details>
  );
}

function Skeleton() {
  return (
    <div aria-hidden className="space-y-2">
      <div className="h-3.5 w-3/4 animate-pulse rounded bg-slate-100" />
      <div className="h-3.5 w-1/2 animate-pulse rounded bg-slate-100" />
    </div>
  );
}

interface CalendarDiscussionProps {
  source: DiscussionSource;
}

export function CalendarDiscussion({ source }: CalendarDiscussionProps) {
  const t = useTranslations("components.spaces.calendar.calendarDiscussion");
  const { data, comments, error, loading, retry, add, edit, remove } = useCalendarDiscussion(source);

  if (error) {
    return (
      <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-[12px] text-red-700">
        <p>{error}</p>
        <button type="button" onClick={retry} className="mt-1.5 inline-flex items-center gap-1 rounded font-semibold hover:underline">
          <RotateCw size={12} aria-hidden /> {t("thuLai")}
        </button>
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div aria-busy className="space-y-4" data-discussion-loading>
        <Section title={t("moTa")}>
          <Skeleton />
        </Section>
        <Section title={t("binhLuan")}>
          <Skeleton />
        </Section>
      </div>
    );
  }

  if (data.kind === "hidden") return null;
  const thread = data.thread;
  const countAside = thread ? `${comments.length}` : null;
  return (
    <div className="space-y-4" data-discussion={data.kind}>
      {data.kind === "work" ? (
        <Section title={t("moTa")}>
          <div className="space-y-2">
            <Description value={data.work.description} format="html" empty={t("chuaCoMoTa")} />
            {data.parent && <ParentDescription parent={data.parent} />}
          </div>
        </Section>
      ) : (
        <Section title={t("moTa")}>
          <Description value={data.notes} format="text" empty={t("suKienChuaCoMo")} />
        </Section>
      )}
      <Section title={t("binhLuan")} aside={countAside}>
        {thread ? (
          <DiscussionComments thread={thread} comments={comments} onAdd={add} onEdit={edit} onDelete={(comment) => void remove(comment)} />
        ) : (
          <p className="text-[12px] text-slate-500">{t("chiNguoiTrongSuKien")}</p>
        )}
      </Section>
    </div>
  );
}
