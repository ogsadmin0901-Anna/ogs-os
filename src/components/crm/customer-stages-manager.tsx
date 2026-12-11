"use client";

// Settings > Stage khách hàng (EXC-1953): thêm, sửa tên, xoá, kéo tay nắm để sắp thứ tự.
// `canManage` = "pipeline.manage" (server kiểm lại) — thiếu quyền: chỉ xem.
// EXC-2218: mỗi stage có ô "Tự điền ngày vào trường" — chọn 1 trường dạng Ngày của khách, lưu ngay khi chọn.

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { GripVertical } from "lucide-react";
import {
  createCustomerStage,
  deleteCustomerStage,
  renameCustomerStage,
  reorderCustomerStages,
  setCustomerStageDateField,
  type CustomerStageOption,
} from "@/actions/crm-customer-stages";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { CustomSelect } from "@/components/custom-select";
import { actionErrorMessage } from "@/lib/action-error";
import {
  effectiveStageDateFieldId,
  fallbackStageAfterDelete,
  reorderIds,
  showStageDateFieldHint,
  stageDateFieldOptions,
  STAGE_DATE_FIELD_NONE,
} from "@/lib/crm/customer-stage-model";
import { useTranslations } from "next-intl";

const INPUT = "w-full max-w-xs rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400";

export function CustomerStagesManager({
  stages: initial,
  dateFields,
  spaceId,
  canManage,
}: {
  stages: CustomerStageOption[];
  /** Trường tuỳ chỉnh dạng Ngày của khách trong space. */
  dateFields: { id: string; name: string }[];
  spaceId: string;
  canManage: boolean;
}) {
  const t = useTranslations("components.crm.customerStagesManager");
  const tlCrm = useTranslations("common.crmLabels");
  const router = useRouter();
  const [stages, setStages] = useState(initial);
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [name, setName] = useState("");
  const [confirm, setConfirm] = useState<CustomerStageOption | null>(null);
  const [busy, setBusy] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [overIdx, setOverIdx] = useState<number | null>(null);
  useEffect(() => setStages(initial), [initial]);

  async function run(fn: () => Promise<unknown>, ok?: string): Promise<boolean> {
    setBusy(true);
    try {
      await fn();
      if (ok) toast.success(ok);
      router.refresh();
      return true;
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongThucHienDuocThu")));
      return false;
    } finally {
      setBusy(false);
    }
  }

  function startEdit(s: CustomerStageOption | null) {
    setEditing(s ? s.id : "new");
    setName(s?.name ?? "");
  }

  async function save() {
    if (!name.trim()) { toast.error(t("tenStageKhongDuocDe")); return; }
    const target = editing;
    const done = await run(
      () => (target === "new" ? createCustomerStage({ spaceId, name }) : renameCustomerStage({ spaceId, stageId: target as string, name })),
      t("daLuu"),
    );
    if (done) setEditing(null);
  }

  async function reorder(from: number, to: number) {
    const ids = reorderIds(stages.map((s) => s.id), from, to);
    if (ids.every((sid, i) => sid === stages[i].id)) return;
    const prev = stages;
    // Đổi chỗ ngay trên màn, lưu lỗi thì trả lại thứ tự cũ.
    setStages(ids.map((sid) => prev.find((s) => s.id === sid)!));
    const done = await run(() => reorderCustomerStages({ spaceId, stageIds: ids }));
    if (!done) setStages(prev);
  }

  const dateFieldIds = dateFields.map((f) => f.id);
  const dateFieldOptions = stageDateFieldOptions(dateFields).map((o) =>
    o.value === STAGE_DATE_FIELD_NONE ? { ...o, label: tlCrm("khongDien") } : o.group ? { ...o, group: tlCrm("truongTuyChinh") } : o,
  );

  async function changeDateField(s: CustomerStageOption, value: string) {
    if (value === effectiveStageDateFieldId(s.dateFieldId, dateFieldIds)) return;
    const dateFieldId = value || null;
    const prev = stages;
    setStages(prev.map((x) => (x.id === s.id ? { ...x, dateFieldId } : x)));
    const done = await run(() => setCustomerStageDateField({ spaceId, stageId: s.id, dateFieldId }), t("daLuu"));
    if (!done) setStages(prev);
  }

  function askDelete(s: CustomerStageOption) {
    if (stages.length <= 1) { toast.error(tlCrm("keepOneStage")); return; }
    setConfirm(s);
  }

  const fallback = confirm ? fallbackStageAfterDelete(stages, confirm.id) : null;
  const description = confirm
    ? confirm.customerCount > 0
      ? t("coKhachDangOStage", { customerCount: confirm.customerCount, value: fallback?.name ?? "" })
      : t("xoaStageHienChuaCo", { name: confirm.name })
    : undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-500">{t("stage", { length: stages.length })}</span>
        {!canManage && <span className="text-[12px] text-slate-500">{t("chiXemCanQuyenCai")}</span>}
        {canManage && (
          <button type="button" onClick={() => startEdit(null)} className="rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700">
            {t("themStage")}
          </button>
        )}
      </div>

      {editing && canManage && (
        <form
          onSubmit={(e) => { e.preventDefault(); void save(); }}
          className="space-y-3 rounded-lg border border-slate-200 bg-white p-4"
        >
          <h4 className="text-[13px] font-semibold text-slate-800">{editing === "new" ? t("stageMoi") : t("suaTenStage")}</h4>
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setEditing(null); }}
            maxLength={100}
            placeholder={t("vdDaLienHeQuan")}
            aria-label={t("tenStage")}
            className={INPUT}
          />
          <div className="flex gap-2">
            <button type="submit" disabled={busy} className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">{t("luu")}</button>
            <button type="button" onClick={() => setEditing(null)} className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{t("huy")}</button>
          </div>
        </form>
      )}

      {showStageDateFieldHint(dateFieldOptions) && (
        <p className="text-[12px] text-slate-500">{t("taoTruongDangNgayCho")}</p>
      )}

      <ol className="rounded-lg border border-slate-200 bg-white" aria-label={t("danhSachStageKhachHang")}>
        {stages.map((s, idx) => (
          <li
            key={s.id}
            onDragOver={canManage && dragIdx !== null ? (e) => { e.preventDefault(); setOverIdx(idx); } : undefined}
            onDrop={canManage && dragIdx !== null ? (e) => { e.preventDefault(); const from = dragIdx; setDragIdx(null); setOverIdx(null); void reorder(from, idx); } : undefined}
            className={`flex items-center gap-3 border-b border-slate-100 px-4 py-2.5 last:border-0 ${dragIdx === idx ? "opacity-40" : ""} ${overIdx === idx && dragIdx !== null && dragIdx !== idx ? "bg-blue-50" : ""}`}
          >
            {canManage && (
              <span
                draggable={!busy}
                onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", s.id); setDragIdx(idx); }}
                onDragEnd={() => { setDragIdx(null); setOverIdx(null); }}
                className="cursor-grab text-slate-400 hover:text-slate-600 active:cursor-grabbing"
                title={t("keoDeDoiThuTu")}
                aria-hidden
              >
                <GripVertical className="h-4 w-4" />
              </span>
            )}
            <span className="w-5 font-mono text-[12px] text-slate-400">{idx + 1}</span>
            <span className="flex-1 text-[13px] font-medium text-slate-800">
              {s.name}
              {idx === 0 && <span className="ml-2 text-[11px] font-normal text-slate-500">{t("khachMoiVaoStageNay")}</span>}
            </span>
            <div className="flex items-center gap-2">
              <span id={`stage-date-${s.id}`} className="hidden text-[12px] text-slate-500 sm:inline">{t("tuDienNgayVaoTruong")}</span>
              <div className="w-40">
                <CustomSelect
                  size="sm"
                  value={effectiveStageDateFieldId(s.dateFieldId, dateFieldIds)}
                  onChange={(v) => void changeDateField(s, v)}
                  options={dateFieldOptions}
                  disabled={!canManage || busy}
                  alwaysSearchable
                  emptyText={t("khongCoTruongPhuHop")}
                  aria-labelledby={`stage-date-${s.id}`}
                />
              </div>
            </div>
            <span className="rounded-full bg-slate-100 px-2 text-[11px] font-bold text-slate-500" title={t("soKhach")}>{s.customerCount}</span>
            {canManage && (
              <div className="flex items-center gap-1 text-[12px]">
                <button type="button" disabled={busy || idx === 0} onClick={() => void reorder(idx, idx - 1)} className="rounded px-1.5 py-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaLen", { name: s.name })}>↑</button>
                <button type="button" disabled={busy || idx === stages.length - 1} onClick={() => void reorder(idx, idx + 1)} className="rounded px-1.5 py-1 text-slate-500 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaXuong", { name: s.name })}>↓</button>
                <button type="button" onClick={() => startEdit(s)} className="rounded px-1.5 py-1 text-blue-600 hover:bg-blue-50">{t("suaTen")}</button>
                <button type="button" onClick={() => askDelete(s)} className="rounded px-1.5 py-1 text-red-600 hover:bg-red-50">{t("xoa")}</button>
              </div>
            )}
          </li>
        ))}
      </ol>

      <ConfirmDialog
        open={confirm !== null}
        title={confirm ? t("xoaStage", { name: confirm.name }) : t("xoaStageB")}
        description={description}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={busy}
        busyLabel={t("dangXoa")}
        onConfirm={() => {
          const target = confirm;
          if (!target) return;
          void run(() => deleteCustomerStage({ spaceId, stageId: target.id }), t("daXoaStage")).then(() => setConfirm(null));
        }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
