"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Input } from "@/components/ui/input";
import { CustomSelect } from "@/components/custom-select";
import { personOption } from "@/components/ui/person-option";
import { GoalCreateDialog } from "@/components/goals/goal-create-dialog";
import { KrDialog } from "@/components/goals/kr-dialog";
import { EmptyState, GoalRow, PlusIcon, type GoalRef, type RowActions } from "@/components/goals/goal-list-rows";
import { GOAL_STATUSES } from "@/lib/goal-status";
import {
  ALL,
  EMPTY_FILTERS,
  NONE,
  OPEN,
  collectOwners,
  collectProducts,
  collectQuarters,
  countGoals,
  countMatched,
  filterGoalTree,
  isFiltering,
  type GoalTreeFilters,
} from "@/lib/goal-tree-filter";
import type { GoalKrItem, GoalListNode, GoalPickerOption } from "@/lib/goal-types";
import type { BizFormContext } from "@/lib/ceo/goal-business-types";

interface Option {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

export interface GoalListProps {
  nodes: GoalListNode[];
  users: Option[];
  products: Option[];
  goalOptions: GoalPickerOption[];
  currentUserId: string;
  canCreate: boolean;
  /** goals.edit (ADMIN luôn có): sửa / xoá update của người khác. Sửa / xoá goal theo cờ canEdit / canDelete của node. */
  canEditOthers: boolean;
  /** Mở sẵn popup tạo goal (link "/goals?create=1"). */
  openCreate?: boolean;
  /** Bộ lọc đọc từ URL (?q=&owner=&status=&product=&quarter=). */
  initialFilters?: Partial<GoalTreeFilters>;
  /**
   * Bộ lọc mặc định của màn (EXC-1949: tab OKRs ở /leaderboard mặc định quý hiện tại). Không truyền = như /goals ("Tất cả").
   * Giá trị bằng mặc định thì không ghi lên URL; khác mặc định (kể cả "all") thì ghi để tải lại / chia sẻ link giữ đúng lọc.
   * Quý mặc định luôn có trong ô quý dù chưa có goal. Các tham số khác trên URL (vd ?tab=okr) giữ nguyên.
   */
  defaultFilters?: Partial<GoalTreeFilters>;
  /** OGS-78: phần "Mục tiêu kinh doanh" của form tạo goal (quyền + dự án xem được). */
  biz?: BizFormContext;
  /** Mở popup tạo với cờ Mục tiêu kinh doanh bật sẵn ("/goals?create=1&business=1" — nút Cập nhật mục tiêu ở Tổng quan CEO). */
  openCreateBusiness?: boolean;
}

// Bộ lọc ↔ query string: giữ lọc khi bấm Back / chia sẻ link. owner = "me" cho chính mình.
const FILTER_PARAMS: Record<keyof GoalTreeFilters, string> = {
  query: "q",
  ownerId: "owner",
  status: "status",
  productId: "product",
  quarter: "quarter",
};

// Lưu id KR (không lưu bản sao) → popup đọc KR mới nhất sau router.refresh().
type KrDialogState = { goal: GoalRef; krId: string | null };

function findKr(nodes: GoalListNode[], goalId: string, krId: string): GoalKrItem | null {
  for (const n of nodes) {
    if (n.id === goalId) return n.keyResults.find((k) => k.id === krId) ?? null;
    const hit = findKr(n.children, goalId, krId);
    if (hit) return hit;
  }
  return null;
}

export function GoalList({
  nodes,
  users,
  products,
  goalOptions,
  currentUserId,
  canCreate,
  canEditOthers,
  openCreate,
  initialFilters,
  defaultFilters,
  biz,
  openCreateBusiness = false,
}: GoalListProps) {
  const baseline = useMemo<GoalTreeFilters>(() => ({ ...EMPTY_FILTERS, ...defaultFilters }), [defaultFilters]);
  const t = useTranslations("components.goals.goalList");
  const tStatus = useTranslations("common.goalStatus");
  const [filters, setFilters] = useState<GoalTreeFilters>(() => ({ ...baseline, ...initialFilters }));
  // Theo dõi goal ĐANG THU GỌN (mặc định mở hết) → goal con / KR mới thêm hiện ra ngay.
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [createFor, setCreateFor] = useState<{ parentId: string | null } | null>(
    openCreate && canCreate ? { parentId: null } : null,
  );
  const [krDialog, setKrDialog] = useState<KrDialogState | null>(null);

  // Đồng bộ bộ lọc lên URL (replaceState: không gọi lại server); bỏ ?create=1 sau khi đã mở popup.
  useEffect(() => {
    const url = new URL(window.location.href);
    for (const key of Object.keys(FILTER_PARAMS) as (keyof GoalTreeFilters)[]) {
      const value = filters[key].trim();
      if (!value || value === baseline[key].trim()) url.searchParams.delete(FILTER_PARAMS[key]);
      else url.searchParams.set(FILTER_PARAMS[key], key === "ownerId" && value === currentUserId ? "me" : value);
    }
    url.searchParams.delete("create");
    url.searchParams.delete("business");
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [filters, currentUserId, baseline]);

  const owners = useMemo(() => collectOwners(nodes), [nodes]);
  const productOptions = useMemo(() => collectProducts(nodes), [nodes]);
  const quarters = useMemo(() => collectQuarters(nodes, [baseline.quarter]), [nodes, baseline.quarter]);
  const visible = useMemo(() => filterGoalTree(nodes, filters), [nodes, filters]);
  const dialogKr = krDialog?.krId ? findKr(nodes, krDialog.goal.id, krDialog.krId) : null;
  const total = useMemo(() => countGoals(nodes), [nodes]);
  const filtering = isFiltering(filters);
  const shown = filtering ? countMatched(visible) : total;

  const setFilter = <K extends keyof GoalTreeFilters>(key: K) => (value: GoalTreeFilters[K]) =>
    setFilters((f) => ({ ...f, [key]: value }));

  const toggle = useCallback((id: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const actions: RowActions = {
    // Đang lọc → luôn mở để thấy goal khớp bên dưới ngữ cảnh.
    isOpen: (id) => filtering || !collapsed.has(id),
    toggle,
    canCreate,
    onAddChild: (parentId) => setCreateFor({ parentId }),
    onAddKr: (goal) => setKrDialog({ goal, krId: null }),
    onOpenKr: (goal, kr) => setKrDialog({ goal, krId: kr.id }),
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{t("tieuDe")}</h1>
          <p className="mt-1 text-[14px] text-slate-500">{t("moTa")}</p>
        </div>
        {canCreate && (
          <button
            type="button"
            onClick={() => setCreateFor({ parentId: null })}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-blue-700"
          >
            <PlusIcon />
            {t("taoGoal")}
          </button>
        )}
      </div>

      {/* Thanh lọc — cùng kiểu Timeline */}
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/60 bg-white p-3 shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]">
        <div className="relative w-full sm:w-[220px]">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" className="absolute left-2 top-1/2 -translate-y-1/2" aria-hidden><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" /></svg>
          <Input
            placeholder={t("timGoalHoacKr")}
            aria-label={t("timGoalHoacKrNhan")}
            value={filters.query}
            onChange={(e) => setFilter("query")(e.target.value)}
            className="h-8 pl-7 text-[12px]"
          />
        </div>
        <CustomSelect
          variant="filter"
          label={t("phuTrach")}
          value={filters.ownerId}
          onChange={setFilter("ownerId")}
          options={[
            { value: ALL, label: t("tatCa") },
            { value: currentUserId, label: t("cuaToi") },
            ...owners.filter((o) => o.id !== currentUserId).map((o) => personOption(o)),
            { value: NONE, label: t("goalChuaGan") },
          ]}
        />
        <CustomSelect
          variant="filter"
          label={t("trangThai")}
          value={filters.status}
          onChange={setFilter("status")}
          options={[
            { value: ALL, label: t("tatCa") },
            { value: OPEN, label: t("dangTheoDoi") },
            ...GOAL_STATUSES.map((s) => {
              const label = tStatus(`${s}.label`);
              const hint = tStatus(`${s}.hint`);
              return { value: s, label: label === hint ? label : `${label} — ${hint}` };
            }),
          ]}
        />
        {productOptions.length > 0 && (
          <CustomSelect
            variant="filter"
            label={t("sanPham")}
            value={filters.productId}
            onChange={setFilter("productId")}
            options={[
              { value: ALL, label: t("tatCa") },
              ...productOptions.map((p) => ({ value: p.id, label: p.name })),
              { value: NONE, label: t("khongGanSanPham") },
            ]}
          />
        )}
        {quarters.length > 0 && (
          <CustomSelect
            variant="filter"
            label={t("ngayMucTieu")}
            value={filters.quarter}
            onChange={setFilter("quarter")}
            options={[
              { value: ALL, label: t("moiThoiDiem") },
              ...quarters.map((q) => ({ value: q, label: q })),
              { value: NONE, label: t("chuaDatNgay") },
            ]}
          />
        )}
        {filtering && (
          <button
            type="button"
            onClick={() => setFilters(EMPTY_FILTERS)}
            className="h-8 rounded-md px-2 text-[12px] font-medium text-blue-600 hover:bg-blue-50"
          >
            {t("xoaLoc")}
          </button>
        )}
        <span className="ml-auto text-[12px] text-slate-500" aria-live="polite">
          {filtering ? t("demLoc", { shown, total }) : t("dem", { total })}
        </span>
      </div>

      {/* Bảng cây goal — rỗng thì hiện trạng thái dùng chung (OGS-167) thay cho bảng. */}
      {visible.length === 0 ? (
        <EmptyState filtering={filtering} canCreate={canCreate} onCreate={() => setCreateFor({ parentId: null })} onClear={() => setFilters(EMPTY_FILTERS)} />
      ) : (
      <div className="rounded-xl border border-slate-200/70 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.04)]" role="list" aria-label={t("danhSachGoal")}>
        <div className="hidden items-center gap-3 border-b border-slate-100 bg-slate-50/70 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 md:flex">
          <span className="min-w-0 flex-1">{t("cotGoal")}</span>
          <span className="w-[136px] shrink-0">{t("trangThai")}</span>
          <span className="w-[92px] shrink-0">{t("ngayMucTieu")}</span>
          <span className="w-[64px] shrink-0 text-center">{t("cotPic")}</span>
          <span className="hidden w-[48px] shrink-0 text-center lg:block">{t("cotEpic")}</span>
          <span className="hidden w-[92px] shrink-0 xl:block">{t("cotCapNhat")}</span>
        </div>

        {visible.map((n) => <GoalRow key={n.id} node={n} depth={0} actions={actions} />)}

        {canCreate && (
          <button
            type="button"
            onClick={() => setCreateFor({ parentId: null })}
            className="flex w-full items-center gap-2 rounded-b-xl border-t border-dashed border-slate-200 px-4 py-2.5 text-[13px] font-medium text-slate-500 transition-colors hover:bg-blue-50/40 hover:text-blue-600"
          >
            <PlusIcon />
            {t("taoGoal")}
          </button>
        )}
      </div>
      )}

      {createFor && (
        <GoalCreateDialog
          onClose={() => setCreateFor(null)}
          users={users}
          products={products}
          goalOptions={goalOptions}
          currentUserId={currentUserId}
          defaultParentId={createFor.parentId}
          openAfterCreate={createFor.parentId == null}
          biz={biz}
          defaultBusiness={openCreateBusiness && createFor.parentId == null}
        />
      )}
      {krDialog && (krDialog.krId == null || dialogKr) && (
        <KrDialog
          key={krDialog.krId ?? `new-${krDialog.goal.id}`}
          goalId={krDialog.goal.id}
          goalTitle={krDialog.goal.title}
          kr={dialogKr}
          users={users}
          // KR đã có: cờ của chính KR (sửa được goal, hoặc PIC của KR); KR mới / xoá KR = sửa goal.
          canEdit={dialogKr ? dialogKr.canEdit : krDialog.goal.canEdit}
          canDelete={krDialog.goal.canEdit}
          currentUserId={currentUserId}
          canEditOthers={canEditOthers}
          onClose={() => setKrDialog(null)}
        />
      )}
    </div>
  );
}
