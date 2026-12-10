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
import { CATALOG_KINDS, CATALOG_LABEL, flattenTree, HR_MSG, withDescendants, type CatalogKind } from "@/lib/hr/hr-model";
import { headLabel } from "@/lib/hr/org-model";
import { employeeTypeLabel, hrText, type HrLocale } from "@/lib/hr/hr-i18n";
import type { CatalogOption, CatalogOptions, EmployeePickOption } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";

// S6 — Danh mục Nhân sự (OGS-13, chỉ hr.manage). Thêm / sửa / bật-tắt "Ngừng sử dụng"; nút Xoá chỉ bật khi mục chưa được dùng
// (server từ chối lại nếu gọi thẳng). Phòng ban có ô Trưởng phòng (OGS-21): chỉ chọn mới NV chưa nghỉ việc, cho phép bỏ trống;
// người chưa thuộc phòng được server tự thêm vào phòng dạng kiêm nhiệm. Chức danh có ô Phòng ban (OGS-89, không bắt buộc); thẻ
// Loại nhân sự (OGS-89) — 4 tên nạp sẵn hiện theo ngôn ngữ, kèm tên gốc khi khác.

interface Draft {
  id: string | null;
  name: string;
  sortOrder: string;
  parentId: string;
  rank: string;
  headEmployeeId: string;
  /** Chức danh: phòng ban (OGS-89). */
  departmentId: string;
}

const NONE = "";

export function HrCatalog({
  catalogs,
  usage,
  people,
  locale = "vi",
}: {
  catalogs: CatalogOptions;
  usage: Record<CatalogKind, Record<string, number>>;
  people: EmployeePickOption[];
  locale?: HrLocale;
}) {
  const router = useRouter();
  const t = useMemo(() => hrText(locale), [locale]);
  const kindLabel = (k: CatalogKind) => (k === "employeeType" ? t("employeeType") : CATALOG_LABEL[k]);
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
      { value: NONE, label: t("titleDepartmentNone") },
      ...flattenTree(allowed.map((d) => ({ ...d, parentId: d.parentId ?? null }))).map((d) => ({
        value: d.id,
        label: d.isActive ? d.name : `${d.name} (ngừng sử dụng)`,
        depth: d.depth || undefined,
      })),
    ];
  }, [catalogs.department, catalogs.jobTitle, draft, kind, t]);
  const peopleById = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  // Trưởng phòng chọn được: NV chưa nghỉ việc; người đang giữ chức (kể cả đã nghỉ) vẫn hiện để giữ nguyên.
  const headOptions = useMemo(() => {
    if (kind !== "department" || !draft) return [];
    const keep = draft.id ? (catalogs.department.find((d) => d.id === draft.id)?.headEmployeeId ?? null) : null;
    return [
      { value: NONE, label: "— Chưa có trưởng phòng —" },
      ...people
        .filter((p) => p.status !== "RESIGNED" || p.id === keep)
        .map((p) => ({ value: p.id, label: headLabel(p) + (p.code ? ` (${p.code})` : "") })),
    ];
  }, [catalogs.department, draft, kind, people]);

  // Phòng cha chọn được: không phải chính nó / phòng con của nó; phòng ngừng chỉ hiện khi đang là cha hiện tại.
  const parentOptions = useMemo(() => {
    if (kind !== "department" || !draft) return [];
    const parentOf = new Map(catalogs.department.map((d) => [d.id, d.parentId ?? null]));
    const blocked = draft.id ? withDescendants([draft.id], parentOf) : new Set<string>();
    const allowed = catalogs.department.filter((d) => !blocked.has(d.id) && (d.isActive || d.id === draft.parentId));
    return [
      { value: NONE, label: "— Không có (phòng gốc) —" },
      ...flattenTree(allowed.map((d) => ({ ...d, parentId: d.parentId ?? null }))).map((d) => ({
        value: d.id,
        label: d.isActive ? d.name : `${d.name} (ngừng sử dụng)`,
        depth: d.depth || undefined,
      })),
    ];
  }, [catalogs.department, draft, kind]);

  function openCreate() {
    setError(null);
    setDraft({
      id: null,
      name: "",
      sortOrder: String(items.length),
      parentId: NONE,
      rank: String(items.length + 1),
      headEmployeeId: NONE,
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
      headEmployeeId: item.headEmployeeId ?? NONE,
      departmentId: item.departmentId ?? NONE,
    });
  }

  async function handleSave() {
    if (!draft) return;
    if (!draft.name.trim()) {
      setError("Nhập tên");
      return;
    }
    const sortOrder = Number.parseInt(draft.sortOrder || "0", 10);
    const rank = Number.parseInt(draft.rank || "0", 10);
    if (!Number.isFinite(sortOrder) || sortOrder < 0) {
      setError("Thứ tự phải là số từ 0 trở lên");
      return;
    }
    if (kind === "level" && !Number.isFinite(rank)) {
      setError("Thứ hạng phải là số");
      return;
    }
    const input = {
      name: draft.name,
      sortOrder,
      ...(kind === "department" ? { parentId: draft.parentId || null, headEmployeeId: draft.headEmployeeId || null } : {}),
      ...(kind === "level" ? { rank } : {}),
      ...(kind === "jobTitle" ? { departmentId: draft.departmentId || null } : {}),
    };
    setSaving(true);
    setError(null);
    try {
      if (draft.id) await updateCatalogItem(kind, draft.id, input);
      else await createCatalogItem(kind, input);
      toast.success(draft.id ? "Đã lưu" : `Đã thêm ${kindLabel(kind).toLowerCase()}`);
      setDraft(null);
      router.refresh();
    } catch (err) {
      setError(actionErrorMessage(err, "Không lưu được"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleActive(item: CatalogOption) {
    setBusyId(item.id);
    try {
      await setCatalogItemActive(kind, item.id, !item.isActive);
      const name = itemLabel(kind, item.name);
      toast.success(item.isActive ? `Đã ngừng sử dụng "${name}"` : `Đã dùng lại "${name}"`);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không đổi được trạng thái"));
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setBusyId(deleting.id);
    try {
      await deleteCatalogItem(kind, deleting.id);
      toast.success(`Đã xoá "${deleting.name}"`);
      setDeleting(null);
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được"));
      setDeleting(null);
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Danh mục" className="flex flex-wrap gap-1">
        {CATALOG_KINDS.map((k) => (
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
              {kind === "department"
                ? "Dạng cây — chọn phòng cha khi thêm / sửa. "
                : kind === "level"
                  ? "Thứ hạng nhỏ đứng trước. "
                  : kind === "scope"
                    ? "Phạm vi việc trong phân công (vd Vận hành, Quảng cáo, CSKH). "
                    : kind === "jobTitle"
                      ? t("jobTitleCatalogHint")
                      : kind === "employeeType"
                        ? `${t("employeeTypeCatalogHint")} `
                        : ""}
              Mục đã ngừng không hiện khi chọn mới; hồ sơ đang dùng vẫn hiển thị bình thường.
            </p>
          </div>
          <Button size="sm" onClick={openCreate}>
            <Plus className="size-3.5" aria-hidden /> Thêm
          </Button>
        </div>

        {rows.length === 0 ? (
          <div className="px-4 py-10 text-center text-[13px] text-slate-500">
            Chưa có {kindLabel(kind).toLowerCase()} nào.{" "}
            <button type="button" onClick={openCreate} className="text-blue-600 hover:underline">
              Thêm mục đầu tiên
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-[13px]">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-2">Tên</th>
                  {kind === "department" && <th className="px-3 py-2">Phòng cha</th>}
                  {kind === "department" && <th className="px-3 py-2">Trưởng phòng</th>}
                  {kind === "jobTitle" && <th className="px-3 py-2">{t("titleDepartment")}</th>}
                  {kind === "level" && <th className="px-3 py-2">Thứ hạng</th>}
                  <th className="px-3 py-2">Đang dùng ở</th>
                  <th className="px-3 py-2">Sử dụng</th>
                  <th className="px-3 py-2 text-right" aria-label="Thao tác" />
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
                          {!item.isActive && <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">Ngừng sử dụng</span>}
                        </span>
                      </td>
                      {kind === "department" && <td className="px-3 py-2 text-slate-600">{parentName(item.parentId) ?? "—"}</td>}
                      {kind === "department" && (
                        <td className="px-3 py-2 text-slate-600">
                          {item.headEmployeeId ? headLabel(peopleById.get(item.headEmployeeId) ?? { fullName: "?", status: "ACTIVE" }) : "—"}
                        </td>
                      )}
                      {kind === "jobTitle" && <td className="px-3 py-2 text-slate-600">{parentName(item.departmentId) ?? "—"}</td>}
                      {kind === "level" && <td className="px-3 py-2 text-slate-600">{item.rank ?? 0}</td>}
                      <td className="px-3 py-2 text-slate-600">{used > 0 ? `${used} chỗ` : "Chưa dùng"}</td>
                      <td className="px-3 py-2">
                        <Switch
                          checked={item.isActive}
                          onChange={() => void toggleActive(item)}
                          disabled={busyId === item.id}
                          aria-label={item.isActive ? `Ngừng sử dụng ${item.name}` : `Dùng lại ${item.name}`}
                        />
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                          aria-label={`Sửa ${item.name}`}
                        >
                          <Pencil className="size-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleting(item)}
                          disabled={used > 0 || busyId === item.id}
                          title={used > 0 ? HR_MSG.itemInUse : `Xoá ${item.name}`}
                          className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                          aria-label={`Xoá ${item.name}`}
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                        {used > 0 && <div className="text-[11px] text-slate-400">{HR_MSG.itemInUse}</div>}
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
        title={`${draft?.id ? "Sửa" : "Thêm"} ${kindLabel(kind).toLowerCase()}`}
        onClose={() => setDraft(null)}
        busy={saving}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              Huỷ
            </Button>
            <Button size="sm" onClick={handleSave} disabled={saving}>
              {saving ? "Đang lưu…" : "Lưu"}
            </Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-3">
            <Field label="Tên" required htmlFor="catalog-name">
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
              <Field label={t("titleDepartment")} hint={t("titleDepartmentHint")}>
                <CustomSelect
                  value={draft.departmentId}
                  onChange={(v) => setDraft({ ...draft, departmentId: v })}
                  options={titleDepartmentOptions}
                  alwaysSearchable
                  emptyText="Không tìm thấy phòng ban"
                  aria-label={t("titleDepartment")}
                />
              </Field>
            )}
            {kind === "department" && (
              <Field label="Phòng cha">
                <CustomSelect value={draft.parentId} onChange={(v) => setDraft({ ...draft, parentId: v })} options={parentOptions} aria-label="Phòng cha" />
              </Field>
            )}
            {kind === "department" && (
              <Field label="Trưởng phòng" hint="Người chưa thuộc phòng sẽ được thêm vào phòng dạng kiêm nhiệm">
                <CustomSelect
                  value={draft.headEmployeeId}
                  onChange={(v) => setDraft({ ...draft, headEmployeeId: v })}
                  options={headOptions}
                  alwaysSearchable
                  emptyText="Không tìm thấy nhân viên"
                  aria-label="Trưởng phòng"
                />
              </Field>
            )}
            <div className="grid grid-cols-2 gap-3">
              {kind === "level" && (
                <Field label="Thứ hạng" htmlFor="catalog-rank" hint="Số nhỏ đứng trước">
                  <input id="catalog-rank" type="number" inputMode="decimal" className={inputClass} value={draft.rank} onChange={(e) => setDraft({ ...draft, rank: e.target.value })} />
                </Field>
              )}
              <Field label="Thứ tự hiển thị" htmlFor="catalog-order">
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
        title={`Xoá "${deleting?.name ?? ""}"?`}
        description="Mục chưa được dùng ở hồ sơ hay phân công nào. Xoá xong không khôi phục được."
        confirmLabel="Xoá"
        cancelLabel="Huỷ"
        variant="danger"
        busy={!!deleting && busyId === deleting.id}
        busyLabel="Đang xoá…"
        onConfirm={handleDelete}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}
