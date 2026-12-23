"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { OS_ACTION_CLASS, SectionCard } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { DocLink, useFinanceAction } from "@/components/finance/finance-ui";
import { AnnexStatusChip, CreateAnnexButton, FileSaveBox, ProjectLink } from "@/components/finance/annex-ui";
import { BrandLockLine, BrandStepList } from "@/components/sales/brand/brand-steps";
import { issueFinAnnexProject, setFinAnnexSignedFile, stepFinAnnex } from "@/actions/finance-annexes";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import type { AnnexAbilities, AnnexDto, AnnexStatusValue } from "@/lib/annexes/annex-model";

// Tab "Phụ lục & PRJ" của trang Nhãn (OGS-211, Mockup V6.3). Chưa có xác nhận hợp lệ của khách → dòng khoá. Mỗi phụ lục của Nhãn 1 thẻ
// "Phụ lục hợp đồng · {mã PL}": 4 bước (Finance soạn và trình · CEO duyệt bản cuối · Hai bên ký, lưu file · Cấp PRJ), bảng thông tin, nút theo
// vai (CEO duyệt · Finance / CEO tải file hai bên ký · người có quyền tạo PRJ cấp PRJ) và dòng khoá "Chưa có file hai bên ký thì không cấp
// PRJ". Dùng lại server action màn Finance (OGS-177) — máy chủ kiểm lại quyền + trạng thái + file ký (annex-server.ts annexIssueDecision).

const ANNEX_STEPS = ["draft", "ceo", "signed", "prj"] as const;
const PROGRESS: Record<AnnexStatusValue, number> = { DRAFT: 0, SUBMITTED: 1, CEO_APPROVED: 2, SIGNED: 3, PROJECT_ISSUED: 4 };

export function BrandAnnexPanel({
  brandId,
  annexes,
  can,
  confirmation,
}: {
  brandId: string;
  annexes: readonly AnnexDto[];
  can: AnnexAbilities;
  /** Xác nhận hợp lệ của khách (null = chưa xác nhận đúng bản → khoá). */
  confirmation: { version: number; appendixTaskId: string | null } | null;
}) {
  const t = useTranslations("components.sales.brandPage.annex");
  if (!confirmation && annexes.length === 0) {
    return (
      <SectionCard title={t("phuLucHopDongTieuDe")}>
        <BrandLockLine tone="warning">{t("khoa")}</BrandLockLine>
      </SectionCard>
    );
  }
  return (
    <div className="min-w-0" data-brand-annexes>
      {!confirmation && (
        <div className="mb-3">
          <BrandLockLine tone="warning">{t("khoa")}</BrandLockLine>
        </div>
      )}
      {annexes.length === 0 ? (
        <SectionCard title={t("phuLucHopDongTieuDe")}>
          <ScreenEmpty
            title={t("chuaCoPhuLuc")}
            hint={t("chuaCoPhuLucGoiY")}
            action={can.create ? <CreateAnnexButton prefillTaskId={confirmation?.appendixTaskId ?? null} prefillBrandId={brandId} /> : undefined}
          />
          <div className="mt-3 space-y-1.5">
            <BrandLockLine>{t("khoaCap")}</BrandLockLine>
            <p className="text-[12px] text-os-muted">{t("khongPhuLuc")}</p>
          </div>
        </SectionCard>
      ) : (
        annexes.map((a) => <AnnexCard key={a.id} annex={a} can={can} />)
      )}
    </div>
  );
}

function AnnexCard({ annex: a, can }: { annex: AnnexDto; can: AnnexAbilities }) {
  const t = useTranslations("components.sales.brandPage.annex");
  const { run, busy } = useFinanceAction();
  const status = a.status as AnnexStatusValue;
  const n = PROGRESS[status];
  const label = { draft: t("buocSoan"), ceo: t("buocCeo"), signed: t("buocKy"), prj: t("buocCap") } as const;
  const steps = ANNEX_STEPS.map((key, i) => ({
    key,
    label: label[key],
    done: n > i,
    current: n === i,
    stateLabel: n > i ? t("daXong") : n === i ? t("dangCho") : t("chuaMo"),
  }));
  const rows: { label: string; value: ReactNode }[] = [
    { label: t("tuBaoGia"), value: a.quote ? t("tuBaoGiaV", { version: a.quote.version }) : "—" },
    { label: t("viecNguon"), value: a.source_task ? (a.source_task.code ? `${a.source_task.code} · ${a.source_task.title}` : a.source_task.title) : "—" },
    { label: t("nguoiSoan"), value: a.created_by ? `${a.created_by.name} · ${formatVnDate(a.created_at)}` : "—" },
    { label: t("fileBanCuoi"), value: <DocLink url={a.final_file_url} /> },
    { label: t("fileHaiBenKy"), value: a.signed_file_url ? <span className="inline-flex flex-wrap gap-1"><DocLink url={a.signed_file_url} /> {formatVnDate(a.signed_at)}</span> : "—" },
  ];
  const upload = { route: "/api/upload-annex", field: "annexId", id: a.id } as const;
  return (
    <SectionCard
      title={t("phuLucHopDong", { number: a.number })}
      action={<AnnexStatusChip status={status} />}
      subtitle={
        <Link href={`/finance/annexes/${a.id}`} className="font-medium text-os-accent-ink hover:underline">
          {t("moPhuLuc")}
        </Link>
      }
    >
      <div className="space-y-4">
        <BrandStepList steps={steps} ariaLabel={t("phuLucHopDong", { number: a.number })} direction="horizontal" />
        <dl className="divide-y divide-os-line rounded-lg border border-os-line text-[13px]">
          {rows.map((r) => (
            <div key={r.label} className="flex min-w-0 flex-col gap-0.5 px-3 py-2 sm:flex-row sm:gap-3">
              <dt className="shrink-0 text-os-muted sm:w-44">{r.label}</dt>
              <dd className="min-w-0 break-words text-os-ink">{r.value}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-2">
          {status === "DRAFT" && <p className="text-[13px] text-os-muted">{t("choSoan")}</p>}
          {status === "SUBMITTED" &&
            (can["ceo-approve"] ? (
              <button type="button" className={OS_ACTION_CLASS} disabled={busy} onClick={() => void run(() => stepFinAnnex(a.id, "ceo-approve"), t("daDuyet"))}>
                {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
                {t("nutCeoDuyet")}
              </button>
            ) : (
              <p className="text-[13px] text-os-muted">{t("choCeo")}</p>
            ))}
          {status === "CEO_APPROVED" &&
            (can["signed-file"] ? (
              <FileSaveBox label={t("fileHaiBenKy")} saveLabel={t("nutTaiFileKy")} target={upload} onSave={(url) => setFinAnnexSignedFile(a.id, url)} />
            ) : (
              <p className="text-[13px] text-os-muted">{t("choKy")}</p>
            ))}
          {status === "SIGNED" &&
            (can["issue-project"] ? (
              <button
                type="button"
                className={OS_ACTION_CLASS}
                disabled={busy || !a.signed_file_url}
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
            ) : (
              <p className="text-[13px] text-os-muted">{t("choCap")}</p>
            ))}
          {a.project && (
            <p className="text-[13px] text-os-ink">
              {t("daCap")} <ProjectLink project={a.project} />
            </p>
          )}
          {!a.project && <BrandLockLine>{t("khoaCap")}</BrandLockLine>}
        </div>
      </div>
    </SectionCard>
  );
}
