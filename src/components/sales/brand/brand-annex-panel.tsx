"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { OS_ACTION_CLASS, SectionCard } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { DocLink, useFinanceAction } from "@/components/finance/finance-ui";
import { AnnexStatusChip, ProjectLink } from "@/components/finance/annex-ui";
import { BrandLockLine } from "@/components/sales/brand/brand-steps";
import { issueFinAnnexProject } from "@/actions/finance-annexes";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import type { AnnexAbilities, AnnexDto } from "@/lib/annexes/annex-model";

// Tab "Phụ lục & PRJ" của trang Nhãn (OGS-211, Mockup V6.3). OGS-368: PRJ cấp theo báo giá CEO đã duyệt + email khách đồng ý (không cần phụ lục
// đã ký) → mỗi PRJ có 1 phụ lục theo dõi sau (6 trạng thái). Mỗi phụ lục của Nhãn 1 thẻ: trạng thái, PRJ, báo giá, việc nguồn, PIC soạn,
// link bản nháp / bản ký, ngày ký + link mở nhóm Hợp đồng & Phụ lục của PRJ để sửa. Nút Cấp PRJ cũ chỉ còn cho phụ lục cũ «Đã ký» chưa có PRJ
// (máy chủ kiểm lại — annex-server.ts).

export function BrandAnnexPanel({
  annexes,
  can,
}: {
  brandId: string;
  annexes: readonly AnnexDto[];
  can: AnnexAbilities;
  /** Xác nhận hợp lệ của khách (giữ chữ ký cũ của props — không còn khoá theo xác nhận). */
  confirmation: { version: number; appendixTaskId: string | null } | null;
}) {
  const t = useTranslations("components.sales.brandPage.annex");
  if (annexes.length === 0) {
    return (
      <SectionCard title={t("phuLucHopDongTieuDe")}>
        <ScreenEmpty title={t("chuaCoPhuLuc")} hint={t("chuaCoPhuLucGoiY")} />
      </SectionCard>
    );
  }
  return (
    <div className="min-w-0" data-brand-annexes>
      {annexes.map((a) => (
        <AnnexCard key={a.id} annex={a} can={can} />
      ))}
    </div>
  );
}

function AnnexCard({ annex: a, can }: { annex: AnnexDto; can: AnnexAbilities }) {
  const t = useTranslations("components.sales.brandPage.annex");
  const { run, busy } = useFinanceAction();
  const number = a.number ?? t("chuaCoSo");
  const rows: { label: string; value: ReactNode }[] = [
    { label: t("prj"), value: a.project ? <ProjectLink project={a.project} /> : t("chuaCoPrj") },
    { label: t("tuBaoGia"), value: a.quote ? t("tuBaoGiaV", { version: a.quote.version }) : "—" },
    { label: t("viecNguon"), value: a.source_task ? (a.source_task.code ? `${a.source_task.code} · ${a.source_task.title}` : a.source_task.title) : "—" },
    { label: t("picSoan"), value: a.draft_pic?.name ?? "—" },
    { label: t("ceoDuyet"), value: a.ceo_approved_by ? `${a.ceo_approved_by.name} · ${formatVnDate(a.ceo_approved_at)}` : t("chuaDuyet") },
    { label: t("linkBanNhap"), value: <DocLink url={a.draft_url} /> },
    { label: t("linkBanKy"), value: <DocLink url={a.signed_url} /> },
    { label: t("ngayKy"), value: a.signed_date ? formatVnDate(`${a.signed_date}T00:00:00+07:00`) : "—" },
  ];
  // Phụ lục gắn PRJ → mở nhóm Hợp đồng & Phụ lục của PRJ (tab Phụ lục & file); phụ lục cũ chưa có PRJ → chi tiết ở Finance.
  const href = a.project ? `${a.project.href}?tab=annex-files` : `/finance/annexes/${a.id}`;
  return (
    <SectionCard
      title={t("phuLucHopDong", { number })}
      action={<AnnexStatusChip status={a.status} />}
      subtitle={
        <Link href={href} className="font-medium text-os-accent-ink hover:underline">
          {t("moPhuLuc")}
        </Link>
      }
    >
      <div className="space-y-3">
        <dl className="divide-y divide-os-line rounded-lg border border-os-line text-[13px]">
          {rows.map((r) => (
            <div key={r.label} className="flex min-w-0 flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-3">
              <dt className="shrink-0 text-os-muted sm:w-44">{r.label}</dt>
              <dd className="min-w-0 break-words text-os-ink">{r.value}</dd>
            </div>
          ))}
        </dl>
        {!a.project && a.legacy_issue && can["issue-project"] && (
          <div className="space-y-1.5">
            <button
              type="button"
              className={OS_ACTION_CLASS}
              disabled={busy}
              onClick={() =>
                void run(
                  () => issueFinAnnexProject(a.id),
                  (r) => (r.created ? t("daCapPRJ", { code: r.project.code ?? r.project.name, count: r.attached_tasks }) : t("daCoPRJ", { code: r.project.code ?? r.project.name })),
                )
              }
            >
              {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
              {t("nutCapPRJ")}
            </button>
            <BrandLockLine>{t("capPrjCuGoiY")}</BrandLockLine>
          </div>
        )}
      </div>
    </SectionCard>
  );
}
