"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { toast } from "sonner";
import { updateEpic } from "@/actions/epics";
import { updateWorkItem } from "@/actions/work-items";
import { CustomSelect } from "@/components/custom-select";
import { Input } from "@/components/ui/input";
import { RichTextEditor } from "@/components/rich-text-editor";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { WORK_ITEM_STATUS_BADGE } from "@/lib/constants";
import { formatDate } from "@/lib/format-date";
import { calculateEpicProgress } from "@/lib/utils";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { ChildItemLink } from "@/components/spaces/child-item-link";
import { AssigneePicker } from "@/components/feedback/assignee-picker";
import { CommentsSection } from "@/components/comments-section";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { EpicGoalPicker } from "@/components/goals/link-epic-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { WorkItemActionsMenu } from "@/components/spaces/work-item-actions-menu";
import { InlineTitle } from "@/components/panel/inline-title";
import { useSpaceCanOn } from "@/components/spaces/space-permissions-context";
import { discoveryPath } from "@/lib/intake";
import { withCurrentPerson } from "@/lib/system-users";
import { withAgentGroup } from "@/lib/people-options";
import { PROJECT_FIELD_LABEL, TARGETS_FIELD_LABEL, useWorkItemProjectFields } from "@/components/projects/work-item-project-fields";
import { STATUS_OPTIONS } from "@/lib/work-item-status";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";
import { MilestoneSections } from "@/components/projects/milestone-sections";
import { WorkReminderRow } from "@/components/spaces/task-fields/work-reminder-row";

interface ChildWorkItem {
  id: string; title: string; status: string; priority: string;
  assignee: { id: string; name: string; avatarUrl?: string | null } | null;
  // Cột scalar (getEpic dùng include) → biết việc con có phải "của mình".
  reporterId?: string | null; ownerId?: string | null;
  _count: { subtasks: number };
  subtasks: { status: string }[];
}

interface Epic {
  id: string; title: string; description: string | null; status: string; priority: string;
  startDate: Date | string | null; endDate: Date | string | null; createdAt?: Date;
  /** OGS-35: đầu ra + mốc bàn giao (PIC = assignee). */
  epicOutput?: string | null; deliveryDate?: Date | string | null;
  product: { id: string; name: string } | null;
  goal: { id: string; title: string } | null;
  /** OGS-267: người xem được xem Goals (chỉ CEO — getEpic). false → ẩn ô Goal. */
  canViewGoals?: boolean;
  assignee: { id: string; name: string } | null;
  // Cột scalar (getEpic dùng include) → biết epic có phải "của mình" (quyền "Sửa việc của mình").
  reporterId?: string | null; ownerId?: string | null;
  /** Việc con đã quyết định làm (đề xuất / Không làm chỉ ở tab Discovery). */
  children: ChildWorkItem[];
  /** getEpic: _count.children = số mục CÒN Ở DISCOVERY (Cần quyết định / Tiếp theo / Để sau) người xem thấy được → link "+N trong Discovery". */
  _count?: { children: number };
}

interface Props {
  epic: Epic;
  /** isAgent = bot AI → ô Người làm (epic + việc con) xếp vào nhóm "Agent" dưới người thật. */
  members: { id: string; name: string; avatarUrl?: string | null; isAgent?: boolean }[];
  products: { id: string; name: string }[];
  spaceId?: string;
  /** Epic thuộc dự án người xem là PIC / người tạo / người tham gia → sửa epic + việc con như của mình (server vẫn kiểm). */
  projectEditor?: boolean;
  onOpenItem?: (workItemId: string) => void;
  /** Sau khi xoá epic (menu •••): parent đóng panel. Mặc định chỉ refresh. */
  onDeleted?: () => void;
}

const COLOR_CLASS = {
  statusDone:       "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-green-200 [&_button]:bg-green-100 [&_button]:text-green-800 [&_button]:font-semibold [&_button:hover]:bg-green-200/70",
  statusInProgress: "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-100 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-200/70",
  statusTodo:       "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-slate-100 [&_button]:text-slate-700 [&_button]:font-semibold [&_button:hover]:bg-slate-200/70",
  assignee:         "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-blue-200 [&_button]:bg-blue-50 [&_button]:text-blue-800 [&_button]:font-semibold [&_button:hover]:bg-blue-100",
  product:          "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-amber-200 [&_button]:bg-amber-100 [&_button]:text-amber-800 [&_button]:font-semibold [&_button:hover]:bg-amber-200/70",
  goal:             "[&_button]:h-8 [&_button]:px-2 [&_button]:border [&_button]:border-slate-200 [&_button]:bg-white [&_button]:text-slate-800 [&_button]:font-semibold [&_button:hover]:bg-slate-50",
} as const;
// Việc con: chọn "Bị chặn" cần lý do → làm ở panel của việc con (OGS-35).
const CHILD_STATUS_OPTIONS = STATUS_OPTIONS.filter((o) => o.value !== "BLOCKED");
const EPIC_STATUS_OPTIONS = STATUS_OPTIONS.filter((o) => o.value !== "BLOCKED");
const ghostClass = "[&_button]:h-8 [&_button]:border-transparent [&_button]:bg-transparent [&_button]:px-2 [&_button:hover]:bg-slate-100 [&_input]:h-8 [&_input]:border-transparent [&_input]:bg-transparent [&_input]:px-2 [&_input:hover]:bg-slate-100 [&_input:focus]:bg-white [&_input:focus]:border-blue-400";

function Row({ label, cellClass, children }: { label: string; cellClass: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 py-0.5">
      <Label className="w-[110px] shrink-0 text-[12px] font-medium text-slate-500">{label}</Label>
      <div className={`min-w-0 flex-1 ${cellClass}`}>{children}</div>
    </div>
  );
}

export function EpicDetailPanel({ epic, members, products, spaceId, projectEditor = false, onOpenItem, onDeleted }: Props) {
  const locale = useAppLocale();
  const tWorkItemProjectFields = useTranslations("components.projects.workItemProjectFields");
  const t = useTranslations("components.spaces.epicDetailPanel");
  const tlWorkStatus = useTranslations("common.workStatus");
  const epicStatusOptions = EPIC_STATUS_OPTIONS.map((o) => ({ ...o, label: tlWorkStatus(o.value) }));
  const childStatusOptions = CHILD_STATUS_OPTIONS.map((o) => ({ ...o, label: tlWorkStatus(o.value) }));
  const router = useRouter();
  const canOn = useSpaceCanOn(spaceId);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(epic.status);
  const [priority, setPriority] = useState(epic.priority);
  const [assigneeId, setAssigneeId] = useState(epic.assignee?.id ?? "");
  // Sửa epic: "Sửa việc của người khác", hoặc "Sửa việc của mình" khi mình là reporter / assignee (theo ô đang chọn) /
  // owner — hoặc epic thuộc dự án mình tham gia (projectEditor). Không được → title + fieldset khoá mọi ô sửa (server vẫn kiểm).
  const byProject = projectEditor && canOn("issue.edit_own");
  const canEditEpic = byProject || canOn("issue.edit", { reporterId: epic.reporterId ?? null, assigneeId: assigneeId || null, ownerId: epic.ownerId ?? null });
  // EXC-1791: Dự án + Chỉ tiêu phục vụ của Epic (tự tải; space không có mục Dự án → ẩn).
  const projectFields = useWorkItemProjectFields({ workItemId: epic.id, readOnly: !canEditEpic });
  const [productId, setProductId] = useState(epic.product?.id ?? "");
  const [description, setDescription] = useState(epic.description ?? "");
  const [savedDescription, setSavedDescription] = useState(epic.description ?? "");
  const [editingDescription, setEditingDescription] = useState(false);
  const [startDate, setStartDate] = useState(epic.startDate ? new Date(epic.startDate).toISOString().split("T")[0] : "");
  const [endDate, setEndDate] = useState(epic.endDate ? new Date(epic.endDate).toISOString().split("T")[0] : "");

  // Sửa nhanh việc con ngay trong danh sách (trạng thái / phụ trách) — giữ bản sửa tại chỗ vì epic của panel không tự nạp lại.
  const [childPatch, setChildPatch] = useState<Record<string, { status?: string; assignee?: { id: string; name: string } | null }>>({});
  const children = (epic.children ?? []).map((c) => ({ ...c, ...childPatch[c.id] }));
  async function patchChild(id: string, local: { status?: string; assignee?: { id: string; name: string } | null }, data: Record<string, unknown>) {
    const prev = childPatch[id];
    setChildPatch((p) => ({ ...p, [id]: { ...p[id], ...local } }));
    try { await updateWorkItem(id, data); router.refresh(); }
    catch (err) {
      setChildPatch((p) => ({ ...p, [id]: prev ?? {} }));
      toast.error(actionErrorMessage(err, t("khongCapNhatDuoc")));
    }
  }
  const progress = calculateEpicProgress(children);
  const totalChildren = children.length;
  const proposedCount = epic._count?.children ?? 0;
  const doneChildren = children.filter((c) => c.status === "DONE").length;

  async function autoSave(patch: Record<string, unknown>) {
    try { await updateEpic(epic.id, patch); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, t("failed"))); }
  }
  const onStatusChange    = (v: string) => { setStatus(v);     autoSave({ status: v }); };
  const onPriorityChange  = (v: string) => { setPriority(v);   autoSave({ priority: v }); };
  const onAssigneeChange  = (v: string) => { setAssigneeId(v); autoSave({ assigneeId: v || null }); };
  const onProductChange   = (v: string) => { setProductId(v);  autoSave({ productId: v || null }); };
  const onStartDateChange = (v: string) => { setStartDate(v);  autoSave({ startDate: v || null }); };
  const onEndDateChange   = (v: string) => { setEndDate(v);    autoSave({ endDate: v || null }); };
  const [epicOutput, setEpicOutput] = useState(epic.epicOutput ?? "");
  const [deliveryDate, setDeliveryDate] = useState(epic.deliveryDate ? new Date(epic.deliveryDate).toISOString().split("T")[0] : "");
  const onDeliveryDateChange = (v: string) => { setDeliveryDate(v); autoSave({ deliveryDate: v || null }); };
  const saveEpicOutput = () => { if (epicOutput.trim() !== (epic.epicOutput ?? "")) autoSave({ epicOutput: epicOutput.trim() || null }); };

  // Lỗi ném lên InlineTitle (giữ chế độ sửa + toast). router.refresh → dòng epic trên timeline đổi tên.
  async function saveTitle(title: string) {
    await updateEpic(epic.id, { title });
    router.refresh();
  }

  const descriptionDirty = description !== savedDescription;
  async function saveDescription() {
    setSaving(true);
    try {
      await updateEpic(epic.id, { description: description || null });
      setSavedDescription(description);
      setEditingDescription(false);
      toast.success(t("descriptionSaved")); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t("failed"))); }
    finally { setSaving(false); }
  }
  function cancelDescription() { setDescription(savedDescription); setEditingDescription(false); }

  function statusColor(s: string): string {
    if (s === "DONE") return COLOR_CLASS.statusDone;
    if (s === "IN_PROGRESS") return COLOR_CLASS.statusInProgress;
    return COLOR_CLASS.statusTodo;
  }

  return (
    <div className="bg-white p-4 space-y-1">
      {/* === Hero: Title + progress + Description (phẳng, không card) === */}
      <div>
        {/* items-start: khi sửa tiêu đề (ô nhập + Save/Cancel cao hơn) icon/nút vẫn thẳng hàng dòng đầu. */}
        <div className="flex items-start gap-2">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="mt-[5px] shrink-0 text-slate-400"><path d="M13 2L3 14h9l-1 8 10-12h-9l1-8z" /></svg>
          <div className="min-w-0 flex-1">
            <InlineTitle title={epic.title} tone="violet" onSave={saveTitle} readOnly={!canEditEpic} />
          </div>
          {spaceId && (
            <a href={`/spaces/${spaceId}/work-items/${epic.id}`} target="_blank" rel="noopener noreferrer" title={t("moTrangChiTiet")}
              className="ml-auto shrink-0 inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-medium text-slate-500 transition-colors hover:bg-slate-50 hover:text-slate-700">
              {t("moTrang")}
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17L17 7M9 7h8v8" /></svg>
            </a>
          )}
          {spaceId && (
            <WorkItemActionsMenu workItemId={epic.id} spaceId={spaceId} label={t("thaoTacKhacChoEpic")}
              onDeleted={() => { onDeleted?.(); router.refresh(); }} />
          )}
        </div>
        <div className="mt-3 flex items-center gap-3">
          <div className="h-2 flex-1 rounded-full bg-slate-100 overflow-hidden">
            <div className="h-full w-full rounded-full bg-green-500 transition-transform" style={{ transform: `scaleX(${progress / 100})`, transformOrigin: "left" }} />
          </div>
          <span className="text-[11px] font-semibold text-slate-600">{progress}% · {doneChildren}/{totalChildren}</span>
        </div>
        {/* Không sửa được epic này → fieldset khoá nút sửa mô tả; server vẫn kiểm. */}
        <fieldset disabled={!canEditEpic} className="min-w-0 pt-3">
          <Label className="block mb-1.5 text-[12px] font-semibold text-slate-700">{t("description")}</Label>
          {editingDescription ? (
            <>
              <RichTextEditor value={description} onChange={setDescription} placeholder={t("epicDescription")} autoFocus upload={{ kind: "workItem", entityId: epic.id }} />
              {/* Sticky: mô tả dài vẫn thấy nút Save trong side panel (không phải cuộn tìm). */}
              <div className="sticky bottom-0 z-10 -mx-1 mt-2 flex items-center gap-2 bg-white px-1 py-2">
                <Button onClick={saveDescription} disabled={saving || !descriptionDirty} className="h-8 bg-violet-600 px-3 text-[12px] font-medium hover:bg-violet-700 disabled:opacity-50">{saving ? t("saving") : t("save")}</Button>
                <button onClick={cancelDescription} className="text-[12px] text-slate-500 hover:text-slate-700">{t("cancel")}</button>
              </div>
            </>
          ) : (
            <button onClick={() => setEditingDescription(true)}
              className="block w-full rounded-md border border-transparent px-2 py-1.5 text-left text-[13px] text-slate-700 hover:bg-slate-100 hover:border-slate-200 transition-colors">
              {savedDescription
                ? <RichTextEditor value={savedDescription} readOnly />
                : <span className="text-slate-400">{t("addADescription")}</span>}
            </button>
          )}
        </fieldset>
      </div>

      {/* === Details === */}
      <Section title={t("details")}>
        <fieldset disabled={!canEditEpic} className="min-w-0 space-y-0.5">
          <Row label={t("status")} cellClass={statusColor(status)}>
            <CustomSelect value={status} onChange={onStatusChange} options={epicStatusOptions} />
          </Row>
          <Row label={t("priority")} cellClass={ghostClass}>
            <CustomSelect value={priority} onChange={onPriorityChange} options={[
              { value: "HIGH", label: t("high") },
              { value: "MEDIUM", label: t("medium") },
              { value: "LOW", label: t("low") },
            ]} />
          </Row>
          <Row label="PIC" cellClass={COLOR_CLASS.assignee}>
            <CustomSelect value={assigneeId} onChange={onAssigneeChange} placeholder={t("unassigned")} options={[{ value: "", label: t("unassigned") }, ...withAgentGroup(withCurrentPerson(members, epic.assignee), (m) => ({ value: m.id, label: m.name, leading: <UserAvatar name={m.name} avatarUrl={m.avatarUrl} className="h-5 w-5 rounded-full bg-blue-500 text-[8px] font-bold text-white" /> }))]} />
          </Row>
          <Row label={t("product")} cellClass={COLOR_CLASS.product}>
            <CustomSelect value={productId} onChange={onProductChange} placeholder={t("none")} options={[{ value: "", label: t("none") }, ...products.map((p) => ({ value: p.id, label: p.name }))]} />
          </Row>
          {/* Goal v2: epic gắn tối đa 1 goal — đổi tại đây (lưu ngay, server kiểm quyền sửa epic). OGS-267: chỉ CEO thấy ô này. */}
          {epic.canViewGoals !== false && (
            <Row label={t("goal")} cellClass={COLOR_CLASS.goal}>
              <EpicGoalPicker key={epic.id} epicId={epic.id} goal={epic.goal} />
            </Row>
          )}
          {projectFields.enabled && (
            <>
              <Row label={PROJECT_FIELD_LABEL(tWorkItemProjectFields)} cellClass={ghostClass}>{projectFields.projectField}</Row>
              <Row label={TARGETS_FIELD_LABEL(tWorkItemProjectFields)} cellClass="">{projectFields.targetsField}</Row>
            </>
          )}
          <Row label={t("startDate")} cellClass={ghostClass}>
            <Input type="date" value={startDate} onChange={(e) => onStartDateChange(e.target.value)} className="h-9 text-[13px]" />
          </Row>
          <Row label={t("endDate")} cellClass={ghostClass}>
            <Input type="date" value={endDate} onChange={(e) => onEndDateChange(e.target.value)} className="h-9 text-[13px]" />
          </Row>
          {/* OGS-35: mốc bàn giao (mốc tiếp theo của dự án = mốc gần nhất của Epic chưa Xong) + đầu ra. */}
          <Row label={t("mocBanGiao")} cellClass={ghostClass}>
            <Input type="date" value={deliveryDate} onChange={(e) => onDeliveryDateChange(e.target.value)} className="h-9 text-[13px]" aria-label={t("mocBanGiao")} />
          </Row>
          <div className="flex items-start gap-3 py-0.5">
            <Label htmlFor={`epic-output-${epic.id}`} className="w-[110px] shrink-0 pt-2 text-[12px] font-medium text-slate-500">{t("dauRa")}</Label>
            <textarea id={`epic-output-${epic.id}`} value={epicOutput} maxLength={5000} rows={2}
              onChange={(e) => setEpicOutput(e.target.value)} onBlur={saveEpicOutput}
              placeholder={t("ketQuaBanGiaoCua")}
              className="min-w-0 flex-1 resize-y rounded-md border border-transparent bg-transparent px-2 py-1.5 text-[13px] hover:bg-slate-100 focus:border-blue-400 focus:bg-white focus:outline-none" />
          </div>
        </fieldset>
        {/* OGS-66: nhắc hạn mốc qua Chuông (09:00 ngày Mốc bàn giao, gửi PIC). */}
        <WorkReminderRow workItemId={epic.id} refreshKey={`${deliveryDate}|${assigneeId}|${status}`} />
      </Section>

      {/* === OGS-66: Bàn giao + Khách nghiệm thu (chỉ Epic thuộc dự án) === */}
      <MilestoneSections key={`milestone:${epic.id}`} epicId={epic.id} />

      {/* === Child work items === */}
      <Section title={t("childWorkItems", { totalChildren })}>
        {spaceId && proposedCount > 0 && (
          <Link href={discoveryPath(spaceId, { epicId: epic.id })}
            className="group mb-2 inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[12px] font-medium text-violet-700 transition-colors hover:bg-violet-50 hover:text-violet-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400">
            {t("trongDiscovery", { proposedCount })}
            <span aria-hidden className="transition-transform group-hover:translate-x-0.5">→</span>
          </Link>
        )}
        {totalChildren === 0 ? (
          <p className="text-[12px] text-slate-400 py-2">{t("noChildWorkItems")}</p>
        ) : (
          <div className="space-y-1">
            {children.map((item) => {
              // Sửa nhanh việc con = sửa CHÍNH việc con đó (của mình: reporter / assignee / owner của việc con).
              const canEditChild = byProject || canOn("issue.edit", { reporterId: item.reporterId ?? null, assigneeId: item.assignee?.id ?? null, ownerId: item.ownerId ?? null });
              return (
              <div key={item.id} className="flex w-full items-center gap-2 rounded-lg border border-slate-100 px-3 py-1.5 transition-colors hover:bg-slate-50">
                <span className={`h-2 w-2 shrink-0 rounded-full ${item.status === "DONE" ? "bg-green-500" : item.status === "IN_PROGRESS" ? "bg-blue-500" : "bg-slate-300"}`} />
                <ChildItemLink spaceId={spaceId} itemId={item.id} onOpen={onOpenItem} title={t("mo", { title: item.title })}
                  className={`min-w-0 flex-1 truncate text-left text-[12px] font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 rounded ${item.status === "DONE" ? "text-blue-400 line-through" : "text-blue-600"}`}>
                  {item.title}
                </ChildItemLink>
                <CustomSelect aria-label={t("trangThai")} value={item.status} disabled={!canEditChild}
                  onChange={(status) => patchChild(item.id, { status }, { status })}
                  options={childStatusOptions}
                  menuMinWidth={140}
                  triggerContent={childStatusOptions.find((o) => o.value === item.status)?.label ?? item.status}
                  triggerClassName={`inline-flex h-6 shrink-0 items-center rounded-full border px-2 text-[10px] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-default ${WORK_ITEM_STATUS_BADGE[item.status] ?? "border-slate-200 bg-slate-100 text-slate-600"}`} />
                <div className="w-[130px] shrink-0">
                  <AssigneePicker aria-label={t("phuTrach")} value={item.assignee?.id ?? null} disabled={!canEditChild} unassignedLabel={t("chuaGiao")}
                    users={withCurrentPerson(members, item.assignee)}
                    onChange={(id) => {
                      const m = members.find((x) => x.id === id);
                      patchChild(item.id, { assignee: m ? { id: m.id, name: m.name } : null }, { assigneeId: id });
                    }}
                    buttonClassName="flex h-6 w-full items-center gap-1.5 rounded-md border border-slate-200 bg-white px-1.5 text-left text-[11px] text-slate-700 hover:border-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:cursor-default" />
                </div>
              </div>
              );
            })}
          </div>
        )}
      </Section>

      {/* === Comments === */}
      <Section title={t("comments")}>
        <CommentsSection workItemId={epic.id} />
      </Section>

      {/* Meta */}
      <Section>
        <div className="grid grid-cols-2 gap-2 text-[12px] text-slate-500">
          {epic.assignee && (
            <div>{t("owner")}
              <UserCardTrigger userId={epic.assignee.id} name={epic.assignee.name}><strong className="text-slate-700 hover:underline">{epic.assignee.name}</strong></UserCardTrigger>
            </div>
          )}
          {epic.createdAt && <div>{t("created")} <strong className="text-slate-700">{formatDate(epic.createdAt, locale)}</strong></div>}
        </div>
      </Section>
    </div>
  );
}
