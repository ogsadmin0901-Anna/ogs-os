"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft, Pencil } from "lucide-react";
import { EmployeeAvatar, StatusBadge } from "@/components/hr/hr-ui";
import { ContractsTab } from "@/components/hr/contracts-tab";
import { SalaryTab } from "@/components/hr/salary-tab";
import {
  ASSIGNMENT_ROLE_LABEL,
  formatDay,
  GENDER_LABEL,
  parseYmd,
  PERSONAL_FIELD_LABEL,
  type GenderValue,
  type PersonalField,
} from "@/lib/hr/hr-model";
import { employeeTypeLabel, hrText, type HrLocale } from "@/lib/hr/hr-i18n";
import type { EmployeeDetail, PersonRef } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";

// S2 — Hồ sơ nhân viên (OGS-13): 6 tab. Tab Cá nhân / Hợp đồng & tài liệu / Lịch sử chỉ có khi server trả dữ liệu đó (hr.manage hoặc
// chính chủ) — không có quyền thì ẩn hẳn, không hiện tab rỗng. Chỉ hr.manage sửa được. Tab "Lương" (OGS-68): chỉ quyền hr.salary.

type TabKey = "overview" | "work" | "assignments" | "personal" | "contracts" | "history" | "salary";

const day = (ymd: string | null | undefined) => (ymd ? formatDay(parseYmd(ymd)) : "—");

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

/** Phòng chính + phòng kiêm nhiệm (OGS-21); phòng NV đang làm Trưởng phòng có nhãn. */
function DepartmentsValue({ detail }: { detail: EmployeeDetail }) {
  const headIds = new Set(detail.headOf.map((d) => d.id));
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
            {d.secondary ? "Kiêm nhiệm" : "Chính"}
          </span>
          {headIds.has(d.id) && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium text-amber-700">Trưởng phòng</span>}
        </li>
      ))}
    </ul>
  );
}

const PERSONAL_GROUPS: { title: string; fields: PersonalField[] }[] = [
  { title: "Thông tin chung", fields: ["birthDate", "gender", "address"] },
  { title: "CCCD", fields: ["idNumber", "idIssuedDate", "idIssuedPlace"] },
  { title: "Liên hệ cá nhân", fields: ["personalPhone", "personalEmail"] },
  { title: "Liên hệ khẩn cấp", fields: ["emergencyName", "emergencyRelation", "emergencyPhone"] },
  { title: "Ngân hàng", fields: ["bankName", "bankAccount", "bankHolder"] },
];

function personalValue(field: PersonalField, value: string | null): string {
  if (!value) return "";
  if (field === "birthDate" || field === "idIssuedDate") return day(value);
  if (field === "gender") return GENDER_LABEL[value as GenderValue] ?? value;
  return value;
}

export function EmployeeProfile({
  detail,
  canManage,
  canSalary,
  initialTab,
  locale = "vi",
}: {
  detail: EmployeeDetail;
  canManage: boolean;
  /** Quyền lương hr.salary (OGS-68) — không có thì không có tab, không có tên trường. Server vẫn kiểm lại khi tải. */
  canSalary: boolean;
  initialTab?: "salary";
  /** Ngôn ngữ của phần chữ mới OGS-89 (Loại nhân sự). */
  locale?: HrLocale;
}) {
  const t = hrText(locale);
  const employeeType = detail.employeeType ? employeeTypeLabel(detail.employeeType.name, locale) : null;
  const tabs: { key: TabKey; label: string }[] = [
    { key: "overview", label: "Tổng quan" },
    { key: "work", label: "Công việc" },
    { key: "assignments", label: "Phân công kênh & ngành hàng" },
    ...(detail.personal ? [{ key: "personal" as const, label: "Cá nhân" }] : []),
    ...(detail.contracts ? [{ key: "contracts" as const, label: "Hợp đồng & tài liệu" }] : []),
    ...(detail.history ? [{ key: "history" as const, label: "Lịch sử thay đổi" }] : []),
    ...(canSalary ? [{ key: "salary" as const, label: "Lương" }] : []),
  ];
  const [tab, setTab] = useState<TabKey>(initialTab && canSalary ? initialTab : "overview");
  const ownersCount = detail.assignments.filter((a) => a.role === "OWNER").length;

  return (
    <div className="space-y-5">
      <Link href="/hr/employees" className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-3.5" aria-hidden /> Danh sách nhân viên
      </Link>

      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200/70 bg-white p-5">
        <EmployeeAvatar name={detail.fullName} avatarUrl={detail.avatarUrl} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold text-slate-900">{detail.fullName}</h1>
            <StatusBadge status={detail.status} />
            {detail.isSelf && <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">Hồ sơ của bạn</span>}
          </div>
          <p className="mt-1 text-[13px] text-slate-500">
            {[detail.jobTitle?.name, detail.department?.name].filter(Boolean).join(" · ") || "Chưa có chức danh / phòng ban"}
          </p>
          <p className="mt-0.5 text-[12px] text-slate-400">
            Mã NV: <span className="font-mono">{detail.code ?? "—"}</span>
            {detail.workEmail && <> · {detail.workEmail}</>}
          </p>
        </div>
        {canManage && (
          <Link
            href={`/hr/employees/${detail.id}/edit`}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50"
          >
            <Pencil className="size-3.5" aria-hidden /> Sửa
          </Link>
        )}
      </div>

      <div role="tablist" aria-label="Hồ sơ nhân viên" className="flex flex-wrap gap-1 border-b border-slate-200">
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
            <Section title="Thông tin cơ bản">
              <dl>
                <Row label="Họ tên">{detail.fullName}</Row>
                <Row label="Mã NV">{detail.code}</Row>
                <Row label="Email công việc">{detail.workEmail}</Row>
                <Row label="Trạng thái"><StatusBadge status={detail.status} /></Row>
                <Row label="Ngày vào làm">{day(detail.startDate)}</Row>
                <Row label="Tài khoản đăng nhập">{detail.hasAccount ? "Đã có" : "Chưa có"}</Row>
              </dl>
            </Section>
            <Section title="Tóm tắt công việc">
              <dl>
                <Row label="Phòng ban">
                  {(detail.department || detail.secondaryDepartments.length > 0) && <DepartmentsValue detail={detail} />}
                </Row>
                <Row label="Chức danh">{detail.jobTitle?.name}</Row>
                <Row label="Cấp bậc">{detail.level?.name}</Row>
                <Row label={t("employeeType")}>{employeeType}</Row>
                <Row label="Quản lý trực tiếp">{detail.manager?.fullName}</Row>
                <Row label="Cấp dưới trực tiếp">{detail.reports.length ? `${detail.reports.length} người` : ""}</Row>
                <Row label="Kênh phụ trách">
                  {detail.assignments.length ? `${detail.assignments.length} ô (${ownersCount} owner)` : ""}
                </Row>
              </dl>
            </Section>
          </div>
        )}

        {tab === "work" && (
          <div className="grid gap-4 lg:grid-cols-2">
            <Section title="Vị trí">
              <dl>
                <Row label="Phòng chính">{detail.department?.path}</Row>
                <Row label="Phòng kiêm nhiệm">
                  {detail.secondaryDepartments.length > 0 && (
                    <ul className="space-y-0.5">
                      {detail.secondaryDepartments.map((d) => (
                        <li key={d.id}>{d.path}</li>
                      ))}
                    </ul>
                  )}
                </Row>
                <Row label="Trưởng phòng của">{detail.headOf.map((d) => d.name).join(", ")}</Row>
                <Row label="Chức danh">{detail.jobTitle?.name}</Row>
                <Row label="Cấp bậc">{detail.level?.name}</Row>
                <Row label={t("employeeType")}>{employeeType}</Row>
                <Row label="Quản lý trực tiếp">{detail.manager && <PersonLink person={detail.manager} />}</Row>
                <Row label="Báo cáo phụ">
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
            <Section title={`Cấp dưới trực tiếp (${detail.reports.length})`}>
              {detail.reports.length === 0 ? (
                <p className="py-2 text-[13px] text-slate-400">Chưa có cấp dưới trực tiếp</p>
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
          <Section title="Phân công kênh & ngành hàng">
            {detail.assignments.length === 0 ? (
              <p className="py-2 text-[13px] text-slate-400">Chưa phụ trách kênh nào</p>
            ) : (
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">Kênh</th>
                    <th className="py-2 pr-3">Ngành hàng</th>
                    <th className="py-2 pr-3">Vai trò</th>
                    <th className="py-2">Scope</th>
                  </tr>
                </thead>
                <tbody>
                  {detail.assignments.map((a) => (
                    <tr key={a.id} className="border-b border-slate-50 last:border-0">
                      <td className="py-2 pr-3 font-medium text-slate-800">{a.channelName}</td>
                      <td className="py-2 pr-3 text-slate-700">{a.industryName}</td>
                      <td className="py-2 pr-3">
                        <span className={`rounded px-1.5 py-0.5 text-[11px] ${a.role === "OWNER" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                          {ASSIGNMENT_ROLE_LABEL[a.role]}
                        </span>
                      </td>
                      <td className="py-2 text-slate-600">{a.scopeName ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Section>
        )}

        {tab === "personal" && detail.personal && (
          <div className="space-y-3">
            {!canManage && <p className="text-[12px] text-slate-500">Chỉ HR sửa được thông tin này. Cần đổi thì báo HR.</p>}
            <div className="grid gap-4 lg:grid-cols-2">
              {PERSONAL_GROUPS.map((g) => (
                <Section key={g.title} title={g.title}>
                  <dl>
                    {g.fields.map((f) => (
                      <Row key={f} label={PERSONAL_FIELD_LABEL[f]}>
                        {personalValue(f, detail.personal![f])}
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
          <Section title="Lịch sử thay đổi">
            {detail.history.length === 0 ? (
              <p className="py-2 text-[13px] text-slate-400">Chưa có thay đổi nào</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-[13px]">
                  <thead>
                    <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      <th className="py-2 pr-3">Thời gian</th>
                      <th className="py-2 pr-3">Người sửa</th>
                      <th className="py-2 pr-3">Trường</th>
                      <th className="py-2">Giá trị cũ → mới</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detail.history.map((h) => (
                      <tr key={h.id} className="border-b border-slate-50 align-top last:border-0">
                        <td className="whitespace-nowrap py-2 pr-3 text-slate-500">
                          {new Date(h.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}
                        </td>
                        <td className="py-2 pr-3 text-slate-700">{h.actorName ?? "Hệ thống"}</td>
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
