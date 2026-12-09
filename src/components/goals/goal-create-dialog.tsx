"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { createGoal } from "@/actions/goals";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import {
  BTN_PRIMARY,
  BTN_SECONDARY,
  GoalModal,
  MODAL_INPUT,
  MODAL_TEXTAREA,
  ModalField,
} from "@/components/goals/goal-modal";
import { plainTextToHtml } from "@/lib/plain-html";
import type { GoalPickerOption } from "@/lib/goal-types";
import { actionErrorMessage } from "@/lib/action-error";
import type { BizFormContext, BizFormValue } from "@/lib/ceo/goal-business-types";
import { EMPTY_BIZ_FORM, GoalBusinessFields, bizPayload, useBizFormError } from "@/components/goals/goal-business-fields";

interface Option {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/** Mount khi mở, unmount khi đóng → mỗi lần mở là form sạch (không cần reset state). */
export interface GoalCreateDialogProps {
  onClose: () => void;
  users: Option[];
  products: Option[];
  goalOptions: GoalPickerOption[];
  currentUserId: string;
  /** Tạo goal con: điền sẵn goal cha. */
  defaultParentId?: string | null;
  /** true → tạo xong mở luôn trang goal mới (để thêm KR / gắn epic ngay). */
  openAfterCreate?: boolean;
  /** OGS-78: quyền + dự án cho phần "Mục tiêu kinh doanh" (chỉ hiện khi canEditBusiness). */
  biz?: BizFormContext;
  /** Mở sẵn với cờ "Mục tiêu kinh doanh" bật (nút "Cập nhật mục tiêu" ở Tổng quan CEO). */
  defaultBusiness?: boolean;
}

export function GoalCreateDialog({
  onClose,
  users,
  products,
  goalOptions,
  currentUserId,
  defaultParentId,
  openAfterCreate = false,
  biz,
  defaultBusiness = false,
}: GoalCreateDialogProps) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [ownerId, setOwnerId] = useState(currentUserId);
  const [parentId, setParentId] = useState(defaultParentId ?? "");
  const [productId, setProductId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [saving, setSaving] = useState(false);
  const canBiz = biz?.canEditBusiness === true;
  const [bizValue, setBizValue] = useState<BizFormValue>({ ...EMPTY_BIZ_FORM, isBusiness: canBiz && defaultBusiness });
  const bizError = useBizFormError(bizValue, null, biz?.canViewMoney ?? false);
  const [bizTried, setBizTried] = useState(false);

  const dateError = startDate && endDate && endDate < startDate ? "Ngày mục tiêu phải sau ngày bắt đầu" : null;
  const canSubmit = title.trim().length > 0 && !dateError && !saving;
  const parentTitle = goalOptions.find((g) => g.id === defaultParentId)?.title;

  async function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
    if (!canSubmit) return;
    if (canBiz && bizError) {
      setBizTried(true);
      return;
    }
    setSaving(true);
    try {
      const goal = await createGoal({
        title: title.trim(),
        description: plainTextToHtml(description) || undefined,
        ownerId: ownerId || null,
        parentId: parentId || null,
        productId: productId || null,
        startDate: startDate || null,
        endDate: endDate || null,
        ...(canBiz && bizValue.isBusiness ? { business: bizPayload(bizValue) } : {}),
      });
      onClose();
      if (openAfterCreate) {
        toast.success("Đã tạo goal");
        router.push(`/goals/${goal.id}`);
      } else {
        toast.success("Đã tạo goal", {
          action: { label: "Mở goal", onClick: () => router.push(`/goals/${goal.id}`) },
        });
        router.refresh();
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không tạo được goal"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      onClose={onClose}
      title={defaultParentId ? "Tạo goal con" : "Tạo goal"}
      width={canBiz && bizValue.isBusiness ? "max-w-2xl" : undefined}
      subtitle={parentTitle ? <>Thuộc goal: <span className="font-medium text-slate-700">{parentTitle}</span></> : undefined}
      footer={
        <>
          <span className="text-[12px] text-slate-500">Trạng thái bắt đầu là Pending, cập nhật sau khi tạo.</span>
          <button type="button" onClick={onClose} className={`${BTN_SECONDARY} ml-auto`}>Huỷ</button>
          <button type="submit" form="goal-create-form" disabled={!canSubmit} className={BTN_PRIMARY}>
            {saving ? "Đang tạo…" : "Tạo goal"}
          </button>
        </>
      }
    >
      <form id="goal-create-form" onSubmit={handleSubmit} className="space-y-4">
        <ModalField label="Tên goal" htmlFor="goal-title" required>
          <input
            id="goal-title"
            autoFocus
            value={title}
            maxLength={200}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="VD: Tăng 30% khách hàng quay lại trong Q4"
            className={MODAL_INPUT}
          />
        </ModalField>

        <ModalField label="Mô tả" htmlFor="goal-desc">
          <textarea
            id="goal-desc"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) handleSubmit();
            }}
            placeholder="Vì sao goal này quan trọng, thế nào là đạt…"
            className={MODAL_TEXTAREA}
          />
        </ModalField>

        <div className="grid grid-cols-2 gap-3">
          <ModalField label="Người phụ trách">
            <CustomSelect
              aria-label="Người phụ trách"
              value={ownerId}
              onChange={setOwnerId}
              options={users.map((u) => personOption(u, u.id === currentUserId ? `${u.name} (tôi)` : u.name))}
            />
          </ModalField>
          <ModalField label="Sản phẩm">
            <CustomSelect
              aria-label="Sản phẩm"
              value={productId}
              onChange={setProductId}
              options={[{ value: "", label: "Không gắn sản phẩm" }, ...products.map((p) => ({ value: p.id, label: p.name }))]}
            />
          </ModalField>
        </div>

        {!defaultParentId && (
          <ModalField label="Goal cha" hint="Để trống nếu đây là goal cấp cao nhất.">
            <CustomSelect
              aria-label="Goal cha"
              value={parentId}
              onChange={setParentId}
              options={[{ value: "", label: "Không có (goal gốc)" }, ...goalOptions.map((g) => ({ value: g.id, label: g.title }))]}
            />
          </ModalField>
        )}

        <div className="grid grid-cols-2 gap-3">
          <ModalField label="Ngày bắt đầu" htmlFor="goal-start">
            <input id="goal-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className={MODAL_INPUT} />
          </ModalField>
          <ModalField label="Ngày mục tiêu" htmlFor="goal-end">
            <input id="goal-end" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={MODAL_INPUT} />
          </ModalField>
        </div>
        {dateError && <p className="-mt-2 text-[12px] font-medium text-red-600" role="alert">{dateError}</p>}

        {canBiz && biz && (
          <>
            <GoalBusinessFields value={bizValue} onChange={setBizValue} ctx={biz} />
            {bizTried && bizError && (
              <p className="-mt-2 text-[12px] font-medium text-red-600" role="alert">
                {bizError}
              </p>
            )}
          </>
        )}
      </form>
    </GoalModal>
  );
}
