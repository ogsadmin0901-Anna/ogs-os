"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { Download, Plus, RotateCcw, Search, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { Pagination } from "@/components/pagination";
import { EmployeeAvatar, StatusBadge } from "@/components/hr/hr-ui";
import { EmployeeDrawer } from "@/components/hr/employee-drawer";
import { exportEmployees, listEmployees } from "@/actions/hr-employees";
import { downloadXlsx } from "@/components/crm/customer-excel-client";
import { actionErrorMessage } from "@/lib/action-error";
import { CONTRACT_TYPES, EMPLOYEE_STATUSES, flattenTree, type EmployeeListFilters } from "@/lib/hr/hr-model";
import { useFormat } from "@/components/i18n/use-format";
import type { BoundFormat } from "@/lib/locale-format";
import type { CatalogOptions, EmployeeRow } from "@/lib/hr/queries";
import type { SalaryExportColumns } from "@/lib/hr/salary-model";
import { useTranslations } from "next-intl";
import { MOBILE_FILTER, MobileFilterCell } from "@/components/os/mobile-filter-grid";
import { cn } from "@/lib/utils";
import type { Translate } from "@/i18n/translate";

// S1 — Danh sách nhân viên (OGS-13). Server lọc theo quyền (listEmployees); nút Thêm / lọc loại HĐ / NV nghỉ việc chỉ hiện cho
// hr.manage, Xuất Excel cho hr.manage hoặc quyền lương (server vẫn kiểm lại). Lưới KHÔNG có cột lương; file xuất có cột lương chỉ khi
// server trả kèm (người xuất có quyền lương — OGS-68).
// OGS-419: bảng đúng 8 cột (Mã NV · Họ tên · Chức danh · Phòng ban · Quản lý · Loại HĐ · Ngày vào làm · Trạng thái); Ngày sinh + Kênh
// phụ trách chỉ ở drawer và file Excel. Server đã bỏ hồ sơ gắn tài khoản hệ thống / Bot. Bấm dòng → drawer (EmployeeDrawer).

const ALL = "all";

function optionsOf(items: { id: string; name: string }[], allLabel: string): CustomSelectOption[] {
  return [{ value: ALL, label: allLabel }, ...items.map((i) => ({ value: i.id, label: i.name }))];
}

/** Cột Phòng ban: phòng chính + "+n" phòng kiêm nhiệm (di chuột xem tên, bấm để mở / gập danh sách) — OGS-21. */
function DepartmentCell({ row }: { row: EmployeeRow }) {
  const tr = useTranslations("components.hr.employeeList");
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
          title={tr("kiemNhiem", { value: extra.join(", ") })}
          aria-expanded={open}
          aria-label={tr("phongKiemNhiem", { length: extra.length, value: extra.join(", ") })}
          className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-200"
        >
          +{extra.length}
        </button>
      )}
      {open && (
        <ul className="mt-1 space-y-0.5 text-[11px] text-slate-500">
          {extra.map((name) => (
            <li key={name}>{tr("kiemNhiem2", { name })}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

const SALARY_EXPORT_HEADER = (tr: Translate, tSalary: Translate, tTax: Translate) => ([
  tr("luongHienHanh", { effectiveFrom: tSalary("effectiveFrom") }),
  tSalary("baseSalary"),
  tSalary("phoneAllowance"),
  tSalary("travelAllowance"),
  tSalary("mealAllowance"),
  tSalary("gross"),
  tTax("taxCode"),
  tTax("dependents"),
  tTax("socialInsuranceNumber"),
  tTax("insuranceSalary"),
]);const SALARY_EXPORT_WIDTHS = [16, 16, 14, 14, 12, 16, 16, 10, 16, 16];

/** Ô lương của 1 NV (số giữ dạng số để Excel cộng được; chưa có → ô trống). */
function salaryExportCells(tr: Translate, fmt: BoundFormat, c: SalaryExportColumns | undefined): (string | number)[] {
  if (!c) return SALARY_EXPORT_WIDTHS.map(() => "");
  const n = (v: number | null) => (v == null ? "" : v);
  return [
    c.effectiveFrom ? fmt.date(c.effectiveFrom) : "",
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

/** "Shopee × Mỹ phẩm (Phụ trách chính)"; không ngành = cả kênh → "Tất cả ngành" (OGS-140). */
function channelText(row: EmployeeRow, tlRole: Translate, allIndustries: string): string {
  return row.assignments.map((a) => `${a.channelName} × ${a.industryName ?? allIndustries} (${tlRole(a.role)})`).join(", ");
}

export function EmployeeList({
  canManage,
  canExport,
  catalogs,
  initialFilters,
}: {
  canManage: boolean;
  /** hr.manage hoặc quyền lương (OGS-68) — server vẫn kiểm lại. */
  canExport: boolean;
  catalogs: CatalogOptions;
  /** OGS-417: bộ lọc mở sẵn từ link (?status=&departmentId= — ô KPI của tab Tổng quan); trang đã kiểm giá trị hợp lệ. */
  initialFilters?: { status?: string; departmentId?: string };
}) {
  const tlAssignmentRole = useTranslations("common.assignmentRole");
  const tlEmployeeStatus = useTranslations("common.employeeStatus");
  const tlContractType = useTranslations("common.contractType");
  const tlSalaryField = useTranslations("common.salaryField");
  const tlTaxField = useTranslations("common.taxField");
  const tr = useTranslations("components.hr.employeeList");
  const th = useTranslations("common.hrText");
  const fmt = useFormat();
  const [openId, setOpenId] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<Record<Exclude<keyof EmployeeListFilters, "q">, string>>({
    departmentId: initialFilters?.departmentId ?? ALL,
    jobTitleId: ALL,
    levelId: ALL,
    channelId: ALL,
    industryId: ALL,
    status: initialFilters?.status ?? ALL,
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
      setError(actionErrorMessage(err, tr("khongTaiDuocDanhSach")));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [activeFilters, page, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const setFilter = (key: keyof typeof filters) => (value: string) => {
    setFilters((f) => ({ ...f, [key]: value }));
    setPage(1);
  };

  const departmentOptions = useMemo<CustomSelectOption[]>(
    () => [
      { value: ALL, label: tr("tatCaPhongBan") },
      ...flattenTree(catalogs.department).map((d) => ({ value: d.id, label: d.name, depth: d.depth })),
    ],
    [catalogs.department, tr],
  );
  const statusOptions: CustomSelectOption[] = [
    { value: ALL, label: canManage ? tr("tatCaTrangThai") : tr("thuViecDangLam") },
    ...EMPLOYEE_STATUSES.filter((s) => canManage || s !== "RESIGNED").map((s) => ({ value: s, label: tlEmployeeStatus(s) })),
  ];
  const contractOptions: CustomSelectOption[] = [
    { value: ALL, label: tr("tatCaLoaiHD") },
    ...CONTRACT_TYPES.map((t) => ({ value: t, label: tlContractType(t) })),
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
        toast.info(tr("khongCoNhanVienNao"));
        return;
      }
      const header = [
        tr("maNV"),
        tr("hoTen"),
        tr("emailCongViec"),
        tr("ngaySinh"),
        tr("chucDanh"),
        tr("capBac"),
        tr("phongBan"),
        tr("phongKiemNhiem2"),
        tr("quanLyTrucTiep"),
        tr("kenhPhuTrach"),
        tr("trangThai"),
        tr("loaiHD"),
        tr("ngayVaoLam"),
        // Cột lương (OGS-68): chỉ khi server trả `salary` (người xuất có quyền lương).
        ...(salary ? SALARY_EXPORT_HEADER(tr, tlSalaryField, tlTaxField) : []),
      ];
      // Ô người xuất không có quyền xem (Ngày sinh, Loại HĐ — chỉ hr.manage): "—" (máy chủ không trả dữ liệu đó).
      const body = rows.map((r) => [
        r.code ?? "",
        r.fullName,
        r.workEmail ?? "",
        canManage ? (r.birthDate ? fmt.date(r.birthDate) : "") : "—",
        r.jobTitleName ?? "",
        r.levelName ?? "",
        r.departmentName ?? "",
        r.secondaryDepartmentNames.join(", "),
        r.managerName ?? "",
        channelText(r, tlAssignmentRole, th("allIndustries")),
        tlEmployeeStatus(r.status),
        canManage ? (r.contractType ? tlContractType(r.contractType) : "") : "—",
        r.startDate ? fmt.date(r.startDate) : "",
        ...(salary ? salaryExportCells(tr, fmt, salary[r.id]) : []),
      ]);
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
      await downloadXlsx(`nhan-vien_${stamp}.xlsx`, [
        { name: tr("sheetNhanVien"), rows: [header, ...body], widths: [10, 26, 28, 12, 20, 14, 22, 28, 24, 40, 12, 14, 14, ...(salary ? SALARY_EXPORT_WIDTHS : [])] },
      ]);
      toast.success(tr("daXuatNhanVien", { length: rows.length }));
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongXuatDuocFileExcel")));
    } finally {
      setExporting(false);
    }
  }

  const actionButtons = (
    <>
      {canExport && (
        // Màn rất hẹp (dưới 400px): chỉ biểu tượng để Xóa lọc + Xuất Excel + Thêm vừa 1 hàng (OGS-261); tên nút vẫn đọc được.
        <Button variant="outline" size="sm" onClick={handleExport} disabled={exporting || loading} title={tr("xuatExcel")}>
          <Download className="size-4" aria-hidden /> <span className="max-[400px]:sr-only">{exporting ? tr("dangXuat") : tr("xuatExcel")}</span>
        </Button>
      )}
      {canManage && (
        <Link
          href="/hr/employees/new"
          className="inline-flex h-7 items-center gap-1 rounded-lg bg-primary px-2.5 text-[0.8rem] font-medium text-primary-foreground hover:bg-primary/80"
        >
          <Plus className="size-3.5" aria-hidden /> {tr("themNhanVien")}
        </Link>
      )}
    </>
  );
  /** Nút Xóa lọc: máy tính ở cuối hàng ô lọc, điện thoại ở hàng cuối bên trái (OGS-261). */
  const clearButton = (className?: string) => (
    <button
      type="button"
      onClick={resetFilters}
      className={cn("inline-flex h-8 items-center gap-1 rounded-md px-2 text-[12px] text-slate-500 hover:bg-slate-100 hover:text-slate-700", className)}
    >
      <RotateCcw className="size-3.5" aria-hidden /> {tr("xoaLoc")}
    </button>
  );

  return (
    <div className="space-y-4">
      {/* Điện thoại (OGS-261): lưới 2 cột — ô tìm cả hàng, ô lọc 2 ô một hàng, hàng cuối Xóa lọc trái + Xuất Excel / Thêm phải. Từ sm
          hai hàng giữ như cũ (2 khung hàng thành `contents` chỉ dưới sm; gap thay space-y vì hàng nút điện thoại ẩn ở cuối). */}
      <div className={cn("sm:flex sm:flex-col sm:gap-4", MOBILE_FILTER.grid)}>
        <div className="flex flex-wrap items-center gap-2 max-sm:contents">
          <div className={cn("relative w-full sm:w-72", MOBILE_FILTER.full)}>
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={tr("timTheoTenMaNV")}
              aria-label={tr("timNhanVien")}
              className="h-9 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[13px] outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </div>
          <div className="ml-auto flex items-center gap-2 max-sm:hidden">{actionButtons}</div>
        </div>

        <div className="flex flex-wrap items-center gap-2 max-sm:contents">
          <MobileFilterCell>
            <CustomSelect variant="filter" label={tr("phongBan")} value={filters.departmentId} onChange={setFilter("departmentId")} options={departmentOptions} />
          </MobileFilterCell>
          <MobileFilterCell>
            <CustomSelect variant="filter" label={tr("chucDanh")} value={filters.jobTitleId} onChange={setFilter("jobTitleId")} options={optionsOf(catalogs.jobTitle, tr("tatCaChucDanh"))} />
          </MobileFilterCell>
          <MobileFilterCell>
            <CustomSelect variant="filter" label={tr("capBac")} value={filters.levelId} onChange={setFilter("levelId")} options={optionsOf(catalogs.level, tr("tatCaCapBac"))} />
          </MobileFilterCell>
          <MobileFilterCell>
            <CustomSelect variant="filter" label={tr("kenh")} value={filters.channelId} onChange={setFilter("channelId")} options={optionsOf(catalogs.channel, tr("tatCaKenh"))} />
          </MobileFilterCell>
          <MobileFilterCell>
            <CustomSelect variant="filter" label={tr("nganhHang")} value={filters.industryId} onChange={setFilter("industryId")} options={optionsOf(catalogs.industry, tr("tatCaNganhHang"))} />
          </MobileFilterCell>
          <MobileFilterCell>
            <CustomSelect variant="filter" label={tr("trangThai")} value={filters.status} onChange={setFilter("status")} options={statusOptions} />
          </MobileFilterCell>
          {canManage && (
            <MobileFilterCell>
              <CustomSelect variant="filter" label={tr("loaiHD")} value={filters.contractType} onChange={setFilter("contractType")} options={contractOptions} />
            </MobileFilterCell>
          )}
          {hasFilter && clearButton("max-sm:hidden")}
        </div>

        {(hasFilter || canExport || canManage) && (
          <div className={cn(MOBILE_FILTER.full, "flex items-center gap-2 sm:hidden")}>
            {hasFilter && clearButton()}
            <div className="ml-auto flex items-center gap-2">{actionButtons}</div>
          </div>
        )}
      </div>

      <div className="overflow-x-auto rounded-xl border border-slate-200/70 bg-white">
        <table className="w-full min-w-[960px] text-[13px]">
          <thead>
            <tr className="border-b border-slate-100 bg-slate-50/60 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              <th className="whitespace-nowrap px-3 py-2.5">{tr("maNV")}</th>
              <th className="px-3 py-2.5">{tr("hoTen")}</th>
              <th className="px-3 py-2.5">{tr("chucDanh")}</th>
              <th className="px-3 py-2.5">{tr("phongBan")}</th>
              <th className="px-3 py-2.5" title={tr("quanLyTrucTiep")}>
                {tr("quanLy")}
              </th>
              <th className="whitespace-nowrap px-3 py-2.5">{tr("loaiHD")}</th>
              <th className="whitespace-nowrap px-3 py-2.5">{tr("ngayVaoLam")}</th>
              <th className="px-3 py-2.5">{tr("trangThai")}</th>
            </tr>
          </thead>
          <tbody aria-busy={loading || undefined}>
            {loading && !data
              ? Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i} className="border-b border-slate-50">
                    {Array.from({ length: 8 }).map((__, j) => (
                      <td key={j} className="px-3 py-3">
                        <div className="h-4 w-24 animate-pulse rounded bg-slate-100" />
                      </td>
                    ))}
                  </tr>
                ))
              : data?.rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setOpenId(row.id)}
                    data-employee-row
                    className={cn(
                      "cursor-pointer border-b border-slate-50 transition-colors hover:bg-slate-50",
                      loading && "opacity-60",
                      openId === row.id && "bg-blue-50/60",
                    )}
                  >
                    <td className="whitespace-nowrap px-3 py-2 font-mono text-[12px] text-slate-600">{row.code ?? "—"}</td>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-2.5">
                        <EmployeeAvatar name={row.fullName} avatarUrl={row.avatarUrl} />
                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenId(row.id);
                            }}
                            className="text-left font-medium text-slate-900 hover:text-blue-700"
                          >
                            {row.fullName}
                          </button>
                          {row.workEmail && <div className="text-[11px] text-slate-400">{row.workEmail}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-slate-600">{row.jobTitleName ?? "—"}</td>
                    <td className="px-3 py-2 text-slate-600">
                      <DepartmentCell row={row} />
                    </td>
                    <td className="px-3 py-2 text-slate-600">{row.managerName ?? "—"}</td>
                    {/* Loại HĐ: máy chủ chỉ trả cho hr.manage (D3) — người khác luôn "—". */}
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{row.contractType ? tlContractType(row.contractType) : "—"}</td>
                    <td className="whitespace-nowrap px-3 py-2 text-slate-600">{row.startDate ? fmt.date(row.startDate) : "—"}</td>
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
              {tr("thuLai")}
            </Button>
          </div>
        )}
        {!error && !loading && data && data.rows.length === 0 && (
          <div className="flex flex-col items-center gap-2 px-4 py-12 text-center">
            <Users className="size-8 text-slate-300" aria-hidden />
            <p className="text-[13px] font-medium text-slate-600">
              {hasFilter ? tr("khongCoNhanVienNao") : tr("chuaCoNhanVienNao")}
            </p>
            {hasFilter ? (
              <button type="button" onClick={resetFilters} className="text-[12px] text-blue-600 hover:underline">
                {tr("xoaBoLoc")}
              </button>
            ) : (
              canManage && (
                <Link href="/hr/employees/new" className="text-[12px] text-blue-600 hover:underline">
                  {tr("themNhanVienDauTien")}
                </Link>
              )
            )}
          </div>
        )}
      </div>

      {data && data.total > 0 && (
        <div className="flex items-center justify-between">
          <p className="text-[12px] text-slate-500">{tr("nhanVien", { total: data.total })}</p>
          <Pagination totalItems={data.total} pageSize={data.pageSize} currentPage={page} onPageChange={setPage} />
        </div>
      )}

      <EmployeeDrawer employeeId={openId} canManage={canManage} onClose={() => setOpenId(null)} onChanged={() => void load()} />
    </div>
  );
}
