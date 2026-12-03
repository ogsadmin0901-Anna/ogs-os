"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createKeyResult, deleteKeyResult, updateKeyResult } from "@/actions/goal-key-results";
import { getKeyResultDetail } from "@/actions/goal-kr-detail";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { KrMeetingsSection } from "@/components/goals/kr-meetings-section";
import { GoalStatusLozenge } from "@/components/goals/goal-ui";
import { GoalUpdatesPanel } from "@/components/goals/goal-updates-panel";
import { KrMetricFields } from "@/components/goals/kr-metric-fields";
import { KrProgress } from "@/components/goals/kr-progress";
import {
  BTN_DANGER_GHOST,
  BTN_PRIMARY,
  BTN_SECONDARY,
  GoalModal,
  MODAL_INPUT,
  MODAL_TEXTAREA,
  ModalField,
} from "@/components/goals/goal-modal";
import { fmtDateVN, toYmd } from "@/lib/date-range";
import type { GoalKrItem } from "@/lib/goal-types";
import { KR_NUMBER_ERROR, krNumberDraft, readKrNumberDraft, type KrNumberDraft } from "@/lib/kr-metric";
import { actionErrorMessage } from "@/lib/action-error";
import { withCurrentPerson } from "@/lib/system-users";

interface Option {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/** Mount khi mở → state luôn khởi tạo từ KR đang mở (không dính dữ liệu KR trước). */
export interface KrDialogProps {
  goalId: string;
  goalTitle: string;
  /** null = tạo KR mới. */
  kr: GoalKrItem | null;
  users: Option[];
  /** Sửa / đăng update KR: sửa được goal, hoặc PIC của KR có goals.edit_own (GoalKrItem.canEdit). */
  canEdit: boolean;
  /** Xoá KR = sửa goal chứa KR. */
  canDelete: boolean;
  currentUserId: string;
  /** `goals.edit` (ADMIN luôn có): sửa / xoá update của người khác. */
  canEditOthers: boolean;
  onClose: () => void;
}

type KrTab = "updates" | "info" | "meetings";
const KR_TABS: { key: KrTab; label: string }[] = [
  { key: "updates", label: "Cập nhật" },
  { key: "info", label: "Thông tin" },
  { key: "meetings", label: "Meeting review" },
];

type KrDetail = Awaited<ReturnType<typeof getKeyResultDetail>>;

interface KrForm {
  title: string;
  description: string | null;
  ownerId: string | null;
  startDate: string | null;
  targetValue: number | null;
}

/** Lỗi của 1 ô số (null = hợp lệ). */
const numberError = (draft: KrNumberDraft) => (readKrNumberDraft(draft) === "invalid" ? KR_NUMBER_ERROR : null);
/** Ô số đã hợp lệ (canSubmit chặn "invalid") → number | null. */
const numberValue = (draft: KrNumberDraft) => {
  const v = readKrNumberDraft(draft);
  return v === "invalid" ? null : v;
};

/**
 * Chỉ gửi field người dùng THỰC SỰ đổi so với KR LÚC MỞ FORM (bản nháp khởi tạo từ đó) → không ghi đè dữ liệu mới
 * hơn. Không so với `kr` đã làm mới: đăng update ở tab Cập nhật chạy router.refresh() → `kr` mang Target / tên… người
 * khác vừa sửa, so với nó thì mọi ô người dùng KHÔNG đụng tới cũng thành "đã đổi" và đè lên bản mới.
 */
function changedFields(kr: GoalKrItem, form: KrForm): Partial<KrForm> {
  const current: KrForm = {
    title: kr.title,
    description: kr.description?.trim() || null,
    ownerId: kr.owner?.id ?? null,
    startDate: toYmd(kr.startDate) || null,
    targetValue: kr.targetValue ?? null,
  };
  const keys = (Object.keys(form) as (keyof KrForm)[]).filter((k) => form[k] !== current[k]);
  return Object.fromEntries(keys.map((k) => [k, form[k]])) as Partial<KrForm>;
}

export function KrDialog({ goalId, goalTitle, kr, users, canEdit, canDelete, currentUserId, canEditOthers, onClose }: KrDialogProps) {
  const router = useRouter();
  const isNew = kr == null;
  // KR lúc mở popup = gốc của mọi bản nháp bên dưới (popup mount lại khi đổi KR) → so "đã đổi" với bản này.
  const [initialKr] = useState(kr);
  const [title, setTitle] = useState(kr?.title ?? "");
  const [description, setDescription] = useState(kr?.description ?? "");
  const [ownerId, setOwnerId] = useState(kr?.owner?.id ?? "");
  const [startDate, setStartDate] = useState(toYmd(kr?.startDate));
  const [endDate, setEndDate] = useState(toYmd(kr?.endDate));
  const [targetValue, setTargetValue] = useState<KrNumberDraft>(() => krNumberDraft(kr?.targetValue ?? null));
  const [currentValue, setCurrentValue] = useState<KrNumberDraft>(() => krNumberDraft(null));
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [detail, setDetail] = useState<KrDetail | undefined>(undefined);
  // KR đã có → mở thẳng tab Cập nhật (việc làm thường xuyên nhất); KR mới → form.
  const [tab, setTab] = useState<KrTab>(isNew ? "info" : "updates");

  const krId = kr?.id;
  useEffect(() => {
    if (!krId) return;
    let alive = true;
    getKeyResultDetail(krId)
      .then((d) => { if (alive) setDetail(d); })
      .catch(() => { if (alive) setDetail(null); });
    return () => { alive = false; };
  }, [krId]);

  const readOnly = !isNew && !canEdit;
  // KR đã có: ngày mục tiêu chỉ đổi qua update → so ngày bắt đầu với ngày mục tiêu HIỆN TẠI của KR.
  const targetYmd = isNew ? endDate : toYmd(kr.endDate);
  const dateError = startDate && targetYmd && targetYmd < startDate ? "Ngày mục tiêu phải sau ngày bắt đầu" : null;
  const targetError = numberError(targetValue);
  const currentError = isNew ? numberError(currentValue) : null;
  const canSubmit = !readOnly && title.trim().length > 0 && !dateError && !targetError && !currentError && !saving;

  async function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    const form: KrForm = {
      title: title.trim(),
      description: description.trim() || null,
      ownerId: ownerId || null,
      startDate: startDate || null,
      targetValue: numberValue(targetValue),
    };
    try {
      if (isNew) {
        await createKeyResult({ goalId, ...form, endDate: endDate || null, currentValue: numberValue(currentValue) });
      } else {
        const changes = changedFields(initialKr ?? kr, form);
        if (Object.keys(changes).length > 0) await updateKeyResult(kr.id, changes);
      }
      toast.success(isNew ? "Đã thêm Key Result" : "Đã lưu Key Result");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không lưu được Key Result"));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!kr) return;
    setConfirmDelete(false);
    try {
      await deleteKeyResult(kr.id);
      toast.success("Đã xoá Key Result");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được Key Result"));
    }
  }

  return (
    <>
      <GoalModal
        open
        onClose={() => { if (!confirmDelete) onClose(); }}
        width={isNew ? "max-w-xl" : "max-w-2xl"}
        title={isNew ? "Thêm Key Result" : kr.title}
        subtitle={
          <span className="flex items-center gap-2">
            {!isNew && <GoalStatusLozenge status={kr.status} score={kr.score} />}
            {!isNew && <KrProgress current={kr.currentValue} target={kr.targetValue} barClassName="w-20" className="shrink-0" />}
            <span className="truncate">Goal: <span className="font-medium text-slate-700">{goalTitle}</span></span>
          </span>
        }
        footer={
          tab !== "info" || readOnly ? (
            <button type="button" onClick={onClose} className={`${BTN_SECONDARY} ml-auto`}>Đóng</button>
          ) : (
            <>
              {!isNew && canDelete && (
                <button type="button" onClick={() => setConfirmDelete(true)} className={BTN_DANGER_GHOST}>Xoá KR</button>
              )}
              <button type="button" onClick={onClose} className={`${BTN_SECONDARY} ml-auto`}>Huỷ</button>
              <button type="submit" form="kr-form" disabled={!canSubmit} className={BTN_PRIMARY}>
                {saving ? "Đang lưu…" : isNew ? "Thêm KR" : "Lưu"}
              </button>
            </>
          )
        }
      >
        {!isNew && (
          <div role="tablist" aria-label="Nội dung Key Result" className="-mx-5 -mt-4 mb-4 flex gap-1 border-b border-slate-100 px-3">
            {KR_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`relative px-3 py-2.5 text-[13px] font-medium transition-colors ${tab === t.key ? "text-blue-600" : "text-slate-600 hover:text-slate-900"}`}
              >
                {t.label}
                {tab === t.key && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-blue-600" />}
              </button>
            ))}
          </div>
        )}

        {!isNew && tab === "updates" && (
          <div className="-mx-5 -mb-4">
            <GoalUpdatesPanel
              target={{ keyResultId: kr.id }}
              canPost={canEdit}
              currentUserId={currentUserId}
              canEditOthers={canEditOthers}
              status={kr.status}
              score={kr.score}
              targetDate={kr.endDate}
              startDate={kr.startDate}
              currentValue={kr.currentValue}
              targetValue={kr.targetValue}
            />
          </div>
        )}

        {tab === "info" && (
        <form id="kr-form" onSubmit={handleSubmit} className="space-y-4">

          <ModalField label="Tên Key Result" htmlFor="kr-title" required>
            <input
              id="kr-title"
              autoFocus={!readOnly}
              disabled={readOnly}
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="VD: Đạt 500 khách hàng trả phí"
              className={MODAL_INPUT}
            />
          </ModalField>

          <ModalField label="Mô tả" htmlFor="kr-desc">
            <textarea
              id="kr-desc"
              rows={3}
              disabled={readOnly}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Đo thế nào, nguồn số liệu, mốc trung gian…"
              className={MODAL_TEXTAREA}
            />
          </ModalField>

          <KrMetricFields
            isNew={isNew}
            readOnly={readOnly}
            canEdit={canEdit}
            target={targetValue}
            onTargetChange={setTargetValue}
            targetError={targetError}
            current={currentValue}
            onCurrentChange={setCurrentValue}
            currentError={currentError}
            savedCurrent={kr?.currentValue ?? null}
          />

          <ModalField label="Người phụ trách">
            <CustomSelect
              aria-label="Người phụ trách KR"
              disabled={readOnly}
              value={ownerId}
              onChange={setOwnerId}
              options={[{ value: "", label: "Chưa gán", leading: <EmptyOptionAvatar /> }, ...withCurrentPerson(users, kr?.owner).map((u) => personOption(u))]}
            />
          </ModalField>

          <div className="grid grid-cols-2 gap-3">
            <ModalField label="Ngày bắt đầu" htmlFor="kr-start">
              <input id="kr-start" type="date" disabled={readOnly} value={startDate} onChange={(e) => setStartDate(e.target.value)} className={MODAL_INPUT} />
            </ModalField>
            {isNew ? (
              <ModalField label="Ngày mục tiêu" htmlFor="kr-end">
                <input id="kr-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={MODAL_INPUT} />
              </ModalField>
            ) : (
              <ModalField label="Ngày mục tiêu" hint={canEdit ? "Đổi bằng cách đăng cập nhật (tab Cập nhật)" : undefined}>
                <p className="flex h-9 items-center text-[13px] text-slate-700">{fmtDateVN(kr.endDate) ?? "Chưa đặt"}</p>
              </ModalField>
            )}
          </div>
          {dateError && <p className="-mt-2 text-[12px] font-medium text-red-600" role="alert">{dateError}</p>}
        </form>
        )}

        {!isNew && tab === "meetings" && (
          <section aria-label="Meeting review của KR">
            {detail === undefined ? (
              <div className="h-12 animate-pulse rounded-lg bg-slate-50" />
            ) : detail === null ? (
              <p className="text-[12px] text-slate-500">Không tải được meeting của KR này.</p>
            ) : (
              <KrMeetingsSection
                keyResultId={kr.id}
                meetings={detail.meetings}
                users={detail.users}
                canManage={detail.canManage}
                onChanged={() => getKeyResultDetail(kr.id).then(setDetail).catch(() => setDetail(null))}
              />
            )}
          </section>
        )}
      </GoalModal>

      <ConfirmDialog
        open={confirmDelete}
        title="Xoá Key Result?"
        description="Xoá vĩnh viễn KR cùng lịch sử cập nhật và các meeting review của KR."
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </>
  );
}
