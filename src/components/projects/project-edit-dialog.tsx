"use client";

import { useId, useState } from "react";
import { updateProject } from "@/actions/projects";
import { GoalModal, MODAL_INPUT } from "@/components/goals/goal-modal";
import { AutoGrowTextarea } from "@/components/ui/auto-grow-textarea";
import type { ProjectDetail, UpdateProjectInput } from "@/lib/projects/types";
import { GOAL_NOTE_MAX, NAME_MAX } from "./project-create-dialog";
import { DateRangeFields, FIELD_LABEL, humansOnly, isValidRange, NO_VALUE, PersonSelect, ProductSelect, SelectField } from "./project-fields";
import { SECONDARY_BUTTON, SUBMIT_BUTTON, TEXTAREA } from "./project-ui";
import { useProjectAction } from "./use-project-action";
import { ParticipantsField, VisibilityField } from "./project-access-fields";
import { lockedProjectMemberIds, type ProjectVisibility } from "@/lib/projects/project-visibility";
import { PROJECT_BRIEF_FIELDS, PROJECT_BRIEF_MAX, type ProjectBriefField } from "@/lib/projects/project-brief";
import { businessDraftOf, businessPatch, isBusinessDraftValid, ProjectBusinessFields } from "./project-business-fields";
import { useTranslations } from "next-intl";

// Hộp "Sửa dự án": tên, thời gian, người phụ trách (người), sản phẩm, ai được xem + người tham gia (EXC-1788), "What we're doing" /
// "Why we're doing it" (EXC-1827, ngay trên mục tiêu), mục tiêu (ghi chú) — không có team (owner 2026-11-18). Chỉ gửi ô đã đổi (đổi
// sản phẩm = gắn lại sản phẩm cho các epic của dự án). Không chọn Agent lên plan ở đây. OGS-35 PRJ-01: thêm khối "Thông tin dự án"
// (nội bộ, dịch vụ / kênh, KPI, NMV target / ngân sách / kỳ đo khi không có deal nguồn — project-business-fields.tsx).

export type EditFocus = "name" | "goal" | "business" | ProjectBriefField;

type Patch = Omit<UpdateProjectInput, "id">;

export function ProjectEditDialog({ detail, focus, onClose }: { detail: ProjectDetail; focus: EditFocus; onClose: () => void }) {
  const t = useTranslations("components.projects.projectEditDialog");
  const formId = useId();
  const nameId = useId();
  const goalId = useId();
  const { busy, run } = useProjectAction();
  const [name, setName] = useState(detail.name);
  const [start, setStart] = useState(detail.startDate ?? "");
  const [end, setEnd] = useState(detail.endDate ?? "");
  const [ownerId, setOwnerId] = useState(detail.owner?.id ?? NO_VALUE);
  const [productId, setProductId] = useState(detail.product?.id ?? NO_VALUE);
  const [goalNote, setGoalNote] = useState(detail.goalNote);
  const [brief, setBrief] = useState<Record<ProjectBriefField, string>>({ whatWeDo: detail.whatWeDo ?? "", whyWeDo: detail.whyWeDo ?? "" });
  const [visibility, setVisibility] = useState<ProjectVisibility>(detail.visibility);
  const initialMemberIds = detail.participants.map((p) => p.id);
  const [memberIds, setMemberIds] = useState<string[]>(initialMemberIds);
  const [businessBase] = useState(() => businessDraftOf(detail.isInternal, detail.business));
  const [business, setBusiness] = useState(businessBase);
  const hasDeal = detail.business.sourceDeal !== null;
  const locked = lockedProjectMemberIds(ownerId || null, detail.createdById);
  const canSave = name.trim().length > 0 && isValidRange(start, end) && isBusinessDraftValid(business) && !busy;
  const productChanged = productId !== (detail.product?.id ?? NO_VALUE);
  // Người đang phụ trách không còn trong danh sách chọn (rời space…) → vẫn hiện để không tự đổi thành "Chưa chọn".
  const humans = humansOnly(detail.members);
  const members = detail.owner && !humans.some((m) => m.id === detail.owner?.id) ? [detail.owner, ...humans] : humans;

  const patch = (): Patch => {
    const next: Patch = {};
    if (name.trim() !== detail.name) next.name = name.trim();
    if ((start || null) !== detail.startDate) next.startDate = start || null;
    if ((end || null) !== detail.endDate) next.endDate = end || null;
    if ((ownerId || null) !== (detail.owner?.id ?? null)) next.ownerId = ownerId || null;
    if (productChanged) next.productId = productId || null;
    if (goalNote.trim() !== detail.goalNote.trim()) next.goalNote = goalNote.trim();
    // Xoá hết chữ → gửi null (ô trở về trống — spec mục 9).
    for (const { key } of PROJECT_BRIEF_FIELDS) {
      const value = brief[key].trim();
      if (value !== (detail[key] ?? "").trim()) next[key] = value || null;
    }
    if (visibility !== detail.visibility) next.visibility = visibility;
    // Chỉ gửi danh sách khi người dùng thêm / gỡ người — dự án cũ sửa ô khác không tự có người tham gia (AC4). Server tự thêm PIC +
    // người tạo, và tự thêm PIC mới khi đổi PIC.
    const membersChanged = memberIds.length !== initialMemberIds.length || memberIds.some((id) => !initialMemberIds.includes(id));
    if (membersChanged) next.memberIds = memberIds;
    return { ...next, ...businessPatch(business, businessBase, hasDeal) };
  };

  const close = () => {
    if (!busy) onClose();
  };
  const save = async () => {
    if (!canSave) return;
    const changes = patch();
    if (Object.keys(changes).length === 0) {
      onClose();
      return;
    }
    const ok = await run(() => updateProject({ id: detail.id, ...changes }), { ok: t("daLuuDuAn"), fail: t("khongLuuDuocDuAn") });
    if (ok) onClose();
  };

  return (
    <GoalModal
      open
      title={t("suaDuAn")}
      onClose={close}
      width="max-w-xl"
      footer={
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={close} className={SECONDARY_BUTTON}>
            {t("huy")}
          </button>
          <button type="submit" form={formId} disabled={!canSave} className={SUBMIT_BUTTON}>
            {busy ? t("dangLuu") : t("luu")}
          </button>
        </div>
      }
    >
      <form
        id={formId}
        data-project-edit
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
            autoFocus={focus === "name"}
            required
            maxLength={NAME_MAX}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={MODAL_INPUT}
          />
        </div>
        <DateRangeFields label={t("thoiGian")} start={start} end={end} onStart={setStart} onEnd={setEnd} />
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField label={t("nguoiPhuTrach")} hint={detail.canChangeOwner ? undefined : t("duAnDaCoPlan")}>
            {(id) => <PersonSelect labelId={id} members={members} value={ownerId} onChange={setOwnerId} emptyLabel={t("chuaChon")} disabled={!detail.canChangeOwner} />}
          </SelectField>
          {(detail.products.length > 0 || detail.product) && (
            <SelectField
              label={t("sanPham")}
              hint={productChanged && detail.groups.length > 0 ? t("cacEpicCuaDuAn") : undefined}
            >
              {(id) => (
                <ProductSelect
                  labelId={id}
                  products={detail.product && !detail.products.some((p) => p.id === detail.product?.id) ? [detail.product, ...detail.products] : detail.products}
                  value={productId}
                  onChange={setProductId}
                />
              )}
            </SelectField>
          )}
        </div>
        <ProjectBusinessFields
          value={business}
          onChange={setBusiness}
          serviceCategories={detail.serviceCategories}
          currentService={detail.business.serviceCategory}
          sourceDealCode={hasDeal ? (detail.business.sourceDeal?.code ?? null) : undefined}
          autoFocus={focus === "business"}
          moneyHidden={detail.business.moneyHidden}
        />
        <VisibilityField value={visibility} onChange={setVisibility} />
        <ParticipantsField people={humansOnly(detail.members)} known={detail.participants} selected={memberIds} locked={locked} onChange={setMemberIds} />
        {PROJECT_BRIEF_FIELDS.map((field) => (
          <div key={field.key} className="space-y-1.5">
            <label htmlFor={`${formId}-${field.key}`} className={FIELD_LABEL}>
              {field.title} <span className="font-normal text-slate-500">{t("khongBatBuoc")}</span>
            </label>
            <AutoGrowTextarea
              id={`${formId}-${field.key}`}
              data-project-brief-input={field.key}
              autoFocus={focus === field.key}
              minRows={3}
              maxLength={PROJECT_BRIEF_MAX}
              value={brief[field.key]}
              onChange={(e) => {
                const value = e.target.value;
                setBrief((b) => ({ ...b, [field.key]: value }));
              }}
              placeholder={field.description}
              className={TEXTAREA}
            />
          </div>
        ))}
        <div className="space-y-1.5">
          <label htmlFor={goalId} className={FIELD_LABEL}>
            {t("mucTieu")} <span className="font-normal text-slate-500">{t("khongBatBuoc")}</span>
          </label>
          <AutoGrowTextarea
            id={goalId}
            autoFocus={focus === "goal"}
            minRows={4}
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
