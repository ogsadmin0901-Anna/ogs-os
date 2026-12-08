"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Download, Plus, RotateCcw, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { Pagination } from "@/components/pagination";
import { EmployeeAvatar, StatusBadge } from "@/components/hr/hr-ui";
import { exportEmployees, listEmployees } from "@/actions/hr-employees";
import { downloadXlsx } from "@/components/crm/customer-excel-client";
import { actionErrorMessage } from "@/lib/action-error";
import {
  ASSIGNMENT_ROLE_LABEL,
  CONTRACT_TYPE_LABEL,
  CONTRACT_TYPES,
  EMPLOYEE_STATUS_LABEL,
  EMPLOYEE_STATUSES,
  flattenTree,
  formatDay,
  parseYmd,
  type EmployeeListFilters,
} from "@/lib/hr/hr-model";
import type { CatalogOptions, EmployeeRow } from "@/lib/hr/queries";
import { SALARY_FIELD_LABEL, TAX_FIELD_LABEL } from "@/lib/hr/salary-model";
import type { SalaryExportColumns } from "@/lib/hr/salary-model";

// S1 — Danh sách nhân viên (OGS-13). Server lọc theo quyền (listEmployees); nút Thêm / lọc loại HĐ / NV nghỉ việc chỉ hiện cho
// hr.manage, Xuất Excel cho hr.manage hoặc quyền lương (server vẫn kiểm lại). Lưới KHÔNG có cột lương; file xuất có cột lương chỉ khi
// server trả kèm (người xuất có quyền lương — OGS-68).

const ALL = "all";

function optionsOf(items: { id: string; name: string }[], allLabel: string): CustomSelectOption[] {
  return [{ value: ALL, label: allLabel }, ...items.map((i) => ({ value: i.id, label: i.name }))];
}

/** Cột Phòng ban: phòng chính + "+n" phòng kiêm nhiệm (di chuột xem tên, bấm để mở / gập danh sách) — OGS-21. */
function DepartmentCell({ row }: { row: EmployeeRow }) {
  const [open, setOpen] = useState(false);
  const extra = row.secondaryDepartmentNames;
  return (
    <div>
      <span>{row.departmentName ?? "—"}</span>
      {extra.length > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          title={`Kiêm nhiệm: ${extra.join(", ")}`}
          aria-expanded={open}
          aria-label={`${extra.length} phòng kiêm nhiệm: ${extra.join(", ")}`}
          className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200"
        >
          +{extra.length}
        </button>
      )}
      {open && (
        <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500">
          {extra.map((name) => (
            <li key={name}>Kiêm nhiệm: {name}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SALARY_EXPORT_HEADER = [
  `${SALARY_FIELD_LABEL.effectiveFrom} (lương hiện hành)`,
  SALARY_FIELD_LABEL.baseSalary,
  SALARY_FIELD_LABEL.phoneAllowance,
  SALARY_FIELD_LABEL.travelAllowance,
  SALARY_FIELD_LABEL.mealAllowance,
  SALARY_FIELD_LABEL.gross,
  TAX_FIELD_LABEL.taxCode,
  TAX_FIELD_LABEL.dependents,
  TAX_FIELD_LABEL.socialInsuranceNumber,
  TAX_FIELD_LABEL.insuranceSalary,
];
const SALARY_EXPORT_WIDTHS = [16, 16, 14, 14, 12, 16, 16, 10, 16, 16];

/** Ô lương của 1 NV (số giữ dạng số để Excel cộng được; chưa có → ô trống). */
function salaryExportCells(c: SalaryExportColumns | undefined): (string | number)[] {
  if (!c) return SALARY_EXPORT_HEADER.map(() => "");
  const n = (v: number | null) => (v == null ? "" : v);
  return [
    c.effectiveFrom ? formatDay(parseYmd(c.effectiveFrom)) : "",
    n(c.baseSalary),
    n(c.phoneAllowance),
    n(c.travelAllowance),
    n(c.mealAllowance),
    n(c.gross),
    c.taxCode ?? "",
    n(c.dependents),
    c.socialInsuranceNumber ?? "",
    n(c.insuranceSalary),
  ];
}

function channelText(row: EmployeeRow): string {
  return row.assignments.map((a) => `${a.channelName} × ${a.industryName} (${ASSIGNMENT_ROLE_LABEL[a.role]})`).join(", ");
}

export function EmployeeList({
  canManage,
  canExport,
  catalogs,
}: {
  canManage: boolean;
  /** hr.manage hoặc quyền lương (OGS-68) — server vẫn kiểm lại. */
  canExport: boolean;
  catalogs: CatalogOptions;
}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<Exclude<keyof EmployeeListFilters, "q">, string>>({
    departmentId: ALL,
    jobTitleId: ALL,
    levelId: ALL,
    channelId: ALL,
    industryId: ALL,
    status: ALL,
    contractType: ALL,
  });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: EmployeeRow[]; total: number; pageSize: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const requestId = useRef(0);

  // Gõ tìm: chờ 300ms mới gọi server.
  useEffect(() => {
    const t = setTimeout(() => {
      setQuery(q.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [q]);

  const activeFilters = useMemo<EmployeeListFilters>(() => {
    const out: EmployeeListFilters = {};
    if (query) out.q = query;
    for (const [key, value] of Object.entries(filters)) if (value !== ALL) out[key as keyof EmployeeListFilters] = value;
    return out;
  }, [filters, query]);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const res = await listEmployees({ filters: activeFilters, page });
      if (id !== requestId.current) return;
      setData(res);
      if (res.page !== page) setPage(res.page);
    } catch (err) {
      if (id !== requestId.current) return;
      setError(actionErrorMessage(err, "Không tải được danh sách nhân viên"));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [activeFilters, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const setFilter = (key: keyof typeof filters) => (value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };

  const departmentOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: ALL, label: "Tất cả phòng ban" },
      ...flattenTree(catalogs.department).map((d) => ({ value: d.id, label: d.name, depth: d.depth })),
    ],
    [catalogs.department],
  );
  const statusOptions: CustomSelectOption[] = [
    { value: ALL, label: canManage ? "Tất cả trạng thái" : "Thử việc + Đang làm" },
    ...EMPLOYEE_STATUSES.filter((s) => canManage || s !== "RESIGNED").map((s) => ({ value: s, label: EMPLOYEE_STATUS_LABEL[s] })),
  ];
  const contractOptions: CustomSelectOption[] = [
    { value: ALL, label: "Tất cả loại HĐ" },
    ...CONTRACT_TYPES.map((t) => ({ value: t, label: CONTRACT_TYPE_LABEL[t] })),
  ];
  const hasFilter = Object.keys(activeFilters).length > 0;

  function resetFilters() {
    setQ("");
    setQuery("");
    setFilters({ departmentId: ALL, jobTitleId: ALL, levelId: ALL, channelId: ALL, industryId: ALL, status: ALL, contractType: ALL });
    setPage(1);
  }

  async function handleExport() {
    setExporting(true);
    try {
      const { rows, salary } = await exportEmployees(activeFilters);
      if (rows.length === 0) {
        toast.info("Không có nhân viên nào khớp bộ lọc");
        return;
      }
      const header = [
        "Mã NV",
        "Họ tên",
        "Email công việc",
        "Chức danh",
        "Cấp bậc",
        "Phòng ban",
        "Phòng kiêm nhiệm",
        "Quản lý trực tiếp",
        "Kênh phụ trách",
        "Trạng thái",
        "Loại HĐ",
        "Ngày vào làm",
        // Cột lương (OGS-68): chỉ khi server trả `salary` (người xuất có quyền lương).
        ...(salary ? SALARY_EXPORT_HEADER : []),
      ];
      const body = rows.map((r) => [
        r.code ?? "",
        r.fullName,
        r.workEmail ?? "",
        r.jobTitleName ?? "",
        r.levelName ?? "",
        r.departmentName ?? "",
        r.secondaryDepartmentNames.join(", "),
        r.managerName ?? "",
        channelText(r),
        EMPLOYEE_STATUS_LABEL[r.status],
        r.contractType ? CONTRACT_TYPE_LABEL[r.contractType] : "",
        r.startDate ? formatDay(parseYmd(r.startDate)) : "",
        ...(salary ? salaryExportCells(salary[r.id]) : []),
      ]);
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      await downloadXlsx(`nhan-vien_${stamp}.xlsx`, [
        { name: "Nhân viên", rows: [header, ...body], widths: [10, 26, 28, 20, 14, 22, 28, 24, 40, 12, 14, 14, ...(salary ? SALARY_EXPORT_WIDTHS : [])] },
      ]);
      toast.success(`Đã xuất ${rows.length} nhân viên`);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xuất được file Excel"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Tìm theo tên, mã NV, email"
            aria-label="Tìm nhân viên"
            className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
          />
        </div>
        <div className="ml-auto flex items-center gap-2">
          {canExport && (
            <Button variant="outline" size="sm" onClick={handleExport} disabled={exporting || loading}>
              <Download className="size-4" aria-hidden /> {exporting ? "Đang xuất…" : "Xuất Excel"}
            </Button>
          )}
          {canManage && (
            <Link
              href="/hr/employees/new"
              className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-2.5 text-[0.8rem] font-medium text-primary-foreground hover:bg-primary/80"
            >
              <Plus className="size-3.5" aria-hidden /> Thêm nhân viên
            </Link>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <CustomSelect variant="filter" label="Phòng ban" value={filters.departmentId} onChange={setFilter("departmentId")} options={departmentOptions} />
        <CustomSelect variant="filter" label="Chức danh" value={filters.jobTitleId} onChange={setFilter("jobTitleId")} options={optionsOf(catalogs.jobTitle, "Tất cả chức danh")} />
        <CustomSelect variant="filter" label="Cấp bậc" value={filters.levelId} onChange={setFilter("levelId")} options={optionsOf(catalogs.level, "Tất cả cấp bậc")} />
        <CustomSelect variant="filter" label="Kênh" value={filters.channelId} onChange={setFilter("channelId")} options={optionsOf(catalogs.channel, "Tất cả kênh")} />
        <CustomSelect variant="filter" label="Ngành hàng" value={filters.industryId} onChange={setFilter("industryId")} options={optionsOf(catalogs.industry, "Tất cả ngành hàng")} />
        <CustomSelect variant="filter" label="Trạng thái" value={filters.status} onChange={setFilter("status")} options={statusOptions} />
        {canManage && (
          <CustomSelect variant="filter" label="Loại HĐ" value={filters.contractType} onChange={setFilter("contractType")} options={contractOptions} />
        )}
        {hasFilter && (
          <button type="button" onClick={resetFilters} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] text-slate-500 hover:bg-slate-100 hover:text-slate-700">
            <RotateCcw className="size-3.5" aria-hidden /> Xoá lọc
          </button>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200/70 bg-white">
        <table className="w-full min-w-[960px] text-[13px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="w-12 px-3 py-2.5" aria-label="Ảnh" />
              <th className="px-3 py-2.5">Mã NV</th>
              <th className="px-3 py-2.5">Họ tên</th>
              <th className="px-3 py-2.5">Chức danh</th>
              <th className="px-3 py-2.5">Phòng ban</th>
              <th className="px-3 py-2.5">Quản lý trực tiếp</th>
              <th className="px-3 py-2.5">Kênh phụ trách</th>
              <th className="px-3 py-2.5">Trạng thái</th>
            </tr>
          </thead>
          <tbody aria-busy={loading || undefined}>
            {loading && !data
              ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-slate-50">
                    {Array.from({ length: 8 }).map((__, j) => (
                      <td key={j} className="px-3 py-3">
                        <div className={`h-4 animate-pulse rounded bg-slate-100 ${j === 0 ? "w-8 rounded-full" : "w-24"}`} />
                      </td>
                    ))}
                  </tr>
                ))
              : data?.rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => router.push(`/hr/employees/${row.id}`)}
                    className={`cursor-pointer border-b border-slate-50 transition-colors hover:bg-slate-50 ${loading ? "opacity-60" : ""}`}
                  >
                    <td className="px-3 py-2">
                      <EmployeeAvatar name={row.fullName} avatarUrl={row.avatarUrl} />
                    </td>
                    <td className="px-3 py-2 font-mono text-[12px] text-slate-600">{row.code ?? "—"}</td>
                    <td className="px-3 py-2">
                      <Link href={`/hr/employees/${row.id}`} onClick={(e) => e.stopPropagation()} className="font-medium text-slate-900 hover:text-blue-700">
                        {row.fullName}
                      </Link>
                      {row.workEmail && <div className="text-[11px] text-slate-400">{row.workEmail}</div>}
                    </td>
                    <td className="px-3 py-2 text-slate-600">{row.jobTitleName ?? "—"}</td>
                    <td className="px-3 py-2 text-slate-600">
                      <DepartmentCell row={row} />
                    </td>
                    <td className="px-3 py-2 text-slate-600">{row.managerName ?? "—"}</td>
                    <td className="max-w-[260px] px-3 py-2 text-slate-600">
                      {row.assignments.length === 0 ? (
                        "—"
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {row.assignments.map((a) => (
                            <span
                              key={`${a.channelId}:${a.industryId}`}
                              className={`rounded px-1.5 py-0.5 text-[11px] ${a.role === "OWNER" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}
                              title={`${a.channelName} × ${a.industryName} — ${ASSIGNMENT_ROLE_LABEL[a.role]}`}
                            >
                              {a.channelName} · {a.industryName}
                            </span>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2">
                      <StatusBadge status={row.status} />
                    </td>
                  </tr>
                ))}
          </tbody>
        </table>

        {error && !loading && (
          <div className="flex flex-col items-center gap-2 px-4 py-10 text-center" role="alert">
            <p className="text-[13px] text-red-600">{error}</p>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Thử lại
            </Button>
          </div>
        )}
        {!error && !loading && data && data.rows.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <Users className="size-8 text-slate-300" aria-hidden />
            <p className="text-[13px] font-medium text-slate-600">
              {hasFilter ? "Không có nhân viên nào khớp bộ lọc" : "Chưa có nhân viên nào"}
            </p>
            {hasFilter ? (
              <button type="button" onClick={resetFilters} className="text-[12px] text-blue-600 hover:underline">
                Xoá bộ lọc
              </button>
            ) : (
              canManage && (
                <Link href="/hr/employees/new" className="text-[12px] text-blue-600 hover:underline">
                  Thêm nhân viên đầu tiên
                </Link>
              )
            )}
          </div>
        )}
      </div>

      {data && data.total > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-[12px] text-slate-500">{data.total} nhân viên</p>
          <Pagination totalItems={data.total} pageSize={data.pageSize} currentPage={page} onPageChange={setPage} />
        </div>
      )}
    </div>
  );
}
