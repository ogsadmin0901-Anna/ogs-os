"use client";

// OGS-177 — màn Finance cho Phụ lục + khối "File hai bên ký" ở chi tiết hợp đồng. OGS-368 — PRJ cấp theo báo giá CEO đã duyệt + email khách
// đồng ý; phụ lục theo dõi SAU trong Project:
//  - Tab "Phụ lục" của /finance: danh sách (lọc 6 trạng thái). Không còn nút Tạo phụ lục riêng — phụ lục mới sinh cùng Project.
//  - /finance/annexes/<id>: thông tin + nhóm Hợp đồng & Phụ lục (annex-track-panel.tsx — dùng chung với tab Phụ lục & file của Project).
//    Nút Cấp PRJ cũ chỉ còn cho phụ lục cũ «Đã ký» chưa có PRJ. Đã cấp → link PRJ.
//  - Chi tiết hợp đồng (không phải Phụ lục cũ): tải file hai bên ký; không còn Cấp PRJ từ hợp đồng.
// Nút chỉ hiện với người có quyền; máy chủ kiểm lại (src/lib/annexes/annex-server.ts).

import { useId, useState } from "react";
import Link from "next/link";
import { ExternalLink, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { OS_ACTION_CLASS, OS_INPUT_CLASS, OsTable, SectionCard, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { DocLink, InfoGrid, ListToolbar, useFinanceAction } from "@/components/finance/finance-ui";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { useFinValueLabels } from "@/components/finance/fin-labels";
import { AnnexStatusChip, AnnexTrackPanel, useAnnexStatusLabel } from "@/components/finance/annex-track-panel";
import { issueFinAnnexProject, setFinContractSignedFile, type AnnexDetailView } from "@/actions/finance-annexes";
import type { ContractIssueView } from "@/lib/annexes/annex-server";
import { ANNEX_STATUSES, type AnnexDto, type IssueResult, type ProjectRefDto } from "@/lib/annexes/annex-model";
import { actionErrorMessage } from "@/lib/action-error";

export { AnnexStatusChip } from "@/components/finance/annex-track-panel";

export type UploadTarget = { route: "/api/upload-annex"; field: "annexId"; id: string } | { route: "/api/upload-contract-signed"; field: "contractId"; id: string };

/** Upload file lên kho (route upload của phụ lục / hợp đồng) → URL. */
async function uploadFile(target: UploadTarget, file: File, fallback: string): Promise<string> {
  const form = new FormData();
  form.append(target.field, target.id);
  form.append("file", file);
  const res = await fetch(target.route, { method: "POST", body: form });
  const data = (await res.json().catch(() => null)) as { fileUrl?: string; error?: string } | null;
  if (!res.ok || !data?.fileUrl) throw new Error(data?.error || fallback);
  return data.fileUrl;
}

export function ProjectLink({ project }: { project: ProjectRefDto }) {
  return (
    <Link href={project.href} className="inline-flex items-center gap-1 font-semibold text-os-ink hover:underline">
      {project.code ?? project.name}
      <ExternalLink size={12} aria-hidden />
    </Link>
  );
}

// ---------- Ô file: tải lên hoặc dán link ----------

function FilePicker({
  label,
  file,
  link,
  onFile,
  onLink,
  disabled,
}: {
  label: string;
  file: File | null;
  link: string;
  onFile: (f: File | null) => void;
  onLink: (v: string) => void;
  disabled: boolean;
}) {
  const t = useTranslations("components.finance.annexes");
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={`${id}-file`} className="mb-1 block text-[12px] font-medium text-slate-600">
        {label}
      </label>
      <input
        id={`${id}-file`}
        type="file"
        disabled={disabled}
        onChange={(e) => onFile(e.target.files?.[0] ?? null)}
        className="block w-full text-[13px] text-slate-700 file:mr-3 file:rounded-md file:border file:border-slate-200 file:bg-white file:px-3 file:py-1.5 file:text-[13px]"
      />
      <label htmlFor={`${id}-link`} className="mt-2 block text-[12px] text-slate-600">
        {t("hoacDanLink")}
      </label>
      <input id={`${id}-link`} type="url" value={link} onChange={(e) => onLink(e.target.value)} disabled={disabled || !!file} className={OS_INPUT_CLASS} placeholder="https://" /* i18n-ignore — mẫu link */ />
    </div>
  );
}

/** Khối chọn file + nút lưu (file bản cuối / file hai bên ký). */
export function FileSaveBox({ label, saveLabel, target, onSave }: { label: string; saveLabel: string; target: UploadTarget; onSave: (url: string) => Promise<unknown> }) {
  const t = useTranslations("components.finance.annexes");
  const { run, busy } = useFinanceAction();
  const [file, setFile] = useState<File | null>(null);
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const working = busy || uploading;
  const save = async () => {
    if (!file && !link.trim()) return setError(t("chonFileHoacLink"));
    setError(null);
    let url = link.trim();
    if (file) {
      setUploading(true);
      try {
        url = await uploadFile(target, file, t("khongTaiDuocFile"));
      } catch (err) {
        setError(actionErrorMessage(err, err instanceof Error && err.message ? err.message : t("khongTaiDuocFile")));
        return;
      } finally {
        setUploading(false);
      }
    }
    const ok = await run(() => onSave(url), t("daLuuFile"));
    if (ok !== null) {
      setFile(null);
      setLink("");
    }
  };
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 p-3">
      <FilePicker label={label} file={file} link={link} onFile={setFile} onLink={setLink} disabled={working} />
      {error && (
        <p role="alert" className="text-[12px] text-red-700">
          {error}
        </p>
      )}
      <button type="button" className={OS_ACTION_CLASS} disabled={working} onClick={() => void save()}>
        {working && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
        {saveLabel}
      </button>
    </div>
  );
}

/** Nút Cấp PRJ: tắt + dòng nhắc khi chưa có file ký (spec mục 7). */
function IssueButton({ signed, disabledReason, onIssue }: { signed: boolean; disabledReason?: string | null; onIssue: () => Promise<IssueResult> }) {
  const t = useTranslations("components.finance.annexes");
  const { run, busy } = useFinanceAction();
  const reason = !signed ? t("canFileHaiBenKy") : (disabledReason ?? null);
  const issue = () =>
    run(onIssue, (r) => (r.created ? t("daCapPRJ", { code: r.project.code ?? r.project.name, count: r.attached_tasks }) : t("daCoPRJ", { code: r.project.code ?? r.project.name })));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={OS_ACTION_CLASS} disabled={busy || !!reason} onClick={() => void issue()} aria-describedby={reason ? "issue-reason" : undefined}>
        {busy && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
        {t("capPRJ")}
      </button>
      {reason && (
        <span id="issue-reason" className="text-[12px] text-amber-800">
          {reason}
        </span>
      )}
    </div>
  );
}

// ---------- Tab "Phụ lục" ----------

/** `inFrame` (OGS-201): mục con của Revenue & Invoice — máy chủ đã lọc theo Client / Brand / Status chung → ẩn ô Trạng thái riêng. */
export function AnnexesTab({ annexes, inFrame }: { annexes: AnnexDto[]; inFrame?: boolean }) {
  const t = useTranslations("components.finance.annexes");
  const tTabs = useTranslations("components.finance.financeTabs");
  const statusLabel = useAnnexStatusLabel();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const q = search.trim().toLocaleLowerCase("vi");
  const rows = annexes.filter(
    (a) =>
      (!filter || a.status === filter) &&
      (!q || [a.number ?? "", a.client.name, a.client.code ?? "", a.brand.name, a.project?.code ?? ""].some((v) => v.toLocaleLowerCase("vi").includes(q))),
  );
  const columns: OsColumn<AnnexDto>[] = [
    {
      key: "number",
      header: t("soPhuLuc"),
      mobile: "title",
      cell: (a) => (
        <Link href={`/finance/annexes/${a.id}`} className="font-semibold text-os-ink hover:underline">
          {a.number ?? t("chuaCoSo")}
        </Link>
      ),
      mobileCell: (a) => a.number ?? t("chuaCoSo"),
    },
    { key: "client", header: t("khachNhan"), cell: (a) => <span className="line-clamp-2">{`${a.client.name} · ${a.brand.name}`}</span> },
    { key: "quote", header: t("baoGia"), cell: (a) => (a.quote ? t("baoGiaV", { version: a.quote.version }) : "—") },
    { key: "status", header: t("trangThai"), mobile: "status", cell: (a) => <AnnexStatusChip status={a.status} /> },
    { key: "project", header: t("prj"), cell: (a) => (a.project ? <ProjectLink project={a.project} /> : "—") },
    { key: "updated", header: t("capNhat"), cell: (a) => formatVnDate(a.updated_at) },
  ];
  if (annexes.length === 0) {
    return inFrame ? <ScreenEmpty title={tTabs("chuaCoDuLieu")} hint={tTabs("khongCoBanGhiTheoBoLoc")} /> : <ScreenEmpty title={t("chuaCoPhuLuc")} hint={t("chuaCoPhuLucGoiY")} />;
  }
  return (
    <SectionCard title={t("phuLucV63")} subtitle={t("dong", { shown: rows.length, total: annexes.length })}>
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchPlaceholder={t("timPhuLuc")}
        filterLabel={inFrame ? undefined : t("trangThai")}
        filter={filter}
        onFilter={setFilter}
        filterOptions={inFrame ? undefined : ANNEX_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))}
      />
      {rows.length === 0 ? (
        <ScreenNoResults
          onClear={() => {
            setSearch("");
            setFilter("");
          }}
        />
      ) : (
        <OsTable columns={columns} rows={rows} rowKey={(a) => a.id} openHref={(a) => `/finance/annexes/${a.id}`} mobileOpenLabel={t("mo")} />
      )}
    </SectionCard>
  );
}

// ---------- Chi tiết phụ lục ----------

export function AnnexDetail({ view }: { view: AnnexDetailView }) {
  const t = useTranslations("components.finance.annexes");
  const vl = useFinValueLabels();
  const { annex: a, can } = view;

  const info = [
    { label: t("khach"), value: a.client.code ? `${a.client.code} · ${a.client.name}` : a.client.name },
    { label: t("nhan"), value: a.brand.name },
    {
      label: t("baoGia"),
      value: a.quote ? (
        <a href={a.quote.file_url} target="_blank" rel="noopener noreferrer" className="text-os-accent underline underline-offset-2">
          {t("baoGiaV", { version: a.quote.version })}
        </a>
      ) : (
        "—"
      ),
    },
    { label: t("viecNguon"), value: a.source_task ? (a.source_task.code ? `${a.source_task.code} · ${a.source_task.title}` : a.source_task.title) : "—" },
    { label: t("prj"), value: a.project ? <ProjectLink project={a.project} /> : "—" },
    { label: t("trangThaiHD"), value: a.project?.contract_status ? vl.contractStatus(a.project.contract_status) : "—" },
    { label: t("nguoiTao"), value: a.created_by ? t("nguoiNgay", { name: a.created_by.name, date: formatVnDate(a.created_at) }) : "—" },
  ];

  return (
    <div className="min-w-0">
      <SectionCard num={t("phuLucV63")} title={a.number ? t("phuLucSo", { number: a.number }) : t("chuaCoSo")} subtitle={`${a.client.name} · ${a.brand.name}`} action={<AnnexStatusChip status={a.status} />}>
        <InfoGrid items={info} />
      </SectionCard>
      <AnnexTrackPanel view={view} />
      {!a.project && a.legacy_issue && can["issue-project"] && (
        <SectionCard title={t("capPRJCu")} subtitle={t("capPRJCuGoiY")}>
          <IssueButton signed onIssue={() => issueFinAnnexProject(a.id)} />
        </SectionCard>
      )}
    </div>
  );
}

// ---------- Chi tiết hợp đồng: file hai bên ký ----------

export function ContractSignBlock({ view }: { view: ContractIssueView }) {
  const t = useTranslations("components.finance.annexes");
  // OGS-240: Status HĐ hiện theo chữ hiển thị (Đang review HĐ…), không hiện chữ lưu DB.
  const vl = useFinValueLabels();
  if (view.oldAnnex) return null;
  return (
    <SectionCard title={t("fileKy")} subtitle={t("fileKyGoiY")}>
      <div className="space-y-3">
        <InfoGrid
          items={[
            { label: t("fileHaiBenKy"), value: view.signedFileUrl ? <span className="inline-flex gap-1"><DocLink url={view.signedFileUrl} /> {formatVnDate(view.signedAt)}</span> : t("chuaCo") },
            { label: t("prj"), value: view.project ? <ProjectLink project={view.project} /> : "—" },
            { label: t("trangThaiHD"), value: view.project?.contract_status ? vl.contractStatus(view.project.contract_status) : "—" },
          ]}
        />
        {!view.project && view.can.signedFile && (
          <FileSaveBox
            label={view.signedFileUrl ? t("doiFileHaiBenKy") : t("fileHaiBenKy")}
            saveLabel={t("luuFileKy")}
            target={{ route: "/api/upload-contract-signed", field: "contractId", id: view.contractId }}
            onSave={(url) => setFinContractSignedFile(view.contractId, url)}
          />
        )}
      </div>
    </SectionCard>
  );
}
