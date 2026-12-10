"use client";

import { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Plus, Trash2, X } from "lucide-react";
import { updateSprint } from "@/actions/sprints";
import { getProducts } from "@/actions/lookups";
import { Input } from "@/components/ui/input";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { actionErrorMessage } from "@/lib/action-error";
import { draftsToGoals, SPRINT_PRODUCT_GOAL_MAX_LENGTH, type SprintProductGoalDraft } from "@/lib/sprint-product-goals";
import { CustomSelect } from "@/components/custom-select";
import { useTranslations } from "next-intl";

// Backlog → "Edit Sprint": tên, ngày, goal chung + "Goal theo sản phẩm" (owner 2026-10-28: "Sprint quản lý goal theo từng
// sản phẩm") — goal của từng sản phẩm hiện ở Calendar → "Theo sản phẩm" những tuần sprint chạy (src/lib/sprint-product-goals.ts).

export interface EditableSprint {
  id: string;
  name: string;
  goal: string | null;
  startDate: Date | string | null;
  endDate: Date | string | null;
  productGoals?: { productId: string; goal: string }[];
}

const toDateInput = (value: Date | string | null) => (value ? new Date(value).toISOString().split("T")[0] : "");

const FIELD_CLASS =
  "w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-[13px] text-slate-700 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-200";

export function SprintEditDialog({ sprint, onClose, onSaved }: { sprint: EditableSprint; onClose: () => void; onSaved: () => void }) {
  const tr = useTranslations("components.spaces.sprintEditDialog");
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  const [name, setName] = useState(sprint.name);
  const [goal, setGoal] = useState(sprint.goal ?? "");
  const [start, setStart] = useState(toDateInput(sprint.startDate));
  const [end, setEnd] = useState(toDateInput(sprint.endDate));
  const [drafts, setDrafts] = useState<SprintProductGoalDraft[]>(() =>
    (sprint.productGoals ?? []).map((g) => ({ key: g.productId, productId: g.productId, goal: g.goal })),
  );
  const [newCount, setNewCount] = useState(0);
  const [products, setProducts] = useState<{ id: string; name: string }[] | null>(null);
  const [productsError, setProductsError] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getProducts()
      .then((rows) => active && setProducts(rows.map((p) => ({ id: p.id, name: p.name }))))
      .catch(() => active && setProductsError(true));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const { goals, errorCode } = draftsToGoals(drafts);
  const error = errorCode ? tr(`error.${errorCode}`) : null;
  const used = new Set(drafts.map((d) => d.productId).filter(Boolean));
  const canAdd = products !== null && used.size < products.length;

  const addRow = () => {
    const free = products?.find((p) => !used.has(p.id));
    setDrafts((d) => [...d, { key: `new-${newCount}`, productId: free?.id ?? "", goal: "" }]);
    setNewCount((n) => n + 1);
  };
  const patchRow = (key: string, patch: Partial<SprintProductGoalDraft>) =>
    setDrafts((d) => d.map((row) => (row.key === key ? { ...row, ...patch } : row)));

  const save = async () => {
    if (saving || error) return;
    setSaving(true);
    try {
      await updateSprint(sprint.id, {
        name,
        goal: goal.trim() || null,
        startDate: start || null,
        endDate: end || null,
        // Chưa tải được danh sách sản phẩm → không đụng goal theo sản phẩm (tránh xoá nhầm).
        ...(products !== null && { productGoals: goals }),
      });
      toast.success(tr("saved"));
      onSaved();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("saveFailed")));
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-slate-900/30" onClick={onClose} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="relative flex max-h-[90vh] w-full max-w-[560px] flex-col rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between px-6 pb-3 pt-5">
          <h2 id={titleId} className="text-[16px] font-bold text-slate-900">{tr("title")}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={tr("close")}
            className="flex h-7 w-7 items-center justify-center rounded-md text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-6 pb-4">
          <div className="space-y-1">
            <label htmlFor={`${titleId}-name`} className="text-[11px] font-medium text-slate-500">{tr("name")}</label>
            <Input id={`${titleId}-name`} value={name} onChange={(e) => setName(e.target.value)} className="h-9 text-[13px]" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor={`${titleId}-start`} className="text-[11px] font-medium text-slate-500">{tr("startDate")}</label>
              <Input id={`${titleId}-start`} type="date" value={start} onChange={(e) => setStart(e.target.value)} className="h-9 text-[13px]" />
            </div>
            <div className="space-y-1">
              <label htmlFor={`${titleId}-end`} className="text-[11px] font-medium text-slate-500">{tr("endDate")}</label>
              <Input id={`${titleId}-end`} type="date" value={end} onChange={(e) => setEnd(e.target.value)} className="h-9 text-[13px]" />
            </div>
          </div>
          <div className="space-y-1">
            <label htmlFor={`${titleId}-goal`} className="text-[11px] font-medium text-slate-500">{tr("sharedGoal")}</label>
            <textarea
              id={`${titleId}-goal`}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              placeholder={tr("goalPlaceholder")}
              rows={4}
              className={`${FIELD_CLASS} resize-y`}
            />
          </div>

          <section aria-labelledby={`${titleId}-products`} className="space-y-2 border-t border-slate-100 pt-3">
            <h3 id={`${titleId}-products`} className="text-[12px] font-semibold text-slate-700">{tr("productGoals")}</h3>
            {productsError && <p role="alert" className="text-[12px] text-red-600">{tr("productsLoadFailed")}</p>}
            {drafts.length === 0 && !productsError && <p className="text-[12px] text-slate-500">{tr("noProductGoals")}</p>}
            <ul className="space-y-2">
              {drafts.map((row, i) => (
                <li key={row.key} className="space-y-1.5 rounded-lg border border-slate-200 p-2.5" data-sprint-product-goal={row.productId || "new"}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      {/* Sản phẩm đã có goal ở dòng khác không chọn lại được (mỗi sản phẩm 1 goal). */}
                      <CustomSelect
                        size="sm"
                        value={row.productId}
                        onChange={(productId) => patchRow(row.key, { productId })}
                        aria-label={tr("goalProduct", { n: i + 1 })}
                        disabled={products === null}
                        placeholder={tr("chooseProduct")}
                        options={(products ?? [])
                          .filter((p) => p.id === row.productId || !used.has(p.id))
                          .map((p) => ({ value: p.id, label: p.name }))}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setDrafts((d) => d.filter((x) => x.key !== row.key))}
                      aria-label={tr("removeGoal", { n: i + 1 })}
                      className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50"
                    >
                      <Trash2 size={15} aria-hidden />
                    </button>
                  </div>
                  <textarea
                    value={row.goal}
                    onChange={(e) => patchRow(row.key, { goal: e.target.value })}
                    aria-label={tr("productGoalText", { n: i + 1 })}
                    placeholder={tr("productGoalPlaceholder")}
                    rows={3}
                    maxLength={SPRINT_PRODUCT_GOAL_MAX_LENGTH}
                    className={`${FIELD_CLASS} resize-y`}
                  />
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={addRow}
              disabled={!canAdd}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-[12px] font-medium text-blue-700 hover:bg-blue-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Plus size={14} aria-hidden />
              {tr("addProductGoal")}
            </button>
          </section>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-3">
          {error && <span role="alert" className="mr-auto text-[12px] font-medium text-rose-700">{error}</span>}
          <button type="button" onClick={onClose} className="rounded-lg border border-slate-200 px-4 py-2 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-50">
            {tr("cancel")}
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || !!error}
            className="rounded-lg bg-blue-600 px-5 py-2 text-[13px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? tr("saving") : tr("save")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
