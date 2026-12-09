import Link from "next/link";
import type { ReactNode } from "react";
import type { CustomerLastInteraction } from "@/actions/crm-customer-overview";
import type { CustomerWork } from "@/actions/crm-customer-work";
import { workItemHref } from "@/components/projects/project-ui";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { Icon, type IconName } from "@/components/sales/customer/customer-icons";
import { CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { TabError } from "@/components/sales/customer/customer-tab-states";
import { countOrNone, customerProfileHref, summarizeCustomerWork } from "@/lib/crm/customer-profile-model";
import { DUE_SOON_DAYS, formatDeadline } from "@/lib/crm/customer-work-model";

// Tab Tổng quan của hồ sơ khách (OGS-58) — CHỈ XEM, số liệu tự tổng hợp. Mỗi thẻ là link mở đúng tab + bộ lọc trên URL
// (push history → Quay lại về Tổng quan). Không có dữ liệu → "Chưa có" (không hiện số 0), thẻ vẫn bấm được. Mỗi khối có nút
// "Đi tới …"; nguồn dữ liệu của khối lỗi → chỉ khối đó hiện "Không tải được dữ liệu" + Thử lại.
// Khối Dự án & Việc dùng đúng dữ liệu + luật lọc của tab Dự án & Việc (OGS-61, getCustomerWork) → bấm thẻ thấy đúng số việc.
// Không "use client": render ở server.

/** Kết quả tải 1 nguồn số liệu: lỗi thì chỉ khối dùng nguồn đó hiện Lỗi. */
export type Loaded<T> = { ok: true; value: T } | { ok: false };

const INTERACTION_LABEL: Record<string, string> = {
  CALL: "Gọi điện",
  MEETING: "Gặp mặt",
  EMAIL: "Email",
  MESSAGE: "Nhắn tin",
  VISIT: "Ghé thăm",
  NOTE: "Ghi chú",
  COMMENT: "Bình luận",
};

interface CustomerOverviewPanelProps {
  base: string;
  /** Số deal đang mở (pha OPEN — deal-outcome.ts). */
  openDeals: Loaded<number>;
  work: Loaded<CustomerWork>;
  lastInteraction: Loaded<CustomerLastInteraction | null>;
  /** Mốc "bây giờ" của lần render ở server (ISO). */
  nowIso: string;
}

export function CustomerOverviewPanel({ base, openDeals, work, lastInteraction, nowIso }: CustomerOverviewPanelProps) {
  const ws = work.ok ? summarizeCustomerWork(work.value, new Date(nowIso)) : null;
  const next = ws?.next ?? null;
  return (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      <Block title="Deal" icon="deal" goLabel="Đi tới Deal" goHref={customerProfileHref(base, "deals")}>
        {openDeals.ok ? (
          <Cards>
            <StatCard label="Deal mở" value={countOrNone(openDeals.value)} href={customerProfileHref(base, "deals", { dealStatus: "open" })} />
          </Cards>
        ) : (
          <TabError compact />
        )}
      </Block>

      <Block title="Hoạt động" icon="activity" goLabel="Đi tới Hoạt động" goHref={customerProfileHref(base, "activity")}>
        {lastInteraction.ok ? (
          <Cards>
            <StatCard
              label="Tương tác cuối"
              value={lastInteraction.value ? formatVnDate(lastInteraction.value.at) : null}
              sub={lastInteraction.value ? (INTERACTION_LABEL[lastInteraction.value.kind] ?? "Hoạt động") : undefined}
              href={customerProfileHref(base, "activity")}
            />
          </Cards>
        ) : (
          <TabError compact />
        )}
      </Block>

      <Block title="Dự án & Việc" icon="todo" goLabel="Đi tới Dự án & Việc" goHref={customerProfileHref(base, "work")} wide>
        {ws ? (
          <Cards wide>
            <StatCard label="Dự án đang chạy" value={countOrNone(ws.runningProjects)} href={customerProfileHref(base, "work")} />
            <StatCard
              label="Việc đến hạn"
              sub={`Trong ${DUE_SOON_DAYS} ngày tới`}
              value={countOrNone(ws.soon)}
              tone="amber"
              href={customerProfileHref(base, "work", { due: "soon" })}
            />
            <StatCard label="Việc quá hạn" value={countOrNone(ws.overdue)} tone="red" href={customerProfileHref(base, "work", { due: "overdue" })} />
            <StatCard
              label="Việc tiếp theo"
              value={next ? next.title : null}
              sub={next?.due ? `Hạn ${formatDeadline(next.due)}` : undefined}
              text
              href={next ? workItemHref(next.spaceId, next.id) : customerProfileHref(base, "work")}
            />
          </Cards>
        ) : (
          <TabError compact />
        )}
      </Block>

      <Block title="Hồ sơ" icon="user" goLabel="Đi tới Thông tin & Đầu mối" goHref={customerProfileHref(base, "info")} wide>
        <Cards wide>
          {/* Khách chưa có ô Working files (US sau) → "Chưa có", không có link. */}
          <StatCard label="Working files" value={null} />
        </Cards>
      </Block>
    </div>
  );
}

function Block({ title, icon, goLabel, goHref, wide, children }: { title: string; icon: IconName; goLabel: string; goHref: string; wide?: boolean; children: ReactNode }) {
  return (
    <section className={`${CARD} min-w-0 p-4 ${wide ? "xl:col-span-2" : ""}`} aria-label={title}>
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="inline-flex items-center gap-2 text-[13px] font-semibold text-slate-800">
          <Icon name={icon} size={14} className="text-slate-500" />
          {title}
        </h2>
        <Link href={goHref} scroll={false} className={`inline-flex items-center gap-1 rounded text-[12px] font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}>
          {goLabel}
          <Icon name="chevron" size={12} strokeWidth={2.2} className="-rotate-90" />
        </Link>
      </div>
      {children}
    </section>
  );
}

function Cards({ children, wide }: { children: ReactNode; wide?: boolean }) {
  return <div className={`grid grid-cols-1 gap-2 ${wide ? "sm:grid-cols-2 lg:grid-cols-4" : ""}`}>{children}</div>;
}

const TONE = { slate: "text-slate-900", amber: "text-amber-700", red: "text-red-700" } as const;

/** 1 thẻ số liệu: `value` null → "Chưa có". `text` = giá trị là chữ (tên việc) thay vì số. Không `href` → không bấm. */
function StatCard({
  label,
  value,
  sub,
  href,
  tone = "slate",
  text,
}: {
  label: string;
  value: number | string | null;
  sub?: string;
  href?: string;
  tone?: keyof typeof TONE;
  text?: boolean;
}) {
  const body = (
    <>
      <span className="text-[12px] font-medium text-slate-500">{label}</span>
      {value == null ? (
        <span className="text-[15px] font-semibold text-slate-400">Chưa có</span>
      ) : (
        <span className={`${text ? "line-clamp-2 text-[14px]" : "text-[22px] leading-7 tabular-nums"} font-bold ${TONE[tone]}`} title={typeof value === "string" ? value : undefined}>
          {value}
        </span>
      )}
      {sub && value != null && <span className="text-[12px] text-slate-500">{sub}</span>}
    </>
  );
  const cls = "flex min-h-[86px] min-w-0 flex-col gap-1 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2.5";
  if (!href) return <div className={cls}>{body}</div>;
  return (
    <Link href={href} scroll={false} className={`${cls} transition-colors hover:border-blue-300 hover:bg-blue-50/40 ${FOCUS_RING}`}>
      {body}
    </Link>
  );
}
