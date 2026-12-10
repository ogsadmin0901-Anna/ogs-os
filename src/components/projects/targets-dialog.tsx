"use client";

import { useId, useRef, useState } from "react";
import { Plus, X } from "lucide-react";
import { saveProjectTargets } from "@/actions/projects";
import { GoalModal } from "@/components/goals/goal-modal";
import { PROJECT_TARGETS_MAX, type ProjectDetail, type ProjectTargetInput } from "@/lib/projects/types";
import { toCheckInStatus, type ProjectStatus } from "@/lib/projects/check-in";
import { cn } from "@/lib/utils";
import { NumberField } from "./project-fields";
import { TargetStatusSelect } from "./project-status";
import { FOCUS, INPUT, SECONDARY_BUTTON, SMALL_BUTTON, SUBMIT_BUTTON } from "./project-ui";
import { useProjectAction } from "./use-project-action";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// "Sửa chỉ tiêu": các dòng tên · cần đạt · đơn vị (thêm / bỏ dòng, tối đa PROJECT_TARGETS_MAX). Dòng cũ giữ số thực tế đã nhập;
// bỏ dòng cũ = xoá luôn số thực tế. Dòng mới để trống hẳn thì bỏ qua.
// EXC-1828: mỗi dòng có ô "Trạng thái" (điền sẵn trạng thái hiện tại; "Chưa chọn" = giữ trạng thái cũ). Hộp này chỉ mở cho người sửa
// được dự án (canEdit) — saveProjectTargets kiểm lại.

const NAME_MAX = 80;
const UNIT_MAX = 20;

interface Row {
  key: string;
  id?: string;
  name: string;
  unit: string;
  target: number | null;
  /** null = "Chưa chọn" (giữ trạng thái cũ). */
  status: ProjectStatus | null;
}

const isBlank = (r: Row) => !r.id && !r.name.trim() && !r.unit.trim() && r.target === null;
const rowError = (tr: Translate, r: Row): string | null => {
  if (isBlank(r)) return null;
  if (!r.name.trim()) return tr("nhapTenChiTieu");
  if (r.target === null || !(r.target > 0)) return tr("soCanDatPhaiLon");
  return null;
};

export function TargetsDialog({ detail, onClose }: { detail: ProjectDetail; onClose: () => void }) {
  const tr = useTranslations("components.projects.targetsDialog");
  const formId = useId();
  const nextKey = useRef(0);
  const newRow = (): Row => ({ key: `new-${nextKey.current++}`, name: "", unit: "", target: null, status: null });
  const [rows, setRows] = useState<Row[]>(() =>
    detail.targets.length > 0
      ? detail.targets.map((t) => ({ key: t.id, id: t.id, name: t.name, unit: t.unit, target: t.target, status: toCheckInStatus(t.status) }))
      : [{ key: "new-first", name: "", unit: "", target: null, status: null }],
  );
  // Chỉ tiêu lúc mở hộp — chỉ xoá dòng người sửa đã thấy rồi bỏ đi (dòng người khác vừa thêm giữ lại — saveProjectTargets).
  const [baseIds] = useState(() => detail.targets.map((t) => t.id));
  const [showErrors, setShowErrors] = useState(false);
  const { busy, run } = useProjectAction();
  const kept = new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
  const removedWithActual = detail.targets.filter((t) => !kept.has(t.id) && t.actual !== null).length;
  const hasErrors = rows.some((r) => rowError(tr, r) !== null);
  const atMax = rows.length >= PROJECT_TARGETS_MAX;

  const patch = (key: string, change: Partial<Row>) => setRows((prev) => prev.map((r) => (r.key === key ? { ...r, ...change } : r)));
  const remove = (key: string) => setRows((prev) => prev.filter((r) => r.key !== key));
  const add = () => {
    if (!atMax) setRows((prev) => [...prev, newRow()]);
  };

  const close = () => {
    if (!busy) onClose();
  };
  const save = async () => {
    if (busy) return;
    if (hasErrors) {
      setShowErrors(true);
      return;
    }
    const targets: ProjectTargetInput[] = rows
      .filter((r) => !isBlank(r))
      .map((r) => ({
        ...(r.id ? { id: r.id } : {}),
        name: r.name.trim(),
        unit: r.unit.trim(),
        target: r.target ?? 0,
        ...(r.status ? { status: r.status } : {}),
      }));
    const ok = await run(() => saveProjectTargets({ projectId: detail.id, targets, baseIds }), { ok: tr("daLuuChiTieu"), fail: tr("khongLuuDuocChiTieu") });
    if (ok) onClose();
  };

  return (
    <GoalModal
      open
      title={tr("suaChiTieu")}
      subtitle={tr("cacConSoDuAn")}
      onClose={close}
      width="max-w-3xl"
      footer={
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={close} className={SECONDARY_BUTTON}>
            {tr("huy")}
          </button>
          <button type="submit" form={formId} disabled={busy} className={SUBMIT_BUTTON}>
            {busy ? tr("dangLuu") : tr("luuChiTieu")}
          </button>
        </div>
      }
    >
      <form
        id={formId}
        data-targets-form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {rows.length > 0 && (
          <div aria-hidden className="hidden grid-cols-[minmax(0,1fr)_130px_96px_150px_32px] gap-2 px-0.5 text-[12px] font-semibold text-slate-600 sm:grid">
            <span>{tr("tenChiTieu")}</span>
            <span className="text-right">{tr("canDat")}</span>
            <span>{tr("donVi")}</span>
            <span>{tr("trangThai")}</span>
            <span />
          </div>
        )}
        <ol className="space-y-2.5 sm:space-y-2">
          {rows.map((r, i) => {
            const error = showErrors ? rowError(tr, r) : null;
            const n = i + 1;
            return (
              <li key={r.key} data-target-edit-row className="rounded-lg border border-slate-200 p-2.5 sm:border-0 sm:p-0">
                <div className="grid grid-cols-[minmax(0,1fr)_110px_32px] gap-2 sm:grid-cols-[minmax(0,1fr)_130px_96px_150px_32px]">
                  <input
                    aria-label={tr("tenChiTieu2", { n })}
                    maxLength={NAME_MAX}
                    value={r.name}
                    autoFocus={i === rows.length - 1 && !r.id}
                    aria-invalid={(error !== null && !r.name.trim()) || undefined}
                    onChange={(e) => patch(r.key, { name: e.target.value })}
                    placeholder={tr("vDNguoiDangKy")}
                    className={cn(INPUT, "col-span-3 sm:col-span-1")}
                  />
                  <NumberField
                    aria-label={tr("soCanDat", { n })}
                    value={r.target}
                    onChange={(v) => patch(r.key, { target: v })}
                    invalid={error !== null && !!r.name.trim()}
                    placeholder="300"
                    className="col-span-1"
                  />
                  <input
                    aria-label={tr("donVi2", { n })}
                    maxLength={UNIT_MAX}
                    value={r.unit}
                    onChange={(e) => patch(r.key, { unit: e.target.value })}
                    placeholder={tr("nguoiD")}
                    className={INPUT}
                  />
                  {/* Màn hẹp: ô trạng thái xuống 1 dòng riêng dưới cùng, nút bỏ giữ ở hàng trên. */}
                  <div data-target-status-field className="order-last col-span-3 flex items-center gap-2 sm:order-none sm:col-span-1 sm:block sm:py-0.5">
                    <span className="shrink-0 text-[12px] font-medium text-slate-600 sm:hidden">{tr("trangThai")}</span>
                    <div className="min-w-0 flex-1">
                      <TargetStatusSelect value={r.status} onChange={(status) => patch(r.key, { status })} targetName={r.name.trim() || tr("chiTieu", { n })} />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => remove(r.key)}
                    aria-label={tr("boChiTieu", { value: r.name.trim() || n })}
                    className={cn("flex h-9 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800", FOCUS)}
                  >
                    <X size={15} aria-hidden />
                  </button>
                </div>
                {error && (
                  <p role="alert" className="mt-1 text-[12px] font-medium text-rose-700">
                    {error}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
        {rows.length === 0 && <p className="rounded-lg bg-slate-50 px-3 py-2.5 text-[13px] text-slate-600">{tr("duAnSeKhongCon")}</p>}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" onClick={add} disabled={atMax} className={cn(SMALL_BUTTON, "-ml-2.5 text-blue-700 hover:bg-blue-50")}>
            <Plus size={14} aria-hidden />
            {tr("themChiTieu")}
          </button>
          <p className="text-[12px] text-slate-500">
            {atMax ? tr("toiDaChiTieu", { PROJECT_TARGETS_MAX }) : tr("chiTieu2", { length: rows.length, PROJECT_TARGETS_MAX })}
          </p>
        </div>
        {removedWithActual > 0 && (
          <p role="status" className="rounded-lg bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
            {tr("chiTieuDaBoSe")}
          </p>
        )}
      </form>
    </GoalModal>
  );
}
