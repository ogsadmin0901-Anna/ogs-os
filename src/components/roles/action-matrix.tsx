"use client";

import { useMemo, useState } from "react";
import { Check, Minus, X } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { globalModuleLabel, globalPermissionLabel, PERMISSION_LABELS_NS } from "@/components/permissions/permission-labels";
import { EXPLICIT_ONLY_PERMISSIONS, PERMISSION_MODULES } from "@/lib/rbac/catalog";
import {
  actionMatrix,
  cellState,
  MATRIX_ACTIONS,
  matrixSubjectValue,
  mergedGrantSet,
  parseMatrixSubject,
  roleGrantSet,
  type MatrixCell,
  type MatrixRole,
} from "@/lib/rbac/action-matrix-model";
import { cn } from "@/lib/utils";

// Bảng quyền 5 cột "module × Xem / Tạo / Sửa / Duyệt / Xuất" (OGS-421, G2): CÁCH HIỆN khác của cùng nguồn quyền với ma trận chi tiết bên
// dưới (role_permission) — không thêm / đổi mã quyền. Xem theo 1 vai trò, hoặc theo 1 người (quyền gộp mọi vai người đó giữ — TASK-0383).
// Chỉ xem: sửa vẫn ở ma trận chi tiết. Luật xếp cột: src/lib/rbac/action-matrix-model.ts.

interface Props {
  roles: readonly (MatrixRole & { name: string })[];
  permissions: readonly { key: string; module: string }[];
  /** Có users.view → thêm lựa chọn "theo người". */
  users: readonly { id: string; name: string; roleIds: readonly string[] }[];
}

const MODULE_ORDER = PERMISSION_MODULES.map((m) => m.key);

export function ActionMatrix({ roles, permissions, users }: Props) {
  const t = useTranslations("components.roles.actionMatrix");
  const tPerm = useTranslations(PERMISSION_LABELS_NS);
  const allKeys = useMemo(() => permissions.map((p) => p.key), [permissions]);
  const [subject, setSubject] = useState<string>(() => (roles[0] ? matrixSubjectValue({ kind: "role", id: roles[0].id }) : ""));

  const options: CustomSelectOption[] = useMemo(
    () => [
      ...roles.map((r) => ({ value: matrixSubjectValue({ kind: "role", id: r.id }), label: r.name, group: t("groupRoles") })),
      ...users.map((u) => ({ value: matrixSubjectValue({ kind: "user", id: u.id }), label: u.name, group: t("groupUsers") })),
    ],
    [roles, users, t],
  );

  const granted = useMemo(() => {
    const s = parseMatrixSubject(subject);
    if (!s) return new Set<string>();
    if (s.kind === "role") {
      const role = roles.find((r) => r.id === s.id);
      return role ? roleGrantSet(role, allKeys, EXPLICIT_ONLY_PERMISSIONS) : new Set<string>();
    }
    const user = users.find((u) => u.id === s.id);
    return user ? mergedGrantSet(user.roleIds, roles, allKeys, EXPLICIT_ONLY_PERMISSIONS) : new Set<string>();
  }, [subject, roles, users, allKeys]);
  const rows = useMemo(() => actionMatrix(permissions, granted, MODULE_ORDER), [permissions, granted]);
  const isUser = parseMatrixSubject(subject)?.kind === "user";

  const detail = (cell: MatrixCell) =>
    cell.keys.map((k) => `${cell.granted.includes(k) ? "✓" : "✗"} ${globalPermissionLabel(tPerm, k)}`).join("\n");

  const renderCell = (cell: MatrixCell) => {
    const state = cellState(cell);
    if (state === "na") {
      return (
        <span className="text-slate-300" title={t("na")}>
          —<span className="sr-only">{t("na")}</span>
        </span>
      );
    }
    const label = state === "full" ? t("full") : state === "partial" ? t("partial", { n: cell.granted.length, total: cell.keys.length }) : t("none");
    return (
      <span
        title={detail(cell)}
        className={cn(
          "inline-flex items-center gap-1 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-medium",
          state === "full" ? "bg-green-50 text-green-700" : state === "partial" ? "bg-amber-50 text-amber-700" : "text-slate-400",
        )}
      >
        {state === "full" ? <Check className="size-3" aria-hidden /> : state === "partial" ? <Minus className="size-3" aria-hidden /> : <X className="size-3" aria-hidden />}
        <span className={state === "none" ? "sr-only" : undefined}>{state === "partial" ? `${cell.granted.length}/${cell.keys.length}` : label}</span>
        {state === "partial" && <span className="sr-only">{label}</span>}
      </span>
    );
  };

  return (
    <section aria-labelledby="action-matrix-heading" className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div className="min-w-0">
          <h2 id="action-matrix-heading" className="text-[13px] font-semibold text-slate-800">
            {t("title")}
          </h2>
          <p className="text-[12px] text-slate-500">{isUser ? t("hintUser") : t("hintRole")}</p>
        </div>
        <div className="w-full sm:w-64">
          <CustomSelect value={subject} onChange={setSubject} options={options} label={t("viewBy")} alwaysSearchable size="sm" />
        </div>
      </div>
      <div className="min-w-0 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[560px] text-[12px]">
          <caption className="sr-only">{t("title")}</caption>
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              <th scope="col" className="px-3 py-2">
                {t("colModule")}
              </th>
              {MATRIX_ACTIONS.map((a) => (
                <th key={a} scope="col" className="px-2 py-2 text-center">
                  {t(`action.${a}`)}
                </th>
              ))}
              <th scope="col" className="px-2 py-2 text-center">
                {t("action.other")}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.module} className="border-b border-slate-50 last:border-0">
                <th scope="row" className="px-3 py-1.5 text-left font-medium text-slate-700">
                  {globalModuleLabel(tPerm, row.module)}
                </th>
                {MATRIX_ACTIONS.map((a) => (
                  <td key={a} className="px-2 py-1.5 text-center">
                    {renderCell(row.cells[a])}
                  </td>
                ))}
                <td className="px-2 py-1.5 text-center">{renderCell(row.other)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-slate-400">{t("legend")}</p>
    </section>
  );
}
