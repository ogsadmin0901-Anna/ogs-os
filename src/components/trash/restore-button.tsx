"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { restoreProject, restoreWorkItem } from "@/actions/trash";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { codeAndName } from "@/lib/trash/trash-model";
import { cn } from "@/lib/utils";

// OGS-374 — nút "Khôi phục" (trang Đã xoá + dải "Đã xoá" trên trang chi tiết). Luôn qua hộp xác nhận; Huỷ không đổi gì. Máy chủ kiểm lại
// "là CEO V6.3" ở restoreWorkItem / restoreProject.

export function RestoreButton({
  kind,
  id,
  code,
  title,
  blockedReason = null,
  onRestored,
  className,
}: {
  kind: "task" | "project";
  id: string;
  code: string | null;
  title: string;
  /** Không khôi phục được (việc cha còn đã xoá) → nút khoá + câu báo. */
  blockedReason?: string | null;
  /** Sau khi khôi phục (đã báo). Không truyền → tải lại trang. */
  onRestored?: () => void;
  className?: string;
}) {
  const t = useTranslations("components.trash");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const label = codeAndName(code, title);

  async function confirm() {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (kind === "task") await restoreWorkItem({ id });
      else await restoreProject({ id });
      toast.success(t("daKhoiPhuc", { value: label }));
      setOpen(false);
      if (onRestored) onRestored();
      else router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongKhoiPhucDuoc")));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        data-trash-restore={id}
        disabled={!!blockedReason}
        title={blockedReason ?? undefined}
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex min-h-9 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-50 md:min-h-8",
          className,
        )}
      >
        <RotateCcw size={14} aria-hidden />
        {t("khoiPhuc")}
      </button>
      <ConfirmDialog
        open={open}
        title={t("khoiPhucTitle", { value: label })}
        description={kind === "task" ? t("khoiPhucTaskMoTa") : t("khoiPhucProjectMoTa")}
        confirmLabel={t("khoiPhuc")}
        cancelLabel={t("huy")}
        busy={busy}
        busyLabel={t("dangKhoiPhuc")}
        onConfirm={() => void confirm()}
        onCancel={() => {
          if (!busyRef.current) setOpen(false);
        }}
      />
    </>
  );
}
