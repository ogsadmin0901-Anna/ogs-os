"use client";

import { ModalField, MODAL_INPUT } from "@/components/goals/goal-modal";
import { KrNumberInput } from "@/components/goals/kr-number-input";
import { formatKrNumber, type KrNumberDraft } from "@/lib/kr-metric";

// Tab "Thông tin" của popup KR: Target (mục tiêu) + Current (đã đạt).
// KR mới: nhập cả hai. KR đã có: Target sửa được; Current chỉ đọc — đổi qua update (có lịch sử), như ngày mục tiêu.

export interface KrMetricFieldsProps {
  isNew: boolean;
  readOnly: boolean;
  canEdit: boolean;
  target: KrNumberDraft;
  onTargetChange: (value: KrNumberDraft) => void;
  targetError: string | null;
  /** Chỉ dùng khi tạo KR mới. */
  current: KrNumberDraft;
  onCurrentChange: (value: KrNumberDraft) => void;
  currentError: string | null;
  /** KR đã có: Current đang lưu (chỉ đọc). */
  savedCurrent: number | null;
}

function FieldError({ id, message }: { id: string; message: string | null }) {
  if (!message) return null;
  return <p id={id} role="alert" className="text-[12px] font-medium text-red-600">{message}</p>;
}

export function KrMetricFields(props: KrMetricFieldsProps) {
  const { isNew, readOnly, canEdit, target, targetError, current, currentError, savedCurrent } = props;
  return (
    <div className="grid grid-cols-2 gap-3">
      <ModalField
        label="Target (mục tiêu)"
        htmlFor="kr-target"
        hint={readOnly || targetError ? undefined : "Bỏ trống nếu KR không đo bằng số"}
      >
        <KrNumberInput
          id="kr-target"
          value={target}
          onChange={props.onTargetChange}
          invalid={targetError != null}
          describedBy={targetError ? "kr-target-error" : undefined}
          disabled={readOnly}
          placeholder="VD: 500"
          className={MODAL_INPUT}
        />
        <FieldError id="kr-target-error" message={targetError} />
      </ModalField>

      {isNew ? (
        <ModalField label="Current (đã đạt)" htmlFor="kr-current" hint={currentError ? undefined : "Sau đó đổi bằng cách đăng cập nhật"}>
          <KrNumberInput
            id="kr-current"
            value={current}
            onChange={props.onCurrentChange}
            invalid={currentError != null}
            describedBy={currentError ? "kr-current-error" : undefined}
            placeholder="VD: 0"
            className={MODAL_INPUT}
          />
          <FieldError id="kr-current-error" message={currentError} />
        </ModalField>
      ) : (
        <ModalField label="Current (đã đạt)" hint={canEdit ? "Đổi bằng cách đăng cập nhật (tab Cập nhật)" : undefined}>
          <p data-testid="kr-current-readonly" className="flex h-9 items-center text-[13px] tabular-nums text-slate-700">
            {savedCurrent == null ? "Chưa có" : formatKrNumber(savedCurrent)}
          </p>
        </ModalField>
      )}
    </div>
  );
}
