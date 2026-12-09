"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { createProject } from "@/actions/projects";
import { GoalModal, MODAL_INPUT } from "@/components/goals/goal-modal";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import { actionErrorMessage } from "@/lib/action-error";
import type { ProjectPerson, ProjectProductRef } from "@/lib/projects/types";
import { cn } from "@/lib/utils";
import { DateRangeFields, FIELD_LABEL, humansOnly, isValidRange, NO_VALUE, PersonSelect, ProductSelect, SelectField } from "./project-fields";
import { FOCUS, projectHref, SECONDARY_BUTTON, SUBMIT_BUTTON, TEXTAREA } from "./project-ui";
import { ParticipantsField, VisibilityField } from "./project-access-fields";
import { lockedProjectMemberIds, type ProjectVisibility } from "@/lib/projects/project-visibility";
import type { ProjectServiceCategoryRef } from "@/lib/projects/types";
import { businessPatch, EMPTY_BUSINESS, isBusinessDraftValid, ProjectBusinessFields } from "./project-business-fields";

// Hộp "Tạo dự án" (owner 2026-11-05: tạo bình thường, không mẫu): tên, ngày, người phụ trách, sản phẩm, ai được xem + người tham gia
// (EXC-1788), ghi chú mục tiêu. Không chọn team (owner 2026-11-18): dự án là việc chung nhiều team — team gắn ở từng Epic / việc.
// Tạo xong → mở trang dự án (trống — mời tạo epic đầu tiên). OGS-35 PRJ-01: thêm khối "Thông tin dự án" (nội bộ, dịch vụ / kênh, KPI,
// NMV target / ngân sách / kỳ đo); mã PRJ### server tự cấp.

export const NAME_MAX = 160;
export const GOAL_NOTE_MAX = 5000;

export interface CreateProjectButtonProps {
  spaceId: string;
  /** Người đang tạo — luôn trong danh sách người tham gia. */
  currentUserId: string;
  members: readonly ProjectPerson[];
  products: readonly ProjectProductRef[];
  /** Dịch vụ chọn được (OGS-35 PRJ-01). */
  serviceCategories: readonly ProjectServiceCategoryRef[];
  /** Nút xanh (trang trống / hành động chính) hay nút viền. */
  primary?: boolean;
}

function CreateDialog({ props, onClose }: { props: CreateProjectButtonProps; onClose: () => void }) {
  const { spaceId, members, products, currentUserId, serviceCategories } = props;
  const router = useRouter();
  const formId = useId();
  const nameId = useId();
  const goalId = useId();
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [ownerId, setOwnerId] = useState(NO_VALUE);
  const [productId, setProductId] = useState(NO_VALUE);
  const [goalNote, setGoalNote] = useState("");
  const [visibility, setVisibility] = useState<ProjectVisibility>("PUBLIC");
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [business, setBusiness] = useState(EMPTY_BUSINESS);
  const [saving, setSaving] = useState(false);
  const canSave = name.trim().length > 0 && isValidRange(start, end) && isBusinessDraftValid(business) && !saving;

  const close = () => {
    if (!saving) onClose();
  };

  const save = async () => {
    if (!canSave) return;
    setSaving(true);
    try {
      const { id } = await createProject({
        spaceId,
        name: name.trim(),
        startDate: start || null,
        endDate: end || null,
        ownerId: ownerId || null,
        productId: productId || null,
        goalNote: goalNote.trim(),
        visibility,
        memberIds,
        // Dự án tạo tay không có deal nguồn → nhập NMV / ngân sách / kỳ đo trực tiếp (OGS-35).
        ...businessPatch(business, null, false),
      });
      toast.success("Đã tạo dự án");
      onClose();
      router.push(projectHref(spaceId, id));
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không tạo được dự án"));
      setSaving(false);
    }
  };

  return (
    <GoalModal
      open
      title="Tạo dự án"
      subtitle="Gom các epic và chỉ tiêu của một sự kiện, chiến dịch vào một chỗ"
      onClose={close}
      width="max-w-xl"
      footer={
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={close} className={SECONDARY_BUTTON}>
            Huỷ
          </button>
          <button type="submit" form={formId} disabled={!canSave} className={SUBMIT_BUTTON}>
            {saving ? "Đang tạo…" : "Tạo dự án"}
          </button>
        </div>
      }
    >
      <form
        id={formId}
        data-project-create
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="space-y-1.5">
          <label htmlFor={nameId} className={FIELD_LABEL}>
            Tên dự án
          </label>
          <input
            id={nameId}
            autoFocus
            required
            maxLength={NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="VD: Giải Arena Open 2026"
            className={MODAL_INPUT}
          />
        </div>
        <DateRangeFields label="Thời gian" start={start} end={end} onStart={setStart} onEnd={setEnd} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label="Người phụ trách">
            {(id) => <PersonSelect labelId={id} members={humansOnly(members)} value={ownerId} onChange={setOwnerId} emptyLabel="Chưa chọn" />}
          </SelectField>
          {products.length > 0 && (
            <SelectField label="Sản phẩm">{(id) => <ProductSelect labelId={id} products={products} value={productId} onChange={setProductId} />}</SelectField>
          )}
        </div>
        <ProjectBusinessFields value={business} onChange={setBusiness} serviceCategories={serviceCategories} />
        <VisibilityField value={visibility} onChange={setVisibility} />
        <ParticipantsField
          people={humansOnly(members)}
          selected={memberIds}
          locked={lockedProjectMemberIds(ownerId || null, currentUserId)}
          onChange={setMemberIds}
        />
        <div className="space-y-1.5">
          <label htmlFor={goalId} className={FIELD_LABEL}>
            Mục tiêu <span className="font-normal text-slate-500">(không bắt buộc)</span>
          </label>
          <AutoGrowTextarea
            id={goalId}
            minRows={3}
            maxLength={GOAL_NOTE_MAX}
            value={goalNote}
            onChange={(e) => setGoalNote(e.target.value)}
            placeholder="VD: 300 người đăng ký, doanh thu 200 triệu, 5 đối tác tài trợ"
            className={TEXTAREA}
          />
        </div>
      </form>
    </GoalModal>
  );
}

/** Nút "Tạo dự án" + hộp tạo. */
export function CreateProjectButton(props: CreateProjectButtonProps) {
  const [open, setOpen] = useState(false);
  const primary = props.primary ?? false;
  return (
    <>
      <button
        type="button"
        data-project-create-open
        onClick={() => setOpen(true)}
        className={cn(
          "inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold transition-colors",
          FOCUS,
          primary
            ? "bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800"
            : "border border-slate-200 bg-white text-slate-800 hover:border-blue-300 hover:text-blue-700",
        )}
      >
        <Plus size={15} aria-hidden />
        Tạo dự án
      </button>
      {open && <CreateDialog props={props} onClose={() => setOpen(false)} />}
    </>
  );
}
