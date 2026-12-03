"use client";

import { FieldRow, PanelSection } from "@/components/panel/panel-kit";
import { CustomSelect } from "@/components/custom-select";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { Switch } from "@/components/ui/switch";
import { MEMORY_LIMITS } from "@/lib/agent/memory-model";
import { KIND_HINT, type MemoryKind, type TrainingDetail, type TrainingSaveInput, type TrainingSpace } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { FIELD, KIND_OPTIONS, RolePicker, TEXTAREA, scopeOptions } from "./training-ui";

// Các ô sửa 1 mục kiến thức (panel chi tiết). Trạng thái form do training-panel giữ.

export interface TrainingFormState {
  title: string;
  summary: string;
  content: string;
  kind: MemoryKind;
  roles: string[];
  /** "" = dùng chung mọi space. */
  spaceId: string;
  /** Tag cách nhau bằng dấu phẩy. */
  tags: string;
  pinned: boolean;
  /** Chỉ khi thêm mới: dùng ngay (không cần duyệt). */
  activate: boolean;
}

export const EMPTY_FORM: TrainingFormState = {
  title: "",
  summary: "",
  content: "",
  kind: "CONVENTION",
  roles: [],
  spaceId: "",
  tags: "",
  pinned: false,
  activate: true,
};

export function formFromDetail(item: TrainingDetail): TrainingFormState {
  return {
    title: item.title,
    summary: item.summary ?? "",
    content: item.content,
    kind: item.kind,
    roles: item.roles,
    spaceId: item.spaceId ?? "",
    tags: item.tags.join(", "),
    pinned: item.pinned,
    activate: item.status === "ACTIVE",
  };
}

export function formToInput(id: string | null, form: TrainingFormState): TrainingSaveInput {
  return {
    id,
    title: form.title,
    summary: form.summary.trim() || null,
    content: form.content,
    kind: form.kind,
    roles: form.roles,
    spaceId: form.spaceId || null,
    tags: form.tags.split(",").map((t) => t.trim()).filter(Boolean),
    pinned: form.pinned,
    ...(id === null && { status: form.activate ? "ACTIVE" : "DRAFT" }),
  };
}

/** So 2 form theo giá trị (để bật nút Lưu khi có thay đổi). */
export function sameForm(a: TrainingFormState, b: TrainingFormState): boolean {
  return (
    a.title.trim() === b.title.trim() &&
    a.summary.trim() === b.summary.trim() &&
    a.content.trim() === b.content.trim() &&
    a.kind === b.kind &&
    [...a.roles].sort().join() === [...b.roles].sort().join() &&
    a.spaceId === b.spaceId &&
    a.tags.replace(/\s+/g, "") === b.tags.replace(/\s+/g, "") &&
    a.pinned === b.pinned
  );
}

interface TrainingFormProps {
  form: TrainingFormState;
  onChange: (next: TrainingFormState) => void;
  spaces: TrainingSpace[];
  isNew: boolean;
  disabled: boolean;
}

export function TrainingForm({ form, onChange, spaces, isNew, disabled }: TrainingFormProps) {
  const set = (patch: Partial<TrainingFormState>) => onChange({ ...form, ...patch });
  const contentLength = form.content.trim().length;
  return (
    <>
      <div className="space-y-3 px-1 pb-4">
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-slate-500">Tiêu đề</span>
          <input
            value={form.title}
            onChange={(e) => set({ title: e.target.value })}
            maxLength={MEMORY_LIMITS.title}
            disabled={disabled}
            placeholder="Một ý ngắn, vd: Báo lỗi trong server action"
            className={cn(FIELD, "h-10 text-[14px] font-semibold")}
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[12px] font-medium text-slate-500">Tóm tắt (một câu — agent đọc câu này trước)</span>
          <input
            value={form.summary}
            onChange={(e) => set({ summary: e.target.value })}
            maxLength={MEMORY_LIMITS.summary}
            disabled={disabled}
            placeholder="vd: Dùng ActionError, không throw Error thường"
            className={FIELD}
          />
        </label>
        <label className="block space-y-1">
          <span className="flex items-baseline justify-between text-[12px] font-medium text-slate-500">
            Nội dung
            <span className={cn("tabular-nums", contentLength > MEMORY_LIMITS.content ? "text-red-600" : "text-slate-500")}>
              {contentLength.toLocaleString("vi-VN")}/{MEMORY_LIMITS.content.toLocaleString("vi-VN")}
            </span>
          </span>
          <AutoGrowTextarea
            value={form.content}
            onChange={(e) => set({ content: e.target.value })}
            minRows={8}
            disabled={disabled}
            placeholder="Viết như dặn một đồng nghiệp mới: làm gì, vì sao, ví dụ ngắn."
            className={cn(TEXTAREA, "font-mono text-[12.5px]")}
          />
        </label>
      </div>

      <PanelSection title="Áp dụng cho">
        <FieldRow label="Vai">
          <RolePicker value={form.roles} onChange={(roles) => set({ roles })} disabled={disabled} />
        </FieldRow>
        <FieldRow label="Loại">
          <div className="space-y-1">
            <CustomSelect size="sm" value={form.kind} options={KIND_OPTIONS} disabled={disabled} onChange={(v) => set({ kind: v as MemoryKind })} aria-label="Loại" />
            <p className="text-[12px] leading-snug text-slate-500">{KIND_HINT[form.kind]}</p>
          </div>
        </FieldRow>
        <FieldRow label="Phạm vi">
          <CustomSelect size="sm" value={form.spaceId} options={scopeOptions(spaces)} disabled={disabled} onChange={(spaceId) => set({ spaceId })} aria-label="Phạm vi" />
        </FieldRow>
        <FieldRow label="Luôn đưa">
          <label className="flex items-center gap-2 text-[12px] text-slate-600">
            <Switch checked={form.pinned} onChange={(pinned) => set({ pinned })} disabled={disabled} aria-label="Luôn đưa" />
            Agent nhận mục này ở mọi lượt chạy (dành cho điều cốt lõi)
          </label>
        </FieldRow>
        <FieldRow label="Tag">
          <input
            value={form.tags}
            onChange={(e) => set({ tags: e.target.value })}
            disabled={disabled}
            placeholder="cách nhau bằng dấu phẩy, vd: loi, server-action"
            aria-label="Tag"
            className={cn(FIELD, "h-8")}
          />
        </FieldRow>
        {isNew && (
          <FieldRow label="Dùng ngay">
            <label className="flex items-center gap-2 text-[12px] text-slate-600">
              <Switch checked={form.activate} onChange={(activate) => set({ activate })} disabled={disabled} aria-label="Dùng ngay" />
              {form.activate ? "Agent dùng ngay sau khi lưu" : "Để Chờ duyệt, duyệt sau"}
            </label>
          </FieldRow>
        )}
      </PanelSection>
    </>
  );
}
