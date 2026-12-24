"use client";

// Cài đặt CRM → Ngành / Trạng thái hồ sơ (OGS-57): thêm / sửa / sắp xếp / ngừng dùng / xoá — cùng cách làm với Nhóm khách
// hàng và Nguồn lead. Sửa cần quản trị space CRM ("pipeline.manage"); thiếu → chỉ xem.
// OGS-124: Trạng thái hồ sơ có thêm ô chọn màu chip (giống Cài đặt Pipeline); chưa chọn → xám xanh (slate).

import { useState } from "react";
import { Eye, EyeOff, Trash2 } from "lucide-react";
import { RowActionsMenu } from "@/components/os/row-actions-menu";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  createCustomerCatalogItem,
  deleteCustomerCatalogItem,
  reorderCustomerCatalog,
  updateCustomerCatalogItem,
  type CustomerCatalogRow,
} from "@/actions/crm-customer-catalogs";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { actionErrorMessage } from "@/lib/action-error";
import { type CustomerCatalogKind } from "@/lib/crm/customer-catalog-model";
import { isSubmitEnter } from "@/lib/submit-enter";
import { STATUS_COLOR_PRESETS, normalizeStatusColor } from "@/lib/crm/status-color-model";
import { StatusChip } from "@/components/crm/status-chip";
import { useTranslations } from "next-intl";

const ADD_BTN = "flex items-center gap-1.5 rounded-md bg-blue-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700";

export function CustomerCatalogManager({ kind, items, spaceId, canManage }: { kind: CustomerCatalogKind; items: CustomerCatalogRow[]; spaceId: string; canManage: boolean }) {
  const t = useTranslations("components.crm.customerCatalogManager");
  const router = useRouter();
  const tlCrm = useTranslations("common.crmLabels");
  // Nhãn danh mục theo ngôn ngữ giao diện (OGS-130) — bản tiếng Việt gốc ở CATALOG_LABELS (lib).
  const L = { title: tlCrm(`catalog.${kind}.title`), item: tlCrm(`catalog.${kind}.item`), plural: tlCrm(`catalog.${kind}.plural`), placeholder: tlCrm(`catalog.${kind}.placeholder`), empty: tlCrm(`catalog.${kind}.empty`), intro: tlCrm(`catalog.${kind}.intro`) };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  /** Màu đang chọn trong form (chỉ Trạng thái hồ sơ); null = mặc định (slate). */
  const [color, setColor] = useState<string | null>(null);
  const hasColor = kind === "profileStatus";
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<CustomerCatalogRow | null>(null);

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try { await fn(); toast.success(ok); router.refresh(); return true; }
    catch (err) { toast.error(actionErrorMessage(err, t("khongLuuDuocThuLai"))); return false; }
    finally { setBusy(false); }
  }

  function startAdd() { setAdding(true); setEditingId(null); setName(""); setColor(null); }
  function startEdit(g: CustomerCatalogRow) { setEditingId(g.id); setAdding(false); setName(g.name); setColor(g.color); }
  function closeForm() { setAdding(false); setEditingId(null); }

  async function save() {
    if (busy) return;
    if (!name.trim()) { toast.error(t("nhapTen", { item: L.item })); return; }
    const colorPatch = hasColor ? { color } : {};
    const ok = editingId
      ? await run(() => updateCustomerCatalogItem(kind, editingId, { name: name.trim(), ...colorPatch }), t("daLuu"))
      : await run(() => createCustomerCatalogItem(kind, { spaceId, name: name.trim(), ...colorPatch }), t("daThem", { item: L.item }));
    if (ok) closeForm();
  }

  function move(idx: number, dir: -1 | 1) {
    const ids = items.map((g) => g.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    void run(() => reorderCustomerCatalog(kind, spaceId, ids), t("daDoiThuTu"));
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-slate-500">{items.length} {L.plural}</span>
        {canManage && items.length > 0 && <button type="button" onClick={startAdd} className={ADD_BTN}>{t("them", { item: L.item })}</button>}
      </div>

      {(adding || editingId) && (
        <div className="space-y-3 rounded-lg border border-blue-200 bg-blue-50/30 p-4">
          <h4 className="text-[13px] font-semibold text-slate-800">{editingId ? t("sua", { item: L.item }) : t("themB", { item: L.item })}</h4>
          <div>
            <label htmlFor={`catalog-${kind}-name`} className="text-[11px] font-medium uppercase text-slate-500">{t("ten", { item: L.item })}</label>
            <input id={`catalog-${kind}-name`} value={name} maxLength={100} onChange={(e) => setName(e.target.value)} autoFocus
              onKeyDown={(e) => { if (isSubmitEnter(e)) void save(); if (e.key === "Escape") closeForm(); }}
              className="mt-1 w-full max-w-xs rounded-md border border-slate-200 px-3 py-1.5 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400"
              placeholder={L.placeholder} />
          </div>
          {hasColor && (
            <div>
              <span id={`catalog-${kind}-color`} className="text-[11px] font-medium uppercase text-slate-500">{t("mau")}</span>
              <div role="radiogroup" aria-labelledby={`catalog-${kind}-color`} className="mt-1 flex flex-wrap items-center gap-1.5">
                {STATUS_COLOR_PRESETS.map((c) => {
                  const selected = color !== null && normalizeStatusColor(color) === c;
                  return (
                    <button key={c} type="button" role="radio" aria-checked={selected} aria-label={t("mauB", { c })} title={c} onClick={() => setColor(c)}
                      className={`h-7 w-7 rounded-full border-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${selected ? "scale-110 border-slate-800" : "border-transparent hover:scale-105"}`}
                      style={{ backgroundColor: c }} />
                  );
                })}
                <button type="button" role="radio" aria-checked={color === null} onClick={() => setColor(null)}
                  className={`h-7 rounded-lg border px-2.5 text-[12px] font-medium ${color === null ? "border-slate-800 text-slate-800" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>
                  {t("macDinh")}
                </button>
              </div>
              <div className="mt-2 flex items-center gap-2 text-[12px] text-slate-500">
                {t("xemTruoc")} <StatusChip color={color}>{name.trim() || L.placeholder}</StatusChip>
              </div>
            </div>
          )}
          <div className="flex items-center gap-2 pt-1">
            <button type="button" disabled={busy} onClick={() => void save()} className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
              {editingId ? t("luu") : t("themC")}
            </button>
            <button type="button" onClick={closeForm} className="rounded-md border border-slate-200 px-4 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50">{t("huy")}</button>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white">
        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 px-4 py-8 text-center">
            <p className="text-[13px] text-slate-500">{L.empty}</p>
            {canManage && !adding && <button type="button" onClick={startAdd} className={ADD_BTN}>{t("themB", { item: L.item })}</button>}
          </div>
        ) : (
          <table className="w-full">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                <th className="w-[70px] px-4 py-2.5 text-left">{t("thuTu")}</th>
                <th className="px-4 py-2.5 text-left">{L.title}</th>
                <th className="w-[90px] px-4 py-2.5 text-center">{t("khach")}</th>
                <th className="w-[110px] px-4 py-2.5 text-center">{t("trangThai")}</th>
                {canManage && <th className="w-px whitespace-nowrap px-4 py-2.5 text-right">{t("thaoTac")}</th>}
              </tr>
            </thead>
            <tbody>
              {items.map((g, idx) => (
                <tr key={g.id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50/50">
                  <td className="px-4 py-2.5">
                    {canManage ? (
                      <div className="flex gap-0.5 text-slate-500">
                        <button type="button" disabled={busy || idx === 0} onClick={() => move(idx, -1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaLen", { name: g.name })}>↑</button>
                        <button type="button" disabled={busy || idx === items.length - 1} onClick={() => move(idx, 1)} className="rounded px-1 hover:bg-slate-100 disabled:opacity-30" aria-label={t("duaXuong", { name: g.name })}>↓</button>
                      </div>
                    ) : <span className="font-mono text-[12px] text-slate-500">{idx + 1}</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    {hasColor ? (
                      <StatusChip color={g.color} className={g.active ? "" : "line-through opacity-60"}>{g.name}</StatusChip>
                    ) : (
                      <span className={`text-[13px] font-medium ${g.active ? "text-slate-800" : "text-slate-400 line-through"}`}>{g.name}</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-center text-[12px] tabular-nums text-slate-600">{g.customers}</td>
                  <td className="px-4 py-2.5 text-center">
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${g.active ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                      {g.active ? t("dangDung") : t("ngungDung")}
                    </span>
                  </td>
                  {canManage && (
                    <td className="px-4 py-2.5 text-right">
                      {/* OGS-251: "Sửa" + menu "⋯" (Ngừng dùng / Dùng lại, Xoá cuối) — 1 dòng. */}
                      <RowActionsMenu
                        name={g.name}
                        editLabel={t("suaB")}
                        onEdit={() => startEdit(g)}
                        items={[
                          {
                            key: "toggle",
                            label: g.active ? t("ngungDung") : t("dungLai"),
                            icon: g.active ? <EyeOff size={15} /> : <Eye size={15} />,
                            disabled: busy,
                            onSelect: () => void run(() => updateCustomerCatalogItem(kind, g.id, { active: !g.active }), g.active ? t("daNgungDung") : t("daDungLai")),
                          },
                          { key: "delete", label: t("xoa"), icon: <Trash2 size={15} />, danger: true, onSelect: () => setConfirm(g) },
                        ]}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <ConfirmDialog
        open={confirm !== null}
        title={t("xoaB", { item: L.item })}
        description={confirm ? t("xoaMucDangCoKhach", { name: confirm.name }) : undefined}
        confirmLabel={t("xoa")}
        cancelLabel={t("huy")}
        variant="danger"
        onConfirm={() => { const g = confirm; setConfirm(null); if (g) void run(() => deleteCustomerCatalogItem(kind, g.id), t("daXoa")); }}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
