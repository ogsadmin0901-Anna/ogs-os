"use client";

import { useState, type ReactNode } from "react";
import { CustomSelect } from "@/components/custom-select";
import { UserAvatar } from "@/components/ui/user-avatar";
import { humansOnly, type MaybeAgent } from "@/lib/people-options";
import { withCurrentPerson } from "@/lib/system-users";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Ô "Người phụ trách" (managerId) — chọn 1 người THẬT (bỏ bot) chịu trách nhiệm việc: duyệt spec, trả lời agent, nhận lại việc, duyệt
// code. Dùng ở panel việc (dưới Assignee), panel subtask và form tạo việc / subtask. Server kiểm lại (src/lib/work-item-manager.ts).

/** Renderer 1 ô trong bố cục panel việc (work-item-detail-panel.tsx LayoutFields). */
export type FieldRenderer = {
  label: string;
  render: () => ReactNode;
  hasValue: () => boolean;
  defaultWidth?: "full" | "half";
  /** Không bọc kiểu "ghost" (ô nhập trong suốt) của panel. */
  plain?: boolean;
};

/** Khoá ô trong bố cục panel việc — chèn ngay dưới "sys:assignee". */
export const MANAGER_FIELD_KEY = "sys:manager";

export interface ManagerPerson extends MaybeAgent {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

const NONE_LABEL = (t: Translate) => (t("chuaChon"));

interface ManagerSelectProps {
  /** id đang chọn; "" = chưa chọn. */
  value: string;
  onChange: (id: string) => void;
  members: readonly ManagerPerson[];
  /** Người đang là người phụ trách (giữ đúng tên khi không còn trong danh sách — rời space / tài khoản hệ thống). */
  current?: ManagerPerson | null;
  /** Chữ khi chưa chọn (vd subtask: "Theo việc cha: Lan"). */
  emptyLabel?: string;
  disabled?: boolean;
}

/** CustomSelect người thật (humansOnly) cho ô Người phụ trách. */
export function ManagerSelect({ value, onChange, members, current, emptyLabel: emptyLabelProp, disabled }: ManagerSelectProps) {
  const t = useTranslations("components.spaces.workItemManagerField");
  const emptyLabel = emptyLabelProp ?? NONE_LABEL(t);
  const people = withCurrentPerson(humansOnly(members), current ?? null);
  return (
    <CustomSelect
      value={value}
      onChange={onChange}
      placeholder={emptyLabel}
      disabled={disabled}
      options={[
        { value: "", label: emptyLabel },
        ...people.map((m) => ({
          value: m.id,
          label: m.name,
          leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-5 w-5 rounded-full bg-blue-500 text-[8px] font-bold text-white" />,
        })),
      ]}
    />
  );
}

/**
 * Renderer ô Người phụ trách cho bố cục panel việc (LayoutFields `extraRenderers`): giữ state + tự lưu `managerId` qua `autoSave`
 * (lỗi → trả ô về giá trị cũ). `enabled` false (Epic / Deal) → không có ô.
 */
export function useManagerFieldRenderer(opts: {
  enabled: boolean;
  manager: ManagerPerson | null | undefined;
  members: readonly ManagerPerson[];
  autoSave: (patch: Record<string, unknown>, revert?: () => void) => Promise<void>;
}): Record<string, FieldRenderer> {
  const tlWorkItem = useTranslations("common.workItem");
  const [managerId, setManagerId] = useState(opts.manager?.id ?? "");
  if (!opts.enabled) return {};
  const onChange = (v: string) => {
    const prev = managerId;
    setManagerId(v);
    void opts.autoSave({ managerId: v || null }, () => setManagerId(prev));
  };
  return {
    [MANAGER_FIELD_KEY]: {
      label: tlWorkItem("MANAGER_LABEL"),
      render: () => <ManagerSelect value={managerId} onChange={onChange} members={opts.members} current={opts.manager} />,
      hasValue: () => !!managerId,
    },
  };
}

/**
 * Ô Người phụ trách trong form tạo nhanh (backlog / timeline / subtask): hiện sẵn người mặc định (`defaultId` — luật
 * defaultManagerByHuman: PIC là người → PIC, không thì người tạo). `value` undefined = chưa đụng → form KHÔNG gửi managerId (server tự
 * điền đúng mặc định đó); chọn rồi → gửi giá trị ("" = để trống).
 */
export function NewItemManagerPicker({ value, defaultId, onChange, members, emptyLabel, className = "w-[170px]" }: {
  value: string | undefined;
  defaultId: string | null;
  onChange: (id: string) => void;
  members: readonly ManagerPerson[];
  emptyLabel?: string;
  className?: string;
}) {
  const tlWorkItem = useTranslations("common.workItem");
  const t = useTranslations("components.spaces.workItemManagerField");
  return (
    <div className={`shrink-0 ${className}`} title={tlWorkItem("MANAGER_LABEL")}>
      <ManagerSelect value={value ?? defaultId ?? ""} onChange={onChange} members={members} emptyLabel={emptyLabel ?? t("chuaChon2", { MANAGER_LABEL: tlWorkItem("MANAGER_LABEL") })} />
    </div>
  );
}

/** managerId gửi kèm khi tạo: chưa đụng → undefined (server tự điền), "" → null, còn lại id. */
export const managerIdForCreate = (picked: string | undefined): string | null | undefined =>
  picked === undefined ? undefined : picked || null;
