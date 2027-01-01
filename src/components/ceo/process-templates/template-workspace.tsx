"use client";

import { useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ArrowDown, ArrowLeft, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { SectionCard } from "@/components/os/os-ui";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useLeaveGuard } from "@/components/permissions/use-leave-guard";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import { STEP_CYCLES, STEP_PLATFORMS, GROUP_EXECUTION, dueCodeLabel } from "@/lib/ecom-ops/ecom-ops-model";
import { DEFAULT_DUE_TIME } from "@/lib/recurrence/work-calendar-model";
import {
  EDITABLE_TEMPLATES,
  NEW_STEP_PREFIX,
  NOTE_MAX,
  draftFromSteps,
  editableTemplateByKey,
  isNewStepKey,
  type DraftChild,
  type DraftFields,
  type DraftParent,
  type EditableTemplateKey,
  type TemplateStepData,
} from "@/lib/process-templates/template-edit-model";
import { backHrefWithTemplate, processTemplateEditHref } from "@/lib/process-templates/template-nav-model";
import { applyReleaseTemplateVersion, saveProcessTemplateVersion } from "@/actions/process-template-edit";
import { TemplateStepDialog, type StepFormValue } from "./template-step-dialog";

// OGS-429 — khung xem / sửa mẫu ở /ceo/process-templates: ô chọn mẫu (2 mẫu E-commerce), bảng bước của bản đang dùng (có cột Đang bật),
// dòng báo "Có bản mẫu mới từ phát hành", nút Sửa (CEO / Admin) → danh sách việc cha + mục con: tick bật tắt, lên / xuống, bỏ, sửa trường;
// Lưu (ghi chú bắt buộc) = phiên bản mới. Lỗi khi lưu giữ nguyên bản nháp; rời trang khi chưa lưu → hỏi lại.
// OGS-433: mở từ màn Áp mẫu việc (backHref) → nút "Quay lại Áp mẫu việc" (link — qua hộp hỏi rời trang khi còn thay đổi chưa lưu), về kèm
// ?mau=<mẫu đang xem>; đổi mẫu ở ô chọn giữ đường quay lại.

export interface WorkspaceStep extends TemplateStepData {
  id: string;
}

export interface WorkspaceProps {
  templateKey: EditableTemplateKey;
  templateName: string;
  current: { id: string; version: number; steps: WorkspaceStep[] } | null;
  release: { id: string; version: number; note: string | null } | null;
  canEdit: boolean;
  /** Đường quay lại màn Áp mẫu việc (đã kiểm là đường dẫn trong Ogs OS); null = không hiện nút quay lại. */
  backHref?: string | null;
}

const TH = "px-3 py-2 text-left text-[12px] font-semibold text-slate-500";
const TD = "px-3 py-2 align-top text-[13px] text-os-ink";
const ICON_BTN =
  "inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:pointer-events-none disabled:opacity-30 sm:size-9";
const PIC_ROLES = new Set(["BRAND_OWNER", "PROJECT_LEAD"]);

type Editing = { kind: "parent"; pi: number | null } | { kind: "child"; pi: number; ci: number | null };

function blankFields(): DraftFields {
  return { title: "", dueCode: "D", dueOffset: 0, dueTime: DEFAULT_DUE_TIME, platform: "all", opsGroup: "OPS", description: null, enabled: true };
}

function move<T>(list: readonly T[], i: number, delta: -1 | 1): T[] {
  const j = i + delta;
  if (j < 0 || j >= list.length) return [...list];
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function TemplateWorkspace({ templateKey, templateName, current, release, canEdit, backHref }: WorkspaceProps) {
  const t = useTranslations("app.dashboard.ceo.processTemplates.editor");
  const tp = useTranslations("app.dashboard.ceo.processTemplates.page");
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const initial = useMemo(() => (current ? draftFromSteps(current.steps) : []), [current]);
  const initialJson = useMemo(() => JSON.stringify(initial), [initial]);
  const [draft, setDraft] = useState<DraftParent[]>(initial);
  const [form, setForm] = useState<Editing | null>(null);
  const [removeParent, setRemoveParent] = useState<number | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [confirmRelease, setConfirmRelease] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [releaseError, setReleaseError] = useState<string | null>(null);
  const [saving, startSaving] = useTransition();
  const [applying, startApplying] = useTransition();
  const seq = useRef(0);
  const baseKeys = useMemo(() => new Set(current?.steps.filter((s) => !s.parentStepKey).map((s) => s.stepKey) ?? []), [current]);
  const dirty = editing && JSON.stringify(draft) !== initialJson;
  const leaveGuard = useLeaveGuard(dirty, t("roiTrangMoTa"));

  const cycleLabel = (c: string | null | undefined) => (c && (STEP_CYCLES as readonly string[]).includes(c) ? tp(`cycle.${c}`) : "—");
  const platformLabel = (p: string | null | undefined) => (p && (STEP_PLATFORMS as readonly string[]).includes(p) ? tp(`san.${p}`) : "—");
  const meta = (f: DraftFields, cycle?: string) =>
    [cycle ? cycleLabel(cycle) : null, dueCodeLabel(f.dueCode, f.dueOffset), f.dueTime, platformLabel(f.platform), f.opsGroup].filter(Boolean).join(" · ");

  const startEdit = () => {
    setDraft(initial);
    setSaveError(null);
    setEditing(true);
  };
  const stopEdit = () => {
    setEditing(false);
    setForm(null);
    setSaveOpen(false);
    setConfirmCancel(false);
  };
  const newKey = () => `${NEW_STEP_PREFIX}${Date.now().toString(36)}-${++seq.current}`;
  // Việc cha mới: mẫu Vận hành mặc định hằng ngày (tự sinh), mẫu Khởi động mặc định một lần (chỉ qua Áp mẫu) — chọn lại được trong form.
  const defaultCycle = templateKey === "launch" ? "once" : "daily";

  const patchParent = (pi: number, patch: Partial<DraftParent>) => setDraft((d) => d.map((p, i) => (i === pi ? { ...p, ...patch } : p)));
  const patchChildren = (pi: number, fn: (kids: DraftChild[]) => DraftChild[]) => setDraft((d) => d.map((p, i) => (i === pi ? { ...p, children: fn(p.children) } : p)));

  const formInitial = (): StepFormValue => {
    if (!form) return blankFields();
    if (form.kind === "parent") {
      if (form.pi === null) return { ...blankFields(), cycle: defaultCycle, groupName: GROUP_EXECUTION };
      const p = draft[form.pi];
      return { ...p };
    }
    const parent = draft[form.pi];
    if (form.ci === null) return { ...blankFields(), dueCode: parent.dueCode, dueTime: parent.dueTime, platform: parent.platform, opsGroup: parent.opsGroup };
    return { ...parent.children[form.ci] };
  };

  const onFormDone = (v: StepFormValue) => {
    if (!form) return;
    const fields: DraftFields = {
      title: v.title,
      dueCode: v.dueCode,
      dueOffset: v.dueOffset,
      dueTime: v.dueTime,
      platform: v.platform,
      opsGroup: v.opsGroup,
      description: v.description,
      enabled: v.enabled,
    };
    if (form.kind === "parent") {
      if (form.pi === null) setDraft((d) => [...d, { ...fields, stepKey: newKey(), cycle: v.cycle ?? defaultCycle, groupName: v.groupName ?? GROUP_EXECUTION, children: [] }]);
      else patchParent(form.pi, { ...fields, cycle: v.cycle ?? draft[form.pi].cycle, groupName: v.groupName ?? draft[form.pi].groupName });
    } else {
      const { pi, ci } = form;
      if (ci === null) patchChildren(pi, (kids) => [...kids, { ...fields, stepKey: newKey() }]);
      else patchChildren(pi, (kids) => kids.map((k, i) => (i === ci ? { ...k, ...fields } : k)));
    }
    setForm(null);
  };

  const save = (note: string) => {
    if (!current) return;
    setSaveError(null);
    startSaving(async () => {
      try {
        const res = await saveProcessTemplateVersion({ templateName, baseVersionId: current.id, note, parents: draft });
        toast.success(t("daLuu", { version: res.version }));
        stopEdit();
        router.refresh();
      } catch (err) {
        // Giữ nguyên bản nháp + ghi chú, báo lỗi trong hộp Lưu.
        setSaveError(actionErrorMessage(err, t("loiLuu")));
      }
    });
  };

  const applyRelease = () => {
    if (!release) return;
    setConfirmRelease(false);
    setReleaseError(null);
    startApplying(async () => {
      try {
        const res = await applyReleaseTemplateVersion({ templateName, releaseVersionId: release.id });
        toast.success(t("daDungBanMoi", { version: res.version }));
        stopEdit();
        router.refresh();
      } catch (err) {
        setReleaseError(actionErrorMessage(err, t("loiDungBanMoi")));
      }
    });
  };

  const editingForm = form;
  const formIsNewParent = editingForm?.kind === "parent" && (editingForm.pi === null || isNewStepKey(draft[editingForm.pi]?.stepKey ?? ""));
  const enabledCount = current?.steps.filter((s) => s.enabled !== false).length ?? 0;

  return (
    <div className="min-w-0">
      {leaveGuard}
      <div className="mb-[var(--os-block-gap)] flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="w-full sm:w-[22rem]">
          <CustomSelect
            value={templateKey}
            onChange={(key) => router.push(processTemplateEditHref(editableTemplateByKey(key).key, backHref))}
            options={EDITABLE_TEMPLATES.map((x) => ({ value: x.key, label: x.name }))}
            disabled={editing}
            aria-label={t("chonMau")}
          />
        </div>
        {(backHref || (canEdit && current && !editing)) && (
          <div className="flex flex-wrap items-center gap-2">
            {backHref && (
              <Link
                href={backHrefWithTemplate(backHref, templateKey)}
                data-template-back
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-4 text-[13px] font-medium text-os-ink hover:bg-os-page"
              >
                <ArrowLeft aria-hidden className="size-4" />
                {t("quayLaiApMau")}
              </Link>
            )}
            {canEdit && current && !editing && (
              <Button className="h-10 px-4" onClick={startEdit} data-template-edit>
                <Pencil aria-hidden />
                {t("sua")}
              </Button>
            )}
          </div>
        )}
      </div>

      {release && (
        <div role="status" className="mb-[var(--os-block-gap)] flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between" data-template-release>
          <div className="min-w-0 text-[13px] text-amber-900">
            <p className="font-semibold">{t("coBanMoi")}</p>
            <p className="mt-0.5">{t("coBanMoiMoTa", { version: release.version })}</p>
            {release.note && <p className="mt-0.5 text-amber-800">{release.note}</p>}
            {releaseError && (
              <p role="alert" className="mt-1 text-red-700">
                {releaseError}
              </p>
            )}
          </div>
          {canEdit && (
            <Button variant="outline" className="h-10 shrink-0 px-4" disabled={applying} onClick={() => (dirty ? setConfirmRelease(true) : applyRelease())}>
              {applying ? t("dangDungBanMoi") : t("dungBanMoi")}
            </Button>
          )}
        </div>
      )}

      {!editing && current && (
        <SectionCard title={tp("buoc")} subtitle={t("phienBanDangDung", { version: current.version, count: current.steps.length, on: enabledCount })}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] border-collapse" data-template-steps>
              <thead>
                <tr className="border-b border-os-line">
                  <th scope="col" className={TH}>{tp("cotBuoc")}</th>
                  <th scope="col" className={TH}>{t("cotDangBat")}</th>
                  <th scope="col" className={TH}>{tp("cotChuKy")}</th>
                  <th scope="col" className={TH}>{tp("cotHan")}</th>
                  <th scope="col" className={TH}>{tp("cotGio")}</th>
                  <th scope="col" className={TH}>{tp("cotSan")}</th>
                  <th scope="col" className={TH}>{tp("cotNhom")}</th>
                  <th scope="col" className={TH}>{tp("cotPic")}</th>
                </tr>
              </thead>
              <tbody>
                {current.steps.map((s) => {
                  const parentOff = s.parentStepKey ? current.steps.some((p) => p.stepKey === s.parentStepKey && p.enabled === false) : false;
                  const on = s.enabled !== false && !parentOff;
                  const parent = s.parentStepKey ? current.steps.find((p) => p.stepKey === s.parentStepKey)?.title ?? s.parentStepKey : null;
                  return (
                    <tr key={s.id} className={cn("border-b border-slate-100 last:border-0", !on && "opacity-50")} data-template-step={s.stepKey} data-enabled={on}>
                      <td className={TD}>
                        <span className={parent ? "pl-4 text-slate-700" : "font-medium"}>{s.title}</span>
                        {parent && <span className="block pl-4 text-[12px] text-slate-500">{tp("viecCon", { parent })}</span>}
                      </td>
                      <td className={TD}>{on ? t("bat") : t("tat")}</td>
                      <td className={TD}>{cycleLabel(s.cycle)}</td>
                      <td className={`${TD} tabular-nums`}>{dueCodeLabel(s.dueCode, s.dueOffset)}</td>
                      <td className={`${TD} tabular-nums`}>{s.dueCode ? s.dueTime : "—"}</td>
                      <td className={TD}>{platformLabel(s.platform)}</td>
                      <td className={TD}>{s.opsGroup ?? "—"}</td>
                      <td className={TD}>{!parent && s.picRole && PIC_ROLES.has(s.picRole) ? tp(`pic.${s.picRole}`) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </SectionCard>
      )}

      {editing && current && (
        <SectionCard title={t("dangSua", { version: current.version })} subtitle={t("goiYSua")}>
          <ol className="flex flex-col gap-3" data-template-editor>
            {draft.map((p, pi) => (
              <li key={p.stepKey} className="rounded-lg border border-slate-200" data-edit-parent={p.stepKey}>
                <StepRow
                  title={p.title}
                  meta={meta(p, p.cycle)}
                  enabled={p.enabled}
                  dim={!p.enabled}
                  strong
                  isNew={isNewStepKey(p.stepKey) || !baseKeys.has(p.stepKey)}
                  canUp={pi > 0}
                  canDown={pi < draft.length - 1}
                  onToggle={(enabled) => patchParent(pi, { enabled })}
                  onUp={() => setDraft((d) => move(d, pi, -1))}
                  onDown={() => setDraft((d) => move(d, pi, 1))}
                  onRemove={() => setRemoveParent(pi)}
                  onEdit={() => setForm({ kind: "parent", pi })}
                  labels={{ toggle: t("batTat", { name: p.title }), up: t("len"), down: t("xuong"), remove: t("bo"), edit: t("suaTruong"), isNew: t("moi") }}
                />
                {p.children.length > 0 && (
                  <ol className="border-t border-slate-100 bg-slate-50/50">
                    {p.children.map((c, ci) => (
                      <li key={c.stepKey} className="border-b border-slate-100 pl-4 last:border-0 sm:pl-8" data-edit-child={c.stepKey}>
                        <StepRow
                          title={c.title}
                          meta={meta(c)}
                          enabled={c.enabled}
                          dim={!c.enabled || !p.enabled}
                          isNew={isNewStepKey(c.stepKey)}
                          canUp={ci > 0}
                          canDown={ci < p.children.length - 1}
                          onToggle={(enabled) => patchChildren(pi, (kids) => kids.map((k, i) => (i === ci ? { ...k, enabled } : k)))}
                          onUp={() => patchChildren(pi, (kids) => move(kids, ci, -1))}
                          onDown={() => patchChildren(pi, (kids) => move(kids, ci, 1))}
                          onRemove={() => patchChildren(pi, (kids) => kids.filter((_, i) => i !== ci))}
                          onEdit={() => setForm({ kind: "child", pi, ci })}
                          labels={{ toggle: t("batTat", { name: c.title }), up: t("len"), down: t("xuong"), remove: t("bo"), edit: t("suaTruong"), isNew: t("moi") }}
                        />
                      </li>
                    ))}
                  </ol>
                )}
                {!p.enabled && p.children.length > 0 && <p className="border-t border-slate-100 px-3 py-2 text-[12px] text-slate-500">{t("chaTatGhiChu")}</p>}
                <div className="border-t border-slate-100 px-2 py-1.5">
                  <Button variant="ghost" className="h-10 px-3 text-[13px]" onClick={() => setForm({ kind: "child", pi, ci: null })}>
                    <Plus aria-hidden />
                    {t("themMucCon")}
                  </Button>
                </div>
              </li>
            ))}
          </ol>
          <Button variant="outline" className="mt-3 h-10 w-full px-4 sm:w-auto" onClick={() => setForm({ kind: "parent", pi: null })}>
            <Plus aria-hidden />
            {t("themViecCha")}
          </Button>
          <div className="sticky bottom-0 z-10 -mx-5 mt-4 flex flex-col-reverse gap-2 border-t border-os-line bg-os-surface px-5 py-3 sm:flex-row sm:items-center sm:justify-end">
            {saveError && !saveOpen && (
              <p role="alert" className="text-[12px] text-red-600 sm:mr-auto">
                {saveError}
              </p>
            )}
            <Button variant="ghost" className="h-10 px-4" disabled={saving} onClick={() => (dirty ? setConfirmCancel(true) : stopEdit())}>
              {t("huy")}
            </Button>
            <Button className="h-10 px-4" disabled={saving || !dirty} onClick={() => setSaveOpen(true)} data-template-save>
              {t("luu")}
            </Button>
          </div>
        </SectionCard>
      )}

      <TemplateStepDialog
        key={editingForm ? `${editingForm.kind}-${editingForm.pi}-${editingForm.kind === "child" ? editingForm.ci : ""}` : "closed"}
        open={editingForm !== null}
        kind={editingForm?.kind ?? "parent"}
        cycleEditable={formIsNewParent}
        isNew={editingForm ? (editingForm.kind === "parent" ? editingForm.pi === null : editingForm.ci === null) : false}
        initial={formInitial()}
        onDone={onFormDone}
        onCancel={() => setForm(null)}
      />
      <SaveDialog open={saveOpen} busy={saving} error={saveError} onCancel={() => setSaveOpen(false)} onSave={save} />
      <ConfirmDialog
        open={removeParent !== null}
        title={t("boViecChaTieuDe")}
        description={removeParent !== null ? t("boViecChaMoTa", { name: draft[removeParent]?.title ?? "", count: draft[removeParent]?.children.length ?? 0 }) : undefined}
        confirmLabel={t("bo")}
        variant="danger"
        onConfirm={() => {
          const pi = removeParent;
          setRemoveParent(null);
          if (pi !== null) setDraft((d) => d.filter((_, i) => i !== pi));
        }}
        onCancel={() => setRemoveParent(null)}
      />
      <ConfirmDialog
        open={confirmCancel}
        title={t("huyTieuDe")}
        description={t("roiTrangMoTa")}
        confirmLabel={t("boThayDoi")}
        cancelLabel={t("suaTiep")}
        variant="danger"
        onConfirm={stopEdit}
        onCancel={() => setConfirmCancel(false)}
      />
      <ConfirmDialog
        open={confirmRelease}
        title={t("dungBanMoi")}
        description={t("dungBanMoiBoNhap")}
        confirmLabel={t("dungBanMoi")}
        cancelLabel={t("suaTiep")}
        variant="danger"
        onConfirm={applyRelease}
        onCancel={() => setConfirmRelease(false)}
      />
    </div>
  );
}

function StepRow(props: {
  title: string;
  meta: string;
  enabled: boolean;
  dim: boolean;
  strong?: boolean;
  isNew: boolean;
  canUp: boolean;
  canDown: boolean;
  onToggle: (enabled: boolean) => void;
  onUp: () => void;
  onDown: () => void;
  onRemove: () => void;
  onEdit: () => void;
  labels: { toggle: string; up: string; down: string; remove: string; edit: string; isNew: string };
}) {
  const { labels } = props;
  return (
    <div className="flex items-start gap-1 px-1 py-1.5 sm:items-center">
      <label className="inline-flex size-10 shrink-0 cursor-pointer items-center justify-center sm:size-9">
        <input type="checkbox" checked={props.enabled} onChange={(e) => props.onToggle(e.target.checked)} aria-label={labels.toggle} className="size-5 accent-os-primary sm:size-4" />
      </label>
      <button type="button" onClick={props.onEdit} className={cn("min-w-0 flex-1 rounded-md px-1 py-1.5 text-left hover:bg-slate-50", props.dim && "opacity-50")} aria-label={`${labels.edit}: ${props.title}`}>
        <span className={cn("block break-words text-[14px] text-os-ink", props.strong && "font-semibold")}>
          {props.title}
          {props.isNew && <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 align-middle text-[11px] font-medium text-blue-700">{labels.isNew}</span>}
        </span>
        <span className="mt-0.5 block break-words text-[12px] text-slate-500">{props.meta}</span>
      </button>
      <div className="flex shrink-0 flex-wrap items-center justify-end sm:flex-nowrap">
        <button type="button" className={ICON_BTN} disabled={!props.canUp} onClick={props.onUp} aria-label={labels.up} title={labels.up}>
          <ArrowUp className="size-4" aria-hidden />
        </button>
        <button type="button" className={ICON_BTN} disabled={!props.canDown} onClick={props.onDown} aria-label={labels.down} title={labels.down}>
          <ArrowDown className="size-4" aria-hidden />
        </button>
        <button type="button" className={cn(ICON_BTN, "hover:bg-red-50 hover:text-red-600")} onClick={props.onRemove} aria-label={labels.remove} title={labels.remove}>
          <Trash2 className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

function SaveDialog({ open, busy, error, onCancel, onSave }: { open: boolean; busy: boolean; error: string | null; onCancel: () => void; onSave: (note: string) => void }) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<SaveDialogBody busy={busy} error={error} onCancel={onCancel} onSave={onSave} />, document.body);
}

function SaveDialogBody({ busy, error, onCancel, onSave }: { busy: boolean; error: string | null; onCancel: () => void; onSave: (note: string) => void }) {
  const t = useTranslations("app.dashboard.ceo.processTemplates.editor");
  const [note, setNote] = useState("");
  const [touched, setTouched] = useState(false);
  const titleId = useId();
  const inputId = useId();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: inputRef });
  const trimmed = note.trim();

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onCancel();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onCancel, busy]);

  const submit = () => {
    setTouched(true);
    if (trimmed) onSave(trimmed);
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onCancel} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} className="relative w-full max-w-[460px] rounded-t-xl border border-slate-200 bg-white p-5 shadow-2xl sm:w-[min(94vw,460px)] sm:rounded-xl" data-template-save-dialog>
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">
          {t("luuTieuDe")}
        </h3>
        <p className="mt-1 text-[12px] text-slate-500">{t("luuMoTa")}</p>
        <label htmlFor={inputId} className="mt-3 block text-[12px] font-medium text-slate-600">
          {t("ghiChu")} <span className="text-red-500">*</span>
        </label>
        <textarea
          id={inputId}
          ref={inputRef}
          value={note}
          maxLength={NOTE_MAX}
          rows={3}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t("ghiChuViDu")}
          className="mt-1 w-full resize-y rounded-lg border border-slate-200 px-3 py-2 text-[14px] focus:outline-none focus:ring-1 focus:ring-blue-400"
        />
        {touched && !trimmed && (
          <p role="alert" className="mt-1 text-[12px] text-red-600">
            {t("canGhiChu")}
          </p>
        )}
        {error && (
          <p role="alert" className="mt-1 text-[12px] text-red-600">
            {error}
          </p>
        )}
        <div className="mt-4 flex items-center justify-end gap-2">
          <Button variant="ghost" className="h-10 px-4" onClick={onCancel} disabled={busy}>
            {t("huy")}
          </Button>
          <Button className="h-10 px-4" disabled={busy} onClick={submit}>
            {busy ? t("dangLuu") : t("luuPhienBan")}
          </Button>
        </div>
      </div>
    </div>
  );
}
