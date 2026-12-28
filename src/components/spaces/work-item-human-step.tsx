"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { completeHumanStep, getHumanStep, returnHumanStep } from "@/actions/human-step";
import { PanelSection, FieldRow } from "@/components/panel/panel-kit";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { isActionError } from "@/lib/action-error";
import { toastActionError } from "@/lib/toast-helpers";
import { cn, safeHttpUrl } from "@/lib/utils";
import { LIB_FORMAT_NS, ageLabel } from "@/components/i18n/lib-format";
import type { ReviewTarget } from "@/lib/agent/code-review-view";
import { HUMAN_STEP_NOTE_MAX, type HumanStepReturnTo, type HumanStepView } from "@/lib/agent/human-step-model";
import { useTranslations } from "next-intl";

// Khung bước NGƯỜI tự thêm của quy trình trên panel việc / subtask (cùng chỗ khung "Duyệt code" — docs/superpowers/specs/2026-11-20-
// workflow-flexible-steps-design.md mục 8): "Bước: Người test tay — chờ Bình (từ 2 giờ)", hướng dẫn bước, link PR. Nút Xong (ghi chú tuỳ
// chọn) / Trả lại (Dev sửa code / PO sửa lại yêu cầu + ghi chú bắt buộc). Người không bấm được thấy nút mờ + "Chỉ Bình (hoặc admin)
// bấm được". Quyền tính ở server (src/actions/human-step.ts) — nút chỉ là gợi ý.

const POLL_MS = 15_000;

type StepInput = Parameters<typeof getHumanStep>[0];
type Dialog = { kind: "done" } | { kind: "return" } | null;

export function WorkItemHumanStep({ target }: { target: ReviewTarget }) {
  const tlHumanStepReturn = useTranslations("common.humanStepReturn");
  const tLib = useTranslations(LIB_FORMAT_NS);
  const t = useTranslations("components.spaces.workItemHumanStep");
  const router = useRouter();
  const workItemId = "workItemId" in target ? target.workItemId : null;
  const subtaskId = "subtaskId" in target ? target.subtaskId : null;
  const input = useMemo<StepInput>(() => (subtaskId !== null ? { subtaskId } : { workItemId: workItemId ?? "" }), [workItemId, subtaskId]);
  const [view, setView] = useState<HumanStepView | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await getHumanStep(input));
    } catch (err) {
      // Mất quyền / hết phiên → ẩn khung; lỗi mạng → giữ khung, lần sau thử lại.
      if (isActionError(err)) setView(null);
    }
  }, [input]);

  // Poll khi tab đang hiện; dừng lúc đang mở hộp (khung không đổi dưới tay người đang bấm).
  useEffect(() => {
    if (dialog) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => void load(), POLL_MS);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void load();
        start();
      } else stop();
    };
    void load();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load, dialog]);

  async function run(action: () => Promise<void>, doneText: string, fallback: string) {
    setBusy(true);
    try {
      await action();
      toast.success(doneText);
      setDialog(null);
      await load();
      router.refresh();
    } catch (err) {
      toastActionError(err, fallback);
    } finally {
      setBusy(false);
    }
  }

  if (!view) return null;
  const since = view.since ? ageLabel(tLib, new Date(view.since)) : null;
  const notAllowed = t("chiHoacAdminBamDuoc", { value: view.designatedUnavailable ? t("nguoiPhuTrachViec") : view.doerName });

  return (
    <PanelSection title={t("buoc", { title: view.title })}>
      <FieldRow label={t("cho")}>
        <span className="text-[13px] text-slate-700">
          {view.doerName}
          {since && <span className="text-slate-500"> · {since === tLib("justNow") ? t("vuaChuyenToi") : t("daCho", { since })}</span>}
        </span>
      </FieldRow>
      {view.designatedUnavailable && (
        <p role="note" className="mx-1 my-1 rounded-md border border-red-200 bg-red-50 px-2.5 py-1.5 text-[12px] text-red-700">
          {t("nguoiDuocChonChoBuoc")}
        </p>
      )}
      {view.instructions && <p className="whitespace-pre-wrap break-words px-1 py-1.5 text-[12px] leading-relaxed text-slate-700">{view.instructions}</p>}
      {view.prs.length > 0 && (
        <ul className="space-y-0.5 px-1 py-1">
          {view.prs.map((pr) => (
            <li key={pr.url} className="flex items-baseline gap-3 text-[12px]">
              <span className="w-28 shrink-0 font-medium text-slate-500">PR</span>
              <a href={safeHttpUrl(pr.url)} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate font-mono text-blue-600 hover:underline">
                {pr.repo || pr.url}
              </a>
            </li>
          ))}
        </ul>
      )}
      <div className="flex items-center gap-2 px-1 pt-2">
        <Button size="sm" disabled={busy || !view.canAct} onClick={() => setDialog({ kind: "done" })}>{t("xong")}</Button>
        <Button size="sm" variant="outline" disabled={busy || !view.canAct} onClick={() => setDialog({ kind: "return" })}>{t("traLai")}</Button>
      </div>
      {!view.canAct && <p className="px-1 pt-1.5 text-[12px] text-slate-500">{notAllowed}</p>}

      <StepDialog
        open={dialog !== null}
        mode={dialog?.kind ?? "done"}
        title={view.title}
        canReturnToDev={view.canReturnToDev}
        busy={busy}
        onCancel={() => setDialog(null)}
        onSubmit={(note, to) =>
          dialog?.kind === "return"
            ? run(() => returnHumanStep({ ...input, step: view.stepId, to, note }), t("daTraLai", { value: tlHumanStepReturn(to) }), t("khongTraLaiDuoc"))
            : run(() => completeHumanStep({ ...input, step: view.stepId, note: note || null }), t("daXongBuocViecSang"), t("khongLuuDuoc"))
        }
      />
    </PanelSection>
  );
}

interface StepDialogProps {
  open: boolean;
  mode: "done" | "return";
  title: string;
  canReturnToDev: boolean;
  busy: boolean;
  onCancel: () => void;
  onSubmit: (note: string, to: HumanStepReturnTo) => void | Promise<void>;
  /** OGS-318 (thẻ Hộp xử lý): chữ riêng cho tiêu đề + nút (vd "Duyệt" / "Trả sửa") — không có thì như panel việc (Xong / Trả lại). */
  labels?: { heading?: string; submit?: string };
}

/** Hộp Xong (ghi chú tuỳ chọn) / Trả lại (chọn Dev / PO + ghi chú bắt buộc). Dùng cả ở thẻ Bước chờ bạn của Hộp xử lý (OGS-318). */
export function StepDialog({ open, mode, title, canReturnToDev, busy, onCancel, onSubmit, labels }: StepDialogProps) {
  const tlHumanStepReturn = useTranslations("common.humanStepReturn");
  const t = useTranslations("components.spaces.workItemHumanStep");
  const titleId = useId();
  const [note, setNote] = useState("");
  const [to, setTo] = useState<HumanStepReturnTo>(canReturnToDev ? "dev" : "po");
  const panelRef = useFocusTrap<HTMLFormElement>({ active: open });
  const live = useRef({ busy, onCancel });
  live.current = { busy, onCancel };

  useEffect(() => {
    if (!open) return;
    setNote("");
    setTo(canReturnToDev ? "dev" : "po");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || live.current.busy) return;
      e.stopPropagation();
      live.current.onCancel();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, canReturnToDev]);

  if (!open) return null;
  const returning = mode === "return";
  const blocked = returning && note.trim().length === 0;
  const heading = labels?.heading ?? (returning ? t("traLai2", { title }) : t("xongBuoc", { title }));
  const submitLabel = labels?.submit ?? (returning ? t("traLai") : t("xong"));

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <form
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onSubmit={(e) => {
          e.preventDefault();
          if (!blocked && !busy) void onSubmit(note.trim(), to);
        }}
        className="relative w-[min(92vw,460px)] rounded-xl border border-slate-200 bg-white p-5 shadow-2xl"
      >
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">{heading}</h3>
        <p className="mt-1 text-[13px] text-slate-500">
          {returning ? t("viecQuayVeDeSua") : t("viecSangBuocKeCua")}
        </p>
        {returning && (
          <div role="radiogroup" aria-label={t("traVeCho")} className="mt-3 inline-flex rounded-lg border border-slate-200 bg-slate-100/70 p-0.5">
            {(["dev", "po"] as const).map((v) => (
              <button
                key={v}
                type="button"
                role="radio"
                aria-checked={to === v}
                disabled={busy || (v === "dev" && !canReturnToDev)}
                onClick={() => setTo(v)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                  to === v ? "bg-white text-blue-700 shadow-sm" : "text-slate-600 hover:text-slate-900",
                )}
              >
                {tlHumanStepReturn(v)}
              </button>
            ))}
          </div>
        )}
        <Textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={HUMAN_STEP_NOTE_MAX}
          rows={4}
          required={returning}
          disabled={busy}
          aria-label={returning ? t("canSuaGi") : t("ghiChu")}
          placeholder={returning ? t("canSuaGi2") : t("ghiChuKhongBatBuoc")}
          className="mt-3 text-[13px]"
        />
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={busy}>{t("huy")}</Button>
          <Button type="submit" size="sm" disabled={blocked || busy} aria-busy={busy || undefined}>
            {busy ? t("dangLuu") : submitLabel}
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}
