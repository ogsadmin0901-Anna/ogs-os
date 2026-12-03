"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, FileSpreadsheet, Link2, RefreshCw, Upload, X } from "lucide-react";
import { deleteProjectPlanFile } from "@/actions/project-plan-file";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { formatMinutes, vnMinuteOfDay, vnYmd } from "@/lib/calendar-time";
import { formatNumber, formatYmd } from "@/lib/projects/format";
import { replanChoiceCopy, replanOnNewFile } from "@/lib/projects/plan-file-rules";
import type { ProjectDetail, ProjectPlanFileInfo } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { BLOCK_TITLE, CARD, DANGER_GHOST_BUTTON, ICON_BUTTON, INPUT, SECONDARY_BUTTON, SMALL_BUTTON } from "./project-ui";

// Khối "File plan" trên trang dự án: 1 file Excel (.xlsx) mô tả việc cần làm — Agent PO đọc để lên plan (cùng chỉ tiêu).
// File tải từ máy hoặc lấy từ link Google Sheets (bản chụp lúc bấm; sửa sheet xong bấm "Lấy bản mới" — nút chính khi file lấy từ link).
// "Đổi file" mở 2 cách đưa file khác vào. Có file mới khi Agent PO đã đọc bản cũ (đang lên / đã nộp / đã duyệt) → PIC / admin chọn
// "Lên plan lại theo bản mới" hoặc "Chỉ cập nhật file"; người sửa dự án khác chỉ cập nhật file. Chỉ người sửa được dự án thấy nút.

const ACCEPT = ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const UPLOAD_URL = "/api/upload-project-plan-file";
const LINK_URL = "/api/import-project-plan-link";

/** Nguồn File plan mới: file chọn từ máy hoặc link Google Sheets. */
type PlanSource = { kind: "file"; file: File } | { kind: "link"; url: string };

const formatSize = (bytes: number): string => (bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

const formatUploadedAt = (iso: string): string => {
  const at = new Date(iso);
  return `${formatMinutes(vnMinuteOfDay(at))} · ${formatYmd(vnYmd(at), true)}`;
};

/** Gửi File plan mới (file hoặc link). Trả true khi server lưu file nhưng KHÔNG cho lên plan lại (người tải không phải PIC / admin duyệt plan). */
async function sendPlanSource(projectId: string, source: PlanSource, replan: boolean): Promise<boolean> {
  const query = replan ? "?replan=1" : "";
  let res: Response;
  if (source.kind === "file") {
    const form = new FormData();
    form.set("projectId", projectId);
    form.set("file", source.file);
    res = await fetch(`${UPLOAD_URL}${query}`, { method: "POST", body: form });
  } else {
    res = await fetch(`${LINK_URL}${query}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId, url: source.url }) });
  }
  const body = (await res.json().catch(() => null)) as { error?: string; replanDenied?: boolean } | null;
  if (res.ok) return body?.replanDenied === true;
  throw new Error(body?.error || "Không lấy được File plan, vui lòng thử lại");
}

function FileInfo({ file }: { file: ProjectPlanFileInfo }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="flex min-w-0 items-center gap-2 text-[14px] font-medium text-slate-900">
        <FileSpreadsheet size={16} aria-hidden className="shrink-0 text-emerald-600" />
        <span className="truncate" title={file.name}>
          {file.name}
        </span>
        <span className="shrink-0 text-[12px] font-normal text-slate-500">{formatSize(file.size)}</span>
      </p>
      <p className="mt-0.5 text-[12px] text-slate-500">
        {file.uploadedBy ? `${file.uploadedBy.name} ` : ""}
        {file.sourceUrl ? (
          <>
            {file.uploadedBy ? "lấy từ " : "Lấy từ "}
            <a href={file.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-blue-700 underline-offset-2 hover:underline">
              Google Sheets
            </a>
          </>
        ) : file.uploadedBy ? (
          "tải lên"
        ) : (
          "Tải lên"
        )}
        {` · ${formatUploadedAt(file.uploadedAt)}`}
      </p>
      <ul aria-label="Các sheet trong file" className="mt-2 flex flex-wrap gap-1.5">
        {file.sheets.map((s) => (
          <li key={s.name} className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] text-slate-700">
            {s.name} · {formatNumber(s.rows)} dòng
          </li>
        ))}
      </ul>
    </div>
  );
}

// Ô dán link Google Sheets (đổi nguồn / file đầu tiên): server tải bản .xlsx của bảng tính.
function PlanLinkForm({ busy, onSubmit, autoFocus }: { busy: boolean; onSubmit: (url: string) => void; autoFocus?: boolean }) {
  const inputId = useId();
  const [url, setUrl] = useState("");
  const value = url.trim();
  return (
    <form
      className="flex min-w-0 grow basis-[260px] items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (value) onSubmit(value);
      }}
    >
      <label htmlFor={inputId} className="sr-only">
        Link Google Sheets
      </label>
      <div className="relative min-w-0 flex-1">
        <Link2 size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          id={inputId}
          type="url"
          inputMode="url"
          autoComplete="off"
          autoFocus={autoFocus}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="Dán link Google Sheets…"
          className={cn(INPUT, "pl-8")}
        />
      </div>
      <button type="submit" disabled={busy || !value} className={cn(SMALL_BUTTON, "shrink-0 border border-slate-200 bg-white text-blue-700 hover:bg-blue-50")}>
        {busy ? "Đang lấy…" : "Lấy từ link"}
      </button>
    </form>
  );
}

// 2 cách đưa file vào: tải từ máy hoặc dán link Google Sheets. Dùng cho dự án chưa có file và khi bấm "Đổi file".
function PlanSourcePicker({ busy, onUpload, onLink, onCancel }: { busy: boolean; onUpload: () => void; onLink: (url: string) => void; onCancel?: () => void }) {
  return (
    <div className="mt-3 rounded-xl border border-dashed border-slate-300 p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={busy} onClick={onUpload} className={cn(SMALL_BUTTON, "border border-slate-200 bg-white text-blue-700 hover:bg-blue-50")}>
          <Upload size={14} aria-hidden />
          Tải file từ máy (.xlsx)
        </button>
        <span className="text-[12px] text-slate-500">hoặc</span>
        <PlanLinkForm busy={busy} onSubmit={onLink} autoFocus={onCancel !== undefined} />
        {onCancel && (
          <button type="button" disabled={busy} onClick={onCancel} className={SMALL_BUTTON}>
            Huỷ
          </button>
        )}
      </div>
      <p className="mt-2 text-[12px] leading-relaxed text-slate-500">Link Google Sheets phải để chia sẻ “Bất kỳ ai có đường liên kết”.</p>
    </div>
  );
}

type AskStatus = "dang-len-plan" | "cho-duyet" | "da-duyet";

// Hộp hỏi khi có File plan mới mà Agent PO đã đọc bản cũ (đang lên / đã nộp / đã duyệt): 2 lựa chọn, mỗi cái nói rõ chuyện gì xảy ra.
// Đóng (X / Huỷ / Esc / nền) = không lấy gì.
function ReplanDialog({
  status,
  busy,
  onReplan,
  onKeep,
  onClose,
}: {
  status: AskStatus;
  busy: boolean;
  onReplan: () => void;
  onKeep: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const copy = replanChoiceCopy(status);
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [busy, onClose]);
  const option = "group flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60";
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 p-4" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-lg rounded-2xl bg-white shadow-xl">
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h4 id={titleId} className="text-[15px] font-semibold text-slate-900">
              Có File plan mới — Agent PO làm gì?
            </h4>
            <p className="mt-1 text-[13px] text-slate-600">{copy.context}</p>
          </div>
          <button type="button" disabled={busy} onClick={onClose} aria-label="Đóng" className={ICON_BUTTON}>
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="space-y-2 px-5 py-4">
          <button type="button" disabled={busy} onClick={onReplan} className={cn(option, "border-blue-200 bg-blue-50/60 hover:border-blue-300 hover:bg-blue-50")}>
            <RefreshCw size={18} aria-hidden className="mt-0.5 shrink-0 text-blue-700" />
            <span>
              <span className="block text-[14px] font-semibold text-slate-900">Lên plan lại theo bản mới</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-600">{copy.replan}</span>
            </span>
          </button>
          <button type="button" disabled={busy} onClick={onKeep} className={cn(option, "border-slate-200 hover:bg-slate-50")}>
            <FileSpreadsheet size={18} aria-hidden className="mt-0.5 shrink-0 text-slate-500" />
            <span>
              <span className="block text-[14px] font-semibold text-slate-900">Chỉ cập nhật file</span>
              <span className="mt-0.5 block text-[13px] leading-relaxed text-slate-600">{copy.keep}</span>
            </span>
          </button>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-5 py-3">
          {busy && <span className="mr-auto text-[13px] text-slate-500">Đang lấy file…</span>}
          <button type="button" disabled={busy} onClick={onClose} className={SECONDARY_BUTTON}>
            Huỷ
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Câu báo sau khi lưu File plan — nói rõ Agent PO sẽ làm gì với bản này. THUẦN. */
function savedMessage(input: { source: PlanSource; refresh: boolean; replan: boolean; asked: boolean; hasPlanner: boolean }): string {
  const done = input.source.kind === "file" ? "Đã tải File plan" : input.refresh ? "Đã lấy bản mới từ Google Sheets" : "Đã lấy File plan từ Google Sheets";
  if (input.replan) return `${done} — Agent PO sẽ lên plan lại theo bản này`;
  if (input.asked) return `${done} — plan giữ nguyên`;
  return input.hasPlanner ? `${done} — Agent PO sẽ dùng bản này khi lên plan` : done;
}

export function ProjectPlanFile({ detail }: { detail: ProjectDetail }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<PlanSource | null>(null);
  const [changing, setChanging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { planFile, canEdit, plan } = detail;
  if (!planFile && !canEdit) return null;

  // Agent PO đã đọc bản cũ (đang lên / đã nộp / đã duyệt) → bản mới cần người chọn có cho lên plan lại không.
  const askStatus: AskStatus | null = plan.status !== null && replanOnNewFile(plan.status) === "ask" ? (plan.status as AskStatus) : null;

  const send = async (source: PlanSource, replan: boolean) => {
    setBusy(true);
    try {
      const denied = await sendPlanSource(detail.id, source, replan);
      const refresh = source.kind === "link" && source.url === planFile?.sourceUrl;
      const asked = askStatus !== null;
      if (denied || (asked && !plan.canReplan)) {
        toast.info("Đã cập nhật file, plan giữ nguyên — chỉ PIC / admin cho Agent PO lên plan lại được");
      } else {
        toast.success(savedMessage({ source, refresh, replan, asked, hasPlanner: detail.planner !== null }));
      }
      setChanging(false);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lấy được File plan"));
    } finally {
      setBusy(false);
      setPending(null);
    }
  };

  const choose = (source: PlanSource) => {
    if (askStatus && plan.canReplan) setPending(source);
    else void send(source, false);
  };

  const onPick = (file: File | undefined) => {
    if (inputRef.current) inputRef.current.value = "";
    if (file) choose({ kind: "file", file });
  };
  const pickFile = () => inputRef.current?.click();

  const remove = async () => {
    setBusy(true);
    try {
      await deleteProjectPlanFile({ projectId: detail.id });
      toast.success("Đã xoá File plan");
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được File plan"));
    } finally {
      setBusy(false);
      setConfirmDelete(false);
    }
  };

  const sourceUrl = planFile?.sourceUrl ?? null;
  return (
    <section data-project-plan-file aria-labelledby="project-plan-file-title" className={cn(CARD, "p-4 sm:p-5")}>
      <h3 id="project-plan-file-title" className={BLOCK_TITLE}>
        File plan
      </h3>
      <input ref={inputRef} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => onPick(e.target.files?.[0])} />
      {planFile ? (
        <>
          <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
            <FileInfo file={planFile} />
            <div className="flex shrink-0 flex-wrap items-center gap-1">
              {canEdit && sourceUrl && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => choose({ kind: "link", url: sourceUrl })}
                  className={cn(SMALL_BUTTON, "bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800")}
                >
                  <RefreshCw size={14} aria-hidden className={cn(busy && !pending && "animate-spin motion-reduce:animate-none")} />
                  {busy && !pending ? "Đang lấy…" : "Lấy bản mới"}
                </button>
              )}
              <a href={planFile.url} download={planFile.name} className={SMALL_BUTTON}>
                <Download size={14} aria-hidden />
                Tải về
              </a>
              {canEdit && (
                <>
                  <button type="button" disabled={busy} aria-expanded={changing} onClick={() => setChanging((v) => !v)} className={SMALL_BUTTON}>
                    <Upload size={14} aria-hidden />
                    Đổi file
                  </button>
                  <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)} className={DANGER_GHOST_BUTTON}>
                    Xoá
                  </button>
                </>
              )}
            </div>
          </div>
          {canEdit && sourceUrl && !changing && (
            <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
              Sửa Google Sheets xong bấm <span className="font-medium text-slate-700">“Lấy bản mới”</span> — hệ thống không tự cập nhật theo sheet.
            </p>
          )}
          {canEdit && changing && <PlanSourcePicker busy={busy} onUpload={pickFile} onLink={(url) => choose({ kind: "link", url })} onCancel={() => setChanging(false)} />}
        </>
      ) : (
        <>
          <p className="mt-2 text-[13px] leading-relaxed text-slate-600">
            File Excel mô tả việc cần làm của dự án — Agent PO đọc file này (cùng chỉ tiêu) để lên plan.
          </p>
          <PlanSourcePicker busy={busy} onUpload={pickFile} onLink={(url) => choose({ kind: "link", url })} />
        </>
      )}
      {pending && askStatus && (
        <ReplanDialog status={askStatus} busy={busy} onReplan={() => void send(pending, true)} onKeep={() => void send(pending, false)} onClose={() => setPending(null)} />
      )}
      <ConfirmDialog
        open={confirmDelete}
        variant="danger"
        title="Xoá File plan?"
        description="Plan và các việc đã lên giữ nguyên. Agent PO sẽ không còn file này để đọc."
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        busy={busy}
        busyLabel="Đang xoá…"
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      />
    </section>
  );
}
