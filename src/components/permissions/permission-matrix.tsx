"use client";

import { Fragment, useMemo, useState, type ComponentType, type ReactNode } from "react";
import { ChevronDown, Lock, Search, X } from "lucide-react";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { CheckCell, LevelPicker, type CheckState } from "./matrix-cells";
import {
  allRowKeys,
  cellChanged,
  cellValue,
  effectivePermissions,
  groupTally,
  normalizeSearch,
  pairLevel,
  rowLocked,
  rowMatches,
  setGroup,
  setPairLevel,
  toggleSingle,
  type MatrixGroup,
  type MatrixRow,
  type MatrixRules,
} from "./matrix-model";
import { PermissionHint } from "./permission-hint";
import type { RoleColor } from "./role-colors";
import { useTranslations } from "next-intl";

export interface MatrixRoleColumn {
  key: string;
  name: string;
  /** Vai trò toàn quyền (Owner / Admin): mọi ô bật, không sửa được. */
  locked: boolean;
  /** Vai trò locked KHÔNG tự có các quyền này (vd lương — OGS-68): ô hiện tắt, khoá. */
  lockedExcludes?: ReadonlySet<string>;
  /** Dòng phụ dưới tên, vd "3 thành viên" / "Mọi quyền". */
  subtitle: string;
  color: RoleColor;
  /** Nhãn nhỏ cạnh tên, vd "Hệ thống". */
  badge?: string;
  /** Nút thao tác trong tiêu đề cột (đổi tên / xoá). */
  actions?: ReactNode;
}

export type GroupIcon = ComponentType<{ className?: string; "aria-hidden"?: boolean }>;

export interface PermissionMatrixProps {
  /** Tên truy cập của bảng. */
  caption: string;
  groups: MatrixGroup[];
  groupIcons?: Readonly<Record<string, GroupIcon>>;
  roles: MatrixRoleColumn[];
  rules: MatrixRules;
  /** Quyền đang hiển thị của 1 vai trò (nháp nếu có, không thì bản đã lưu). */
  current: (roleKey: string) => readonly string[];
  /** Quyền đã lưu (để tô ô đã đổi). */
  saved: (roleKey: string) => readonly string[];
  dirtyRoles: ReadonlySet<string>;
  /** Không có quyền sửa: chỉ xem ma trận. */
  readOnly: boolean;
  /** Đang lưu → khoá mọi ô. */
  busy: boolean;
  onChange: (roleKey: string, next: string[]) => void;
  /** Chú thích ngắn dưới thanh công cụ (giải thích Của mình / Tất cả của màn). */
  legend?: ReactNode;
  /**
   * Dòng quyền người xem không được sửa ở MỌI cột (vd ô xem lương / cấp lương chỉ CEO sửa — OGS-168): ô mờ, không bấm
   * được, di chuột thấy lý do; nút bật / tắt cả nhóm bỏ qua các dòng này.
   */
  lockedRows?: { keys: ReadonlySet<string>; reason: string };
}

const STICKY_COL = "sticky left-0 border-r border-slate-200";

/**
 * Ma trận vai trò × quyền dùng chung (docs/permissions-ui/DESIGN.md): nhóm thu gọn được + đếm "5/8" theo vai trò + bật /
 * tắt cả nhóm; cặp của mình / người khác là 1 dòng 3 mức; ô tự có hiện rõ; tìm quyền, chọn cột vai trò để so sánh, chỉ
 * hiện dòng khác nhau. Hàng tên vai trò + cột tên quyền dính khi cuộn trong khung bảng.
 */
export function PermissionMatrix(props: PermissionMatrixProps) {
  const t = useTranslations("components.permissions.permissionMatrix");
  const { caption, groups, roles, rules, current, legend } = props;
  const [query, setQuery] = useState("");
  const [visibleKeys, setVisibleKeys] = useState<string[]>([]);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());

  const candidates = useMemo(() => allRowKeys(groups), [groups]);
  const allKeys = useMemo(() => new Set(candidates), [candidates]);
  // Cột đang chọn để so sánh (bỏ trống / vai trò đã bị xoá hết → hiện mọi vai trò).
  const picked = roles.filter((role) => visibleKeys.includes(role.key));
  const shownRoles = picked.length > 0 ? picked : roles;
  const effective = new Map(
    roles.map(
      (role) =>
        [
          role.key,
          role.locked
            ? new Set([...allKeys].filter((key) => !role.lockedExcludes?.has(key)))
            : effectivePermissions(current(role.key), rules, candidates),
        ] as const,
    ),
  );

  const normalizedQuery = normalizeSearch(query);
  const filtering = normalizedQuery !== "" || onlyDiff;
  const compareRoles = shownRoles.filter((role) => !role.locked);
  const rowVisible = (row: MatrixRow) => {
    if (!rowMatches(row, normalizedQuery)) return false;
    if (!onlyDiff || compareRoles.length < 2) return true;
    const values = new Set(compareRoles.map((role) => cellValue(effective.get(role.key) as Set<string>, row)));
    return values.size > 1;
  };
  const visibleGroups = groups
    .map((group) => ({ group, rows: group.rows.filter(rowVisible) }))
    .filter((entry) => entry.rows.length > 0);
  const allCollapsed = groups.every((group) => collapsed.has(group.key));

  function toggleGroup(key: string) {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const roleOptions = roles.map((role) => ({
    value: role.key,
    label: role.name,
    leading: <span aria-hidden className={`h-2 w-2 rounded-full ${role.color.dot}`} />,
  }));

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("timQuyenVdXoaKho")}
            aria-label={t("timQuyen")}
            className="h-8 w-full rounded-md border border-slate-200 bg-white pl-8 pr-7 text-[13px] [&::-webkit-search-cancel-button]:hidden text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              aria-label={t("xoaOTim")}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-500 hover:bg-slate-100"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          )}
        </div>
        {/* 1 cột (ngăn chi tiết role — OGS-127): không cần chọn cột / so sánh. */}
        {roles.length > 1 && (
          <MultiSelectFilter label={t("vaiTro")} options={roleOptions} selected={visibleKeys} onChange={setVisibleKeys} searchPlaceholder={t("timVaiTro")} />
        )}
        {roles.length > 1 && (
          <button
            type="button"
            aria-pressed={onlyDiff}
            onClick={() => setOnlyDiff((on) => !on)}
            title={t("chiHienQuyenMaCac")}
            className={`inline-flex h-8 items-center rounded-md border px-2.5 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-blue-500 ${
              onlyDiff ? "border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {t("chiHienKhacNhau")}
          </button>
        )}
        <button
          type="button"
          onClick={() => setCollapsed(allCollapsed ? new Set() : new Set(groups.map((group) => group.key)))}
          className="ml-auto inline-flex h-8 items-center rounded-md px-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-100"
        >
          {allCollapsed ? t("moHetNhom") : t("thuGonHetNhom")}
        </button>
      </div>
      {legend && <div className="text-[12px] leading-relaxed text-slate-500">{legend}</div>}

      <div className="max-h-[calc(100dvh-220px)] min-h-[320px] overflow-auto rounded-lg border border-slate-200 bg-white">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              <th
                scope="col"
                className={`${STICKY_COL} top-0 z-30 min-w-[136px] border-b bg-slate-50 px-3 py-2.5 text-left align-bottom text-[11px] font-semibold uppercase tracking-wider text-slate-500 sm:min-w-[280px] sm:px-4`}
              >
                {t("quyen")}
              </th>
              {shownRoles.map((role) => (
                <RoleHeader key={role.key} role={role} dirty={props.dirtyRoles.has(role.key)} />
              ))}
            </tr>
          </thead>
          <tbody>
            {visibleGroups.map(({ group, rows }) => {
              const open = filtering || !collapsed.has(group.key);
              return (
                <Fragment key={group.key}>
                  <GroupHeaderRow
                    {...props}
                    group={group}
                    roles={shownRoles}
                    effective={effective}
                    open={open}
                    canCollapse={!filtering}
                    onToggle={() => toggleGroup(group.key)}
                  />
                  {open &&
                    rows.map((row) => (
                      <tr key={row.id} className="group/row">
                        <th
                          scope="row"
                          className={`${STICKY_COL} z-10 border-b border-slate-100 bg-white px-3 py-2 text-left font-normal group-hover/row:bg-slate-50 sm:px-4`}
                        >
                          <span className="flex items-center gap-1.5">
                            <span className="text-[12px] text-slate-700 sm:text-[13px]">{row.label}</span>
                            {rowLocked(row, props.lockedRows?.keys) && (
                              <span title={props.lockedRows?.reason} className="inline-flex text-slate-400">
                                <Lock className="h-3 w-3" aria-hidden />
                                <span className="sr-only">{props.lockedRows?.reason}</span>
                              </span>
                            )}
                            {row.hint && <PermissionHint text={row.hint} label={t("moTaQuyen", { label: row.label })} />}
                          </span>
                        </th>
                        {shownRoles.map((role) => (
                          <MatrixCell key={role.key} {...props} role={role} row={row} effective={effective.get(role.key) as Set<string>} />
                        ))}
                      </tr>
                    ))}
                </Fragment>
              );
            })}
            {visibleGroups.length === 0 && (
              <tr>
                <td colSpan={shownRoles.length + 1} className="px-4 py-10 text-center text-[13px] text-slate-500">
                  {onlyDiff && !normalizedQuery ? t("cacVaiTroDangHien") : t("khongCoQuyenNaoKhop")}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RoleHeader({ role, dirty }: { role: MatrixRoleColumn; dirty: boolean }) {
  const t = useTranslations("components.permissions.permissionMatrix");
  return (
    <th scope="col" className="sticky top-0 z-20 min-w-[156px] border-b border-slate-200 bg-slate-50 px-2 py-2 text-center align-bottom font-normal">
      <div className="flex flex-col items-center gap-0.5">
        <span className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
          <span aria-hidden className={`h-2 w-2 shrink-0 rounded-full ${role.color.dot}`} />
          {role.locked && <Lock className="h-3 w-3 text-slate-500" aria-hidden />}
          <span className="break-words">{role.name}</span>
        </span>
        <span className="text-[12px] text-slate-500">
          {role.subtitle}
          {role.badge && <span className="ml-1 rounded-full border border-slate-200 bg-white px-1.5 text-[10px] font-semibold text-slate-600">{role.badge}</span>}
        </span>
        {dirty && (
          <span className="mt-0.5 inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-1.5 text-[10px] font-semibold text-amber-800">
            <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />
            {t("chuaLuu")}
          </span>
        )}
        {role.actions && <span className="mt-0.5 flex items-center gap-0.5">{role.actions}</span>}
      </div>
    </th>
  );
}

interface GroupHeaderRowProps extends PermissionMatrixProps {
  group: MatrixGroup;
  effective: ReadonlyMap<string, ReadonlySet<string>>;
  open: boolean;
  canCollapse: boolean;
  onToggle: () => void;
}

function GroupHeaderRow({ group, groupIcons, roles, rules, current, effective, readOnly, busy, onChange, open, canCollapse, onToggle, lockedRows }: GroupHeaderRowProps) {
  const t = useTranslations("components.permissions.permissionMatrix");
  const Icon = groupIcons?.[group.key];
  return (
    <tr>
      <th scope="rowgroup" className={`${STICKY_COL} z-10 border-b border-slate-200 bg-slate-100 px-1.5 py-1 text-left sm:px-2.5`}>
        <button
          type="button"
          onClick={onToggle}
          disabled={!canCollapse}
          aria-expanded={open}
          className="flex w-full items-center gap-1.5 rounded px-1.5 py-1 text-left transition-colors hover:bg-slate-200/60 disabled:hover:bg-transparent"
        >
          <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform ${open ? "" : "-rotate-90"}`} aria-hidden />
          {Icon && <Icon className="h-3.5 w-3.5 shrink-0 text-slate-600" aria-hidden />}
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-700">{group.label}</span>
          <span className="text-[11px] font-medium text-slate-500">{group.rows.length}</span>
        </button>
      </th>
      {roles.map((role) => {
        const tally = groupTally(effective.get(role.key) as ReadonlySet<string>, group, rules.alwaysOn, lockedRows?.keys);
        const canToggle = !role.locked && !readOnly && tally.editable;
        const action = tally.full ? t("tatHet") : t("batHet");
        return (
          <td key={role.key} className="border-b border-slate-200 bg-slate-100 px-1.5 py-1 text-center">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`text-[12px] font-semibold tabular-nums ${tally.granted === 0 ? "text-slate-500" : "text-slate-700"}`}
                aria-label={t("trenQuyen", { name: role.name, granted: tally.granted, total: tally.total, label: group.label })}
              >
                {tally.granted}/{tally.total}
              </span>
              {canToggle && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onChange(role.key, setGroup(current(role.key), group, !tally.full, rules.alwaysOn, lockedRows?.keys))}
                  aria-label={t("quyenCho", { action, label: group.label, name: role.name })}
                  className="rounded px-1 py-0.5 text-[11px] font-medium text-blue-700 transition-colors hover:bg-blue-50 disabled:opacity-40"
                >
                  {action}
                </button>
              )}
            </span>
          </td>
        );
      })}
    </tr>
  );
}

interface MatrixCellProps extends PermissionMatrixProps {
  role: MatrixRoleColumn;
  row: MatrixRow;
  effective: ReadonlySet<string>;
}

function MatrixCell({ role, row, effective, rules, current, saved, readOnly, busy, onChange, lockedRows }: MatrixCellProps) {
  const t = useTranslations("components.permissions.permissionMatrix");
  // Dòng khoá theo người xem (OGS-168): chỉ áp cho cột sửa được — cột Admin đã khoá sẵn, giữ lý do của cột.
  const viewerLocked = !role.locked && rowLocked(row, lockedRows?.keys);
  const own = current(role.key);
  const ownSet = new Set(own);
  const changed = !role.locked && cellChanged(ownSet, new Set(saved(role.key)), row);
  const label = `${role.name}: ${row.label}`;
  let content: ReactNode;
  let title: string | undefined;

  if (row.kind === "pair") {
    const level = pairLevel(effective, row);
    title = role.locked ? t("luonCoMoiQuyen", { name: role.name }) : viewerLocked ? lockedRows?.reason : undefined;
    content = (
      <LevelPicker
        label={label}
        name={`perm-${role.key}-${row.id}`}
        value={level}
        disabled={role.locked || viewerLocked || readOnly || busy}
        onChange={(next) => onChange(role.key, setPairLevel(own, row, next))}
      />
    );
  } else {
    const stored = ownSet.has(row.key);
    const excluded = role.locked && !!role.lockedExcludes?.has(row.key);
    const fixed = (role.locked && !excluded) || rules.alwaysOn.includes(row.key);
    const impliedFrom = fixed || stored ? [] : rules.impliedBy(row.key).filter((key) => effective.has(key));
    const state: CheckState = fixed ? "fixed" : stored ? "on" : impliedFrom.length > 0 ? "implied" : "off";
    title = excluded
      ? t("khongTuCoQuyenNay", { name: role.name })
      : role.locked
      ? t("luonCoMoiQuyen", { name: role.name })
      : viewerLocked
        ? lockedRows?.reason
        : fixed
        ? t("luonBatVoiMoiVai")
        : impliedFrom.length > 0
          ? t("tuCoViVaiTro", { value: impliedFrom.map((key) => `“${rules.labelOf(key)}”`).join(" / ") })
          : undefined;
    content = (
      <CheckCell
        label={label}
        state={state}
        disabled={excluded || viewerLocked || readOnly || busy}
        onChange={(on) => onChange(role.key, toggleSingle(own, row.key, on, rules.alwaysOn))}
      />
    );
  }

  return (
    <td
      title={title}
      className={`relative border-b border-slate-100 px-2 py-1.5 text-center ${changed ? "bg-amber-50" : "group-hover/row:bg-slate-50"}`}
    >
      {changed && <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden />}
      {viewerLocked ? <span className="inline-flex cursor-not-allowed opacity-40">{content}</span> : content}
      {changed && <span className="sr-only">{t("chuaLuuB")}</span>}
    </td>
  );
}
