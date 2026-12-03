"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { personOption } from "@/components/ui/person-option";
import { FieldRow, PanelSection } from "@/components/panel/panel-kit";
import { GoalScoreDots, GoalStatusLozenge, PersonAvatar } from "@/components/goals/goal-ui";
import { useGoalSave } from "@/components/goals/use-goal-save";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { fmtDateVN, fmtRelativeVi, toYmd } from "@/lib/date-range";
import { DIFFICULTY_LABEL } from "@/lib/goal-meta";
import { GOAL_STATUS_META } from "@/lib/goal-status";
import { withCurrentPerson } from "@/lib/system-users";
import type { GoalDetailData, GoalPickerOption } from "@/lib/goal-types";

interface Option {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

const INDICATOR_LABEL: Record<string, string> = { LAGGING: "Lagging (kết quả)", LEADING: "Leading (dẫn dắt)" };

const READ_VALUE = "text-[13px] text-slate-700";
const EMPTY_VALUE = "text-[13px] text-slate-500";
const DATE_INPUT =
  "h-8 w-full rounded-md border border-transparent bg-transparent px-2 text-[13px] text-slate-700 outline-none transition-colors hover:border-slate-200 focus:border-blue-500 focus:bg-white disabled:opacity-60";

// Ô ngày lưu khi rời ô (onBlur) — gõ tay năm từng số sẽ không lưu nhầm "0002"; Enter = lưu ngay.
const blurOnEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key === "Enter") e.currentTarget.blur();
};

/** Goal + mọi goal con/cháu — không được chọn làm goal cha (tránh vòng lặp). */
function selfAndDescendants(goalId: string, options: GoalPickerOption[]): Set<string> {
  const byParent = new Map<string, string[]>();
  for (const g of options) {
    if (!g.parentId) continue;
    byParent.set(g.parentId, [...(byParent.get(g.parentId) ?? []), g.id]);
  }
  const out = new Set<string>([goalId]);
  const stack = [goalId];
  while (stack.length) {
    for (const child of byParent.get(stack.pop()!) ?? []) {
      if (!out.has(child)) {
        out.add(child);
        stack.push(child);
      }
    }
  }
  return out;
}

export function GoalDetailSidebar({
  goal,
  users,
  products,
  goalOptions,
  canEdit,
  currentUserId,
  canEditOthers,
}: {
  goal: GoalDetailData;
  users: Option[];
  products: Option[];
  goalOptions: GoalPickerOption[];
  /** Sửa được goal này (goal-rules.ts). */
  canEdit: boolean;
  currentUserId: string;
  /** goals.edit: sửa goal của người khác (ADMIN luôn có). */
  canEditOthers: boolean;
}) {
  const { save, saving } = useGoalSave(goal.id);
  // Chuyển goal cho người khác mà sau đó không còn là "của mình" (không phải người tạo) và không có quyền sửa goal của
  // người khác → mất quyền sửa → hỏi trước.
  const [pendingOwner, setPendingOwner] = useState<Option | null>(null);
  const losesEditOnTransfer = !canEditOthers && goal.owner?.id === currentUserId && goal.createdBy?.id !== currentUserId;
  function changeOwner(ownerId: string) {
    if (!ownerId || ownerId === goal.owner?.id) return;
    const next = users.find((u) => u.id === ownerId) ?? { id: ownerId, name: "người khác" };
    if (losesEditOnTransfer) setPendingOwner(next);
    else save({ ownerId }, "Đã đổi người phụ trách");
  }
  const blocked = useMemo(() => selfAndDescendants(goal.id, goalOptions), [goal.id, goalOptions]);
  const parentOptions = goalOptions.filter((g) => !blocked.has(g.id));
  const meta = GOAL_STATUS_META[goal.status];

  return (
    <aside className="rounded-xl border border-slate-200/70 bg-white px-3 pb-2 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]" aria-label="Chi tiết goal">
      <PanelSection title="Chi tiết">
        <FieldRow label="Trạng thái">
          <div className="flex flex-wrap items-center gap-2">
            <GoalStatusLozenge status={goal.status} score={goal.score} />
            <GoalScoreDots status={goal.status} score={goal.score} />
          </div>
          <p className="mt-1 text-[12px] text-slate-500">{meta.hint} · đổi bằng cách đăng cập nhật</p>
        </FieldRow>

        <FieldRow label="Phụ trách">
          {canEdit ? (
            <CustomSelect
              aria-label="Người phụ trách"
              disabled={saving}
              value={goal.owner?.id ?? ""}
              placeholder="Chưa gán — chọn người phụ trách"
              onChange={changeOwner}
              // Người phụ trách hiện tại không còn trong danh sách chọn (vd tài khoản hệ thống) → vẫn hiện đúng tên.
              options={withCurrentPerson(users, goal.owner).map((u) => personOption(u, u.id === currentUserId ? `${u.name} (tôi)` : u.name))}
            />
          ) : goal.owner ? (
            <span className="flex items-center">
              <UserCardTrigger userId={goal.owner.id} name={goal.owner.name} className="gap-2">
                <PersonAvatar person={goal.owner} size={22} />
                <span className={`${READ_VALUE} hover:underline`}>{goal.owner.name}</span>
              </UserCardTrigger>
            </span>
          ) : (
            <span className={EMPTY_VALUE}>Chưa gán</span>
          )}
        </FieldRow>

        <FieldRow label="Ngày bắt đầu">
          {canEdit ? (
            <input
              type="date"
              aria-label="Ngày bắt đầu"
              disabled={saving}
              defaultValue={toYmd(goal.startDate)}
              key={`start-${toYmd(goal.startDate)}`}
              onKeyDown={blurOnEnter}
              onBlur={(e) => { if (e.target.value !== toYmd(goal.startDate)) save({ startDate: e.target.value || null }); }}
              className={DATE_INPUT}
            />
          ) : (
            <span className={goal.startDate ? READ_VALUE : EMPTY_VALUE}>{fmtDateVN(goal.startDate) ?? "Chưa đặt"}</span>
          )}
        </FieldRow>

        {/* Ngày mục tiêu đổi CHỈ qua update (có lịch sử) — như trạng thái/điểm. */}
        <FieldRow label="Ngày mục tiêu">
          <span className={goal.endDate ? READ_VALUE : EMPTY_VALUE}>{fmtDateVN(goal.endDate) ?? "Chưa đặt"}</span>
          {canEdit && <p className="mt-1 text-[12px] text-slate-500">Đổi bằng cách đăng cập nhật</p>}
        </FieldRow>

        <FieldRow label="Goal cha">
          {canEdit ? (
            <CustomSelect
              aria-label="Goal cha"
              disabled={saving}
              value={goal.parent?.id ?? ""}
              onChange={(v) => save({ parentId: v || null }, v ? "Đã đổi goal cha" : "Đã chuyển thành goal gốc")}
              options={[{ value: "", label: "Không có (goal gốc)" }, ...parentOptions.map((g) => ({ value: g.id, label: g.title }))]}
            />
          ) : goal.parent ? (
            <Link href={`/goals/${goal.parent.id}`} className="text-[13px] text-blue-600 hover:underline">{goal.parent.title}</Link>
          ) : (
            <span className={EMPTY_VALUE}>Goal gốc</span>
          )}
        </FieldRow>

        <FieldRow label="Sản phẩm">
          {canEdit ? (
            <CustomSelect
              aria-label="Sản phẩm"
              disabled={saving}
              value={goal.product?.id ?? ""}
              onChange={(v) => save({ productId: v || null })}
              options={[{ value: "", label: "Không gắn sản phẩm" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
            />
          ) : (
            <span className={goal.product ? READ_VALUE : EMPTY_VALUE}>{goal.product?.name ?? "Không gắn"}</span>
          )}
        </FieldRow>
      </PanelSection>

      <PanelSection title="Phân loại (tuỳ chọn)" defaultOpen={Boolean(goal.indicatorType || goal.difficulty)}>
        <FieldRow label="Loại chỉ số">
          {canEdit ? (
            <CustomSelect
              aria-label="Loại chỉ số"
              disabled={saving}
              value={goal.indicatorType ?? ""}
              onChange={(v) => save({ indicatorType: v || null })}
              options={[{ value: "", label: "—" }, ...Object.entries(INDICATOR_LABEL).map(([value, label]) => ({ value, label }))]}
            />
          ) : (
            <span className={goal.indicatorType ? READ_VALUE : EMPTY_VALUE}>{goal.indicatorType ? INDICATOR_LABEL[goal.indicatorType] : "—"}</span>
          )}
        </FieldRow>
        <FieldRow label="Độ khó">
          {canEdit ? (
            <CustomSelect
              aria-label="Độ khó"
              disabled={saving}
              value={goal.difficulty ?? ""}
              onChange={(v) => save({ difficulty: v || null })}
              options={[{ value: "", label: "—" }, ...Object.entries(DIFFICULTY_LABEL).map(([value, label]) => ({ value, label }))]}
            />
          ) : (
            <span className={goal.difficulty ? READ_VALUE : EMPTY_VALUE}>{goal.difficulty ? DIFFICULTY_LABEL[goal.difficulty] : "—"}</span>
          )}
        </FieldRow>
      </PanelSection>

      <div className="space-y-1 border-t border-slate-200/70 px-1 pt-2.5 text-[12px] text-slate-500">
        <p>
          Tạo bởi{" "}
          {goal.createdBy ? (
            <UserCardTrigger userId={goal.createdBy.id} name={goal.createdBy.name} className="inline rounded">
              <span className="hover:underline">{goal.createdBy.name}</span>
            </UserCardTrigger>
          ) : (
            "—"
          )}{" "}
          · {new Date(goal.createdAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}
        </p>
        <p suppressHydrationWarning>Sửa lần cuối {fmtRelativeVi(goal.updatedAt)}</p>
      </div>

      <ConfirmDialog
        open={pendingOwner != null}
        title="Chuyển goal cho người khác?"
        description={`Sau khi chuyển cho ${pendingOwner?.name ?? ""}, bạn sẽ không sửa được goal này nữa (cần quyền “Sửa goal của người khác”).`}
        confirmLabel="Chuyển"
        cancelLabel="Huỷ"
        onConfirm={() => {
          if (pendingOwner) save({ ownerId: pendingOwner.id }, "Đã đổi người phụ trách");
          setPendingOwner(null);
        }}
        onCancel={() => setPendingOwner(null)}
      />
    </aside>
  );
}
