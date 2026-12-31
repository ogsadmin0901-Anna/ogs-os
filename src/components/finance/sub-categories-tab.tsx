"use client";

import { useState, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { ScreenEmpty, ScreenNoResults } from "@/components/screen-state";
import { OsTable, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { ListToolbar, useFinanceAction } from "@/components/finance/finance-ui";
import { setFinSubCategoryCeoGroup } from "@/actions/finance-expenses";
import { CEO_GROUPS, assignedCeoGroups, ceoGroupOf, type CeoGroup } from "@/lib/finance/finance-catalog";
import type { SubCategoryRow } from "@/lib/finance/finance-model";

// Màn Expense & Payment → Sub-category (OGS-338): danh mục Sub-category chi (Category · tên · Account_Code · Ghi P&L · trạng thái · số khoản
// chi) + cột "Nhóm CEO" (Lương / Bảo hiểm / Không). Chỉ Sub-category của Category Payroll gán được nhóm; chỉ finance.manage sửa — người chỉ
// xem thấy chữ. Khối D (P&L Summary) của tab Mục tiêu kinh doanh /ceo đọc Actual Lương / Bảo hiểm theo cột này (theo đúng luật báo cáo P&L:
// Sub-category "Ghi P&L = Không" không được tính). Thêm Sub-category mới vẫn ở form Nhập Chi ("+ Thêm mới").

const NONE = "none"; // i18n-ignore — giá trị ô chọn "Không"

/** Lọc: "" = tất cả, "payroll" = chỉ Payroll, "assigned" = đã gán nhóm. */
type RowFilter = "" | "payroll" | "assigned";

export function SubCategoriesTab({ rows, canManage }: { rows: SubCategoryRow[]; canManage: boolean }) {
  const t = useTranslations("components.finance.subCategories");
  const { run, busy } = useFinanceAction();
  const [search, setSearch] = useState("");
  // OGS-403 (Tab 4 V4): mặc định hiện ĐỦ danh mục (Category | Sub-category | Account code đứng đầu), lọc Payroll / đã gán nhóm khi cần.
  const [filter, setFilter] = useState<RowFilter>("");
  const q = search.trim().toLowerCase();
  const filtered = rows.filter(
    (r) =>
      (filter === "" || (filter === "payroll" ? r.payroll : r.ceoGroup !== null)) &&
      (!q || r.name.toLowerCase().includes(q) || r.accountCode.toLowerCase().includes(q) || r.categoryName.toLowerCase().includes(q)),
  );
  const groupLabel = (g: CeoGroup | null) => t(`group.${g ?? NONE}`);
  const groupOptions = [{ value: NONE, label: groupLabel(null) }, ...CEO_GROUPS.map((g) => ({ value: g, label: groupLabel(g) }))];
  // Dải báo phía trên: nhóm chỉ gán cho Sub-category "Ghi P&L = Không" vẫn coi là chưa có nguồn (khối D hiện «Chưa có dữ liệu»).
  const assignedGroups = assignedCeoGroups(rows);
  const assigned = (g: CeoGroup) => assignedGroups.includes(g);
  /** Gán nhóm nhưng "Ghi P&L = Không" (334, 3383…) → khoản chi không vào P&L nên dòng này không được tính ở /ceo: cảnh báo ngay trên dòng. */
  const withWarn = (r: SubCategoryRow, content: ReactNode) =>
    r.ceoGroup !== null && !r.inPnl ? (
      <div className="min-w-[9rem] space-y-1">
        {content}
        <p data-ceo-group-warn className="flex items-start gap-1 text-[12px] leading-snug text-amber-700">
          <AlertTriangle size={13} aria-hidden className="mt-0.5 shrink-0" />
          {t("notInPnlWarn", { group: groupLabel(r.ceoGroup) })}
        </p>
      </div>
    ) : (
      content
    );

  const change = (row: SubCategoryRow, value: string) => {
    const next = ceoGroupOf(value);
    if (next === row.ceoGroup) return;
    void run(() => setFinSubCategoryCeoGroup({ id: row.id, ceoGroup: next }), t("saved"));
  };

  const columns: OsColumn<SubCategoryRow>[] = [
    { key: "category", header: t("category"), cell: (r) => r.categoryName, sortValue: (r) => r.categoryName },
    { key: "name", header: t("name"), mobile: "title", cell: (r) => <span className="font-medium text-os-ink">{r.name}</span>, sortValue: (r) => r.name },
    { key: "account", header: t("accountCode"), cell: (r) => <span className="tabular-nums">{r.accountCode}</span> },
    { key: "pnl", header: t("inPnl"), cell: (r) => (r.inPnl ? t("yes") : t("no")) },
    {
      key: "active",
      header: t("status"),
      mobile: "status",
      cell: (r) => <StatusChip label={r.active ? t("active") : t("inactive")} tone={r.active ? "green" : "gray"} />,
    },
    { key: "count", header: t("expenses"), className: "text-right", cell: (r) => <span className="tabular-nums">{r.expenseCount}</span> },
    {
      key: "ceoGroup",
      header: t("ceoGroup"),
      cell: (r) => {
        if (!r.payroll) return <span className="text-os-muted">—</span>;
        if (!canManage) return withWarn(r, groupLabel(r.ceoGroup));
        return withWarn(
          r,
          <div className="min-w-[9rem]">
            <CustomSelect
              size="sm"
              aria-label={t("ceoGroupAria", { name: r.name })}
              value={r.ceoGroup ?? NONE}
              options={groupOptions}
              disabled={busy}
              onChange={(v) => change(r, v)}
            />
          </div>,
        );
      },
    },
  ];

  if (rows.length === 0) return <ScreenEmpty title={t("empty")} hint={t("emptyHint")} />;
  return (
    <SectionCard title={t("title")} subtitle={t("count", { shown: filtered.length, total: rows.length })}>
      <p className="mb-3 text-[13px] text-os-muted">{canManage ? t("hintManage") : t("hintView")}</p>
      {(!assigned("SALARY") || !assigned("INSURANCE")) && (
        <p role="status" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          {t("missing", {
            groups: CEO_GROUPS.filter((g) => !assigned(g))
              .map((g) => groupLabel(g))
              .join(" / "),
          })}
        </p>
      )}
      <ListToolbar
        search={search}
        onSearch={setSearch}
        searchPlaceholder={t("search")}
        filterLabel={t("filter")}
        filter={filter}
        onFilter={(v) => setFilter(v as RowFilter)}
        filterOptions={[
          { value: "payroll", label: t("filterPayroll") },
          { value: "assigned", label: t("filterAssigned") },
        ]}
      />
      {filtered.length === 0 ? (
        <ScreenNoResults
          onClear={() => {
            setSearch("");
            setFilter("");
          }}
        />
      ) : (
        <OsTable columns={columns} rows={filtered} rowKey={(r) => r.id} />
      )}
      <p className="mt-3 text-[12px] text-os-muted">{t("note")}</p>
    </SectionCard>
  );
}
