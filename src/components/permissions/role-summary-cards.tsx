"use client";

import { Lock } from "lucide-react";
import { allRowKeys, effectivePermissions, summarizeRole, type MatrixGroup, type MatrixRules, type SummaryOptions } from "./matrix-model";
import type { MatrixRoleColumn } from "./permission-matrix";
import { useTranslations } from "next-intl";

interface RoleSummaryCardsProps {
  roles: MatrixRoleColumn[];
  groups: MatrixGroup[];
  rules: MatrixRules;
  current: (roleKey: string) => readonly string[];
  dirtyRoles: ReadonlySet<string>;
  highlights: SummaryOptions["highlights"];
  noun?: string;
  extra?: SummaryOptions["extra"];
  /** Key các nhóm hiện thanh đếm (ít nhóm — space); bỏ trống (toàn app, nhiều module) → chỉ hiện tổng số quyền. */
  meterGroups?: readonly string[];
  /** Có → bấm vào bất kỳ chỗ nào trên thẻ (hoặc Enter / Space) mở chi tiết vai trò (OGS-127). */
  onSelect?: (roleKey: string) => void;
  /** Thẻ đang mở chi tiết (viền đậm). */
  selectedKey?: string | null;
}

/**
 * Thẻ tóm tắt từng vai trò ở đầu ma trận — đọc nhanh "vai trò này làm được gì" mà không dò cả cột. Đọc theo bản NHÁP:
 * đổi ô là câu tóm tắt đổi theo.
 */
export function RoleSummaryCards({ roles, groups, rules, current, dirtyRoles, highlights, noun, extra, meterGroups, onSelect, selectedKey }: RoleSummaryCardsProps) {
  const tMatrixModel = useTranslations("components.permissions.matrixModel");
  const t = useTranslations("components.permissions.roleSummaryCards");
  const candidates = allRowKeys(groups);
  const allKeys = new Set(candidates);
  return (
    <ul
      aria-label={t("tomTatVaiTro")}
      className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 sm:mx-0 sm:grid sm:grid-cols-[repeat(auto-fill,minmax(176px,1fr))] sm:overflow-visible sm:px-0 sm:pb-0"
    >
      {roles.map((role) => {
        const effective = role.locked ? allKeys : effectivePermissions(current(role.key), rules, candidates);
        const summary = summarizeRole(tMatrixModel, effective, groups, { highlights, locked: role.locked, noun, extra });
        const selected = selectedKey === role.key;
        // Cả thẻ bấm được (li role="button" — thẻ có <p> / <dl> nên không bọc trong <button>).
        const clickable = onSelect
          ? {
              role: "button" as const,
              tabIndex: 0,
              "aria-label": t("moChiTietRole", { name: role.name }),
              "aria-pressed": selected,
              onClick: () => onSelect(role.key),
              onKeyDown: (e: React.KeyboardEvent<HTMLLIElement>) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelect(role.key);
                }
              },
            }
          : { "aria-label": t("tomTat", { name: role.name }) };
        return (
          <li
            key={role.key}
            {...clickable}
            className={`w-[220px] shrink-0 snap-start rounded-lg border bg-white px-3 py-2.5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:w-auto ${
              onSelect
                ? "cursor-pointer transition-[border-color,box-shadow,background-color] hover:border-blue-300 hover:bg-blue-50/30 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-500"
                : ""
            } ${selected ? "border-blue-400 ring-1 ring-blue-400" : "border-slate-200"}`}
          >
            <div className="flex items-center gap-1.5">
              <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${role.color.dot}`} />
              {role.locked && <Lock className="h-3 w-3 shrink-0 text-slate-500" aria-hidden />}
              <span className="truncate text-[13px] font-semibold text-slate-800" title={role.name}>
                {role.name}
              </span>
              {dirtyRoles.has(role.key) && (
                <span className="ml-auto shrink-0 rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-semibold text-amber-800">{t("chuaLuu")}</span>
              )}
            </div>
            <p className="mt-0.5 text-[12px] text-slate-500">{role.subtitle}</p>
            <p className="mt-1.5 text-[12px] leading-snug text-slate-700">{summary.phrases.join(" · ")}</p>
            {meterGroups ? (
              <dl className="mt-2 space-y-1">
                {summary.groups
                  .filter((group) => meterGroups.includes(group.key))
                  .map((group) => (
                    <div key={group.key} className="flex items-center gap-2 text-[11px]">
                      <dt className="w-[64px] shrink-0 truncate text-slate-500" title={group.label}>
                        {group.label}
                      </dt>
                      <dd className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="h-1 min-w-0 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                          <span
                            className={`block h-full rounded-full ${role.color.dot}`}
                            style={{ width: `${group.total ? Math.round((group.granted / group.total) * 100) : 0}%` }}
                          />
                        </span>
                        <span className="w-9 shrink-0 text-right font-medium tabular-nums text-slate-600">
                          {group.granted}/{group.total}
                        </span>
                      </dd>
                    </div>
                  ))}
              </dl>
            ) : (
              <p className="mt-1.5 text-[11px] text-slate-500">
                <span className="font-medium tabular-nums text-slate-600">
                  {summary.granted}/{summary.total}
                </span>{t("quyen")}
              </p>
            )}
          </li>
        );
      })}
    </ul>
  );
}
