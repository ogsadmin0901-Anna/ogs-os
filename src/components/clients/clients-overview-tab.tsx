"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { OS_ACTION_CLASS } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { useAppLocale } from "@/components/i18n/use-format";
import { CustomerPicker } from "@/components/clients/customer-picker";
import { OverflowMenu } from "@/components/os/overflow-menu";
import { ClientDeleteFlow, type ClientDeleteTarget } from "@/components/clients/client-delete-flow";
import { ClientTag, ClientsCard, ClientsTable, Money, type ClientsColumn } from "@/components/clients/clients-ui";
import { formatYmd } from "@/lib/finance/finance-format";
import { projectContractStatusCode } from "@/lib/projects/client-project-model";
import {
  brandCreateHref,
  brandPagePath,
  clientsTabHref,
  clientStatusTone,
  contractStatusTone,
  type ClientRow,
  type SelectedClient,
} from "@/lib/crm/clients-screen-model";
import { acceptanceTags, receivedPercent, type ClientsOverview } from "@/lib/crm/clients-overview-model";
import { cn } from "@/lib/utils";

// Tab Tổng quan (OGS-247, Mockup Phần 2 + bản "Sửa Phần 2"): nút "+ Tạo Nhãn hàng" (CEO, Commercial Manager), ô chọn Khách hàng (Tất cả /
// từng khách), thẻ khách đang chọn, 4 thẻ số, bảng Nhãn hàng, bảng Dự án (+ dòng Tổng cộng). Đã thu / Còn phải thu chỉ hiện khi máy chủ gửi
// (người có quyền money.collected.view) — không có quyền thì dữ liệu không có khoá đó, cột / thẻ không dựng.
// OGS-287: bảng Dự án chỉ gồm dự án đang chạy (model); điện thoại (< 768px) thay thẻ 7 dòng bằng danh sách 1 dòng (ProjectRows), máy tính giữ bảng.
// OGS-322: CEO V6.3 (canDelete — máy chủ kiểm lại) có nút ⋯ ở thẻ khách đang chọn (Xoá khách hàng → về "Tất cả") và ở cuối mỗi dòng bảng Nhãn
// hàng (Xoá nhãn → tải lại). Người khác không thấy nút.

type ProjectRow = ClientsOverview["projects"][number];
type BrandRow = ClientsOverview["brands"][number];

export function ClientsOverviewTab({
  spaceId,
  customers,
  selected,
  overview,
  canCreate,
  canDelete = false,
}: {
  spaceId: string;
  customers: readonly ClientRow[];
  selected: SelectedClient | null;
  overview: ClientsOverview;
  canCreate: boolean;
  /** OGS-322: CEO V6.3 — nút Xoá khách / Xoá nhãn. */
  canDelete?: boolean;
}) {
  const router = useRouter();
  const [deleting, setDeleting] = useState<ClientDeleteTarget | null>(null);
  const t = useTranslations("components.clients.overview");
  const tStatus = useTranslations("common.clientStatus");
  const tContract = useTranslations("common.finContractStatus");
  const tChannel = useTranslations("common.brandChannel");
  const locale = useAppLocale();
  const money = overview.canSeeMoney;
  const all = selected === null;

  if (customers.length === 0) {
    return <ScreenEmpty title={t("khongCoKhach")} />;
  }

  const codeOf = (customerId: string) => customers.find((c) => c.id === customerId)?.code ?? null;
  // Nút ⋯ (chỉ CEO V6.3). Bọc ngăn bấm lan lên dòng bảng (menu portal vẫn nổi bọt theo cây React).
  const deleteMenu = (label: string, itemLabel: string, target: ClientDeleteTarget) => (
    <span className="inline-flex" onClick={(e) => e.stopPropagation()}>
      <OverflowMenu
        label={label}
        triggerClassName="md:h-7 md:w-7 h-9 w-9"
        items={[{ key: "delete", label: itemLabel, icon: <Trash2 size={15} />, danger: true, onSelect: () => setDeleting(target) }]}
      />
    </span>
  );
  const brandActions: ClientsColumn<BrandRow> = {
    key: "actions",
    header: t("thaoTac"),
    className: "w-10 whitespace-nowrap text-right",
    cell: (b) =>
      deleteMenu(t("thaoTacVoiNhan", { name: b.name }), t("xoaNhan"), {
        kind: "brand",
        id: b.id,
        name: b.name,
        customerId: b.customerId,
        customerName: b.customerName,
        customerCode: codeOf(b.customerId),
      }),
  };

  const contractLabel = (status: string | null) => {
    const code = projectContractStatusCode(status);
    return code && tContract.has(code) ? tContract(code) : (status ?? "—");
  };

  const brandColumns: ClientsColumn<BrandRow>[] = [
    { key: "customer", header: t("khachHang"), cell: (b) => b.customerName },
    { key: "brand", header: t("nhanHang"), cell: (b) => <span className="font-medium">{b.name}</span> },
    { key: "industry", header: t("nganh"), cell: (b) => b.industry ?? <span className="text-os-muted">—</span> },
    {
      key: "channels",
      header: t("kenh"),
      cell: (b) => (b.channels.length > 0 ? b.channels.map((c) => (tChannel.has(c) ? tChannel(c) : c)).join(", ") : <span className="text-os-muted">—</span>),
    },
    {
      key: "projects",
      header: t("duAn"),
      cell: (b) =>
        b.projects.length === 0 && b.hiddenProjectCount === 0 ? (
          <span className="text-os-muted">{t("chuaCoDuAn")}</span>
        ) : (
          <span className="block space-y-0.5">
            {b.projects.map((p) => (
              <span key={p.id} className="block">
                {p.code ? `${p.code} · ${p.name}` : p.name}
              </span>
            ))}
            {b.hiddenProjectCount > 0 && <span className="block text-os-muted">{t("duAnAn", { n: b.hiddenProjectCount })}</span>}
          </span>
        ),
    },
  ];

  // OGS-299 — điện thoại: bảng gọn 3 cột Nhãn hàng (tên khách nhỏ xám dưới) · Ngành · Số dự án; bấm dòng mở trang Nhãn hàng (xem đủ).
  const brandCompactColumns: ClientsColumn<BrandRow>[] = [
    {
      key: "brand",
      header: t("nhanHang"),
      cell: (b) => (
        <span className="block min-w-0 leading-tight">
          <span className="block truncate text-[14px] font-semibold text-os-ink" title={b.name}>
            {b.name}
          </span>
          <span className="mt-0.5 block truncate text-[12px] text-os-muted">{b.customerName}</span>
        </span>
      ),
    },
    {
      key: "industry",
      header: t("nganh"),
      cell: (b) =>
        b.industry ? (
          <span className="block max-w-[96px] truncate" title={b.industry}>
            {b.industry}
          </span>
        ) : (
          <span className="text-os-muted">—</span>
        ),
    },
    { key: "projects", header: t("duAn"), numeric: true, cell: (b) => b.projects.length + b.hiddenProjectCount },
  ];
  if (canDelete) {
    brandColumns.push(brandActions);
    brandCompactColumns.push(brandActions);
  }

  const projectColumns: ClientsColumn<ProjectRow>[] = [
    {
      key: "project",
      header: t("duAn"),
      cell: (p) => (
        <span className="block min-w-[120px]">
          <span className="block font-medium">{p.code ?? p.name}</span>
          {all && <span className="block text-[12px] text-os-muted">{p.customerName}</span>}
          <span className="block text-[12px] text-os-muted">{p.brandName ?? p.name}</span>
        </span>
      ),
    },
    { key: "service", header: t("dichVu"), cell: (p) => (p.services.length > 0 ? p.services.join(", ") : <span className="text-os-muted">—</span>) },
    { key: "start", header: t("ngayBatDau"), cell: (p) => (p.startDate ? formatYmd(p.startDate, locale) : <span className="text-os-muted">—</span>) },
    { key: "days", header: t("soNgayChay"), numeric: true, cell: (p) => (p.daysRunning ?? "—") },
    { key: "value", header: t("doanhThuTheoHd"), numeric: true, cell: (p) => <Money value={p.contractValue} /> },
    {
      key: "status",
      header: t("statusHd"),
      cell: (p) =>
        p.contractStatus ? <ClientTag tone={contractStatusTone(projectContractStatusCode(p.contractStatus))}>{contractLabel(p.contractStatus)}</ClientTag> : <span className="text-os-muted">—</span>,
    },
    ...(money
      ? ([
          { key: "received", header: t("daThu"), numeric: true, cell: (p) => <Money value={p.received ?? 0} /> },
          { key: "outstanding", header: t("conPhaiThu"), numeric: true, cell: (p) => <Money value={p.outstanding ?? 0} /> },
        ] satisfies ClientsColumn<ProjectRow>[])
      : []),
    { key: "acceptance", header: t("bienBanNghiemThu"), cell: (p) => <AcceptanceCell entries={p.acceptance} /> },
  ];

  const totalCells: Partial<Record<string, ReactNode>> = {
    value: <Money value={overview.totals.contractValue} />,
    ...(money ? { received: <Money value={overview.totals.received ?? 0} />, outstanding: <Money value={overview.totals.outstanding ?? 0} /> } : {}),
  };
  const percent = receivedPercent(overview.totals.receivedRatio);
  const projectHref = (p: ProjectRow) => `/spaces/${p.spaceId}/projects/${p.id}`;

  return (
    <div className="space-y-[var(--os-block-gap)]">
      {canCreate && (
        <div className="flex flex-wrap gap-2">
          <Link href={brandCreateHref(spaceId, selected?.id)} className={cn(OS_ACTION_CLASS, "h-9 px-3 text-[13px]")}>
            <Plus size={14} aria-hidden />
            {t("taoNhanHang")}
          </Link>
        </div>
      )}

      <CustomerPicker spaceId={spaceId} tab="overview" customers={customers} value={selected?.id ?? null} />

      {selected && (
        <ClientsCard>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex min-w-0 flex-wrap items-center gap-2 text-[18px] font-semibold text-os-ink">
              <span className="min-w-0 break-words">{selected.name}</span>
              {selected.code && <ClientTag>{selected.code}</ClientTag>}
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <p className="flex flex-wrap items-center gap-1.5 text-[13px] text-os-muted">
                <ClientTag tone={clientStatusTone(selected.status)}>{tStatus(selected.status)}</ClientTag>
                {selected.picName && <span>· {t("pic", { name: selected.picName })}</span>}
              </p>
              {canDelete &&
                deleteMenu(t("thaoTacVoiKhach", { name: selected.name }), t("xoaKhachHang"), {
                  kind: "customer",
                  id: selected.id,
                  name: selected.name,
                  code: selected.code,
                })}
            </div>
          </div>
        </ClientsCard>
      )}

      <div className={cn("grid grid-cols-1 gap-3 min-[560px]:grid-cols-2", money ? "min-[1100px]:grid-cols-4" : "min-[1100px]:grid-cols-2")}>
        <Kpi label={t("giaTriHd")} value={<Money value={overview.totals.contractValue} />} />
        {money && (
          <Kpi
            label={t("daThu")}
            value={<Money value={overview.totals.received ?? 0} />}
            hint={percent !== null ? t("phanTramDaThu", { n: percent }) : undefined}
          />
        )}
        {money && <Kpi label={t("conPhaiThu")} value={<Money value={overview.totals.outstanding ?? 0} />} />}
        <Kpi label={t("duAnDangChay")} value={overview.totals.runningProjects} />
      </div>

      <ClientsCard title={t("nhanHang")}>
        {overview.brands.length === 0 ? (
          <p data-screen-state="empty" className="py-3 text-[13px] text-os-muted">
            {t("chuaCoNhanHang")}
          </p>
        ) : (
          <ClientsTable
            ariaLabel={t("bangNhanHang")}
            columns={brandColumns}
            compact={{ columns: brandCompactColumns }}
            rows={overview.brands}
            rowKey={(b) => b.id}
            rowHref={(b) => brandPagePath(spaceId, b.customerId, b.id)}
            rowLabel={(b) => t("moNhan", { name: b.name })}
          />
        )}
      </ClientsCard>

      <ClientsCard title={t("duAn")}>
        {overview.projects.length === 0 ? (
          <p data-screen-state="empty" className="py-3 text-[13px] text-os-muted">
            {t("chuaCoDuAnDai")}
          </p>
        ) : (
          <ClientsTable
            ariaLabel={t("bangDuAn")}
            columns={projectColumns}
            rows={overview.projects}
            rowKey={(p) => p.id}
            rowHref={projectHref}
            rowLabel={(p) => t("moDuAn", { name: p.code ?? p.name })}
            minWidth="min-w-[960px]"
            footer={{ label: t("tongCong"), cells: totalCells }}
            mobileList={<ProjectRows rows={overview.projects} href={projectHref} total={overview.totals.contractValue} />}
          />
        )}
        <p className="mt-3 text-[12px] text-os-muted">{money ? t("ghiChuCoTien") : t("ghiChuKhongTien")}</p>
      </ClientsCard>

      {canDelete && (
        <ClientDeleteFlow
          target={deleting}
          onClose={() => setDeleting(null)}
          onDeleted={(x) => {
            setDeleting(null);
            // Xoá khách đang chọn → về "Tất cả"; xoá nhãn → tải lại bảng.
            if (x.kind === "customer") router.push(clientsTabHref(spaceId, "overview", null));
            router.refresh();
          }}
          onChanged={() => router.refresh()}
        />
      )}
    </div>
  );
}

function Kpi({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-xl border border-os-line bg-os-surface p-4">
      {/* OGS-256: không cắt nhãn; số tiền quá dài thì xuống dòng, không tràn khỏi ô. */}
      <p className="break-words text-[13px] font-medium text-os-muted">{label}</p>
      <p className="mt-2 text-right text-[22px] font-semibold leading-tight tabular-nums text-os-ink [overflow-wrap:anywhere] md:text-[24px]">{value}</p>
      {hint && <p className="mt-0.5 text-right text-[12px] text-os-muted">{hint}</p>}
    </div>
  );
}

/**
 * OGS-287 — điện thoại: mỗi dự án 1 dòng (mã · tên, số ngày chạy, doanh thu HĐ căn phải, đủ chữ số); bấm dòng mở chi tiết dự án. Trường trống
 * thì không hiện (không có "—"). Dòng cuối "Tổng doanh thu hợp đồng" luôn có số (0 → "0 ₫").
 */
function ProjectRows({ rows, href, total }: { rows: readonly ProjectRow[]; href: (p: ProjectRow) => string; total: number }) {
  const t = useTranslations("components.clients.overview");
  return (
    <ul aria-label={t("bangDuAn")} className="divide-y divide-os-line-soft rounded-lg border border-os-line bg-os-surface" data-overview-project-rows>
      {rows.map((p) => {
        const title = p.code ? `${p.code} · ${p.name}` : p.name;
        return (
          <li key={p.id}>
            <Link
              href={href(p)}
              aria-label={t("moDuAn", { name: p.code ?? p.name })}
              className="flex min-h-12 items-center gap-3 px-3 py-2 hover:bg-os-page focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-os-accent/40"
            >
              <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-os-ink" title={title}>
                {title}
              </span>
              {p.daysRunning != null && <span className="shrink-0 whitespace-nowrap text-[12px] tabular-nums text-os-muted">{t("soNgay", { n: p.daysRunning })}</span>}
              <Money value={p.contractValue} className="shrink-0 whitespace-nowrap text-right text-[13px] tabular-nums text-os-ink" />
            </Link>
          </li>
        );
      })}
      <li className="flex min-h-12 items-center gap-3 bg-os-page px-3 py-2 font-semibold text-os-ink">
        <span className="min-w-0 flex-1 text-[13px]">{t("tongDoanhThuHd")}</span>
        <Money value={total} className="shrink-0 whitespace-nowrap text-right text-[13px] tabular-nums" />
      </li>
    </ul>
  );
}

function AcceptanceCell({ entries }: { entries: ProjectRow["acceptance"] }) {
  const t = useTranslations("components.clients.overview");
  return (
    <span className="flex flex-col items-start gap-1">
      {acceptanceTags(entries).map((tag) =>
        tag.kind === "notYet" ? (
          <ClientTag key="notYet" faint>
            {t("chuaDenKy")}
          </ClientTag>
        ) : (
          <ClientTag key={`${tag.kind}-${tag.year}-${tag.month}`} tone={tag.kind === "pending" ? "orange" : "plain"}>
            {tag.kind === "signed" ? t("daKyThang", { month: tag.month }) : t("choKyThang", { month: tag.month })}
          </ClientTag>
        ),
      )}
    </span>
  );
}
