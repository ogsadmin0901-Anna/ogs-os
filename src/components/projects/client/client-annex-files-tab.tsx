"use client";

import { useTranslations } from "next-intl";
import { ExternalLink } from "lucide-react";
import { AnnexTrackPanel } from "@/components/finance/annex-track-panel";
import { CustomerFinanceTab } from "@/components/finance/customer-finance-tab";
import { useAppLocale } from "@/components/i18n/use-format";
import { formatYmd } from "@/lib/finance/finance-format";
import type { AnnexFileRow } from "@/lib/projects/client-project-model";
import type { ClientAnnexFilesData } from "@/lib/projects/client-project-server";
import { ClientTable, type ClientColumn } from "./client-ui";

// OGS-212 — tab Phụ lục & file của dự án khách (W26; chỉ CEO / Finance — khung OGS-216 ẩn tab với người khác, máy chủ không nạp dữ liệu):
// bảng File · Loại · Ngày (Báo giá đã duyệt · Bằng chứng khách xác nhận · Phụ lục hai bên ký · Hợp đồng) + khối Hợp đồng & Thanh toán lọc
// theo PRJ (dùng lại tab của hồ sơ khách — OGS-210). File là link (không tải file lên ở đây). OGS-368: thêm nhóm Hợp đồng & Phụ lục ở đầu tab
// (6 trạng thái, PIC soạn, ngày gửi / follow-up / ký, link nháp / bản ký, CEO duyệt, lịch sử) — người sửa được Project (không phải CEO /
// Finance) chỉ thấy nhóm này.

export function ClientAnnexFilesTab({ data }: { data: ClientAnnexFilesData }) {
  const t = useTranslations("components.projects.clientProject.annexFiles");
  const locale = useAppLocale();
  const kind: Record<AnnexFileRow["kind"], string> = {
    approvedQuote: t("kind.approvedQuote"),
    customerConfirmation: t("kind.customerConfirmation"),
    signedAnnex: t("kind.signedAnnex"),
    contract: t("kind.contract"),
  };
  const columns: ClientColumn<AnnexFileRow>[] = [
    {
      key: "file",
      header: t("file"),
      mobile: "title",
      cell: (r) => (
        <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-w-0 items-start gap-1 break-all font-medium text-os-ink underline-offset-2 hover:text-blue-700 hover:underline">
          <span className="min-w-0 break-words">{r.name}</span>
          <ExternalLink size={13} aria-hidden className="mt-0.5 shrink-0 text-os-muted" />
          <span className="sr-only">{t("moFile")}</span>
        </a>
      ),
    },
    { key: "kind", header: t("loai"), cell: (r) => kind[r.kind], className: "w-[30%]" },
    { key: "date", header: t("ngay"), cell: (r) => (r.date ? formatYmd(r.date, locale) : "—"), className: "w-[18%]" },
  ];
  return (
    <div className="space-y-5" data-client-annex-files>
      {data.annex ? (
        <AnnexTrackPanel view={data.annex} title={t("hopDongPhuLuc")} />
      ) : (
        <section aria-label={t("hopDongPhuLuc")} className="rounded-xl border border-os-line bg-os-surface p-4" data-annex-track-empty>
          <h3 className="text-[14px] font-semibold text-os-ink">{t("hopDongPhuLuc")}</h3>
          <p className="mt-1 text-[13px] text-os-muted">{t("chuaCoPhuLucTheoDoi")}</p>
        </section>
      )}
      {data.finance && (
        <>
          <ClientTable columns={columns} rows={data.files} rowKey={(r) => r.key} ariaLabel={t("bangFile")} empty={t("chuaCoFile")} />
          <section aria-label={t("hopDongThanhToan")} className="space-y-3">
            <h3 className="text-[14px] font-semibold text-os-ink">{t("hopDongThanhToan")}</h3>
            <CustomerFinanceTab data={data.finance} />
          </section>
        </>
      )}
    </div>
  );
}
