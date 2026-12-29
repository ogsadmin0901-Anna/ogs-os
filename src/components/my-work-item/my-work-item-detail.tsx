"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTaskStatusSync } from "@/hooks/use-task-status-sync";
import { toast } from "sonner";
import { ExternalLink, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { updateWorkItem, validateRequiredFields } from "@/actions/work-items";
import { toastActionError } from "@/lib/toast-helpers";
import { CustomSelect } from "@/components/custom-select";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import { InlineTitle } from "@/components/panel/inline-title";
import { RichTextEditor } from "@/components/rich-text-editor";
import { CommentsSection } from "@/components/comments-section";
import { SubtasksSection, type SubtaskRow } from "@/components/spaces/subtasks-section";
import { PrivateWorkBadge } from "@/components/spaces/private-work-toggle";
import { WorkItemRiskFlag } from "@/components/spaces/work-item-risk-flag";
import { WaitingSection } from "@/components/work-waiting/waiting-section";
import { waitingOfRow } from "@/lib/work-waiting-model";
import { BlockedReasonDialog } from "@/components/spaces/task-fields/blocked-reason-dialog";
import { LinksField } from "@/components/spaces/task-fields/links-field";
import { CompleteTaskButton } from "@/components/complete-task/complete-task-button";
import { refreshCompleteMode } from "@/components/complete-task/complete-eligibility";
import { TaskSubmitButton } from "@/components/task-review/task-submit-button";
import { TaskResultForm } from "@/components/task-review/task-result-form";
import { SensitiveNumberWarning } from "@/components/hr-fin/sensitive-number-warning";
import { useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { MyWorkItemApproval } from "@/components/my-work-item/my-work-item-approval";
import { MyWorkItemBackButton } from "@/components/my-work-item/my-work-item-back";
import { DmyDeadlineInput } from "@/components/my-work-item/dmy-date-input";
import { MyWorkItemMore, type MoreActivity } from "@/components/my-work-item/my-work-item-more";
import { currentReviewerOf, needsApproval } from "@/lib/my-work-item/my-work-item-model";
import type { MyWorkItemData } from "@/lib/my-work-item/my-work-item-server";
import { dueValueOf, type DuePatch, type DueValue } from "@/lib/work-item-deadline-model";
import { reviewStatusOptions, usesTaskReview } from "@/lib/task-review-model";
import { STATUS_OPTIONS, statusDot } from "@/lib/work-item-status";
import { humansOnly, withAgentGroup } from "@/lib/people-options";
import { withCurrentPerson } from "@/lib/system-users";
import { isHrFinSpaceType, workStatusNamespace } from "@/lib/hr-fin/hr-fin-model";
import { safeHttpUrl } from "@/lib/utils";
import type { WorkItemStatus } from "@prisma/client";

// OGS-242: màn chi tiết việc GỌN cho người làm (Mockup V6.3 hình 4 — "Soạn báo giá tháng 1"), mở từ Việc của tôi / Lịch / Thông báo:
//   tên việc · dòng ngữ cảnh (Khách → Nhãn → loại việc) · bảng Thông tin (Trạng thái, Người duyệt hiện tại, PIC, Hạn dd/mm/yyyy, Kết quả
//   nộp) · nút Hoàn thành / Trình duyệt · Mô tả · Kết quả nộp · Việc con · Bình luận · Đính kèm / link · mục "Thêm" thu gọn · hàng nút
//   dưới (← Quay lại, + Thêm việc con, Mở Nhãn hàng). Khối Duyệt hai cấp bên phải (máy tính) / ngay dưới bảng Thông tin (điện thoại), chỉ
//   khi việc cần duyệt. Không có thanh tab / breadcrumb của không gian, không có "Mã cũ".
// Luật quyền giữ như panel chi tiết việc (work-item-detail-panel.tsx): sửa được khi "Sửa việc của người khác", hoặc "Sửa việc của mình" với
// việc mình tạo / được giao / sở hữu, hoặc việc thuộc dự án mình tham gia; không sửa được → các ô khoá (máy chủ vẫn kiểm).
// OGS-311: thẻ "Đang chờ" (ai / chờ gì / ngày follow-up + Đã nhận) dưới Mô tả.

type Props = Omit<MyWorkItemData, "permissions">;

type ItemExtra = {
  reviewerId?: string | null;
  resultLinks?: string[] | null;
  inputLinks?: string[] | null;
  blockedReason?: string | null;
  ownerId?: string | null;
  intake?: string | null;
  progress?: number | null;
  atRisk?: boolean;
  riskNote?: string | null;
  startDate?: Date | string | null;
  /** OGS-312: số lần hệ thống tự dời Ngày làm. */
  rolloverCount?: number;
  isPrivate?: boolean;
  viewerIsCreator?: boolean;
  collaborators?: { id: string; name: string }[];
};

export function MyWorkItemDetail({ item, spaceId, spaceKey, spaceType, members, context, projectName, brandHref, projectEditor, review }: Props) {
  const t = useTranslations("components.myWorkItem");
  const tlWorkStatus = useTranslations(workStatusNamespace(spaceType));
  const router = useRouter();
  const canOn = useSpaceCanOn(spaceId);
  const extra = item as unknown as ItemExtra;
  const ctx = item.compactContext;
  const isHrFin = isHrFinSpaceType(spaceType);
  const inDelivery = (extra.intake ?? "ACCEPTED") === "ACCEPTED";

  const [status, setStatus] = useState<string>(item.status);
  const [assigneeId, setAssigneeId] = useState(item.assignee?.id ?? "");
  const [reviewerId, setReviewerId] = useState(extra.reviewerId ?? "");
  const [due, setDue] = useState<DueValue>(() => dueValueOf(item));
  const [resultLinks, setResultLinks] = useState<string[]>(extra.resultLinks ?? []);
  const [inputLinks, setInputLinks] = useState<string[]>(extra.inputLinks ?? []);
  const [blockedDialog, setBlockedDialog] = useState(false);
  const [addSubtaskSignal, setAddSubtaskSignal] = useState(0);
  const subtasksRef = useRef<HTMLDivElement>(null);

  // OGS-314: việc (hoặc việc con của nó) đổi trạng thái ở máy khác / quay lại tab → tải lại ngầm.
  useTaskStatusSync({ itemIds: [item.id], reload: router.refresh, shareKey: "router-refresh" });
  // Máy chủ trả bản mới (router.refresh) → ô theo giá trị mới (mẫu "adjust state on prop change").
  const [synced, setSynced] = useState(item);
  if (synced !== item) {
    setSynced(item);
    setStatus(item.status);
    setAssigneeId(item.assignee?.id ?? "");
    setReviewerId(extra.reviewerId ?? "");
    setDue(dueValueOf(item));
    setResultLinks(extra.resultLinks ?? []);
    setInputLinks(extra.inputLinks ?? []);
  }

  const owners = { reporterId: item.reporter?.id ?? null, assigneeId: assigneeId || null, ownerId: extra.ownerId ?? null };
  const byProject = projectEditor && canOn("issue.edit_own");
  const canEdit = byProject || canOn("issue.edit", owners);
  const assigneeIsAgent = !!assigneeId && (ctx?.agentUserIds ?? []).includes(assigneeId);
  const reviewFlow = usesTaskReview({ reviewerId, assigneeIsAgent, spaceType });
  const showApproval = !assigneeIsAgent && needsApproval({ reviewFlow, status });

  async function autoSave(patch: Record<string, unknown>, revert?: () => void) {
    try { await updateWorkItem(item.id, patch); router.refresh(); }
    catch (err) { revert?.(); toastActionError(err); }
  }

  // Trạng thái: Bị chặn → hỏi lý do trước; Hoàn thành mà thiếu trường bắt buộc → chặn (như panel).
  const [missingRequired, setMissingRequired] = useState<string[]>([]);
  useEffect(() => {
    validateRequiredFields(item.id).then((r) => setMissingRequired(r.ok ? [] : r.missing)).catch(() => setMissingRequired([]));
  }, [item.id]);
  function onStatusChange(v: string) {
    if (v === "DONE" && missingRequired.length > 0) { toast.error(t("thieuTruongBatBuoc", { fields: missingRequired.join(", ") })); return; }
    if (v === "BLOCKED") { setBlockedDialog(true); return; }
    const prev = status; setStatus(v); void autoSave({ status: v }, () => setStatus(prev));
  }
  function saveBlocked(reason: string) {
    setBlockedDialog(false);
    const prev = status; setStatus("BLOCKED"); void autoSave({ status: "BLOCKED", blockedReason: reason }, () => setStatus(prev));
  }
  const onAssigneeChange = (v: string) => { const prev = assigneeId; setAssigneeId(v); void autoSave({ assigneeId: v || null }, () => setAssigneeId(prev)); };
  const onReviewerChange = (v: string) => {
    const prev = reviewerId;
    let saved = true;
    setReviewerId(v);
    void autoSave({ reviewerId: v || null }, () => { saved = false; setReviewerId(prev); })
      .then(() => { if (saved) refreshCompleteMode({ kind: "item", id: item.id }); });
  };
  async function onDueSave(patch: DuePatch, next: DueValue): Promise<boolean> {
    const prev = due;
    setDue(next);
    try { await updateWorkItem(item.id, { ...patch }); router.refresh(); return true; }
    catch (err) { setDue(prev); toastActionError(err); return false; }
  }
  function addSubtask() {
    setAddSubtaskSignal((n) => n + 1);
    subtasksRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  const statusOptions = reviewStatusOptions(STATUS_OPTIONS, { reviewFlow, status }).map((o) => ({
    value: o.value,
    label: tlWorkStatus(o.value),
    leading: <span aria-hidden className={`h-2 w-2 rounded-full ${statusDot(o.value)}`} />,
  }));
  const people = withCurrentPerson(members, item.assignee ? { ...item.assignee, avatarUrl: item.assignee.avatarUrl ?? null, isAgent: ctx?.assigneeIsAgent ?? false } : null);
  const picOptions = [
    { value: "", label: t("chuaGiao") },
    ...withAgentGroup(people, (m) => ({ value: m.id, label: m.name, leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-5 w-5 rounded-full bg-blue-500 text-[8px] font-bold text-white" /> })),
  ];
  const reviewerPeople = humansOnly(members);
  const reviewerName = reviewerPeople.find((m) => m.id === reviewerId)?.name ?? (review.reviewer?.id === reviewerId ? review.reviewer.name : null);
  const current = currentReviewerOf({
    status,
    pendingLevel: status === "IN_REVIEW" ? review.pendingLevel : null,
    reviewer: reviewerId ? { id: reviewerId, name: reviewerName ?? "—" } : null,
    hrFin: isHrFin,
  });
  const reviewerEditable = canEdit && !assigneeIsAgent && !isHrFin && status !== "IN_REVIEW";
  const personName = (id: string) => members.find((m) => m.id === id)?.name ?? null;
  const canAddSubtask = byProject || canOn("issue.edit", owners);

  const info = (
    <section aria-label={t("thongTin")} className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm" data-my-work-info>
      <table className="w-full table-fixed border-collapse text-left text-[14px] sm:text-[13px]">
        <colgroup><col className="w-[108px] sm:w-[160px]" /><col /></colgroup>
        <thead>
          <tr className="bg-slate-50 text-[12px] font-semibold text-slate-500">
            <th scope="col" className="px-3 py-2">{t("truong")}</th>
            <th scope="col" className="px-3 py-2">{t("giaTri")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 align-middle">
          <InfoRow label={t("trangThai")}>
            <CustomSelect value={status} onChange={onStatusChange} options={statusOptions} size="sm" disabled={!canEdit} aria-label={t("trangThai")} />
            {status === "BLOCKED" && (
              <p className="mt-1 flex items-start gap-2 text-[12px] text-red-700">
                <span className="min-w-0 flex-1 whitespace-pre-line break-words">{t("lyDo", { reason: extra.blockedReason || "—" })}</span>
                {canEdit && <button type="button" onClick={() => setBlockedDialog(true)} className="shrink-0 font-medium hover:underline">{t("sua")}</button>}
              </p>
            )}
          </InfoRow>
          <InfoRow label={t("nguoiDuyetHienTai")}>
            {reviewerEditable ? (
              <CustomSelect value={reviewerId} onChange={onReviewerChange} size="sm" placeholder="—" aria-label={t("nguoiDuyetHienTai")}
                options={[{ value: "", label: "—" }, ...withCurrentPerson(reviewerPeople, review.reviewer && review.reviewer.id === reviewerId ? { ...review.reviewer, avatarUrl: null, isAgent: false } : null).map((m) => ({ value: m.id, label: m.name }))]} />
            ) : (
              <span className="block truncate text-slate-700" data-current-reviewer>
                {current === null ? "—" : current.kind === "ceo" ? t("ceo") : current.name}
              </span>
            )}
          </InfoRow>
          <InfoRow label={t("pic")}>
            <CustomSelect value={assigneeId} onChange={onAssigneeChange} options={picOptions} size="sm" placeholder={t("chuaGiao")} disabled={!canEdit} aria-label={t("pic")} />
          </InfoRow>
          <InfoRow label={t("han")}>
            <DmyDeadlineInput value={due} onSave={onDueSave} disabled={!canEdit} />
          </InfoRow>
          <InfoRow label={t("ketQuaNop")}>
            {resultLinks.length === 0 ? (
              <span className="text-slate-500">—</span>
            ) : (
              <ul className="space-y-0.5" data-result-links>
                {resultLinks.map((link) => {
                  const href = safeHttpUrl(link);
                  return (
                    <li key={link} className="min-w-0 truncate">
                      {href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-blue-700 hover:underline">{link}</a> : <span>{link}</span>}
                    </li>
                  );
                })}
              </ul>
            )}
          </InfoRow>
        </tbody>
      </table>
      {inDelivery && (
        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-3 py-2.5">
          <CompleteTaskButton
            task={{ kind: "item", id: item.id, status: status as WorkItemStatus, title: item.title }}
            variant="primary"
            onCompleted={(change) => { setStatus(change.to); router.refresh(); }}
            onUndone={(change) => { setStatus(change.to); router.refresh(); }}
          />
          {!assigneeIsAgent && (
            <TaskSubmitButton workItemId={item.id} title={item.title} status={status}
              onSubmitted={(to) => { setStatus(to); refreshCompleteMode({ kind: "item", id: item.id }); router.refresh(); }} />
          )}
        </div>
      )}
    </section>
  );

  return (
    <div className="space-y-4" data-my-work-item={item.id}>
      <header className="space-y-1">
        <div className="flex items-start gap-1.5">
          {extra.isPrivate && <PrivateWorkBadge className="mt-2" />}
          <div className="min-w-0 flex-1">
            <InlineTitle title={item.title} readOnly={!canEdit}
              onSave={async (title) => { await updateWorkItem(item.id, { title }); router.refresh(); }}
              textClassName="text-[20px] font-bold leading-tight tracking-[-0.01em] text-slate-900 sm:text-[22px]" />
          </div>
        </div>
        {context.length > 0 && (
          <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-slate-500" data-my-work-context>
            {context.map((part, i) => (
              <span key={`${i}:${part}`} className="inline-flex min-w-0 items-center gap-1.5">
                {i > 0 && <span aria-hidden className="text-slate-400">→</span>}
                <span className="min-w-0 break-words">{part}</span>
              </span>
            ))}
          </p>
        )}
      </header>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 lg:col-start-1">{info}</div>
        {showApproval && (
          <aside className="min-w-0 lg:sticky lg:top-4 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-start">
            <MyWorkItemApproval workItemId={item.id} status={status} reviewerId={reviewerId} reviewerName={reviewerName} hrFin={isHrFin}
              onDecided={(next) => { setStatus(next); router.refresh(); }} />
          </aside>
        )}
        <div className="min-w-0 space-y-4 lg:col-start-1">
          <Card>
            <DescriptionBlock workItemId={item.id} initial={item.description ?? ""} canEdit={canEdit} hrFin={isHrFin}
              atRisk={extra.atRisk ?? false} riskNote={extra.riskNote ?? null} onSaved={() => router.refresh()} />
          </Card>

          {/* OGS-311: Đang chờ (ai / chờ gì / ngày follow-up) + nút Đã nhận. */}
          <Card>
            <WaitingSection workItemId={item.id} status={status as WorkItemStatus} waiting={waitingOfRow(item)} canEdit={canEdit} onChanged={() => router.refresh()} />
          </Card>

          <Card title={t("ketQuaNop")}>
            <fieldset disabled={!canEdit} className="min-w-0 space-y-2">
              <LinksField label={t("linkKetQua")} value={resultLinks} disabled={!canEdit}
                onSave={(next) => { const prev = resultLinks; setResultLinks(next); void autoSave({ resultLinks: next }, () => setResultLinks(prev)); }} />
            </fieldset>
            {inDelivery && !assigneeIsAgent && status !== "IN_REVIEW" && status !== "DONE" && status !== "CANCELLED" && (
              <div className="mt-2">
                <TaskResultForm key={`result-form:${item.id}`} workItemId={item.id} onSaved={(links) => { setResultLinks(links); router.refresh(); }} />
              </div>
            )}
          </Card>

          <div ref={subtasksRef}>
            {/* Việc con / Bình luận: thành phần có sẵn tự có nhãn + số lượng ("Việc con (2)", "Bình luận (3)"). */}
            <Card>
              <div className="min-w-0 overflow-x-auto">
                <SubtasksSection subtasks={item.subtasks as unknown as SubtaskRow[]}
                  parent={{ id: item.id, title: item.title, taskNumber: item.taskNumber, manager: item.manager ?? null, ...owners }}
                  parentEditable={byProject} members={members} spaceId={spaceId} spaceKey={spaceKey} addSignal={addSubtaskSignal} />
              </div>
            </Card>
          </div>

          <Card>
            <CommentsSection workItemId={item.id} />
          </Card>

          <Card title={t("dinhKemLink")}>
            <fieldset disabled={!canEdit} className="min-w-0">
              <LinksField label={t("linkDauVao")} value={inputLinks} disabled={!canEdit}
                onSave={(next) => { const prev = inputLinks; setInputLinks(next); void autoSave({ inputLinks: next }, () => setInputLinks(prev)); }} />
            </fieldset>
            <p className="mt-1.5 text-[12px] text-slate-500">{t("dinhKemGoiY")}</p>
          </Card>

          <MyWorkItemMore
            workItemId={item.id}
            canEdit={canEdit}
            status={status}
            onStatus={setStatus}
            projectName={projectName}
            priority={item.priority}
            progress={extra.progress ?? null}
            subtasks={item.subtasks}
            startDate={extra.startDate ?? null}
            rolloverCount={extra.rolloverCount ?? 0}
            reminderKey={`${due.date}|${due.time}|${assigneeId}|${status}`}
            collaborators={extra.collaborators ?? []}
            isPrivate={!!extra.isPrivate}
            viewerIsCreator={!!extra.viewerIsCreator}
            assigneeId={assigneeId}
            reporterId={item.reporter?.id ?? ""}
            isSystemAdmin={!!ctx?.viewerIsSystemAdmin}
            estimate={item.estimate}
            reporterName={item.reporter?.name ?? null}
            creationSource={item.creationSource ?? null}
            sprintName={item.sprint?.name ?? null}
            createdAt={item.createdAt}
            activities={item.activities as unknown as MoreActivity[]}
            personName={personName}
            statusLabel={(s) => tlWorkStatus(s)}
            autoSave={autoSave}
          />

          <nav aria-label={t("hanhDong")} className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center" data-my-work-actions>
            <MyWorkItemBackButton />
            {canAddSubtask && (
              <button type="button" onClick={addSubtask}
                className="inline-flex h-11 items-center justify-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-3 text-[14px] font-medium text-blue-700 transition-colors hover:bg-blue-100 sm:h-9 sm:text-[13px]">
                <Plus size={14} aria-hidden />{t("themViecCon")}
              </button>
            )}
            {brandHref && (
              <Link href={brandHref}
                className="inline-flex h-11 items-center justify-center gap-1 rounded-md border border-slate-200 bg-white px-3 text-[14px] font-medium text-slate-700 transition-colors hover:bg-slate-50 sm:h-9 sm:text-[13px]">
                <ExternalLink size={14} aria-hidden />{t("moNhanHang")}
              </Link>
            )}
          </nav>
        </div>
      </div>

      <BlockedReasonDialog open={blockedDialog} initialReason={extra.blockedReason ?? ""} onCancel={() => setBlockedDialog(false)} onConfirm={saveBlocked} />
    </div>
  );
}

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row" className="px-3 py-2 align-middle text-[12px] font-medium text-slate-500 sm:text-[13px]">{label}</th>
      <td className="min-w-0 px-3 py-2">{children}</td>
    </tr>
  );
}

function Card({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
      {title && <h2 className="mb-2 text-[14px] font-semibold text-slate-800">{title}</h2>}
      {children}
    </section>
  );
}

/** Mô tả: bấm để sửa, Lưu / Huỷ (không tự lưu); cờ rủi ro của Task như panel (EXC-1786). */
function DescriptionBlock({ workItemId, initial, canEdit, hrFin, atRisk, riskNote, onSaved }: {
  workItemId: string;
  initial: string;
  canEdit: boolean;
  hrFin: boolean;
  atRisk: boolean;
  riskNote: string | null;
  onSaved: () => void;
}) {
  const t = useTranslations("components.myWorkItem");
  const [saved, setSaved] = useState(initial);
  const [draft, setDraft] = useState(initial);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [synced, setSynced] = useState(initial);
  if (synced !== initial) {
    setSynced(initial);
    setSaved(initial);
    if (!editing) setDraft(initial);
  }
  async function save() {
    setSaving(true);
    try {
      await updateWorkItem(workItemId, { description: draft || null });
      setSaved(draft);
      setEditing(false);
      toast.success(t("daLuuMoTa"));
      onSaved();
    } catch (err) { toastActionError(err); }
    finally { setSaving(false); }
  }
  return (
    <WorkItemRiskFlag workItemId={workItemId} initialAtRisk={atRisk} initialRiskNote={riskNote} readOnly={!canEdit} onSaved={onSaved}>
      {({ aside, block }) => (
        <div>
          <div className="mb-2 flex items-center gap-2">
            <h2 className="min-w-0 flex-1 text-[14px] font-semibold text-slate-800">{t("moTa")}</h2>
            {aside}
          </div>
          {block}
          {editing ? (
            <>
              <RichTextEditor value={draft} onChange={setDraft} autoFocus upload={{ kind: "workItem", entityId: workItemId }} />
              {hrFin && <SensitiveNumberWarning text={draft} className="mt-2" />}
              <div className="mt-2 flex items-center gap-2">
                <Button onClick={() => void save()} disabled={saving || draft === saved} className="h-9 bg-blue-600 px-3 text-[13px] font-medium hover:bg-blue-700 disabled:opacity-50">
                  {saving ? t("dangLuu") : t("luu")}
                </Button>
                <button type="button" onClick={() => { setDraft(saved); setEditing(false); }} className="h-9 px-2 text-[13px] text-slate-500 hover:text-slate-700">{t("huy")}</button>
              </div>
            </>
          ) : canEdit ? (
            <button type="button" onClick={() => setEditing(true)}
              className="-mx-1 block min-h-[56px] w-[calc(100%+0.5rem)] rounded-lg border border-transparent px-2 py-2 text-left text-[14px] text-slate-700 transition-colors hover:border-slate-200 hover:bg-slate-50 sm:text-[13px]">
              {saved ? <RichTextEditor value={saved} readOnly /> : <span className="text-slate-400">{t("themMoTa")}</span>}
            </button>
          ) : (
            <div className="min-h-[40px] text-[14px] text-slate-700 sm:text-[13px]">
              {saved ? <RichTextEditor value={saved} readOnly /> : <span className="text-slate-400">—</span>}
            </div>
          )}
          {!editing && hrFin && <SensitiveNumberWarning text={saved} className="mt-1" />}
        </div>
      )}
    </WorkItemRiskFlag>
  );
}
