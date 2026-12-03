"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { SidePanel } from "@/components/side-panel";
import { FieldRow, PanelSection } from "@/components/panel/panel-kit";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { approveTraining, archiveTraining, deleteTraining, getTraining, restoreTraining, saveTraining } from "@/actions/agent-training";
import { actionErrorMessage } from "@/lib/action-error";
import { STATUS_LABEL, type TrainingDetail, type TrainingRef, type TrainingSpace } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { EMPTY_FORM, TrainingForm, formFromDetail, formToInput, sameForm, type TrainingFormState } from "./training-form";
import { TrainingFiles } from "./training-files";
import { FOCUS, PRIMARY_BUTTON, SECONDARY_BUTTON, shortDate } from "./training-ui";

// Panel chi tiết 1 mục kiến thức (hoặc thêm mới): sửa đủ trường, Luôn đưa, ảnh có chú thích; Lưu / Duyệt / Lưu trữ / Dùng lại.

export type PanelTarget = { kind: "edit"; id: string } | { kind: "new"; defaults: Partial<TrainingFormState> };

interface TrainingPanelProps {
  target: PanelTarget | null;
  spaces: TrainingSpace[];
  onClose: () => void;
  /** Dữ liệu đã đổi → tải lại danh sách. */
  onChanged: () => void;
  /** Mở mục khác trong panel (mục được thay thế / vừa tạo). */
  onOpen: (id: string) => void;
  /** Hiện nút "Xoá vĩnh viễn" — chỉ Admin hệ thống (server vẫn kiểm, actions/agent-training.ts deleteTraining). */
  canDelete: boolean;
}

export function TrainingPanel({ target, spaces, onClose, onChanged, onOpen, canDelete }: TrainingPanelProps) {
  const key = target ? (target.kind === "edit" ? target.id : "new") : "none";
  return (
    <SidePanel open={target !== null} onClose={onClose} title={target?.kind === "new" ? "Thêm kiến thức" : "Kiến thức"} width="w-full sm:w-[600px]">
      {target && <PanelBody key={key} target={target} spaces={spaces} onClose={onClose} onChanged={onChanged} onOpen={onOpen} canDelete={canDelete} />}
    </SidePanel>
  );
}

function PanelBody({ target, spaces, onClose, onChanged, onOpen, canDelete }: TrainingPanelProps & { target: PanelTarget }) {
  const editId = target.kind === "edit" ? target.id : null;
  const initial = target.kind === "new" ? { ...EMPTY_FORM, ...target.defaults } : EMPTY_FORM;
  const [item, setItem] = useState<TrainingDetail | null>(null);
  const [form, setForm] = useState<TrainingFormState>(initial);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    if (!editId) return;
    let cancelled = false;
    getTraining(editId).then(
      (detail) => {
        if (cancelled) return;
        setItem(detail);
        setForm(formFromDetail(detail));
      },
      (err: unknown) => !cancelled && setLoadError(actionErrorMessage(err, "Không tải được mục này")),
    );
    return () => {
      cancelled = true;
    };
  }, [editId]);

  const loaded = (detail: TrainingDetail) => {
    setItem(detail);
    setForm(formFromDetail(detail));
  };

  async function run(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được, thử lại"));
    } finally {
      setBusy(false);
    }
  }

  if (loadError) return <p className="p-5 text-[13px] text-red-600">{loadError}</p>;
  if (editId && !item) return <PanelSkeleton />;

  const isNew = item === null;
  const dirty = isNew || !sameForm(form, formFromDetail(item));
  const filled = form.title.trim() !== "" && form.content.trim() !== "";
  const status = item?.status ?? null;

  const save = () =>
    run(async () => {
      const saved = await saveTraining(formToInput(item?.id ?? null, form));
      onChanged();
      if (isNew) {
        toast.success(saved.status === "ACTIVE" ? "Đã thêm — agent bắt đầu dùng" : "Đã thêm vào Chờ duyệt");
        onOpen(saved.id);
      } else {
        loaded(saved);
        toast.success("Đã lưu");
      }
    });

  const approve = () =>
    run(async () => {
      if (!item) return;
      if (dirty) await saveTraining(formToInput(item.id, form));
      await approveTraining([item.id]);
      loaded(await getTraining(item.id));
      onChanged();
      toast.success("Đã duyệt — agent bắt đầu dùng mục này");
    });

  const archive = () =>
    run(async () => {
      if (!item) return;
      loaded(await archiveTraining(item.id));
      setConfirmArchive(false);
      onChanged();
      toast.success("Đã lưu trữ — agent không còn nhận mục này");
    });

  const remove = () =>
    run(async () => {
      if (!item) return;
      await deleteTraining(item.id);
      setConfirmDelete(false);
      onChanged();
      onClose();
      toast.success("Đã xoá vĩnh viễn");
    });

  const restore = () =>
    run(async () => {
      if (!item) return;
      loaded(await restoreTraining(item.id));
      onChanged();
      toast.success("Đã dùng lại");
    });

  return (
    <div className="flex min-h-full flex-col">
      <div className="flex-1 space-y-3 px-5 pt-4">
        {item && <StatusLine item={item} onOpen={onOpen} />}
        <TrainingForm form={form} onChange={setForm} spaces={spaces} isNew={isNew} disabled={busy} />
        {item && (
          <>
            <PanelSection title="Ảnh minh hoạ" action={item.files.length > 0 ? `${item.files.length}` : undefined}>
              <TrainingFiles
                item={item}
                onChanged={(next) => {
                  setItem(next);
                  onChanged();
                }}
              />
            </PanelSection>
            <PanelSection title="Thông tin" defaultOpen={false}>
              <InfoRows item={item} />
            </PanelSection>
          </>
        )}
      </div>

      <div className="sticky bottom-0 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white px-5 py-3">
        {status && status !== "ARCHIVED" && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setConfirmArchive(true)}
            className={cn("h-9 rounded-lg px-2 text-[13px] font-medium text-slate-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-50", FOCUS)}
          >
            Lưu trữ
          </button>
        )}
        {status === "ARCHIVED" && (
          <>
            <button type="button" disabled={busy} onClick={restore} className={SECONDARY_BUTTON}>
              Dùng lại
            </button>
            {canDelete && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
                className={cn("h-9 rounded-lg px-2 text-[13px] font-medium text-red-600 hover:bg-red-50 hover:text-red-700 disabled:opacity-50", FOCUS)}
              >
                Xoá vĩnh viễn
              </button>
            )}
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={onClose} className={SECONDARY_BUTTON}>
            Đóng
          </button>
          {status === "DRAFT" ? (
            <>
              <button type="button" disabled={busy || !dirty || !filled} onClick={save} className={SECONDARY_BUTTON}>
                Lưu
              </button>
              <button type="button" disabled={busy || !filled} onClick={approve} className={PRIMARY_BUTTON}>
                {dirty ? "Lưu và duyệt" : "Duyệt"}
              </button>
            </>
          ) : (
            <button type="button" disabled={busy || !dirty || !filled} onClick={save} className={PRIMARY_BUTTON}>
              {busy ? "Đang lưu…" : isNew ? "Thêm" : "Lưu"}
            </button>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmArchive}
        title="Lưu trữ mục này?"
        description="Agent sẽ không nhận mục này nữa. Mục vẫn nằm ở tab Đã lưu trữ và dùng lại được."
        confirmLabel="Lưu trữ"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        onCancel={() => setConfirmArchive(false)}
        onConfirm={archive}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Xoá vĩnh viễn mục này?"
        description="Dùng cho kiến thức sai hẳn. Mục và ảnh minh hoạ bị xoá, không lấy lại được."
        confirmLabel="Xoá vĩnh viễn"
        cancelLabel="Huỷ"
        variant="danger"
        busy={busy}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={remove}
      />
    </div>
  );
}

function RefButton({ item, onOpen }: { item: TrainingRef; onOpen: (id: string) => void }) {
  return (
    <button type="button" onClick={() => onOpen(item.id)} className={cn("font-medium text-blue-700 hover:underline", FOCUS, "rounded")}>
      {item.title}
    </button>
  );
}

function StatusLine({ item, onOpen }: { item: TrainingDetail; onOpen: (id: string) => void }) {
  const tone =
    item.status === "DRAFT" ? "border-amber-200 bg-amber-50 text-amber-800" : item.status === "ARCHIVED" ? "border-slate-200 bg-slate-100 text-slate-600" : "border-emerald-200 bg-emerald-50 text-emerald-700";
  return (
    <div className="space-y-1.5 text-[12px] text-slate-600">
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn("rounded-full border px-2 py-px text-[11px] font-semibold", tone)}>{STATUS_LABEL[item.status]}</span>
        {item.status === "DRAFT" && <span>Agent chưa dùng mục này cho tới khi được duyệt.</span>}
      </div>
      {item.supersedes && (
        <p>
          Thay cho: <RefButton item={item.supersedes} onOpen={onOpen} /> <span className="text-slate-500">({STATUS_LABEL[item.supersedes.status]})</span>
          {item.status === "DRAFT" && <span className="text-slate-500"> — duyệt xong, mục cũ tự lưu trữ.</span>}
        </p>
      )}
      {item.supersededBy.map((next) => (
        <p key={next.id}>
          Có bản thay thế: <RefButton item={next} onOpen={onOpen} /> <span className="text-slate-500">({STATUS_LABEL[next.status]})</span>
        </p>
      ))}
    </div>
  );
}

function InfoRows({ item }: { item: TrainingDetail }) {
  const { taskCode, taskHref, createdByName, createdByAgent } = item.source;
  return (
    <div className="text-[13px] text-slate-700">
      <FieldRow label="Nguồn">
        {taskCode && taskHref ? (
          <Link href={taskHref} className={cn("font-mono text-[12px] font-medium text-blue-700 hover:underline", FOCUS, "rounded")}>
            {taskCode}
          </Link>
        ) : (
          "Thêm trên trang này"
        )}
      </FieldRow>
      <FieldRow label="Người tạo">
        {createdByName ? `${createdByName}${createdByAgent ? " (agent)" : ""}` : "—"} · {shortDate(item.createdAt)}
      </FieldRow>
      {item.reviewedByName && item.reviewedAt && (
        <FieldRow label={item.status === "ARCHIVED" ? "Lưu trữ bởi" : "Duyệt bởi"}>
          {item.reviewedByName} · {shortDate(item.reviewedAt)}
        </FieldRow>
      )}
      <FieldRow label="Đã dùng">
        {item.useCount > 0 ? `${item.useCount} lần${item.lastUsedAt ? ` · gần nhất ${shortDate(item.lastUsedAt)}` : ""}` : "Chưa lần nào"}
      </FieldRow>
      <FieldRow label="Sửa gần nhất">{shortDate(item.updatedAt)}</FieldRow>
      {item.repo && <FieldRow label="Chỉ cho repo">{item.repo}</FieldRow>}
      {item.expiresAt && <FieldRow label="Hết hạn">{shortDate(item.expiresAt)}</FieldRow>}
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div className="space-y-3 p-5" aria-busy="true" aria-label="Đang tải">
      <div className="h-5 w-24 animate-pulse rounded-full bg-slate-100" />
      <div className="h-10 animate-pulse rounded-lg bg-slate-100" />
      <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
      <div className="h-48 animate-pulse rounded-lg bg-slate-100" />
    </div>
  );
}
