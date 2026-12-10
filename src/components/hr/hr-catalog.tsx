"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { CustomSelect } from "@/components/custom-select";
import { Field, HrModal, inputClass } from "@/components/hr/hr-ui";
import { createCatalogItem, deleteCatalogItem, setCatalogItemActive, updateCatalogItem } from "@/actions/hr-catalog";
import { actionErrorMessage } from "@/lib/action-error";
import { flattenTree, VISIBLE_CATALOG_KINDS, withDescendants, type CatalogKind } from "@/lib/hr/hr-model";
import { employeeTypeLabel, toHrLocale } from "@/lib/hr/hr-i18n";
import type { CatalogOption, CatalogOptions } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";
import { useLocale, useTranslations } from "next-intl";

// S6 — Danh mục Nhân sự (OGS-13, chỉ hr.manage). Thêm / sửa / bật-tắt "Ngừng sử dụng"; nút Xoá chỉ bật khi mục chưa được dùng
// (server từ chối lại nếu gọi thẳng). Phòng ban KHÔNG hiện / không gửi trưởng phòng (OGS-95, CEO bỏ chữ "Trưởng phòng" trên giao
// diện): lưu form giữ nguyên headEmployeeId trong DB; đổi người thì sửa dữ liệu. Chức danh có ô Phòng ban (OGS-89, không bắt buộc); thẻ
// Loại nhân sự (OGS-89) — 4 tên nạp sẵn hiện theo ngôn ngữ, kèm tên gốc khi khác.

interface Draft {
  id: string | null;
  name: string;
  sortOrder: string;
  parentId: string;
  rank: string;
  /** Chức danh: phòng ban (OGS-89). */
  departmentId: string;
}

const NONE = "";

export function HrCatalog({
  catalogs,
  usage,
}: {
  catalogs: CatalogOptions;
  usage: Record<CatalogKind, Record<string, number>>;
}) {
  const tlHrMsg = useTranslations("common.hrMsg");
  const tlHrCatalog = useTranslations("common.hrCatalog");
  const t = useTranslations("components.hr.hrCatalog");
  const th = useTranslations("common.hrText");
  const locale = toHrLocale(useLocale());
  const router = useRouter();
  const kindLabel = (k: CatalogKind) => tlHrCatalog(k);
  const itemLabel = (k: CatalogKind, name: string) => (k === "employeeType" ? employeeTypeLabel(name, locale) : name);
  const [kind, setKind] = useState<CatalogKind>("department");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CatalogOption | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const items = catalogs[kind];
  const rows = useMemo(
    () => (kind === "department" ? flattenTree(items.map((i) => ({ ...i, parentId: i.parentId ?? null }))) : items.map((i) => ({ ...i, depth: 0 }))),
    [items, kind],
  );
  const parentName = (id: string | null) => (id ? (catalogs.department.find((d) => d.id === id)?.name ?? null) : null);

  // Phòng ban của chức danh (OGS-89): phòng đang dùng; phòng đã ngừng chỉ hiện khi chức danh đang gắn sẵn.
  const titleDepartmentOptions = useMemo(() => {
    if (kind !== "jobTitle" || !draft) return [];
    const keep = draft.id ? (catalogs.jobTitle.find((j) => j.id === draft.id)?.departmentId ?? null) : null;
    const allowed = catalogs.department.filter((d) => d.isActive || d.id === keep);
    return [
      { value: NONE, label: th("titleDepartmentNone") },
      ...flattenTree(allowed.map((d) => ({ ...d, parentId: d.parentId ?? null }))).map((d) => ({
        value: d.id,
        label: d.isActive ? d.name : t("ngungSuDung", { name: d.name }),
        depth: d.depth || undefined,
      })),
    ];
  }, [catalogs.department, catalogs.jobTitle, draft, kind, t, th]);

  // Phòng cha chọn được: không phải chính nó / phòng con của nó; phòng ngừng chỉ hiện khi đang là cha hiện tại.
  const parentOptions = useMemo(() => {
    if (kind !== "department" || !draft) return [];
    const parentOf = new Map(catalogs.department.map((d) => [d.id, d.parentId ?? null]));
    const blocked = draft.id ? withDescendants([draft.id], parentOf) : new Set<string>();
    const allowed = catalogs.department.filter((d) => !blocked.has(d.id) && (d.isActive || d.id === draft.parentId));
    return [
      { value: NONE, label: t("khongCoPhongGoc") },
      ...flattenTree(allowed.map((d) => ({ ...d, parentId: d.parentId ?? null }))).map((d) => ({
        value: d.id,
        label: d.isActive ? d.name : t("ngungSuDung", { name: d.name }),
        depth: d.depth || undefined,
      })),
    ];
  }, [catalogs.department, draft, kind, t]);

  function openCreate() {
    setError(null);
    setDraft({
      id: null,
      name: "",
      sortOrder: String(items.length),
      parentId: NONE,
      rank: String(items.length + 1),
      departmentId: NONE,
    });
  }
  function openEdit(item: CatalogOption) {
    setError(null);
    setDraft({
      id: item.id,
      name: item.name,
      sortOrder: String(item.sortOrder),
      parentId: item.parentId ?? NONE,
      rank: String(item.rank ?? 0),
      departmentId: item.departmentId ?? NONE,
    });
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      setError(t("nhapTen"));
      return;
    }
    const sortOrder = Number.parseInt(draft.sortOrder || "0", 10);
    const rank = Number.parseInt(draft.rank || "0", 10);
    if (!Number.isFinite(sortOrder) || sortOrder < 0) {
      setError(t("thuTuPhaiLaSo"));
      return;
    }
    if (kind === "level" && !Number.isFinite(rank)) {
      setError(t("thuHangPhaiLaSo"));
      return;
    }
    const input = {
      name: draft.name,
      sortOrder,
      ...(kind === "department" ? { parentId: draft.parentId || null } : {}),
      ...(kind === "level" ? { rank } : {}),
      ...(kind === "jobTitle" ? { departmentId: draft.departmentId || null } : {}),
    };
    setSaving(true);
    setError(null);
    try {
      if (draft.id) await updateCatalogItem(kind, draft.id, input);
      else await createCatalogItem(kind, input);
      toast.success(draft.id ? t("daLuu") : t("daThem", { value: kindLabel(kind).toLowerCase() }));
      setDraft(null);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(item: CatalogOption) {
    setBusyId(item.id);
    try {
      await setCatalogItemActive(kind, item.id, !item.isActive);
      const name = itemLabel(kind, item.name);
      toast.success(item.isActive ? t("daNgungSuDung", { name }) : t("daDungLai", { name }));
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongDoiDuocTrangThai")));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setBusyId(deleting.id);
    try {
      await deleteCatalogItem(kind, deleting.id);
      toast.success(t("daXoa", { name: deleting.name }));
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongXoaDuoc")));
      setDeleting(null);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={t("danhMuc")} className="flex flex-wrap gap-1">
        {VISIBLE_CATALOG_KINDS.map((k) => (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
              kind === k ? "bg-blue-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50",
            )}
          >
            {kindLabel(k)}
            <span className={cn("ml-1.5 text-[11px]", kind === k ? "text-blue-100" : "text-slate-400")}>{catalogs[k].length}</span>
          </button>
        ))}
      </div>

      <div className="rounded-xl border border-slate-200/70 bg-white">
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
          <div>
            <h2 className="text-[14px] font-semibold text-slate-900">{kindLabel(kind)}</h2>
            <p className="text-[12px] text-slate-500">
              {t("mucDaNgungKhongHien", { value: kind === "department"
                ? t("dangCayChonPhongCha")
                : kind === "level"
                  ? t("thuHangNhoDungTruoc")
                  : kind === "jobTitle"
                    ? th("jobTitleCatalogHint")
                    : kind === "employeeType"
                      ? `${th("employeeTypeCatalogHint")} `
                      : "" })}
            </p>
          </div>
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-3.5" aria-hidden /> {t("them")}
          </Button>
        </div>

        {rows.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px] text-slate-500">
            {t("chuaCoNao", { value: kindLabel(kind).toLowerCase() })}
            <button type="button" onClick={openCreate} className="text-blue-600 hover:underline">
              {t("themMucDauTien")}
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2">{t("ten")}</th>
                  {kind === "department" && <th className="px-3 py-2">{t("phongCha")}</th>}
                  {kind === "jobTitle" && <th className="px-3 py-2">{th("titleDepartment")}</th>}
                  {kind === "level" && <th className="px-3 py-2">{t("thuHang")}</th>}
                  <th className="px-3 py-2">{t("dangDungO")}</th>
                  <th className="px-3 py-2">{t("suDung")}</th>
                  <th className="px-3 py-2 text-right" aria-label={t("thaoTac")} />
                </tr>
              </thead>
              <tbody>
                {rows.map((item) => {
                  const used = usage[kind][item.id] ?? 0;
                  return (
                    <tr key={item.id} className={cn("border-b border-slate-50 last:border-0", !item.isActive && "bg-slate-50/60")}>
                      <td className="px-4 py-2">
                        <span style={{ paddingLeft: item.depth * 18 }} className={cn("inline-flex items-center gap-1.5", !item.isActive && "text-slate-400")}>
                          {item.depth > 0 && <span className="text-slate-300">└</span>}
                          <span className="font-medium">{itemLabel(kind, item.name)}</span>
                          {itemLabel(kind, item.name) !== item.name && <span className="text-[12px] text-slate-400">({item.name})</span>}
                          {!item.isActive && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{t("ngungSuDung2")}</span>}
                        </span>
                      </td>
                      {kind === "department" && <td className="px-3 py-2 text-slate-600">{parentName(item.parentId) ?? "—"}</td>}
                      {kind === "jobTitle" && <td className="px-3 py-2 text-slate-600">{parentName(item.departmentId) ?? "—"}</td>}
                      {kind === "level" && <td className="px-3 py-2 text-slate-600">{item.rank ?? 0}</td>}
                      <td className="px-3 py-2 text-slate-600">{used > 0 ? t("cho", { used }) : t("chuaDung")}</td>
                      <td className="px-3 py-2">
                        <Switch
                          checked={item.isActive}
                          onChange={() => void toggleActive(item)}
                          disabled={busyId === item.id}
                          aria-label={item.isActive ? t("ngungSuDung3", { name: item.name }) : t("dungLai", { name: item.name })}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          aria-label={t("sua", { name: item.name })}
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(item)}
                          disabled={used > 0 || busyId === item.id}
                          title={used > 0 ? tlHrMsg("itemInUse") : t("xoa", { name: item.name })}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                          aria-label={t("xoa", { name: item.name })}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                        {used > 0 && <div className="text-[11px] text-slate-400">{tlHrMsg("itemInUse")}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <HrModal
        open={!!draft}
        title={`${draft?.id ? t("sua2") : t("them")} ${kindLabel(kind).toLowerCase()}`}
        onClose={() => setDraft(null)}
        busy={saving}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              {t("huy")}
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? t("dangLuu") : t("luu")}
            </Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-3">
            <Field label={t("ten")} required htmlFor="catalog-name">
              <input
                id="catalog-name"
                className={inputClass}
                value={draft.name}
                maxLength={120}
                autoFocus
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") void handleSave();
                }}
              />
            </Field>
            {kind === "jobTitle" && (
              <Field label={th("titleDepartment")} hint={th("titleDepartmentHint")}>
                <CustomSelect
                  value={draft.departmentId}
                  onChange={(v) => setDraft({ ...draft, departmentId: v })}
                  options={titleDepartmentOptions}
                  alwaysSearchable
                  emptyText={th("noDepartmentFound")}
                  aria-label={th("titleDepartment")}
                />
              </Field>
            )}
            {kind === "department" && (
              <Field label={t("phongCha")}>
                <CustomSelect value={draft.parentId} onChange={(v) => setDraft({ ...draft, parentId: v })} options={parentOptions} aria-label={t("phongCha")} />
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              {kind === "level" && (
                <Field label={t("thuHang")} htmlFor="catalog-rank" hint={t("soNhoDungTruoc")}>
                  <input id="catalog-rank" type="number" inputMode="decimal" className={inputClass} value={draft.rank} onChange={(e) => setDraft({ ...draft, rank: e.target.value })} />
                </Field>
              )}
              <Field label={t("thuTuHienThi")} htmlFor="catalog-order">
                <input id="catalog-order" type="number" inputMode="decimal" min={0} className={inputClass} value={draft.sortOrder} onChange={(e) => setDraft({ ...draft, sortOrder: e.target.value })} />
              </Field>
            </div>
            {error && (
              <p className="text-[12px] text-red-600" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </HrModal>

      <ConfirmDialog
        open={!!deleting}
        title={t("xoa2", { value: deleting?.name ?? "" })}
        description={t("mucChuaDuocDungO")}
        confirmLabel={t("xoa3")}
        cancelLabel={t("huy")}
        variant="danger"
        busy={!!deleting && busyId === deleting.id}
        busyLabel={t("dangXoa")}
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
