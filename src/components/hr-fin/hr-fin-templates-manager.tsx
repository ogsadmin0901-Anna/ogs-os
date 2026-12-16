"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import {
  createHrFinTemplate,
  deleteHrFinTemplate,
  setHrFinTemplateEnabled,
  updateHrFinTemplate,
  type HrFinTemplateInput,
  type HrFinTemplateRow,
} from "@/actions/hr-fin";
import { actionErrorMessage } from "@/lib/action-error";
import { HR_FIN_TEMPLATE_NAME_MAX, type HrFinCycleValue, type HrFinDueRule } from "@/lib/hr-fin/hr-fin-model";
import type { Translate } from "@/i18n/translate";

type Option = { id: string; name: string };

/** Quy tắc hạn mặc định khi đổi chu kỳ. */
function defaultRule(cycle: HrFinCycleValue): Pick<HrFinDueRule, "dueMonthOffset" | "dueDay"> {
  if (cycle === "ON_DEMAND") return { dueMonthOffset: null, dueDay: null };
  if (cycle === "YEAR") return { dueMonthOffset: 3, dueDay: 31 };
  return cycle === "QUARTER" ? { dueMonthOffset: 1, dueDay: null } : { dueMonthOffset: 1, dueDay: 10 };
}

/** "Ngày 5 tháng sau", "Cuối tháng", "Cuối tháng đầu quý sau", "Ngày 31 tháng 3 năm sau", "Khi cần". */
function dueRuleText(t: Translate, rule: HrFinDueRule): string {
  const day = rule.dueDay;
  if (rule.cycle === "ON_DEMAND") return t("khiCan");
  if (rule.cycle === "MONTH") {
    if (rule.dueMonthOffset === 0) return day === null ? t("cuoiThang") : t("ngayTrongThang", { day });
    return day === null ? t("cuoiThangSau") : t("ngayThangSau", { day });
  }
  if (rule.cycle === "QUARTER") return day === null ? t("cuoiThangDauQuySau") : t("ngayThangDauQuySau", { day });
  const month = rule.dueMonthOffset ?? 1;
  return day === null ? t("cuoiThangNamSau", { month }) : t("ngayThangNamSau", { day, month });
}

const emptyInput = (): HrFinTemplateInput => ({
  name: "",
  group: "HR",
  typeId: null,
  cycle: "MONTH",
  dueMonthOffset: 1,
  dueDay: 10,
  assigneeId: null,
  approverId: null,
  enabled: true,
});

/**
 * Cài đặt → Mẫu việc định kỳ (OGS-148, đợt 1): danh sách + thêm / sửa / xoá / bật-tắt. Đợt 1 chưa tự sinh việc từ mẫu.
 * Người không phải chủ space / Admin chỉ xem (máy chủ kiểm lại ở mọi action).
 */
export function HrFinTemplatesManager({ spaceId, templates, canEdit, people, workTypes }: {
  spaceId: string;
  templates: HrFinTemplateRow[];
  canEdit: boolean;
  people: Option[];
  workTypes: Option[];
}) {
  const t = useTranslations("components.hrFin.hrFinTemplatesManager");
  const router = useRouter();
  const [editing, setEditing] = useState<{ id: string | null; input: HrFinTemplateInput } | null>(null);
  const [deleting, setDeleting] = useState<HrFinTemplateRow | null>(null);
  const [busy, setBusy] = useState(false);
  const nameOf = (list: Option[], id: string | null) => (id ? list.find((o) => o.id === id)?.name ?? "—" : "—");
  const cycleLabel = (c: HrFinCycleValue) => t(`chuKy.${c}`);

  async function toggle(row: HrFinTemplateRow, enabled: boolean) {
    try {
      await setHrFinTemplateEnabled(row.id, enabled);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    try {
      await deleteHrFinTemplate(deleting.id);
      toast.success(t("daXoaMau"));
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-5xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold text-slate-900">{t("mauViecDinhKy")}</h1>
          <p className="mt-1 text-[13px] text-slate-500">{t("moTa")}</p>
          {!canEdit && <p className="mt-1 text-[12px] text-amber-700">{t("chiChuSpaceSua")}</p>}
        </div>
        {canEdit && (
          <Button size="sm" onClick={() => setEditing({ id: null, input: emptyInput() })}>
            <Plus className="mr-1 h-3.5 w-3.5" />{t("themMau")}
          </Button>
        )}
      </div>

      {templates.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 py-10 text-center text-[13px] text-slate-500">{t("chuaCoMau")}</div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200">
          <table className="w-full text-[13px]">
            <thead className="bg-slate-50">
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="px-3 py-2 font-medium">{t("tenMau")}</th>
                <th className="px-3 py-2 font-medium">{t("nhom")}</th>
                <th className="px-3 py-2 font-medium">{t("loaiViec")}</th>
                <th className="px-3 py-2 font-medium">{t("chuKyCot")}</th>
                <th className="px-3 py-2 font-medium">{t("han")}</th>
                <th className="px-3 py-2 font-medium">{t("nguoiLamMacDinh")}</th>
                <th className="px-3 py-2 font-medium">{t("nguoiDuyetMacDinh")}</th>
                <th className="px-3 py-2 font-medium">{t("bat")}</th>
                <th className="px-3 py-2"><span className="sr-only">{t("thaoTac")}</span></th>
              </tr>
            </thead>
            <tbody>
              {templates.map((row) => (
                <tr key={row.id} className={`border-t border-slate-100 ${row.enabled ? "" : "text-slate-400"}`}>
                  <td className="px-3 py-2 font-medium">{row.name}</td>
                  <td className="px-3 py-2">{row.group === "HR" ? t("nhomHr") : t("nhomFin")}</td>
                  <td className="px-3 py-2">{nameOf(workTypes, row.typeId)}</td>
                  <td className="px-3 py-2">{cycleLabel(row.cycle)}</td>
                  <td className="px-3 py-2">{dueRuleText(t, row)}</td>
                  <td className="px-3 py-2">{nameOf(people, row.assigneeId)}</td>
                  <td className="px-3 py-2">{nameOf(people, row.approverId)}</td>
                  <td className="px-3 py-2">
                    <Switch checked={row.enabled} disabled={!canEdit} onChange={(v) => toggle(row, v)} aria-label={t("batTatMau", { name: row.name })} />
                  </td>
                  <td className="px-3 py-2">
                    {canEdit && (
                      <div className="flex justify-end gap-1">
                        <button type="button" onClick={() => setEditing({ id: row.id, input: { ...row } })} aria-label={t("suaMau", { name: row.name })}
                          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-800">
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button type="button" onClick={() => setDeleting(row)} aria-label={t("xoaMau", { name: row.name })}
                          className="rounded p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editing && typeof document !== "undefined" && createPortal(
        <TemplateForm
          spaceId={spaceId}
          templateId={editing.id}
          initial={editing.input}
          people={people}
          workTypes={workTypes}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); router.refresh(); }}
        />,
        document.body,
      )}

      <ConfirmDialog
        open={deleting !== null}
        title={t("xoaMauTieuDe")}
        description={deleting ? t("xoaMauMoTa", { name: deleting.name }) : undefined}
        confirmLabel={t("xoa")}
        variant="danger"
        busy={busy}
        onConfirm={confirmDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function TemplateForm({ spaceId, templateId, initial, people, workTypes, onClose, onSaved }: {
  spaceId: string;
  templateId: string | null;
  initial: HrFinTemplateInput;
  people: Option[];
  workTypes: Option[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = useTranslations("components.hrFin.hrFinTemplatesManager");
  const titleId = useId();
  const nameId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: nameRef });
  const [input, setInput] = useState<HrFinTemplateInput>(initial);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<HrFinTemplateInput>) => setInput((prev) => ({ ...prev, ...patch }));
  const cycle = input.cycle as HrFinCycleValue;

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onClose, busy]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!input.name.trim()) return;
    setBusy(true);
    try {
      if (templateId) await updateHrFinTemplate(templateId, input);
      else await createHrFinTemplate(spaceId, input);
      toast.success(t("daLuuMau"));
      onSaved();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setBusy(false);
    }
  }

  const none = { value: "", label: t("chuaChon") };
  const dayOptions = [{ value: "end", label: t("ngayCuoiThang") }, ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: t("ngaySo", { day: i + 1 }) }))];
  const monthOffsetOptions = cycle === "MONTH"
    ? [{ value: "0", label: t("trongThang") }, { value: "1", label: t("thangSau") }]
    : cycle === "QUARTER"
      ? [{ value: "1", label: t("thangDauQuySau") }]
      : Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: t("thangNamSau", { month: i + 1 }) }));
  const selectClass = "space-y-1";
  const labelClass = "block text-[12px] font-medium text-slate-600";

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative max-h-[92vh] w-[min(94vw,520px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">{templateId ? t("suaMauTieuDe") : t("themMau")}</h3>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <div className={selectClass}>
            <label htmlFor={nameId} className={labelClass}>{t("tenMau")}<span className="text-red-500"> *</span></label>
            <input id={nameId} ref={nameRef} value={input.name} onChange={(e) => set({ name: e.target.value })} maxLength={HR_FIN_TEMPLATE_NAME_MAX} required
              className="h-10 w-full rounded-md border border-slate-200 px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className={selectClass}>
              <span className={labelClass}>{t("nhom")}</span>
              <CustomSelect value={input.group} onChange={(v) => set({ group: v as "HR" | "FIN" })} aria-label={t("nhom")}
                options={[{ value: "HR", label: t("nhomHr") }, { value: "FIN", label: t("nhomFin") }]} />
            </div>
            <div className={selectClass}>
              <span className={labelClass}>{t("loaiViec")}</span>
              <CustomSelect value={input.typeId ?? ""} onChange={(v) => set({ typeId: v || null })} aria-label={t("loaiViec")}
                options={[none, ...workTypes.map((w) => ({ value: w.id, label: w.name }))]} />
            </div>
            <div className={selectClass}>
              <span className={labelClass}>{t("chuKyCot")}</span>
              <CustomSelect value={cycle} aria-label={t("chuKyCot")}
                onChange={(v) => { const c = v as HrFinCycleValue; set({ cycle: c, ...defaultRule(c) }); }}
                options={(["MONTH", "QUARTER", "YEAR", "ON_DEMAND"] as const).map((c) => ({ value: c, label: t(`chuKy.${c}`) }))} />
            </div>
            {cycle !== "ON_DEMAND" && (
              <div className={selectClass}>
                <span className={labelClass}>{t("thangHan")}</span>
                <CustomSelect value={String(input.dueMonthOffset ?? 1)} onChange={(v) => set({ dueMonthOffset: Number(v) })}
                  options={monthOffsetOptions} aria-label={t("thangHan")} />
              </div>
            )}
            {cycle !== "ON_DEMAND" && (
              <div className={selectClass}>
                <span className={labelClass}>{t("ngayHan")}</span>
                <CustomSelect value={input.dueDay === null ? "end" : String(input.dueDay)} onChange={(v) => set({ dueDay: v === "end" ? null : Number(v) })}
                  options={dayOptions} aria-label={t("ngayHan")} />
              </div>
            )}
            <div className={selectClass}>
              <span className={labelClass}>{t("nguoiLamMacDinh")}</span>
              <CustomSelect value={input.assigneeId ?? ""} onChange={(v) => set({ assigneeId: v || null })} aria-label={t("nguoiLamMacDinh")}
                options={[none, ...people.map((p) => ({ value: p.id, label: p.name }))]} />
            </div>
            <div className={selectClass}>
              <span className={labelClass}>{t("nguoiDuyetMacDinh")}</span>
              <CustomSelect value={input.approverId ?? ""} onChange={(v) => set({ approverId: v || null })} aria-label={t("nguoiDuyetMacDinh")}
                options={[none, ...people.map((p) => ({ value: p.id, label: p.name }))]} />
            </div>
          </div>
          <p className="text-[12px] text-slate-500">
            {t("hanXemTruoc", { rule: dueRuleText(t, { cycle, dueMonthOffset: input.dueMonthOffset ?? null, dueDay: input.dueDay ?? null }) })}
          </p>
          <label className="flex items-center gap-2 text-[13px] text-slate-700">
            <Switch checked={input.enabled} onChange={(v) => set({ enabled: v })} aria-label={t("dangBat")} />
            {t("dangBat")}
          </label>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>{t("huy")}</Button>
            <Button type="submit" size="sm" disabled={busy || !input.name.trim()}>{busy ? t("dangLuu") : t("luu")}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
