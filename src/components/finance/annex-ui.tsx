"use client";

// OGS-177 — màn Finance cho Phụ lục V6.3 + khối "File hai bên ký · Cấp PRJ" ở chi tiết hợp đồng.
//  - Tab "Phụ lục" của /finance: danh sách + nút Tạo phụ lục (từ việc Soạn phụ lục → tự điền Khách / Nhãn / Báo giá, hoặc chọn Nhãn).
//  - /finance/annexes/<id>: thông tin + nút theo trạng thái: Trình CEO · Duyệt (chỉ CEO) · Tải file hai bên ký · Cấp PRJ. Chưa có file ký →
//    nút Cấp PRJ tắt + dòng nhắc "Cần file hai bên ký". Đã cấp → link PRJ thay cho nút.
//  - Chi tiết hợp đồng (không phải Phụ lục cũ): tải file hai bên ký + Cấp PRJ (chọn Nhãn của khách).
// Nút chỉ hiện với người có quyền; máy chủ kiểm lại (src/lib/annexes/annex-server.ts). Hộp thoại dùng FinModal (createPortal).

import { useEffect, useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ExternalLink, LoaderCircle, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { OS_ACTION_CLASS, OS_INPUT_CLASS, OsTable, SectionCard, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { BTN_GHOST, DocLink, FinModal, InfoGrid, ListToolbar, ModalFooter, SelectField, TextField, useFinanceAction } from "@/components/finance/finance-ui";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { useFinValueLabels } from "@/components/finance/fin-labels";
import {
  createFinAnnex,
  getAnnexFormOptions,
  issueFinAnnexProject,
  issueFinContractProject,
  setFinAnnexSignedFile,
  setFinContractSignedFile,
  stepFinAnnex,
  updateFinAnnex,
  type AnnexDetailView,
  type AnnexFormOptions,
} from "@/actions/finance-annexes";
import type { ContractIssueView } from "@/lib/annexes/annex-server";
import { ANNEX_NUMBER_MAX, ANNEX_STATUSES, type AnnexDto, type AnnexStatusValue, type IssueResult, type ProjectRefDto } from "@/lib/annexes/annex-model";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";

const TONE: Record<AnnexStatusValue, StatusTone> = {
  DRAFT: "gray",
  SUBMITTED: "yellow",
  CEO_APPROVED: "blue",
  SIGNED: "blue",
  PROJECT_ISSUED: "green",
};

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

function useStatusLabel() {
  const t = useTranslations("components.finance.annexes");
  return (status: AnnexStatusValue) => t(`status.${status}`);
}

export function AnnexStatusChip({ status }: { status: AnnexStatusValue }) {
  const label = useStatusLabel();
  return <StatusChip label={label(status)} tone={TONE[status]} />;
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

/**
 * `inFrame` (OGS-201): mục con của Revenue & Invoice — máy chủ đã lọc theo Client / Brand / Status chung → ẩn ô Trạng thái riêng.
 * `prefillBrandId` (OGS-216): tab Phụ lục & PRJ của trang Nhãn — hộp Tạo phụ lục chọn sẵn Nhãn đó (vẫn đổi được).
 */
export function AnnexesTab({
  annexes,
  canCreate,
  prefillTaskId,
  prefillBrandId,
  inFrame,
}: {
  annexes: AnnexDto[];
  canCreate: boolean;
  prefillTaskId: string | null;
  prefillBrandId?: string | null;
  inFrame?: boolean;
}) {
  const t = useTranslations("components.finance.annexes");
  const tTabs = useTranslations("components.finance.financeTabs");
  const statusLabel = useStatusLabel();
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [creating, setCreating] = useState(canCreate && !!prefillTaskId);
  const q = search.trim().toLocaleLowerCase("vi");
  const rows = annexes.filter(
    (a) =>
      (!filter || a.status === filter) &&
      (!q || [a.number, a.client.name, a.client.code ?? "", a.brand.name, a.project?.code ?? ""].some((v) => v.toLocaleLowerCase("vi").includes(q))),
  );
  const columns: OsColumn<AnnexDto>[] = [
    {
      key: "number",
      header: t("soPhuLuc"),
      mobile: "title",
      cell: (a) => (
        <Link href={`/finance/annexes/${a.id}`} className="font-semibold text-os-ink hover:underline">
          {a.number}
        </Link>
      ),
      mobileCell: (a) => a.number,
    },
    { key: "client", header: t("khachNhan"), cell: (a) => <span className="line-clamp-2">{`${a.client.name} · ${a.brand.name}`}</span> },
    { key: "quote", header: t("baoGia"), cell: (a) => (a.quote ? t("baoGiaV", { version: a.quote.version }) : "—") },
    { key: "status", header: t("trangThai"), mobile: "status", cell: (a) => <AnnexStatusChip status={a.status as AnnexStatusValue} /> },
    { key: "project", header: t("prj"), cell: (a) => (a.project ? <ProjectLink project={a.project} /> : "—") },
    { key: "updated", header: t("capNhat"), cell: (a) => formatVnDate(a.updated_at) },
  ];
  const add = canCreate ? (
    <button type="button" className={OS_ACTION_CLASS} onClick={() => setCreating(true)}>
      <Plus size={14} aria-hidden /> {t("taoPhuLuc")}
    </button>
  ) : undefined;
  return (
    <>
      {annexes.length === 0 ? (
        inFrame ? (
          <ScreenEmpty title={tTabs("chuaCoDuLieu")} hint={tTabs("khongCoBanGhiTheoBoLoc")} action={add} />
        ) : (
          <ScreenEmpty title={t("chuaCoPhuLuc")} hint={t("chuaCoPhuLucGoiY")} action={add} />
        )
      ) : (
        <SectionCard title={t("phuLucV63")} subtitle={t("dong", { shown: rows.length, total: annexes.length })}>
          <ListToolbar
            search={search}
            onSearch={setSearch}
            searchPlaceholder={t("timPhuLuc")}
            filterLabel={inFrame ? undefined : t("trangThai")}
            filter={filter}
            onFilter={setFilter}
            filterOptions={inFrame ? undefined : ANNEX_STATUSES.map((s) => ({ value: s, label: statusLabel(s) }))}
            action={add}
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
      )}
      {creating && <CreateAnnexDialog prefillTaskId={prefillTaskId} prefillBrandId={prefillBrandId ?? null} onClose={() => setCreating(false)} />}
    </>
  );
}

/** Nút "Tạo phụ lục" mở hộp tạo (trang Nhãn — OGS-211: chọn sẵn việc Soạn phụ lục + Nhãn). Máy chủ kiểm quyền khi lưu. */
export function CreateAnnexButton({ prefillTaskId, prefillBrandId }: { prefillTaskId: string | null; prefillBrandId: string | null }) {
  const t = useTranslations("components.finance.annexes");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={OS_ACTION_CLASS} onClick={() => setOpen(true)}>
        <Plus size={14} aria-hidden /> {t("taoPhuLuc")}
      </button>
      {open && <CreateAnnexDialog prefillTaskId={prefillTaskId} prefillBrandId={prefillBrandId} onClose={() => setOpen(false)} />}
    </>
  );
}

type OptionsState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; options: AnnexFormOptions };

function CreateAnnexDialog({
  prefillTaskId,
  prefillBrandId,
  onClose,
}: {
  prefillTaskId: string | null;
  prefillBrandId: string | null;
  onClose: () => void;
}) {
  const t = useTranslations("components.finance.annexes");
  const router = useRouter();
  const { run, busy } = useFinanceAction();
  const [state, setState] = useState<OptionsState>({ status: "loading" });
  const [taskId, setTaskId] = useState(prefillTaskId ?? "");
  const [brandId, setBrandId] = useState(prefillBrandId ?? "");
  const [number, setNumber] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    getAnnexFormOptions()
      .then((options) => alive && setState({ status: "ready", options }))
      .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, t("khongTaiDuoc")) }));
    return () => {
      alive = false;
    };
  }, [t]);

  const options = state.status === "ready" ? state.options : null;
  const task = options?.sourceTasks.find((s) => s.id === taskId) ?? null;
  const brandOptions = useMemo(
    () => (options?.brands ?? []).map((b) => ({ value: b.id, label: `${b.customerName} · ${b.name}` })),
    [options],
  );
  const taskOptions = useMemo(
    () => (options?.sourceTasks ?? []).map((s) => ({ value: s.id, label: s.code ? `${s.code} · ${s.title}` : s.title })),
    [options],
  );
  const chosenBrand = task?.brandId ?? brandId;

  const save = async () => {
    if (!number.trim()) return setError(t("nhapSoPhuLuc"));
    if (!chosenBrand) return setError(t("chonNhan"));
    setError(null);
    const created = await run(() => createFinAnnex({ number, brandId: chosenBrand, sourceTaskId: task?.id ?? null, finalFileUrl: null }), t("daTaoPhuLuc"));
    if (created) {
      onClose();
      router.push(`/finance/annexes/${created.id}`);
    }
  };

  return (
    <FinModal open title={t("taoPhuLuc")} onClose={onClose} busy={busy} width={640} footer={<ModalFooter busy={busy} onClose={onClose} onSave={() => void save()} saveLabel={t("taoNhap")} />}>
      {state.status === "loading" ? (
        <p className="flex items-center gap-2 text-[13px] text-slate-500" role="status">
          <LoaderCircle size={14} className="animate-spin" aria-hidden /> {t("dangTai")}
        </p>
      ) : state.status === "error" ? (
        <p role="alert" className="text-[13px] text-red-700">
          {state.message}
        </p>
      ) : (
        <div className="space-y-3">
          <SelectField label={t("viecSoanPhuLuc")} value={taskId} onChange={setTaskId} options={taskOptions} allowEmpty />
          {task ? (
            <p className="rounded-md bg-slate-50 px-3 py-2 text-[12px] text-slate-600">{t("tuDienTheoViec", { label: brandOptions.find((b) => b.value === task.brandId)?.label ?? "—" })}</p>
          ) : (
            <SelectField label={t("khachNhan")} value={brandId} onChange={setBrandId} options={brandOptions} placeholder={t("chonNhan")} />
          )}
          <div>
            <TextField label={t("soPhuLuc")} value={number} onChange={(v) => setNumber(v.slice(0, ANNEX_NUMBER_MAX))} />
            <p className="mt-1 text-[12px] text-slate-500">{t("soPhuLucGoiY")}</p>
          </div>
          {error && (
            <p role="alert" className="text-[13px] text-red-700">
              {error}
            </p>
          )}
        </div>
      )}
    </FinModal>
  );
}

// ---------- Chi tiết phụ lục ----------

export function AnnexDetail({ view }: { view: AnnexDetailView }) {
  const t = useTranslations("components.finance.annexes");
  const vl = useFinValueLabels();
  const { annex: a, can } = view;
  const status = a.status as AnnexStatusValue;
  const { run, busy } = useFinanceAction();
  const [number, setNumber] = useState(a.number);
  const upload: UploadTarget = { route: "/api/upload-annex", field: "annexId", id: a.id };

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
    { label: t("fileBanCuoi"), value: <DocLink url={a.final_file_url} /> },
    { label: t("ceoDuyet"), value: a.ceo_approved_by ? t("nguoiNgay", { name: a.ceo_approved_by.name, date: formatVnDate(a.ceo_approved_at) }) : "—" },
    { label: t("fileHaiBenKy"), value: a.signed_file_url ? <span className="inline-flex gap-1"><DocLink url={a.signed_file_url} /> {formatVnDate(a.signed_at)}</span> : "—" },
    { label: t("prj"), value: a.project ? <ProjectLink project={a.project} /> : "—" },
    { label: t("trangThaiHD"), value: a.project?.contract_status ? vl.contractStatus(a.project.contract_status) : "—" },
    { label: t("nguoiTao"), value: a.created_by ? t("nguoiNgay", { name: a.created_by.name, date: formatVnDate(a.created_at) }) : "—" },
  ];

  return (
    <div className="min-w-0">
      <Link href="/finance?tab=revenue&sub=annexes" className="mb-3 inline-flex items-center gap-1 text-[12px] font-medium text-slate-600 hover:text-slate-900">
        <ArrowLeft size={14} aria-hidden /> {t("danhSachPhuLuc")}
      </Link>
      <SectionCard num={t("phuLucV63")} title={t("phuLucSo", { number: a.number })} subtitle={`${a.client.name} · ${a.brand.name}`} action={<AnnexStatusChip status={status} />}>
        <InfoGrid items={info} />
      </SectionCard>

      <SectionCard title={t("buocTiepTheo")}>
        <div className="space-y-3">
          {status === "DRAFT" && can.edit && (
            <>
              <div className="flex flex-wrap items-end gap-2">
                <TextField label={t("soPhuLuc")} value={number} onChange={(v) => setNumber(v.slice(0, ANNEX_NUMBER_MAX))} className="min-w-[220px]" />
                <button type="button" className={BTN_GHOST} disabled={busy || number.trim() === a.number} onClick={() => void run(() => updateFinAnnex(a.id, { number }), t("daLuu"))}>
                  {t("luuSo")}
                </button>
              </div>
              <FileSaveBox
                label={a.final_file_url ? t("doiFileBanCuoi") : t("fileBanCuoi")}
                saveLabel={t("luuFileBanCuoi")}
                target={upload}
                onSave={(url) => updateFinAnnex(a.id, { finalFileUrl: url })}
              />
            </>
          )}
          {status === "DRAFT" && can.submit && (
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" className={OS_ACTION_CLASS} disabled={busy || !a.final_file_url} onClick={() => void run(() => stepFinAnnex(a.id, "submit"), t("daTrinh"))}>
                {t("trinhCEO")}
              </button>
              {!a.final_file_url && <span className="text-[12px] text-amber-800">{t("canFileBanCuoi")}</span>}
            </div>
          )}
          {status === "SUBMITTED" &&
            (can["ceo-approve"] ? (
              <button type="button" className={OS_ACTION_CLASS} disabled={busy} onClick={() => void run(() => stepFinAnnex(a.id, "ceo-approve"), t("daDuyet"))}>
                {t("duyet")}
              </button>
            ) : (
              <p className="text-[13px] text-slate-600">{t("choCEODuyet")}</p>
            ))}
          {status === "CEO_APPROVED" && can["signed-file"] && (
            <FileSaveBox label={t("fileHaiBenKy")} saveLabel={t("luuFileKy")} target={upload} onSave={(url) => setFinAnnexSignedFile(a.id, url)} />
          )}
          {a.project ? (
            <p className="text-[13px] text-slate-700">
              {t("daCapPRJLink")} <ProjectLink project={a.project} />
            </p>
          ) : (
            can["issue-project"] && (
              <IssueButton
                signed={!!a.signed_file_url}
                disabledReason={status !== "SIGNED" ? t("chuaDenBuocCap") : null}
                onIssue={() => issueFinAnnexProject(a.id)}
              />
            )
          )}
        </div>
      </SectionCard>
    </div>
  );
}

// ---------- Chi tiết hợp đồng: file hai bên ký + Cấp PRJ ----------

export function ContractSignBlock({ view }: { view: ContractIssueView }) {
  const t = useTranslations("components.finance.annexes");
  // OGS-240: Status HĐ hiện theo chữ hiển thị (Đang review HĐ…), không hiện chữ lưu DB.
  const vl = useFinValueLabels();
  const [brandId, setBrandId] = useState("");
  const brandOptions = useMemo(() => (view.brands ?? []).map((b) => ({ value: b.id, label: `${b.customerName} · ${b.name}` })), [view.brands]);
  if (view.oldAnnex) return null;
  return (
    <SectionCard title={t("fileKyCapPRJ")} subtitle={t("fileKyCapPRJGoiY")}>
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
        {view.project ? (
          <p className="text-[13px] text-slate-700">
            {t("daCapPRJLink")} <ProjectLink project={view.project} />
          </p>
        ) : (
          view.can.issue && (
            <div className={cn("space-y-2")}>
              <SelectField label={t("nhanKhiCap")} value={brandId} onChange={setBrandId} options={brandOptions} placeholder={t("chonNhan")} />
              <IssueButton signed={!!view.signedFileUrl} disabledReason={!brandId ? t("chonNhan") : null} onIssue={() => issueFinContractProject(view.contractId, brandId || null)} />
            </div>
          )
        )}
      </div>
    </SectionCard>
  );
}
