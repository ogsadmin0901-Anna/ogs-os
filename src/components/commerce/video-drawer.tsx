"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Check, Lock, PlayCircle, Send, Trash2, Truck, Undo2 } from "lucide-react";
import { OS_ACTION_CLASS, OsTable, StatusChip, type OsColumn, type StatusTone } from "@/components/os/os-ui";
import { BTN_GHOST, FinModal } from "@/components/finance/finance-ui";
import { RowActionsMenu } from "@/components/os/row-actions-menu";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useCommerceT } from "@/components/commerce/commerce-locale";
import { BookingDrawer, DrawerSection, IntInput, SelectInput, TextArea, TextInput, formatDateTimeVn, intFromText } from "@/components/commerce/booking-ui";
import { getCommerceOpsFormOptions } from "@/actions/commerce-ops";
import {
  createVideoBooking,
  deleteVideoVersion,
  markVideoDelivered,
  reviewVideoVersion,
  setVideoBookingArchived,
  startVideoProduction,
  submitVideoVersion,
  updateVideoBooking,
  updateVideoVersion,
} from "@/actions/commerce-video";
import { actionErrorMessage } from "@/lib/action-error";
import type { CommerceMsgKey } from "@/lib/commerce/commerce-i18n";
import type { FieldErrors } from "@/lib/commerce/booking-form";
import type { VideoRow, VideoVersionRow } from "@/lib/commerce/booking-types";
import type { OpsFormOptions } from "@/lib/commerce/commerce-ops-types";
import { canSubmitVersion, nextVersionNo, type VideoReviewStatus, type VideoStatus } from "@/lib/commerce/video-booking-model";
import { useTranslations } from "next-intl";

// Ngăn kéo video (OGS-82 mục 7): form tạo / sửa, nút theo trạng thái (Bắt đầu sản xuất, Gửi bản mới, Đánh dấu đã bàn giao) và bảng
// phiên bản: vN · link · người gửi / lúc gửi · kết quả · người duyệt / lúc duyệt · ghi chú. Bản đã duyệt: biểu tượng khoá, không có nút
// sửa / xoá (server cũng từ chối). Duyệt / Yêu cầu sửa chỉ hiện cho người duyệt của video. Mobile: bảng thành thẻ (OsTable).

const label = (code: string | null | undefined, name: string) => (code ? `${code} · ${name}` : name);

export const videoStatusKey = (s: VideoStatus) => `video.status.${s}` as CommerceMsgKey;
const reviewKey = (s: VideoReviewStatus) => `video.review.${s}` as CommerceMsgKey;

export const VIDEO_STATUS_TONE: Record<VideoStatus, StatusTone> = {
  BRIEF: "gray",
  IN_PRODUCTION: "blue",
  PENDING_REVIEW: "yellow",
  CHANGES_REQUESTED: "red",
  APPROVED: "green",
  DELIVERED: "green",
};
const REVIEW_TONE: Record<VideoReviewStatus, StatusTone> = { PENDING: "yellow", APPROVED: "green", CHANGES_REQUESTED: "red" };

interface FormState {
  customerId: string;
  projectId: string;
  picUserId: string;
  title: string;
  brief: string;
  format: string;
  channel: string;
  outputQty: string;
  revisionQuota: string;
  shotList: string;
  dueDate: string;
  reviewerUserId: string;
  usageRights: string;
}

function initialForm(v: VideoRow | null): FormState {
  return {
    customerId: v?.customer?.id ?? "",
    projectId: v?.project.id ?? "",
    picUserId: v?.pic?.id ?? "",
    title: v?.title ?? "",
    brief: v?.brief ?? "",
    format: v?.format ?? "",
    channel: v?.channel ?? "",
    outputQty: String(v?.outputQty ?? 1),
    revisionQuota: String(v?.revisionQuota ?? 2),
    shotList: v?.shotList ?? "",
    dueDate: v?.dueDate ?? "",
    reviewerUserId: v?.reviewer?.id ?? "",
    usageRights: v?.usageRights ?? "",
  };
}

type VersionDialog = { mode: "submit"; n: number } | { mode: "edit"; version: VideoVersionRow } | { mode: "review"; version: VideoVersionRow; decision: "APPROVED" | "CHANGES_REQUESTED" };

export function VideoDrawer({
  video,
  canManage,
  viewerId,
  onClose,
  onCreated,
}: {
  video: VideoRow | null;
  canManage: boolean;
  viewerId: string;
  onClose: () => void;
  onCreated?: (id: string) => void;
}) {
  const { t, locale } = useCommerceT();
  const router = useRouter();
  const [form, setForm] = useState<FormState>(() => initialForm(video));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [options, setOptions] = useState<OpsFormOptions | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, setDialog] = useState<VersionDialog | null>(null);
  const [deleting, setDeleting] = useState<VideoVersionRow | null>(null);

  useEffect(() => {
    if (!canManage) return;
    let alive = true;
    getCommerceOpsFormOptions()
      .then((o) => alive && setOptions(o))
      .catch((err: unknown) => alive && toast.error(actionErrorMessage(err, t("form.loadOptionsError"))));
    return () => {
      alive = false;
    };
  }, [canManage, t]);

  const set = <K extends keyof FormState>(key: K) => (v: FormState[K]) => setForm((f) => ({ ...f, [key]: v }));
  const err = (key: string) => (errors[key] ? t(errors[key]) : undefined);
  const withCurrent = (opts: readonly { value: string; label: string }[], current: { id: string; label: string } | null) =>
    current && !opts.some((o) => o.value === current.id) ? [{ value: current.id, label: current.label }, ...opts] : [...opts];
  const customerOptions = withCurrent(options?.customers ?? [], video?.customer ? { id: video.customer.id, label: label(video.customer.code, video.customer.name) } : null);
  const projectOptions = withCurrent(options?.projects ?? [], video ? { id: video.project.id, label: label(video.project.code, video.project.name) } : null);
  let userOptions = withCurrent(options?.users ?? [], video?.pic ? { id: video.pic.id, label: video.pic.name } : null);
  userOptions = withCurrent(userOptions, video?.reviewer ? { id: video.reviewer.id, label: video.reviewer.name } : null);

  async function run(fn: () => Promise<unknown>, ok: string, close = false) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      router.refresh();
      if (close) onClose();
      return true;
    } catch (e) {
      toast.error(actionErrorMessage(e, t("form.saveError")));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    try {
      const payload = {
        customerId: form.customerId,
        projectId: form.projectId,
        picUserId: form.picUserId,
        title: form.title,
        brief: form.brief,
        format: form.format,
        channel: form.channel,
        outputQty: intFromText(form.outputQty),
        revisionQuota: intFromText(form.revisionQuota),
        shotList: form.shotList,
        dueDate: form.dueDate,
        reviewerUserId: form.reviewerUserId,
        usageRights: form.usageRights,
      };
      const result = video ? await updateVideoBooking(video.id, payload) : await createVideoBooking(payload);
      if (!result.ok) {
        setErrors(result.fieldErrors);
        toast.error(t("form.fixErrors"));
        return;
      }
      setErrors({});
      toast.success(video ? t("form.saved") : t("form.created"));
      router.refresh();
      if (!video) {
        onCreated?.(result.id);
        onClose();
      }
    } catch (e) {
      toast.error(actionErrorMessage(e, t("form.saveError")));
    } finally {
      setBusy(false);
    }
  }

  const disabled = !canManage || busy;
  const facts = video ? { status: video.status, reviewerUserId: video.reviewer?.id ?? null, versions: video.versions } : null;
  const submitRule = facts ? canSubmitVersion(facts) : null;
  const submitBlockedNote =
    submitRule && !submitRule.ok
      ? submitRule.error === "err.video.noReviewer"
        ? t("video.submitNoReviewer")
        : submitRule.error === "err.video.pendingExists"
          ? t("video.submitPending")
          : t("video.submitDelivered")
      : null;
  const isReviewer = !!video?.reviewer && video.reviewer.id === viewerId;

  const versionColumns: OsColumn<VideoVersionRow>[] = [
    {
      key: "v",
      header: t("video.v.version"),
      mobile: "title",
      cell: (v) => (
        <span className="inline-flex items-center gap-1 font-semibold text-os-ink">
          {v.reviewStatus === "APPROVED" && <Lock size={12} aria-label={t("video.locked")} className="text-os-ink" />}v{v.versionNo}
        </span>
      ),
    },
    {
      key: "link",
      header: t("video.v.link"),
      cell: (v) => (
        <a href={v.fileUrl} target="_blank" rel="noopener noreferrer" className="break-all text-os-accent underline underline-offset-2">
          {v.fileUrl}
        </a>
      ),
    },
    { key: "submitted", header: t("video.v.submitted"), cell: (v) => `${v.submittedBy ?? "—"} · ${formatDateTimeVn(v.submittedAt, locale)}` },
    { key: "result", header: t("video.v.result"), mobile: "status", cell: (v) => <StatusChip label={t(reviewKey(v.reviewStatus))} tone={REVIEW_TONE[v.reviewStatus]} /> },
    { key: "reviewed", header: t("video.v.reviewed"), cell: (v) => (v.reviewedAt ? `${v.reviewedBy ?? "—"} · ${formatDateTimeVn(v.reviewedAt, locale)}` : "—") },
    {
      key: "note",
      header: t("video.v.note"),
      cell: (v) => (
        <span className="whitespace-pre-line break-words">
          {v.note || "—"}
          {v.reviewNote && (
            <span className="mt-0.5 block text-slate-500">
              {t("video.v.reviewNote")}: {v.reviewNote}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "actions",
      header: "",
      cell: (v) => {
        if (v.reviewStatus === "APPROVED") {
          return (
            <span title={t("video.locked")} className="inline-flex items-center gap-1 text-[11px] text-slate-500">
              <Lock size={11} aria-hidden /> {t("video.locked")}
            </span>
          );
        }
        const pending = v.reviewStatus === "PENDING";
        const reviewNote = pending && !isReviewer && video?.reviewer ? t("video.reviewOnly", { name: video.reviewer.name }) : null;
        // OGS-251: "Sửa" + menu "⋯" (Duyệt, Yêu cầu sửa, Xoá cuối) — 1 dòng; Xoá hỏi lại bằng hộp xác nhận.
        return (
          <div className="flex flex-col items-start gap-1">
            <RowActionsMenu
              name={`v${v.versionNo}`}
              editLabel={t("video.editVersion")}
              editDisabled={busy}
              onEdit={canManage ? () => setDialog({ mode: "edit", version: v }) : undefined}
              items={[
                {
                  key: "approve",
                  label: t("video.approve"),
                  icon: <Check size={15} />,
                  disabled: busy,
                  hidden: !(pending && isReviewer),
                  onSelect: () => setDialog({ mode: "review", version: v, decision: "APPROVED" }),
                },
                {
                  key: "changes",
                  label: t("video.requestChanges"),
                  icon: <Undo2 size={15} />,
                  disabled: busy,
                  hidden: !(pending && isReviewer),
                  onSelect: () => setDialog({ mode: "review", version: v, decision: "CHANGES_REQUESTED" }),
                },
                {
                  key: "delete",
                  label: t("video.deleteVersion"),
                  icon: <Trash2 size={15} />,
                  danger: true,
                  disabled: busy,
                  hidden: !canManage,
                  onSelect: () => setDeleting(v),
                },
              ]}
            />
            {reviewNote && <span className="text-[11px] text-slate-500">{reviewNote}</span>}
          </div>
        );
      },
    },
  ];

  const chips = video ? (
    <>
      <StatusChip label={t(videoStatusKey(video.status))} tone={VIDEO_STATUS_TONE[video.status]} />
      {video.overQuota && <StatusChip label={t("video.flag.overQuota")} tone="red" />}
      {video.archived && <StatusChip label={t("flag.archived")} tone="gray" />}
    </>
  ) : null;

  const footer = (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {video && canManage && (
        <button
          type="button"
          data-commerce-archive
          disabled={busy}
          onClick={() => void run(() => setVideoBookingArchived(video.id, !video.archived), t(video.archived ? "detail.unarchivedDone" : "detail.archivedDone"), !video.archived)}
          className={BTN_GHOST}
        >
          {video.archived ? <ArchiveRestore size={12} aria-hidden /> : <Archive size={12} aria-hidden />}
          {t(video.archived ? "detail.unarchive" : "detail.archive")}
        </button>
      )}
      {canManage ? (
        <button type="button" data-commerce-save onClick={() => void save()} disabled={busy || !options} className={OS_ACTION_CLASS}>
          {busy ? t("form.saving") : t("form.save")}
        </button>
      ) : (
        <button type="button" onClick={onClose} className={BTN_GHOST}>
          {t("detail.close")}
        </button>
      )}
    </div>
  );

  return (
    <>
      <BookingDrawer
        title={video ? video.title : t("video.form.createTitle")}
        eyebrow={t("tab.video")}
        chips={chips}
        onClose={onClose}
        busy={busy}
        paused={dialog !== null || deleting !== null}
        footer={footer}
        dataAttr={{ "data-commerce-video-drawer": video?.id ?? "new" }}
      >
        {video && (
          <DrawerSection title={t("video.detail.versions")}>
            {canManage && (
              <div className="mb-3 flex flex-wrap items-center gap-2">
                {video.status === "BRIEF" && (
                  <button type="button" data-commerce-video-start disabled={busy} onClick={() => void run(() => startVideoProduction(video.id), t("video.started"))} className={BTN_GHOST}>
                    <PlayCircle size={12} aria-hidden /> {t("video.start")}
                  </button>
                )}
                <button
                  type="button"
                  data-commerce-video-submit
                  disabled={busy || !submitRule?.ok}
                  onClick={() => setDialog({ mode: "submit", n: nextVersionNo(video.versions) })}
                  className={OS_ACTION_CLASS}
                >
                  <Send size={12} aria-hidden /> {t("video.submit")}
                </button>
                {video.status === "APPROVED" && (
                  <button type="button" data-commerce-video-deliver disabled={busy} onClick={() => void run(() => markVideoDelivered(video.id), t("video.deliveredDone"))} className={BTN_GHOST}>
                    <Truck size={12} aria-hidden /> {t("video.deliver")}
                  </button>
                )}
              </div>
            )}
            {canManage && submitBlockedNote && <p className="mb-2 rounded-md bg-amber-50 px-3 py-2 text-[11px] text-amber-800">{submitBlockedNote}</p>}
            {video.overQuota && <p className="mb-2 rounded-md bg-red-50 px-3 py-2 text-[11px] text-red-700">{t("video.overQuotaNote", { quota: video.revisionQuota })}</p>}
            <OsTable
              columns={versionColumns}
              rows={video.versions}
              rowKey={(v) => v.id}
              empty={<p className="py-4 text-center text-[12px] text-slate-400">{t("video.versionsEmpty")}</p>}
            />
            <ConfirmDialog
              open={deleting !== null}
              title={deleting ? t("video.deleteConfirm", { n: deleting.versionNo }) : ""}
              confirmLabel={t("video.deleteVersion")}
              variant="danger"
              busy={busy}
              onCancel={() => setDeleting(null)}
              onConfirm={async () => {
                const v = deleting;
                if (!v) return;
                await run(() => deleteVideoVersion(v.id), t("video.versionDeleted", { n: v.versionNo }));
                setDeleting(null);
              }}
            />
          </DrawerSection>
        )}
        <DrawerSection title={t("video.detail.info")}>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextInput label={t("field.title")} required wide value={form.title} onChange={set("title")} error={err("title")} disabled={disabled} />
            <SelectInput label={t("field.customerId")} required value={form.customerId} onChange={set("customerId")} options={customerOptions} error={err("customerId")} disabled={disabled} />
            <SelectInput label={t("field.projectId")} required value={form.projectId} onChange={set("projectId")} options={projectOptions} error={err("projectId")} disabled={disabled} />
            <SelectInput label={t("field.picUserId")} allowEmpty value={form.picUserId} onChange={set("picUserId")} options={userOptions} error={err("picUserId")} disabled={disabled} />
            <SelectInput
              label={t("field.reviewerUserId")}
              allowEmpty
              value={form.reviewerUserId}
              onChange={set("reviewerUserId")}
              options={userOptions}
              error={err("reviewerUserId")}
              hint={t("video.reviewerHint")}
              disabled={disabled}
            />
            <TextInput label={t("field.format")} value={form.format} onChange={set("format")} error={err("format")} disabled={disabled} />
            <TextInput label={t("field.channel")} value={form.channel} onChange={set("channel")} error={err("channel")} disabled={disabled} />
            <IntInput label={t("field.outputQty")} value={form.outputQty} onChange={set("outputQty")} error={err("outputQty")} hint={t("video.outputHint")} disabled={disabled} />
            <IntInput label={t("field.revisionQuota")} value={form.revisionQuota} onChange={set("revisionQuota")} error={err("revisionQuota")} disabled={disabled} />
            <TextInput label={t("field.dueDate")} type="date" value={form.dueDate} onChange={set("dueDate")} error={err("dueDate")} disabled={disabled} />
            <TextArea label={t("field.brief")} wide value={form.brief} onChange={set("brief")} error={err("brief")} disabled={disabled} />
            <TextArea label={t("field.shotList")} wide value={form.shotList} onChange={set("shotList")} error={err("shotList")} disabled={disabled} />
            <TextArea label={t("field.usageRights")} wide value={form.usageRights} onChange={set("usageRights")} error={err("usageRights")} disabled={disabled} />
          </div>
        </DrawerSection>
      </BookingDrawer>
      {dialog && video && <VersionDialogView video={video} dialog={dialog} onClose={() => setDialog(null)} />}
    </>
  );
}

/** Hộp gửi bản mới / sửa bản / duyệt (kèm ghi chú). Lỗi link → báo ngay dưới ô. */
function VersionDialogView({ video, dialog, onClose }: { video: VideoRow; dialog: VersionDialog; onClose: () => void }) {
  const tr = useTranslations("components.commerce.videoDrawer");
  const { t } = useCommerceT();
  const router = useRouter();
  const editing = dialog.mode === "edit" ? dialog.version : null;
  const [fileUrl, setFileUrl] = useState(editing?.fileUrl ?? "");
  const [note, setNote] = useState(editing?.note ?? "");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);

  const n = dialog.mode === "submit" ? dialog.n : dialog.version.versionNo;
  const title =
    dialog.mode === "submit"
      ? t("video.submitTitle", { n })
      : dialog.mode === "edit"
        ? t("video.editVersionTitle", { n })
        : `${t(dialog.decision === "APPROVED" ? "video.approve" : "video.requestChanges")} · v${n}`;

  async function save() {
    setBusy(true);
    try {
      if (dialog.mode === "review") {
        await reviewVideoVersion(dialog.version.id, { decision: dialog.decision, note });
        toast.success(t(dialog.decision === "APPROVED" ? "video.approvedDone" : "video.changesDone", { n }));
      } else {
        const result = dialog.mode === "submit" ? await submitVideoVersion(video.id, { fileUrl, note }) : await updateVideoVersion(dialog.version.id, { fileUrl, note });
        if (!result.ok) {
          setErrors(result.fieldErrors);
          toast.error(t("form.fixErrors"));
          return;
        }
        toast.success(t(dialog.mode === "submit" ? "video.submitted" : "video.versionSaved", { n }));
      }
      router.refresh();
      onClose();
    } catch (e) {
      toast.error(actionErrorMessage(e, t("form.saveError")));
    } finally {
      setBusy(false);
    }
  }

  const willOverQuota = dialog.mode === "submit" && n - 1 > video.revisionQuota;
  return (
    <FinModal
      open
      title={title}
      onClose={onClose}
      busy={busy}
      width={560}
      footer={
        <>
          <button type="button" onClick={onClose} disabled={busy} className={BTN_GHOST}>
            {t("form.cancel")}
          </button>
          <button type="button" data-commerce-version-save onClick={() => void save()} disabled={busy} className={OS_ACTION_CLASS}>
            {busy ? t("form.saving") : dialog.mode === "review" ? t(dialog.decision === "APPROVED" ? "video.approve" : "video.requestChanges") : t("form.save")}
          </button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-3">
        {willOverQuota && <p className="rounded-md bg-red-50 px-3 py-2 text-[11px] text-red-700">{t("video.overQuotaNote", { quota: video.revisionQuota })}</p>}
        {dialog.mode !== "review" && <TextInput label={t("field.fileUrl")} required type="url" placeholder={tr("https")} value={fileUrl} onChange={setFileUrl} error={errors.fileUrl ? t(errors.fileUrl) : undefined} />}
        <TextArea label={dialog.mode === "review" ? t("video.v.reviewNote") : t("field.note")} value={note} onChange={setNote} error={errors.note ? t(errors.note) : undefined} />
      </div>
    </FinModal>
  );
}
