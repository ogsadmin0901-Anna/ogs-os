import Link from "next/link";
import type { ReactNode } from "react";
import type { CustomerLastInteraction } from "@/actions/crm-customer-overview";
import type { CustomerBriefData } from "@/actions/crm-customer-brief";
import type { CustomerWork } from "@/actions/crm-customer-work";
import { projectHref, workItemHref } from "@/components/projects/project-ui";
import { CustomerBriefBlock } from "@/components/sales/customer/customer-brief-block";
import { CustomerBrandsBlock } from "@/components/sales/customer/customer-brands-block";
import { CustomerQuotesBlock } from "@/components/sales/customer/customer-quotes-block";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { Icon, type IconName } from "@/components/sales/customer/customer-icons";
import { CARD, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { TabError } from "@/components/sales/customer/customer-tab-states";
import { countOrNone, customerProfileHref, runningCustomerProjects, summarizeCustomerWork } from "@/lib/crm/customer-profile-model";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { DUE_SOON_DAYS, formatDeadline } from "@/lib/crm/customer-work-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Tab Tổng quan của hồ sơ khách (OGS-58) — CHỈ XEM, số liệu tự tổng hợp. Mỗi thẻ là link mở đúng tab + bộ lọc trên URL
// (push history → Quay lại về Tổng quan). Không có dữ liệu → "Chưa có" (không hiện số 0), thẻ vẫn bấm được. Mỗi khối có nút
// "Đi tới …"; nguồn dữ liệu của khối lỗi → chỉ khối đó hiện "Không tải được dữ liệu" + Thử lại.
// Khối Dự án & Việc dùng đúng dữ liệu + luật lọc của tab Dự án & Việc (OGS-61, getCustomerWork) → bấm thẻ thấy đúng số việc.
// OGS-142: hồ sơ khách theo dõi Dự án (mã PRJ) → khối "Dự án" liệt kê dự án đang chạy (mã · tên · trạng thái), thay khối deal mở
// và ô "Dự án đang chạy" cũ (không còn 2 khối trùng nhau). "Đi tới dự án" mở tab Dự án & Việc.
// Không "use client": render ở server. Riêng khối "Brief khách hàng" (OGS-134, trên cùng) là client component — soạn / lưu / lịch sử.

/** Kết quả tải 1 nguồn số liệu: lỗi thì chỉ khối dùng nguồn đó hiện Lỗi. */
export type Loaded<T> = { ok: true; value: T } | { ok: false };

const INTERACTION_LABEL = (t: Translate): Record<string, string> => ({
  CALL: t("goi"),
  MEETING: t("hop"),
  EMAIL: t("email"),
  MESSAGE: t("nhanTin"),
  VISIT: t("gheTham"),
  NOTE: t("ghiChu"),
  COMMENT: t("binhLuan"),
});

interface CustomerOverviewPanelProps {
  base: string;
  customerId: string;
  /** Brief khách hàng (OGS-134) — lỗi tải thì chỉ khối Brief hiện Lỗi. */
  brief: Loaded<CustomerBriefData>;
  work: Loaded<CustomerWork>;
  lastInteraction: Loaded<CustomerLastInteraction | null>;
  /** Mốc "bây giờ" của lần render ở server (ISO). */
  nowIso: string;
}

/** Số dự án đang chạy hiện ở khối "Dự án"; còn lại ghi "+N dự án khác". */
const PROJECTS_SHOWN = 5;

export function CustomerOverviewPanel({ base, customerId, brief, work, lastInteraction, nowIso }: CustomerOverviewPanelProps) {
  const t = useTranslations("components.sales.customer.customerOverviewPanel");
  const ws = work.ok ? summarizeCustomerWork(work.value, new Date(nowIso)) : null;
  const next = ws?.next ?? null;
  return (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      {brief.ok ? (
        <CustomerBriefBlock key={customerId} customerId={customerId} initial={brief.value} />
      ) : (
        <section className={`${CARD} min-w-0 p-4 xl:col-span-2`} aria-label={t("briefKhachHang")}>
          <h2 className="mb-3 inline-flex items-center gap-2 text-[13px] font-semibold text-slate-800">
            <Icon name="note" size={14} className="text-slate-500" />
            {t("briefKhachHang")}
          </h2>
          <TabError compact />
        </section>
      )}
      {/* OGS-171: Nhãn (brand) của khách — chọn khi tạo việc Clients. */}
      <CustomerBrandsBlock customerId={customerId} />
      {/* OGS-176: Báo giá có phiên bản theo Nhãn — duyệt, gửi khách, lưu xác nhận của khách. */}
      <CustomerQuotesBlock customerId={customerId} />

      <Block title={t("duAn")} icon="todo" goLabel={t("diToiDuAn")} goHref={customerProfileHref(base, "catalog")}>
        {work.ok ? <RunningProjects projects={work.value.projects} /> : <TabError compact />}
      </Block>

      <Block title={t("hoatDong")} icon="activity" goLabel={t("diToiHoatDong")} goHref={customerProfileHref(base, "info", { section: "timeline" })}>
        {lastInteraction.ok ? (
          <Cards>
            <StatCard
              label={t("tuongTacCuoi")}
              value={lastInteraction.value ? formatVnDate(lastInteraction.value.at) : null}
              sub={lastInteraction.value ? (INTERACTION_LABEL(t)[lastInteraction.value.kind] ?? t("hoatDong")) : undefined}
              href={customerProfileHref(base, "info", { section: "activities" })}
            />
          </Cards>
        ) : (
          <TabError compact />
        )}
      </Block>

      <Block title={t("viec")} icon="todo" goLabel={t("diToiDuAnViec")} goHref={customerProfileHref(base, "catalog")} wide>
        {ws ? (
          <Cards wide>
            <StatCard
              label={t("viecDenHan")}
              sub={t("trongNgayToi", { DUE_SOON_DAYS })}
              value={countOrNone(ws.soon)}
              tone="amber"
              href={customerProfileHref(base, "catalog", { due: "soon" })}
            />
            <StatCard label={t("viecQuaHan")} value={countOrNone(ws.overdue)} tone="red" href={customerProfileHref(base, "catalog", { due: "overdue" })} />
            <StatCard
              label={t("viecTiepTheo")}
              value={next ? next.title : null}
              sub={next?.due ? t("han", { value: formatDeadline(next.due) }) : undefined}
              text
              href={next ? workItemHref(next.spaceId, next.id) : customerProfileHref(base, "catalog")}
            />
          </Cards>
        ) : (
          <TabError compact />
        )}
      </Block>

      <Block title={t("hoSo")} icon="user" goLabel={t("diToiThongTinDau")} goHref={customerProfileHref(base, "info")} wide>
        <Cards wide>
          {/* Khách chưa có ô Working files (US sau) → "Chưa có", không có link. */}
          <StatCard label={t("workingFiles")} value={null} />
        </Cards>
      </Block>
    </div>
  );
}

/** Danh sách "Dự án đang chạy": mã PRJ · tên (link trang dự án) · trạng thái. Trống → "Chưa có dự án". */
function RunningProjects({ projects }: { projects: CustomerWork["projects"] }) {
  const t = useTranslations("components.sales.customer.customerOverviewPanel");
  const tlCheckInStatus = useTranslations("common.checkInStatus");
  const running = runningCustomerProjects(projects);
  return (
    <div>
      <p className="mb-2 text-[12px] font-medium text-slate-500">
        {t("duAnDangChay")} {running.length > 0 && <span className="tabular-nums text-slate-400">({running.length})</span>}
      </p>
      {running.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-[13px] font-medium text-slate-400">{t("chuaCoDuAn")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-slate-50/60">
          {running.slice(0, PROJECTS_SHOWN).map((p) => (
            <li key={p.id}>
              <Link
                href={projectHref(p.spaceId, p.id)}
                className={`flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-[13px] transition-colors hover:bg-blue-50/40 ${FOCUS_RING}`}
              >
                <span className="shrink-0 font-mono text-[12px] font-semibold text-slate-500">{p.code ?? "—"}</span>
                <span className="min-w-0 flex-1 break-words font-semibold text-slate-800">{p.name}</span>
                <span className={`inline-flex shrink-0 rounded px-1.5 py-0.5 text-[11px] font-semibold ${GOAL_STATUS_META[p.status].lozenge}`}>
                  {tlCheckInStatus(p.status)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {running.length > PROJECTS_SHOWN && (
        <p className="mt-1.5 text-[12px] text-slate-500">{t("conDuAnKhac", { count: running.length - PROJECTS_SHOWN })}</p>
      )}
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
  const t = useTranslations("components.sales.customer.customerOverviewPanel");
  const body = (
    <>
      <span className="text-[12px] font-medium text-slate-500">{label}</span>
      {value == null ? (
        <span className="text-[15px] font-semibold text-slate-400">{t("chuaCo")}</span>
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
