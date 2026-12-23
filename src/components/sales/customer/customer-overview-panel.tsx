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
import type { CustomerOverview } from "@/lib/crm/customer-overview-model";
import { useFinValueLabels } from "@/components/finance/fin-labels";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatVnd } from "@/lib/finance/finance-format";

// Tab Tổng quan của hồ sơ khách (OGS-58) — CHỈ XEM, số liệu tự tổng hợp. Mỗi thẻ là link mở đúng tab + bộ lọc trên URL
// (push history → Quay lại về Tổng quan). Không có dữ liệu → "Chưa có" (không hiện số 0), thẻ vẫn bấm được. Mỗi khối có nút
// "Đi tới …"; nguồn dữ liệu của khối lỗi → chỉ khối đó hiện "Không tải được dữ liệu" + Thử lại.
// Khối Dự án & Việc dùng đúng dữ liệu + luật lọc của tab Dự án & Việc (OGS-61, getCustomerWork) → bấm thẻ thấy đúng số việc.
// OGS-142: hồ sơ khách theo dõi Dự án (mã PRJ) → khối "Dự án" liệt kê dự án đang chạy (mã · tên · trạng thái), thay khối deal mở
// và ô "Dự án đang chạy" cũ (không còn 2 khối trùng nhau). "Đi tới dự án" mở tab Dự án & Việc.
// Không "use client": render ở server. Riêng khối "Brief khách hàng" (OGS-134, trên cùng) là client component — soạn / lưu / lịch sử.
// OGS-170 Overview (trên cùng): số tổng (Giá trị HĐ · Đã thu · Còn phải thu · Ngân sách · số Nhãn hàng · số Dự án), bảng Nhãn hàng (Khách hàng ·
// Nhãn hàng · Ngành · Kênh · Dự án) và bảng Dự án (Dự án · Status HĐ · Giá trị HĐ · Đã thu · Còn phải thu · Ngân sách). Dữ liệu từ
// loadCustomerOverview (src/lib/crm/customer-overview.ts) — người không có quyền money.collected.view nhận DTO đã bỏ khoá Đã thu / Còn phải
// thu / Ngân sách nên 3 ô + 3 cột đó không hiện (không để ô trống).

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
  /** Overview (OGS-170) — số tổng + bảng Nhãn hàng + bảng Dự án, đã cắt số tiền theo quyền ở máy chủ. */
  overview: Loaded<CustomerOverview>;
  work: Loaded<CustomerWork>;
  lastInteraction: Loaded<CustomerLastInteraction | null>;
  /** Mốc "bây giờ" của lần render ở server (ISO). */
  nowIso: string;
}

/** Số dự án đang chạy hiện ở khối "Dự án"; còn lại ghi "+N dự án khác". */
const PROJECTS_SHOWN = 5;

export function CustomerOverviewPanel({ base, customerId, brief, overview, work, lastInteraction, nowIso }: CustomerOverviewPanelProps) {
  const t = useTranslations("components.sales.customer.customerOverviewPanel");
  const ws = work.ok ? summarizeCustomerWork(work.value, new Date(nowIso)) : null;
  const next = ws?.next ?? null;
  return (
    <div className="grid items-start gap-3 xl:grid-cols-2">
      {overview.ok ? (
        <OverviewSection data={overview.value} />
      ) : (
        <section className={`${CARD} min-w-0 p-4 xl:col-span-2`} aria-label={t("tongQuanKhachHang")}>
          <h2 className="mb-3 inline-flex items-center gap-2 text-[13px] font-semibold text-slate-800">
            <Icon name="activity" size={14} className="text-slate-500" />
            {t("tongQuanKhachHang")}
          </h2>
          <TabError compact />
        </section>
      )}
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
      {/* OGS-216: mỗi Nhãn có link mở trang Nhãn (<base>/brands/<id>). */}
      <CustomerBrandsBlock customerId={customerId} brandBase={`${base}/brands`} />
      {/* OGS-176: Báo giá có phiên bản theo Nhãn — duyệt, gửi khách, lưu xác nhận của khách. OGS-216: kèm link "Mở ở trang Nhãn". */}
      <CustomerQuotesBlock customerId={customerId} brandBase={`${base}/brands`} />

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

const TH = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2.5 align-top text-[13px] text-slate-700";
const NUM = "text-right tabular-nums whitespace-nowrap";
const DASH = "—";

/** OGS-170 Overview: 6 số tổng (3 ô tiền đã thu chỉ khi DTO còn khoá) + bảng Nhãn hàng + bảng Dự án. */
function OverviewSection({ data }: { data: CustomerOverview }) {
  const t = useTranslations("components.sales.customer.customerOverviewPanel");
  const tChannel = useTranslations("common.brandChannel");
  const vl = useFinValueLabels();
  const locale = useAppLocale();
  const money = (n: number | null | undefined) => (n == null ? null : t("vnd", { value: formatVnd(n, locale) }));
  const { totals, hiddenProjects: hidden } = data;
  // Cột / ô tiền đã thu: theo khoá có trong DTO (máy chủ đã bỏ khi không có quyền) — không dựa riêng vào cờ.
  const showMoney = "received" in totals;
  return (
    <section className={`${CARD} min-w-0 space-y-4 p-4 xl:col-span-2`} aria-label={t("tongQuanKhachHang")}>
      <h2 className="inline-flex items-center gap-2 text-[13px] font-semibold text-slate-800">
        <Icon name="activity" size={14} className="text-slate-500" />
        {t("tongQuanKhachHang")}
      </h2>
      <div className={`grid grid-cols-2 gap-2 sm:grid-cols-3 ${showMoney ? "xl:grid-cols-6" : ""}`}>
        <StatCard label={t("giaTriHD")} value={money(totals.contractValue)} sub={t("chuaVATBoHDHuy")} />
        {"received" in totals && <StatCard label={t("daThu")} value={money(totals.received)} />}
        {"outstanding" in totals && <StatCard label={t("conPhaiThu")} value={money(totals.outstanding)} tone={(totals.outstanding ?? 0) > 0 ? "amber" : "slate"} />}
        {"budget" in totals && <StatCard label={t("nganSach")} value={money(totals.budget)} />}
        <StatCard label={t("nhanHang")} value={totals.brandCount} />
        <StatCard label={t("duAn")} value={totals.projectCount} />
      </div>

      <div className="min-w-0">
        <h3 className="mb-2 text-[12px] font-semibold text-slate-600">
          {t("nhanHang")} <span className="font-normal tabular-nums text-slate-400">({data.brands.length})</span>
        </h3>
        {data.brands.length === 0 ? (
          <EmptyBox label={t("chuaCoNhanHang")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full min-w-[640px]">
              <thead className="bg-slate-50/70">
                <tr>
                  <th className={TH}>{t("khachHang")}</th>
                  <th className={TH}>{t("nhanHang")}</th>
                  <th className={TH}>{t("nganh")}</th>
                  <th className={TH}>{t("kenh")}</th>
                  <th className={TH}>{t("duAn")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.brands.map((b) => (
                  <tr key={b.id}>
                    <td className={TD}>{b.customerName}</td>
                    <td className={`${TD} font-semibold text-slate-800`}>{b.name}</td>
                    <td className={TD}>{b.industry ?? DASH}</td>
                    <td className={TD}>{b.channels.length > 0 ? b.channels.map((c) => tChannel(c)).join(", ") : DASH}</td>
                    <td className={TD}>
                      {b.projects.length === 0 && b.hiddenProjectCount === 0 ? (
                        DASH
                      ) : (
                        <ul className="space-y-0.5">
                          {b.projects.map((p) => (
                            <li key={p.id}>
                              <ProjectName project={p} />
                            </li>
                          ))}
                          {b.hiddenProjectCount > 0 && (
                            <li className="text-[12px] italic text-slate-500">{t("duAnKhongDuocXem", { count: b.hiddenProjectCount })}</li>
                          )}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="min-w-0">
        <h3 className="mb-2 text-[12px] font-semibold text-slate-600">
          {t("duAnHopDong")} <span className="font-normal tabular-nums text-slate-400">({totals.projectCount})</span>
        </h3>
        {data.projects.length === 0 && !hidden ? (
          <EmptyBox label={t("chuaCoDuAn")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className={`w-full ${showMoney ? "min-w-[820px]" : "min-w-[520px]"}`}>
              <thead className="bg-slate-50/70">
                <tr>
                  <th className={TH}>{t("duAn")}</th>
                  <th className={TH}>{t("statusHD")}</th>
                  <th className={`${TH} text-right`}>{t("giaTriHD")}</th>
                  {showMoney && <th className={`${TH} text-right`}>{t("daThu")}</th>}
                  {showMoney && <th className={`${TH} text-right`}>{t("conPhaiThu")}</th>}
                  {showMoney && <th className={`${TH} text-right`}>{t("nganSach")}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.projects.map((p) => (
                  <tr key={p.id}>
                    <td className={TD}>
                      <ProjectName project={p} />
                    </td>
                    <td className={TD}>
                      {p.contractStatus ? (
                        <span className="inline-flex rounded bg-blue-50 px-1.5 py-0.5 text-[12px] font-semibold text-blue-800">{vl.contractStatus(p.contractStatus)}</span>
                      ) : (
                        DASH
                      )}
                    </td>
                    <td className={`${TD} ${NUM}`}>{money(p.contractValue)}</td>
                    {showMoney && <td className={`${TD} ${NUM}`}>{money(p.received) ?? DASH}</td>}
                    {showMoney && <td className={`${TD} ${NUM}`}>{money(p.outstanding) ?? DASH}</td>}
                    {showMoney && <td className={`${TD} ${NUM}`}>{money(p.budget) ?? DASH}</td>}
                  </tr>
                ))}
                {hidden && (
                  // Dự án Riêng tư / space người xem không vào được: chỉ số đếm + tổng tiền (máy chủ không gửi tên, mã, Trạng thái HĐ).
                  <tr className="bg-slate-50/50">
                    <td className={`${TD} italic text-slate-500`}>{t("duAnKhongDuocXem", { count: hidden.count })}</td>
                    <td className={TD}>{DASH}</td>
                    <td className={`${TD} ${NUM}`}>{money(hidden.contractValue)}</td>
                    {showMoney && <td className={`${TD} ${NUM}`}>{money(hidden.received) ?? DASH}</td>}
                    {showMoney && <td className={`${TD} ${NUM}`}>{money(hidden.outstanding) ?? DASH}</td>}
                    {showMoney && <td className={`${TD} ${NUM}`}>{money(hidden.budget) ?? DASH}</td>}
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}

/** Mã PRJ · tên dự án — link trang dự án (máy chủ chỉ gửi dự án người xem mở được). */
function ProjectName({ project }: { project: { id: string; code: string | null; name: string; spaceId: string } }) {
  const label = (
    <>
      {project.code && <span className="mr-1.5 font-mono text-[12px] font-semibold text-slate-500">{project.code}</span>}
      <span className="break-words">{project.name}</span>
    </>
  );
  return (
    <Link href={projectHref(project.spaceId, project.id)} className={`font-semibold text-blue-700 hover:underline ${FOCUS_RING}`}>
      {label}
    </Link>
  );
}

function EmptyBox({ label }: { label: string }) {
  return <p className="rounded-lg border border-dashed border-slate-200 px-3 py-4 text-center text-[13px] font-medium text-slate-400">{label}</p>;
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
