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
import { projectHref, SECONDARY_BUTTON, SUBMIT_BUTTON, TEXTAREA } from "./project-ui";
import { ParticipantsField, VisibilityField } from "./project-access-fields";
import { lockedProjectMemberIds, type ProjectVisibility } from "@/lib/projects/project-visibility";
import type { ProjectServiceCategoryRef } from "@/lib/projects/types";
import { businessPatch, EMPTY_BUSINESS, isBusinessDraftValid, ProjectBusinessFields } from "./project-business-fields";
import { useTranslations } from "next-intl";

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
  className?: string;
}

function CreateDialog({ props, onClose }: { props: CreateProjectButtonProps; onClose: () => void }) {
  const t = useTranslations("components.projects.projectCreateDialog");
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
      toast.success(t("daTaoDuAn"));
      onClose();
      router.push(projectHref(spaceId, id));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaoDuocDuAn")));
      setSaving(false);
    }
  };

  return (
    <GoalModal
      open
      title={t("taoDuAn")}
      subtitle={t("gomCacEpicVaChi")}
      onClose={close}
      width="max-w-xl"
      footer={
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={close} className={SECONDARY_BUTTON}>
            {t("huy")}
          </button>
          <button type="submit" form={formId} disabled={!canSave} className={SUBMIT_BUTTON}>
            {saving ? t("dangTao") : t("taoDuAn")}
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
            {t("tenDuAn")}
          </label>
          <input
            id={nameId}
            autoFocus
            required
            maxLength={NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={t("vDGiaiArenaOpen2026")}
            className={MODAL_INPUT}
          />
        </div>
        <DateRangeFields label={t("thoiGian")} start={start} end={end} onStart={setStart} onEnd={setEnd} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label={t("nguoiPhuTrach")}>
            {(id) => <PersonSelect labelId={id} members={humansOnly(members)} value={ownerId} onChange={setOwnerId} emptyLabel={t("chuaChon")} />}
          </SelectField>
          {products.length > 0 && (
            <SelectField label={t("sanPham")}>{(id) => <ProductSelect labelId={id} products={products} value={productId} onChange={setProductId} />}</SelectField>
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
            {t("mucTieu")} <span className="font-normal text-slate-500">{t("khongBatBuoc")}</span>
          </label>
          <AutoGrowTextarea
            id={goalId}
            minRows={3}
            maxLength={GOAL_NOTE_MAX}
            value={goalNote}
            onChange={(e) => setGoalNote(e.target.value)}
            placeholder={t("vD300NguoiDangKy")}
            className={TEXTAREA}
          />
        </div>
      </form>
    </GoalModal>
  );
}

/** Hộp "Tạo dự án" mở từ chỗ khác (menu "+" của danh sách dự án trên điện thoại — OGS-100). */
export function CreateProjectDialog({ onClose, ...props }: CreateProjectButtonProps & { onClose: () => void }) {
  return <CreateDialog props={props} onClose={onClose} />;
}

/** Nút "Tạo dự án" + hộp tạo. `primary` = nút chính của trang (màu nút chính của bộ token — OGS-100). */
export function CreateProjectButton(props: CreateProjectButtonProps) {
  const t = useTranslations("components.projects.projectCreateDialog");
  const [open, setOpen] = useState(false);
  const primary = props.primary ?? false;
  return (
    <>
      <button
        type="button"
        data-project-create-open
        onClick={() => setOpen(true)}
        className={cn("os-btn", primary ? "os-btn-primary" : "os-btn-secondary", props.className)}
      >
        <Plus size={15} aria-hidden />
        {t("taoDuAn")}
      </button>
      {open && <CreateDialog props={props} onClose={() => setOpen(false)} />}
    </>
  );
}
