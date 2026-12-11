"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Pencil } from "lucide-react";
import { EmployeeAvatar, StatusBadge } from "@/components/hr/hr-ui";
import { ContractsTab } from "@/components/hr/contracts-tab";
import { SalaryTab } from "@/components/hr/salary-tab";
import { GENDERS, parseYmd, type GenderValue, type PersonalField } from "@/lib/hr/hr-model";
import { employeeTypeLabel, toHrLocale } from "@/lib/hr/hr-i18n";
import type { EmployeeDetail, PersonRef } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";
import { useLocale, useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useFormat } from "@/components/i18n/use-format";
import type { BoundFormat } from "@/lib/locale-format";

const isGender = (value: string): value is GenderValue => (GENDERS as readonly string[]).includes(value);

// S2 — Hồ sơ nhân viên (OGS-13): 6 tab. Tab Cá nhân / Hợp đồng & tài liệu / Lịch sử chỉ có khi server trả dữ liệu đó (hr.manage hoặc
// chính chủ) — không có quyền thì ẩn hẳn, không hiện tab rỗng. Chỉ hr.manage sửa được. Tab "Lương" (OGS-68): chỉ quyền hr.salary.

type TabKey = "overview" | "work" | "assignments" | "personal" | "contracts" | "history" | "salary";


function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[160px_1fr] gap-3 border-b border-slate-50 py-2.5 text-[13px] last:border-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-900">{children || "—"}</dd>
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200/70 bg-white p-4">
      <h3 className="mb-2 text-[13px] font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}

function PersonLink({ person }: { person: PersonRef }) {
  return (
    <Link href={`/hr/employees/${person.id}`} className="group inline-flex items-center gap-2 rounded-lg py-1 pr-2 hover:bg-slate-50">
      <EmployeeAvatar name={person.fullName} avatarUrl={person.avatarUrl} size="sm" />
      <span className="text-[13px] font-medium text-slate-800 group-hover:text-blue-700">{person.fullName}</span>
      {person.jobTitleName && <span className="text-[12px] text-slate-400">· {person.jobTitleName}</span>}
      {person.status === "RESIGNED" && <StatusBadge status="RESIGNED" />}
    </Link>
  );
}

/** Phòng chính + phòng kiêm nhiệm (OGS-21). Không hiện nhãn trưởng phòng (OGS-95). */
function DepartmentsValue({ detail }: { detail: EmployeeDetail }) {
  const tr = useTranslations("components.hr.employeeProfile");
  const rows = [
    ...(detail.department ? [{ ...detail.department, secondary: false }] : []),
    ...detail.secondaryDepartments.map((d) => ({ ...d, secondary: true })),
  ];
  if (!rows.length) return null;
  return (
    <ul className="space-y-1">
      {rows.map((d) => (
        <li key={d.id} className="flex flex-wrap items-center gap-1.5">
          <span>{d.path}</span>
          <span
            className={cn(
              "rounded px-1.5 py-0.5 text-[11px]",
              d.secondary ? "bg-slate-100 text-slate-600" : "bg-blue-50 text-blue-700",
            )}
          >
            {d.secondary ? tr("kiemNhiem") : tr("chinh")}
          </span>
        </li>
      ))}
    </ul>
  );
}

const PERSONAL_GROUPS = (tr: Translate): { title: string; fields: PersonalField[] }[] => ([
  { title: tr("thongTinChung"), fields: ["birthDate", "gender", "address"] },
  { title: tr("canCuocCongDan"), fields: ["idNumber", "idIssuedDate", "idIssuedPlace"] },
  { title: tr("lienHeCaNhan"), fields: ["personalPhone", "personalEmail"] },
  { title: tr("lienHeKhanCap"), fields: ["emergencyName", "emergencyRelation", "emergencyPhone"] },
  { title: tr("nganHang"), fields: ["bankName", "bankAccount", "bankHolder"] },
]);

function personalValue(field: PersonalField, value: string | null, fmt: BoundFormat, tlGender: Translate): string {
  if (!value) return "";
  if (field === "birthDate" || field === "idIssuedDate") return parseYmd(value) ? fmt.date(value) : value;
  if (field === "gender") return isGender(value) ? tlGender(value) : value;
  return value;
}

export function EmployeeProfile({
  detail,
  canManage,
  canSalary,
  initialTab,
}: {
  detail: EmployeeDetail;
  canManage: boolean;
  /** Quyền lương hr.salary (OGS-68) — không có thì không có tab, không có tên trường. Server vẫn kiểm lại khi tải. */
  canSalary: boolean;
  initialTab?: "salary";
}) {
  const tlAssignmentRole = useTranslations("common.assignmentRole");
  const fmt = useFormat();
  const tlGender = useTranslations("common.gender");
  const tlPersonalField = useTranslations("common.personalField");
  const tr = useTranslations("components.hr.employeeProfile");
  const th = useTranslations("common.hrText");
  const locale = toHrLocale(useLocale());
  const employeeType = detail.employeeType ? employeeTypeLabel(detail.employeeType.name, locale) : null;
  const tabs: { key: TabKey; label: string }[] = [
    { key: "overview", label: tr("tongQuan") },
    { key: "work", label: tr("congViec") },
    { key: "assignments", label: tr("phanCongKenhNganhHang") },
    ...(detail.personal ? [{ key: "personal" as const, label: tr("caNhan") }] : []),
    ...(detail.contracts ? [{ key: "contracts" as const, label: tr("hopDongTaiLieu") }] : []),
    ...(detail.history ? [{ key: "history" as const, label: tr("lichSuThayDoi") }] : []),
    ...(canSalary ? [{ key: "salary" as const, label: tr("luong") }] : []),
  ];
  const [tab, setTab] = useState<TabKey>(initialTab && canSalary ? initialTab : "overview");
  const ownersCount = detail.assignments.filter((a) => a.role === "OWNER").length;

  return (
    <div className="space-y-5">
      <Link href="/hr/employees" className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-3.5" aria-hidden /> {tr("danhSachNhanVien")}
      </Link>

      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200/70 bg-white p-5">
        <EmployeeAvatar name={detail.fullName} avatarUrl={detail.avatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{detail.fullName}</h1>
            <StatusBadge status={detail.status} />
            {detail.isSelf && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">{tr("hoSoCuaBan")}</span>}
          </div>
          <p className="mt-1 text-[13px] text-slate-500">
            {[detail.jobTitle?.name, detail.department?.name].filter(Boolean).join(" · ") || tr("chuaCoChucDanhPhong")}
          </p>
          <p className="mt-0.5 text-[12px] text-slate-400">
            {tr("maNV")} <span className="font-mono">{detail.code ?? "—"}</span>
            {detail.workEmail && <> · {detail.workEmail}</>}
          </p>
        </div>
        {canManage && (
          <Link
            href={`/hr/employees/${detail.id}/edit`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="size-3.5" aria-hidden /> {tr("sua")}
          </Link>
        )}
      </div>

      <div role="tablist" aria-label={tr("hoSoNhanVien")} className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <button
            key={t.key}
            role="tab"
            type="button"
            aria-selected={tab === t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              "-mb-px border-b-2 px-3 py-2 text-[13px] font-medium transition-colors",
              tab === t.key ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800",
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === "overview" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={tr("thongTinCoBan")}>
              <dl>
                <Row label={tr("hoTen")}>{detail.fullName}</Row>
                <Row label={tr("maNV2")}>{detail.code}</Row>
                <Row label={tr("emailCongViec")}>{detail.workEmail}</Row>
                <Row label={tr("trangThai")}><StatusBadge status={detail.status} /></Row>
                <Row label={tr("ngayVaoLam")}>{fmt.date(detail.startDate)}</Row>
                <Row label={tr("taiKhoanDangNhap")}>{detail.hasAccount ? tr("daCo") : tr("chuaCo")}</Row>
              </dl>
            </Section>
            <Section title={tr("tomTatCongViec")}>
              <dl>
                <Row label={tr("phongBan")}>
                  {(detail.department || detail.secondaryDepartments.length > 0) && <DepartmentsValue detail={detail} />}
                </Row>
                <Row label={tr("chucDanh")}>{detail.jobTitle?.name}</Row>
                <Row label={tr("capBac")}>{detail.level?.name}</Row>
                <Row label={th("employeeType")}>{employeeType}</Row>
                <Row label={tr("quanLyTrucTiep")}>{detail.manager?.fullName}</Row>
                <Row label={tr("capDuoiTrucTiep")}>{detail.reports.length ? tr("nguoi", { length: detail.reports.length }) : ""}</Row>
                <Row label={tr("kenhPhuTrach")}>
                  {detail.assignments.length ? tr("oOwner", { length: detail.assignments.length, ownersCount }) : ""}
                </Row>
              </dl>
            </Section>
          </div>
        )}

        {tab === "work" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title={tr("viTri")}>
              <dl>
                <Row label={tr("phongChinh")}>{detail.department?.path}</Row>
                <Row label={tr("phongKiemNhiem")}>
                  {detail.secondaryDepartments.length > 0 && (
                    <ul className="space-y-0.5">
                      {detail.secondaryDepartments.map((d) => (
                        <li key={d.id}>{d.path}</li>
                      ))}
                    </ul>
                  )}
                </Row>
                <Row label={tr("chucDanh")}>{detail.jobTitle?.name}</Row>
                <Row label={tr("capBac")}>{detail.level?.name}</Row>
                <Row label={th("employeeType")}>{employeeType}</Row>
                <Row label={tr("quanLyTrucTiep")}>{detail.manager && <PersonLink person={detail.manager} />}</Row>
                <Row label={tr("baoCaoPhu")}>
                  {detail.secondaryManagers.length > 0 && (
                    <div className="flex flex-col">
                      {detail.secondaryManagers.map((p) => (
                        <PersonLink key={p.id} person={p} />
                      ))}
                    </div>
                  )}
                </Row>
              </dl>
            </Section>
            <Section title={tr("capDuoiTrucTiep2", { length: detail.reports.length })}>
              {detail.reports.length === 0 ? (
                <p className="py-2 text-[13px] text-slate-400">{tr("chuaCoCapDuoiTruc")}</p>
              ) : (
                <ul className="flex flex-col">
                  {detail.reports.map((p) => (
                    <li key={p.id}>
                      <PersonLink person={p} />
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          </div>
        )}

        {tab === "assignments" && (
          <Section title={tr("phanCongKenhNganhHang")}>
            {detail.assignments.length === 0 ? (
              <p className="py-2 text-[13px] text-slate-400">{tr("chuaPhuTrachKenhNao")}</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">{tr("kenh")}</th>
                    <th className="py-2 pr-3">{tr("nganhHang")}</th>
                    <th className="py-2">{tr("vaiTro")}</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.assignments.map((a) => (
                    <tr key={a.id} className="border-b border-slate-50 last:border-0">
                      <td className="py-2 pr-3 font-medium text-slate-800">{a.channelName}</td>
                      <td className={`py-2 pr-3 ${a.industryName === null ? "text-slate-500" : "text-slate-700"}`}>
                        {a.industryName ?? th("allIndustries")}
                      </td>
                      <td className="py-2">
                        <span className={`rounded px-1.5 py-0.5 text-[11px] ${a.role === "OWNER" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                          {tlAssignmentRole(a.role)}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        )}

        {tab === "personal" && detail.personal && (
          <div className="space-y-3">
            {!canManage && <p className="text-[12px] text-slate-500">{tr("chiHRSuaDuocThong")}</p>}
            <div className="grid gap-4 lg:grid-cols-2">
              {PERSONAL_GROUPS(tr).map((g) => (
                <Section key={g.title} title={g.title}>
                  <dl>
                    {g.fields.map((f) => (
                      <Row key={f} label={tlPersonalField(f)}>
                        {personalValue(f, detail.personal![f], fmt, tlGender)}
                      </Row>
                    ))}
                  </dl>
                </Section>
              ))}
            </div>
          </div>
        )}

        {tab === "contracts" && detail.contracts && (
          <ContractsTab employeeId={detail.id} contracts={detail.contracts} canManage={canManage} />
        )}

        {tab === "salary" && canSalary && <SalaryTab employeeId={detail.id} />}

        {tab === "history" && detail.history && (
          <Section title={tr("lichSuThayDoi")}>
            {detail.history.length === 0 ? (
              <p className="py-2 text-[13px] text-slate-400">{tr("chuaCoThayDoiNao")}</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-[13px]">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-3">{tr("thoiGian")}</th>
                      <th className="py-2 pr-3">{tr("nguoiSua")}</th>
                      <th className="py-2 pr-3">{tr("truong")}</th>
                      <th className="py-2">{tr("giaTriCuMoi")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.history.map((h) => (
                      <tr key={h.id} className="border-b border-slate-50 align-top last:border-0">
                        <td className="whitespace-nowrap py-2 pr-3 text-slate-500">
                          {fmt.dateTime(h.createdAt)}
                        </td>
                        <td className="py-2 pr-3 text-slate-700">{h.actorName ?? tr("heThong")}</td>
                        <td className="py-2 pr-3 font-medium text-slate-800">{h.field}</td>
                        <td className="py-2 text-slate-700">
                          <span className="text-slate-400 line-through decoration-slate-300">{h.oldValue ?? "—"}</span>
                          <span className="mx-1.5 text-slate-400">→</span>
                          <span>{h.newValue ?? "—"}</span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
        )}
      </div>
    </div>
  );
}
