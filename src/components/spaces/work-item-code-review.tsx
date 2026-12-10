"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { approveCode, getCodeReview, requestCodeChanges, requestFollowUp } from "@/actions/code-review";
import { PanelSection } from "@/components/panel/panel-kit";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CodeReviewImages } from "@/components/spaces/code-review-images";
import { CodeChangesDialog, FOLLOW_UP_COPY } from "@/components/spaces/code-review-changes-dialog";
import { checkHeader, reviewBlockOf, type CheckRole, type CodeReviewView, type ReviewTarget } from "@/lib/agent/code-review-view";
import { type MergeConflictView } from "@/lib/agent/pipeline-chip";
import { isActionError } from "@/lib/action-error";
import { toastActionError } from "@/lib/toast-helpers";
import { safeHttpUrl } from "@/lib/utils";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Khối "Duyệt code" ngay dưới tiêu đề trang US / panel subtask giao thẳng Agent Dev khi việc ở ai:cho-duyet-code / ai:dang-gop, và "Code đã gộp" khi ai:xong (nút Yêu cầu
// sửa tiếp), và thông báo "Chưa gộp — code xung đột…" khi PIC đã duyệt mà gộp hỏng (việc về ai:dang-code) — reviewBlockOf (docs/superpowers/specs/2026-11-10-project-file-pic-discovery-design.md mục 4.3). Tự tải dữ liệu theo việc
// hoặc subtask (getCodeReview — target); quyền bấm tính ở server (canApprove) — nút chỉ hiện cho người duyệt được, server vẫn kiểm lại khi bấm.

const POLL_MS = 15_000;
const IDLE_POLL_MS = 60_000;
const NOT_APPROVER_HINT = (t: Translate) => (t("chiPICDuAnNguoi"));
const NOT_APPROVER_FOLLOW_UP = (t: Translate) => (t("chiPICDuAnNguoi2"));
const CONFIRM_TITLE = (t: Translate) => (t("duyetCode"));
const CONFIRM_TEXT = (t: Translate) => (t("gopCodeCuaViecNay"));

const CHECK_LABEL = (t: Translate): Record<CheckRole, string> => ({ review: t("kiemMa"), uiux: t("giaoDienUIUX"), tester: t("kiemThu") });
const CHECK_ORDER: readonly CheckRole[] = ["review", "uiux", "tester"];
/** Từ khoá ở dòng đầu bình luận của bộ chạy → chữ cho người đọc. */
const KIND_TEXT = (t: Translate): Record<string, { text: string; tone: string }> => ({
  "ĐẠT": { text: t("dat"), tone: "text-emerald-700" },
  "TRẢ VỀ": { text: t("traVeDev"), tone: "text-red-600" },
});

/** Đầu vào các action duyệt code. Ép kiểu hẹp: action có thể còn khai báo chỉ { workItemId } — ReviewTarget là kiểu đích đầy đủ. */
type ReviewInput = Parameters<typeof getCodeReview>[0];

interface WorkItemCodeReviewProps {
  /** Việc (US / Task) hoặc subtask cần duyệt code. */
  target: ReviewTarget;
  /** Trạng thái việc đổi do khối (Yêu cầu sửa tiếp: Xong → Đang làm) — panel cập nhật ô Status ngay, không chờ tải lại. */
  onStatusChange?: (status: string) => void;
}

/** Dòng đầu "🤖 REVIEW-AI · ĐẠT · KEY-1" (bước tự thêm: "🤖 UIUX-AI · “Tên” · ĐẠT · KEY-1") → kết quả + phần nội dung còn lại. THUẦN. */
function splitCheckText(text: string): { kind: string | null; body: string } {
  const [, ...rest] = text.split("\n");
  return { kind: checkHeader(text).kind, body: rest.join("\n").trim() };
}

function CheckRow({ role, check, label }: { role: CheckRole; check: { text: string } | undefined; label?: string }) {
  const t = useTranslations("components.spaces.workItemCodeReview");
  const [open, setOpen] = useState(false);
  const { kind, body } = check ? splitCheckText(check.text) : { kind: null, body: "" };
  const known = kind ? KIND_TEXT(t)[kind] : undefined;
  return (
    <div className="px-1 py-1">
      <button type="button" disabled={!body} aria-expanded={open} onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-3 rounded-md py-1 text-left text-[12px] enabled:hover:bg-slate-50">
        <span className="w-28 shrink-0 truncate font-medium text-slate-500" title={label}>{label ?? CHECK_LABEL(t)[role]}</span>
        <span className={`min-w-0 flex-1 truncate font-medium ${check ? (known?.tone ?? "text-slate-700") : "text-slate-400"}`}>
          {check ? (known?.text ?? kind ?? t("daCoKetQua")) : t("chuaCo")}
        </span>
        {body && <span className="shrink-0 text-slate-400">{open ? t("thuGon") : t("xemDu")}</span>}
      </button>
      {open && body && <p className="whitespace-pre-wrap break-words rounded-md bg-slate-50 px-2.5 py-2 text-[12px] leading-relaxed text-slate-700">{body}</p>}
    </div>
  );
}

function PrLinks({ prs }: { prs: CodeReviewView["prs"] }) {
  const t = useTranslations("components.spaces.workItemCodeReview");
  if (prs.length === 0) return <p className="px-1 py-1 text-[12px] text-slate-400">{t("chuaCoLinkPR")}</p>;
  return (
    <ul className="space-y-0.5 px-1 py-1">
      {prs.map((pr) => (
        <li key={pr.url} className="flex items-baseline gap-3 text-[12px]">
          <span className="w-28 shrink-0 font-medium text-slate-500">PR</span>
          <a href={safeHttpUrl(pr.url)} target="_blank" rel="noopener noreferrer" className="min-w-0 truncate font-mono text-blue-600 hover:underline">
            {pr.repo || pr.url}
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Tester ghi "Chưa test được — PIC cần kiểm tay trước khi duyệt": nhắc PIC kiểm tay các tiêu chí này trước khi bấm Duyệt code. */
function UntestedNotice({ items }: { items: readonly string[] }) {
  const tlLibText = useTranslations("common.libText");
  return (
    <div role="note" className="mx-1 mt-2 rounded-md border border-amber-300 bg-amber-50 px-2.5 py-2 text-[12px] text-amber-900">
      <p className="font-semibold">{tlLibText("UNTESTED_HEADING")}</p>
      {items.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {items.map((item, i) => <li key={`${i}-${item}`} className="break-words">{item}</li>)}
        </ul>
      )}
    </div>
  );
}

/** Gộp hỏng (PR xung đột với nhánh dev…): việc về Agent Dev giải, kiểm lại rồi cần duyệt lại — kèm lý do / tệp ngắn gọn. */
function MergeConflictNotice({ conflict }: { conflict: MergeConflictView }) {
  const tlLibText = useTranslations("common.libText");
  return (
    <div role="status" className="mx-1 my-1.5 rounded-md border border-orange-300 bg-orange-50 px-2.5 py-2 text-[12px] text-orange-900">
      <p className="font-semibold">{tlLibText("MERGE_CONFLICT_NOTICE")}</p>
      {conflict.details.length > 0 && (
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          {conflict.details.map((line, i) => <li key={`${i}-${line}`} className="break-words">{line}</li>)}
        </ul>
      )}
    </div>
  );
}

export function WorkItemCodeReview({ target, onStatusChange }: WorkItemCodeReviewProps) {
  const tCodeReviewChangesDialog = useTranslations("components.spaces.codeReviewChangesDialog");
  const t = useTranslations("components.spaces.workItemCodeReview");
  const router = useRouter();
  // Host truyền object mới mỗi lần render ({ workItemId }) → giữ đích ổn định theo id, tránh tải lại liên tục.
  const workItemId = "workItemId" in target ? target.workItemId : null;
  const subtaskId = "subtaskId" in target ? target.subtaskId : null;
  const input = useMemo<ReviewInput>(
    () => (subtaskId !== null ? { subtaskId } : { workItemId: workItemId ?? "" }) as ReviewInput,
    [workItemId, subtaskId],
  );
  const [view, setView] = useState<CodeReviewView | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [writing, setWriting] = useState(false);
  const [followingUp, setFollowingUp] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setView(await getCodeReview(input));
    } catch (err) {
      // Server từ chối (mất quyền xem / hết phiên — ActionError) → ẩn khối, không để nút cũ hiện. Lỗi mạng / lỗi lạ → giữ khối đang
      // hiện (hộp Góp ý đang gõ không bị đóng); poll sau tự thử lại.
      if (isActionError(err)) setView(null);
    }
  }, [input]);

  // Poll chỉ khi tab đang hiện; dừng khi ẩn, quay lại thì tải ngay. Chưa ở bước duyệt code → thưa hơn (getCodeReview chỉ đọc nhãn).
  // Đang mở hộp Góp ý / hộp xác nhận Duyệt code → dừng poll (khối không đổi dưới tay người đang bấm); đóng hộp thì tải lại ngay.
  // Đã xong: khối ít khi đổi → thưa như lúc chưa có khối.
  const active = view !== null && view.state !== "ai:xong";
  const paused = confirming || writing || followingUp;
  useEffect(() => {
    if (paused) return;
    const intervalMs = active ? POLL_MS : IDLE_POLL_MS;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer === null) timer = setInterval(() => void load(), intervalMs);
    };
    const stop = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void load();
        start();
      } else {
        stop();
      }
    };
    void load();
    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [load, active, paused]);

  async function run(action: () => Promise<void>, doneText: string, fallback: string): Promise<boolean> {
    setBusy(true);
    try {
      await action();
      toast.success(doneText);
      await load();
      router.refresh();
      return true;
    } catch (err) {
      toastActionError(err, fallback);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const block = view ? reviewBlockOf(view) : null;
  if (!view || !block) return null;
  const waiting = block.actions.includes("approve");
  const done = block.actions.includes("follow-up");

  return (
    <PanelSection title={block.title}>
      {view.mergeConflict && <MergeConflictNotice conflict={view.mergeConflict} />}
      {view.state === "ai:dang-gop" && <p className="px-1 py-1.5 text-[12px] text-slate-600">{t("dangGopCodeVaoNhanh")}</p>}
      {done && <p className="px-1 py-1.5 text-[12px] text-slate-600">{t("xongCodeDaGopVao")}</p>}
      <PrLinks prs={view.prs} />
      {/* Gộp hỏng: kết quả kiểm / ảnh của lần trước không còn đúng (code sắp đổi khi giải xung đột) → ẩn, chờ vòng kiểm mới. */}
      {!view.mergeConflict && CHECK_ORDER.map((role) => (
        <CheckRow key={role} role={role} check={view.checks.find((c) => c.role === role)} />
      ))}
      {!view.mergeConflict && view.stepChecks.map((c) => <CheckRow key={`step:${c.title}`} role={c.role} check={c} label={c.title} />)}
      {!view.mergeConflict && <CodeReviewImages images={view.images} />}
      {waiting && view.untested && <UntestedNotice items={view.untested} />}
      {waiting && view.canApprove && (
        <div className="flex items-center gap-2 px-1 pt-2">
          <Button size="sm" disabled={busy} onClick={() => setConfirming(true)}>{t("duyetCode2")}</Button>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setWriting(true)}>{t("gopY")}</Button>
        </div>
      )}
      {waiting && !view.canApprove && <p className="px-1 pt-2 text-[12px] text-slate-500">{NOT_APPROVER_HINT(t)}</p>}
      {done && view.canApprove && (
        <div className="flex items-center gap-2 px-1 pt-2">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => setFollowingUp(true)}>{t("yeuCauSuaTiep")}</Button>
        </div>
      )}
      {done && !view.canApprove && <p className="px-1 pt-2 text-[12px] text-slate-500">{NOT_APPROVER_FOLLOW_UP(t)}</p>}

      <ConfirmDialog open={confirming} title={CONFIRM_TITLE(t)} description={CONFIRM_TEXT(t)} confirmLabel={t("duyetCode2")} cancelLabel={t("huy")} busy={busy}
        busyLabel={t("dangDuyet")} onCancel={() => setConfirming(false)}
        onConfirm={() => void run(() => approveCode(input), t("daDuyetDangGopCode"), t("khongDuyetDuocCode")).then((ok) => { if (ok) setConfirming(false); })} />
      <CodeChangesDialog open={writing} busy={busy} onCancel={() => setWriting(false)}
        onSubmit={async (note) => {
          const ok = await run(() => requestCodeChanges({ ...input, note }), t("daGuiGopYCho"), t("khongGuiDuocGopY"));
          if (ok) setWriting(false);
        }} />
      <CodeChangesDialog open={followingUp} busy={busy} copy={FOLLOW_UP_COPY(tCodeReviewChangesDialog)} onCancel={() => setFollowingUp(false)}
        onSubmit={async (note) => {
          const ok = await run(async () => onStatusChange?.((await requestFollowUp({ ...input, note })).status), t("daGuiYeuCauAgent"), t("khongGuiDuocYeuCau"));
          if (ok) setFollowingUp(false);
        }} />
    </PanelSection>
  );
}
