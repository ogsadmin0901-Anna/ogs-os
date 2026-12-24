"use client";

import { useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Check, Plus, Trash2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PasswordInput } from "@/components/ui/password-input";
import { ResetPasswordDialog, type ResetPasswordTarget } from "@/components/users/reset-password-dialog";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { Field, inputClass } from "@/components/hr/hr-ui";
import { checkEmployeeDuplicate, saveEmployee } from "@/actions/hr-employees";
import { actionErrorMessage, actionErrorSource } from "@/lib/action-error";
import {
  ASSIGNMENT_ROLES,
  assignmentRowIssues,
  cellKey,
  EMPLOYEE_STATUSES,
  flattenTree,
  GENDERS,
  HR_MSG,
  isValidEmail,
  jobTitleChoices,
  normalizeEmail,
  PERSONAL_FIELD_LABEL,
  splitAssignmentRows,
  type AssignmentRoleValue,
  type EmployeeStatusValue,
  type PersonalField,
} from "@/lib/hr/hr-model";
import { employeeTypeLabel, toHrLocale } from "@/lib/hr/hr-i18n";
import type { CatalogOption, CatalogOptions, EmployeeFormValues, EmployeePickOption } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";
import { useLocale, useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// S3 — Thêm / sửa nhân viên (OGS-13): form 5 bước, đi lùi được, CHỈ ghi khi bấm "Lưu" ở bước cuối. Trùng mã / email báo ngay ở
// bước 1 khi rời ô (server kiểm lại khi lưu). Mục danh mục đã ngừng và NV nghỉ việc không hiện trong ô chọn (trừ giá trị đang có).
// Bước 2 (OGS-89): ô Chức danh chỉ hiện chức danh của phòng đang chọn, có lựa chọn "Xem tất cả chức danh"; thêm ô Loại nhân sự.

const STEPS = ["stepBasic", "stepJob", "stepChannels", "stepPersonal", "stepAccount"] as const;
const NONE = "";
/** Lựa chọn đặc biệt trong ô Chức danh (không phải giá trị): bật / tắt "Xem tất cả chức danh". */
const SHOW_ALL_TITLES = "__show_all_titles__";
const ONLY_DEPARTMENT_TITLES = "__only_department_titles__";

type Values = Omit<EmployeeFormValues, "id" | "accountUsername" | "accountUserId">;
type FieldErrors = Partial<Record<"code" | "fullName" | "workEmail" | "password", string | null>>;

const emptyPersonal = (): Values["personal"] => ({
  birthDate: null,
  gender: null,
  idNumber: null,
  idIssuedDate: null,
  idIssuedPlace: null,
  address: null,
  personalPhone: null,
  personalEmail: null,
  emergencyName: null,
  emergencyRelation: null,
  emergencyPhone: null,
  bankName: null,
  bankAccount: null,
  bankHolder: null,
});

const emptyValues = (): Values => ({
  code: "",
  fullName: "",
  workEmail: "",
  status: "PROBATION",
  startDate: "",
  departmentId: NONE,
  secondaryDepartmentIds: [],
  jobTitleId: NONE,
  levelId: NONE,
  employeeTypeId: NONE,
  managerId: NONE,
  secondaryManagerIds: [],
  assignments: [],
  personal: emptyPersonal(),
});

/** Ô chọn danh mục: mục đang dùng + mục đã ngừng nhưng hồ sơ đang giữ (ghi chú "ngừng sử dụng"). */
function catalogSelectOptions(
  t: Translate,
  items: CatalogOption[],
  keep: string,
  noneLabel: string,
  tree = false,
  labelOf: (name: string) => string = (name) => name,
): CustomSelectOption[] {
  const visible = items.filter((i) => i.isActive || i.id === keep);
  const rows = tree
    ? flattenTree(visible.map((i) => ({ ...i, parentId: i.parentId ?? null })))
    : visible.map((i) => ({ ...i, depth: 0 }));
  return [
    { value: NONE, label: noneLabel },
    ...rows.map((i) => ({
      value: i.id,
      label: i.isActive ? labelOf(i.name) : t("ngungSuDung", { name: labelOf(i.name) }),
      depth: i.depth || undefined,
    })),
  ];
}

/** Bước của form chứa lỗi server trả về (để nhảy tới đúng bước). */
function stepOfError(message: string): number {
  const step1: string[] = [HR_MSG.codeTaken, HR_MSG.codeRequired, HR_MSG.emailTaken, HR_MSG.emailRequired, HR_MSG.emailInvalid, HR_MSG.fullNameRequired];
  if (step1.includes(message) || message.startsWith("Ngày vào làm") || message.startsWith("Mã NV") || message.startsWith("Họ tên")) return 0;
  if (/quản lý|báo cáo phụ|Phòng ban|Phòng kiêm nhiệm|Chức danh|Cấp bậc|Loại nhân sự/i.test(message)) return 1;
  if (/owner|Ô |Kênh|Ngành|phân công|ô kênh/i.test(message)) return 2;
  if (/Mật khẩu|tài khoản|tên đăng nhập/i.test(message)) return 4;
  if (Object.values(PERSONAL_FIELD_LABEL).some((l) => message.includes(l)) || /CCCD|Giới tính|Email cá nhân|SĐT|người liên hệ|ngân hàng|Địa chỉ|Nơi cấp|Quan hệ/i.test(message)) return 3;
  return -1;
}

export function EmployeeWizard({
  initial,
  catalogs,
  people,
  cellOwners,
  canResetPassword = false,
}: {
  initial: EmployeeFormValues | null;
  catalogs: CatalogOptions;
  people: EmployeePickOption[];
  /** industryId null = phụ trách chính cả kênh (OGS-140). */
  cellOwners: { channelId: string; industryId: string | null; employeeId: string; fullName: string }[];
  /** OGS-236: người xem có users.edit (Admin / CEO) → nút "Đặt lại mật khẩu" ở bước 5 khi hồ sơ đã gắn tài khoản. */
  canResetPassword?: boolean;
}) {
  const tlAssignmentRole = useTranslations("common.assignmentRole");
  const tlHrMsg = useTranslations("common.hrMsg");
  const tlPersonalField = useTranslations("common.personalField");
  const tlEmployeeStatus = useTranslations("common.employeeStatus");
  const tlGender = useTranslations("common.gender");
  const t = useTranslations("components.hr.employeeWizard");
  const th = useTranslations("common.hrText");
  const locale = toHrLocale(useLocale());
  const router = useRouter();
  const employeeId = initial?.id ?? null;
  const [values, setValues] = useState<Values>(() => (initial ? { ...initial } : emptyValues()));
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [createAccount, setCreateAccount] = useState(false);
  const [password, setPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState<Record<string, boolean>>({});
  const [resetTarget, setResetTarget] = useState<ResetPasswordTarget | null>(null);

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));
  const setPersonal = (key: PersonalField, value: string) =>
    setValues((v) => ({ ...v, personal: { ...v.personal, [key]: value || null } }));

  // ---------- Bước 1: kiểm trùng khi rời ô ----------

  async function checkDuplicate(field: "code" | "workEmail") {
    const value = field === "code" ? values.code.trim() : normalizeEmail(values.workEmail);
    if (!value) return;
    if (field === "workEmail" && !isValidEmail(value)) {
      setErrors((e) => ({ ...e, workEmail: tlHrMsg("emailInvalid") }));
      return;
    }
    setChecking((c) => ({ ...c, [field]: true }));
    try {
      const res = await checkEmployeeDuplicate({ field, value, employeeId });
      setErrors((e) => ({ ...e, [field]: res.error }));
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongKiemTraTrungDuoc")));
    } finally {
      setChecking((c) => ({ ...c, [field]: false }));
    }
  }

  function validateStep1(): boolean {
    const next: FieldErrors = {
      code: values.code.trim() ? (errors.code === tlHrMsg("codeTaken") ? errors.code : null) : tlHrMsg("codeRequired"),
      fullName: values.fullName.trim() ? null : tlHrMsg("fullNameRequired"),
      workEmail: !values.workEmail.trim()
        ? tlHrMsg("emailRequired")
        : !isValidEmail(normalizeEmail(values.workEmail))
          ? tlHrMsg("emailInvalid")
          : errors.workEmail === tlHrMsg("emailTaken")
            ? errors.workEmail
            : null,
    };
    setErrors((e) => ({ ...e, ...next }));
    return !next.code && !next.fullName && !next.workEmail;
  }

  /** Đi lùi tự do; sang bước 2 trở đi thì bước 1 phải hợp lệ (không thì quay về bước 1). */
  function goTo(target: number) {
    setFormError(null);
    if (target > 0 && !validateStep1()) {
      setStep(0);
      return;
    }
    setStep(target);
  }

  // ---------- Bước 2: ô chọn người ----------

  const managerOptions = useMemo<CustomSelectOption[]>(() => {
    const keep = initial?.managerId ?? NONE;
    return [
      { value: NONE, label: t("khongCo") },
      ...people
        .filter((p) => p.id !== employeeId && (p.status !== "RESIGNED" || p.id === keep))
        .map((p) => ({ value: p.id, label: p.code ? `${p.fullName} (${p.code})` : p.fullName })),
    ];
  }, [initial?.managerId, t, people, employeeId]);

  const secondaryOptions = useMemo<CustomSelectOption[]>(() => {
    const keep = new Set(initial?.secondaryManagerIds ?? []);
    return people
      .filter(
        (p) =>
          p.id !== employeeId &&
          p.id !== values.managerId &&
          !values.secondaryManagerIds.includes(p.id) &&
          (p.status !== "RESIGNED" || keep.has(p.id)),
      )
      .map((p) => ({ value: p.id, label: p.code ? `${p.fullName} (${p.code})` : p.fullName }));
  }, [people, employeeId, values.managerId, values.secondaryManagerIds, initial?.secondaryManagerIds]);
  const personName = (id: string) => people.find((p) => p.id === id)?.fullName ?? "?";

  // Phòng kiêm nhiệm (OGS-21): không trùng phòng chính, phòng đã ngừng chỉ hiện khi NV đang kiêm nhiệm sẵn.
  const secondaryDeptOptions = useMemo<CustomSelectOption[]>(() => {
    const keep = new Set(initial?.secondaryDepartmentIds ?? []);
    const taken = new Set([values.departmentId, ...values.secondaryDepartmentIds]);
    const visible = catalogs.department.filter((d) => d.isActive || keep.has(d.id));
    return flattenTree(visible.map((d) => ({ ...d, parentId: d.parentId ?? null })))
      .filter((d) => !taken.has(d.id))
      .map((d) => ({ value: d.id, label: d.isActive ? d.name : t("ngungSuDung", { name: d.name }), depth: d.depth || undefined }));
  }, [catalogs.department, initial?.secondaryDepartmentIds, t, values.departmentId, values.secondaryDepartmentIds]);
  const departmentName = (id: string) => catalogs.department.find((d) => d.id === id)?.name ?? "?";

  // Chức danh (OGS-89): đã chọn phòng → chỉ chức danh của phòng + "Xem tất cả chức danh"; chưa chọn phòng / xem tất cả → mọi chức
  // danh đang dùng, nhóm theo phòng (chức danh chưa gắn phòng ở nhóm cuối). Bấm "Xem tất cả" thì danh sách mở lại ngay.
  const [showAllTitles, setShowAllTitles] = useState(false);
  const [titleMenu, setTitleMenu] = useState({ key: 0, reopen: false });
  const titlePick = useMemo(
    () =>
      jobTitleChoices(catalogs.jobTitle, {
        departmentId: values.departmentId || null,
        showAll: showAllTitles,
        keepId: initial?.jobTitleId || null,
        selectedId: values.jobTitleId || null,
      }),
    [catalogs.jobTitle, values.departmentId, values.jobTitleId, showAllTitles, initial?.jobTitleId],
  );
  const jobTitleOptions = useMemo<CustomSelectOption[]>(() => {
    const label = (i: CatalogOption) => (i.isActive ? i.name : t("ngungSuDung", { name: i.name }));
    const none: CustomSelectOption = { value: NONE, label: t("chuaChon") };
    const nameOf = (id: string) => catalogs.department.find((d) => d.id === id)?.name ?? "?";
    if (titlePick.filtered) {
      return [
        none,
        ...titlePick.items.map((i) => ({ value: i.id, label: label(i) })),
        {
          value: SHOW_ALL_TITLES,
          label: titlePick.hiddenCount > 0 ? th("showAllTitlesCount", { count: titlePick.hiddenCount }) : th("showAllTitles"),
        },
      ];
    }
    // Nhóm theo phòng, phòng theo thứ tự cây; chức danh chưa gắn phòng (hoặc phòng không còn) ở nhóm cuối.
    const deptOrder = flattenTree(catalogs.department.map((d) => ({ ...d, parentId: d.parentId ?? null }))).map((d) => d.id);
    const deptIndex = new Map(deptOrder.map((id, index) => [id, index]));
    const groupOf = (i: CatalogOption) =>
      i.departmentId && deptIndex.has(i.departmentId) ? nameOf(i.departmentId) : th("titleNoDepartmentGroup");
    const rank = (i: CatalogOption) => (i.departmentId ? (deptIndex.get(i.departmentId) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER);
    const sorted = titlePick.items
      .map((item, index) => ({ item, index }))
      .sort((a, b) => rank(a.item) - rank(b.item) || a.index - b.index)
      .map((x) => x.item);
    return [
      none,
      ...(values.departmentId ? [{ value: ONLY_DEPARTMENT_TITLES, label: th("onlyDepartmentTitles", { department: nameOf(values.departmentId) }) }] : []),
      ...sorted.map((i) => ({ value: i.id, label: label(i), group: groupOf(i) })),
    ];
  }, [titlePick, catalogs.department, values.departmentId, t, th]);
  const titleHint = !titlePick.filtered
    ? values.departmentId
      ? th("allTitlesHint")
      : undefined
    : titlePick.items.length === 0
      ? th("noTitleInDepartment")
      : th("departmentTitlesHint", { department: departmentName(values.departmentId) });

  function pickJobTitle(value: string) {
    if (value === SHOW_ALL_TITLES || value === ONLY_DEPARTMENT_TITLES) {
      setShowAllTitles(value === SHOW_ALL_TITLES);
      setTitleMenu((m) => ({ key: m.key + 1, reopen: true }));
      return;
    }
    setTitleMenu((m) => (m.reopen ? { ...m, reopen: false } : m));
    set("jobTitleId", value);
  }

  // ---------- Bước 3: phân công ----------

  // OGS-94: mỗi dòng = 1 kênh + nhiều ngành (chip) + vai trò; server tách thành từng cặp kênh × ngành khi lưu. Kênh / ngành đã
  // ngừng chỉ hiện khi hồ sơ đang giữ sẵn (kênh có trong hồ sơ / cặp kênh × ngành có trong hồ sơ).
  // OGS-140: ngành không bắt buộc — dòng không ngành = cả kênh ("Tất cả ngành"); dòng mới chưa chọn kênh, chưa chọn thì bỏ qua khi lưu.
  const initialCells = useMemo(
    () => new Set(splitAssignmentRows(initial?.assignments ?? []).map((a) => cellKey(a.channelId, a.industryId))),
    [initial?.assignments],
  );
  const initialChannels = useMemo(() => new Set((initial?.assignments ?? []).map((a) => a.channelId)), [initial?.assignments]);

  function addAssignment() {
    if (!catalogs.channel.some((c) => c.isActive)) {
      toast.error(t("chuaCoKenhNganhHang"));
      return;
    }
    set("assignments", [...values.assignments, { channelId: NONE, industryIds: [], role: "SUPPORT" }]);
  }
  function updateAssignment(index: number, patch: Partial<Values["assignments"][number]>) {
    set(
      "assignments",
      values.assignments.map((a, i) => (i === index ? { ...a, ...patch } : a)),
    );
  }

  const industryById = useMemo(() => new Map(catalogs.industry.map((i) => [i.id, i])), [catalogs.industry]);
  const assignmentIssues = useMemo(
    () =>
      assignmentRowIssues(
        values.assignments,
        cellOwners,
        employeeId,
        {
          channel: (id) => catalogs.channel.find((c) => c.id === id)?.name ?? "?",
          industry: (id) => industryById.get(id)?.name ?? "?",
        },
        {
          duplicateCell: (channel, industry) => t("nganhDaCoODongKhac", { channel, industry }),
          ownerTaken: (channel, industry, owner) => t("nganhDaCoOwner", { channel, industry, owner }),
          duplicateChannelWide: (channel) => th("channelWideDuplicate", { channel }),
          channelOwnerTaken: (_channel, owner) => th("channelOwnerTaken", { owner }),
        },
      ),
    [values.assignments, cellOwners, employeeId, catalogs.channel, industryById, t, th],
  );
  const hasAssignmentIssues = assignmentIssues.some((list) => list.length > 0);

  // ---------- Lưu ----------

  async function handleSave() {
    if (!validateStep1()) {
      setStep(0);
      return;
    }
    if (hasAssignmentIssues) {
      setFormError(th("assignmentRowErrors"));
      setStep(2);
      return;
    }
    if (createAccount && !initial?.accountUsername && password && password.length < 6) {
      setErrors((e) => ({ ...e, password: t("matKhauToiThieu6") }));
      return;
    }
    setSaving(true);
    setFormError(null);
    try {
      const { id } = await saveEmployee({
        id: employeeId,
        ...values,
        startDate: values.startDate || null,
        account: { create: createAccount && !initial?.accountUsername, password: createAccount ? password : undefined },
      });
      toast.success(employeeId ? t("daLuuHoSo") : t("daThemNhanVien"));
      router.push(`/hr/employees/${id}`);
      router.refresh();
    } catch (err) {
      // So luật bằng câu gốc của server (chưa dịch), hiện câu đã dịch.
      const source = actionErrorSource(err);
      const message = actionErrorMessage(err, t("khongLuuDuocHoSo"));
      const target = stepOfError(source);
      if (source === HR_MSG.codeTaken || source === HR_MSG.codeRequired) setErrors((e) => ({ ...e, code: message }));
      else if (source === HR_MSG.emailTaken || source === HR_MSG.emailRequired || source === HR_MSG.emailInvalid) {
        setErrors((e) => ({ ...e, workEmail: message }));
      } else setFormError(message);
      if (target >= 0) setStep(target);
      // Lỗi phân công (vd ngành / cả kênh vừa có owner khác): tải lại chủ các ô để lỗi hiện dưới đúng dòng (state form giữ nguyên).
      if (target === 2) router.refresh();
    } finally {
      setSaving(false);
    }
  }

  // ---------- Giao diện ----------

  const personalInput = (field: PersonalField, type: "text" | "date" | "email" | "tel" = "text", max = 200, className?: string) => (
    <Field label={tlPersonalField(field)} htmlFor={`p-${field}`} className={className}>
      <input
        id={`p-${field}`}
        type={type}
        maxLength={max}
        className={inputClass}
        value={values.personal[field] ?? ""}
        onChange={(e) => setPersonal(field, e.target.value)}
      />
    </Field>
  );

  let body: ReactNode = null;
  if (step === 0) {
    body = (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("maNhanVien")} required htmlFor="code" error={errors.code} hint={checking.code ? t("dangKiemTra") : undefined}>
          <input
            id="code"
            className={inputClass}
            value={values.code}
            maxLength={30}
            aria-invalid={!!errors.code}
            onChange={(e) => {
              set("code", e.target.value);
              setErrors((er) => ({ ...er, code: null }));
            }}
            onBlur={() => void checkDuplicate("code")}
            placeholder="VD: NV001"
          />
        </Field>
        <Field label={t("hoTen")} required htmlFor="fullName" error={errors.fullName}>
          <input
            id="fullName"
            className={inputClass}
            value={values.fullName}
            maxLength={120}
            aria-invalid={!!errors.fullName}
            onChange={(e) => {
              set("fullName", e.target.value);
              setErrors((er) => ({ ...er, fullName: null }));
            }}
          />
        </Field>
        <Field
          label={t("emailCongViec")}
          required
          htmlFor="workEmail"
          error={errors.workEmail}
          hint={checking.workEmail ? t("dangKiemTra") : t("dungLamTenDangNhap")}
        >
          <input
            id="workEmail"
            type="email"
            className={inputClass}
            value={values.workEmail}
            maxLength={255}
            aria-invalid={!!errors.workEmail}
            onChange={(e) => {
              set("workEmail", e.target.value);
              setErrors((er) => ({ ...er, workEmail: null }));
            }}
            onBlur={() => void checkDuplicate("workEmail")}
            placeholder={t("tenCongtyVn")}
          />
        </Field>
        <Field label={t("trangThai")} required>
          <CustomSelect
            value={values.status}
            onChange={(v) => set("status", v as EmployeeStatusValue)}
            options={EMPLOYEE_STATUSES.map((s) => ({ value: s, label: tlEmployeeStatus(s) }))}
            aria-label={t("trangThai")}
          />
        </Field>
        <Field label={t("ngayVaoLam")} htmlFor="startDate">
          <input id="startDate" type="date" className={inputClass} value={values.startDate} onChange={(e) => set("startDate", e.target.value)} />
        </Field>
      </div>
    );
  } else if (step === 1) {
    body = (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("phongBan")} hint={t("phongChinhHienODanh")}>
          <CustomSelect
            value={values.departmentId}
            onChange={(v) => {
              // Đổi phòng chính sang 1 phòng đang kiêm nhiệm → bỏ phòng đó khỏi kiêm nhiệm.
              setValues((cur) => ({ ...cur, departmentId: v, secondaryDepartmentIds: cur.secondaryDepartmentIds.filter((id) => id !== v) }));
              setShowAllTitles(false);
            }}
            options={catalogSelectOptions(t, catalogs.department, initial?.departmentId ?? NONE, t("chuaChon"), true)}
            alwaysSearchable
            aria-label={t("phongBan")}
          />
        </Field>
        <Field label={t("phongKiemNhiem")} hint={t("coTheChonNhieuPhong")}>
          <div className="space-y-2">
            {values.secondaryDepartmentIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {values.secondaryDepartmentIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-2.5 pr-1 text-[12px] text-slate-700">
                    {departmentName(id)}
                    <button
                      type="button"
                      onClick={() => set("secondaryDepartmentIds", values.secondaryDepartmentIds.filter((x) => x !== id))}
                      className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      aria-label={t("boPhongKiemNhiem", { value: departmentName(id) })}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <CustomSelect
              value=""
              onChange={(v) => v && set("secondaryDepartmentIds", [...values.secondaryDepartmentIds, v])}
              options={secondaryDeptOptions}
              placeholder={t("themPhongKiemNhiem")}
              alwaysSearchable
              emptyText={t("khongConPhongNaoDe")}
              aria-label={t("themPhongKiemNhiem2")}
            />
          </div>
        </Field>
        <Field label={t("chucDanh")} hint={titleHint}>
          <CustomSelect
            key={titleMenu.key}
            defaultOpen={titleMenu.reopen}
            onDismiss={() => setTitleMenu((m) => (m.reopen ? { ...m, reopen: false } : m))}
            value={values.jobTitleId}
            onChange={pickJobTitle}
            options={jobTitleOptions}
            alwaysSearchable
            emptyText={th("noJobTitleFound")}
            aria-label={t("chucDanh")}
          />
        </Field>
        <Field label={t("capBac")}>
          <CustomSelect
            value={values.levelId}
            onChange={(v) => set("levelId", v)}
            options={catalogSelectOptions(t, catalogs.level, initial?.levelId ?? NONE, t("chuaChon"))}
            aria-label={t("capBac")}
          />
        </Field>
        <Field label={th("employeeType")}>
          <CustomSelect
            value={values.employeeTypeId}
            onChange={(v) => set("employeeTypeId", v)}
            options={catalogSelectOptions(t, catalogs.employeeType, initial?.employeeTypeId ?? NONE, th("employeeTypeNone"), false, (name) =>
              employeeTypeLabel(name, locale),
            )}
            aria-label={th("employeeType")}
          />
        </Field>
        <Field label={t("quanLyTrucTiep")} hint={t("khongChonDuocCapDuoi")}>
          <CustomSelect
            value={values.managerId}
            onChange={(v) => {
              setValues((cur) => ({ ...cur, managerId: v, secondaryManagerIds: cur.secondaryManagerIds.filter((id) => id !== v) }));
            }}
            options={managerOptions}
            alwaysSearchable
            aria-label={t("quanLyTrucTiep")}
          />
        </Field>
        <Field label={t("baoCaoPhu")} className="sm:col-span-2" hint={t("coTheChonNhieuNguoi")}>
          <div className="space-y-2">
            {values.secondaryManagerIds.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {values.secondaryManagerIds.map((id) => (
                  <span key={id} className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-2.5 pr-1 text-[12px] text-slate-700">
                    {personName(id)}
                    <button
                      type="button"
                      onClick={() => set("secondaryManagerIds", values.secondaryManagerIds.filter((x) => x !== id))}
                      className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      aria-label={t("bo", { value: personName(id) })}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="sm:w-1/2">
              <CustomSelect
                value=""
                onChange={(v) => v && set("secondaryManagerIds", [...values.secondaryManagerIds, v])}
                options={secondaryOptions}
                placeholder={t("themNguoiBaoCaoPhu")}
                alwaysSearchable
                emptyText={t("khongConAiDeChon")}
                aria-label={t("themNguoiBaoCaoPhu2")}
              />
            </div>
          </div>
        </Field>
      </div>
    );
  } else if (step === 2) {
    const inactive = (name: string) => `${name} ${th("inactiveSuffix")}`;
    const channelOpts = (keep: string) =>
      catalogSelectOptions(t, catalogs.channel, keep, "", false, (name) => name).filter((o) => o.value !== NONE);
    const industryLabel = (id: string) => {
      const item = industryById.get(id);
      if (!item) return "?";
      return item.isActive ? item.name : inactive(item.name);
    };
    /** Ngành còn chọn thêm được ở 1 dòng: đang dùng, hoặc đã ngừng nhưng hồ sơ đang giữ cặp kênh × ngành đó. */
    const industryAddOpts = (row: Values["assignments"][number]): CustomSelectOption[] =>
      catalogs.industry
        .filter((i) => !row.industryIds.includes(i.id) && (i.isActive || initialCells.has(cellKey(row.channelId, i.id))))
        .map((i) => ({ value: i.id, label: i.isActive ? i.name : inactive(i.name) }));
    body = (
      <div className="space-y-3">
        <p className="text-[12px] text-slate-500">{th("assignmentHint")}</p>
        {values.assignments.length === 0 && (
          <p className="rounded-lg bg-slate-50 px-3 py-4 text-center text-[13px] text-slate-500">{th("assignmentEmpty")}</p>
        )}
        {values.assignments.map((a, index) => {
          const issues = assignmentIssues[index];
          return (
            <div key={index} className={cn("rounded-lg border p-3", issues.length ? "border-red-200" : "border-slate-200")}>
              <div className="grid gap-2 sm:grid-cols-[180px_1fr_140px_auto] sm:items-start">
                <Field label={th("assignmentChannel")}>
                  <CustomSelect
                    size="sm"
                    value={a.channelId}
                    onChange={(v) => updateAssignment(index, { channelId: v })}
                    options={channelOpts(initialChannels.has(a.channelId) ? a.channelId : NONE)}
                    placeholder={th("pickChannel")}
                    aria-label={th("assignmentChannel")}
                  />
                </Field>
                <Field label={th("assignmentIndustries")}>
                  <div className="space-y-1.5">
                    {a.industryIds.length === 0 && (
                      <span className="inline-flex rounded-full border border-dashed border-slate-200 px-2.5 py-0.5 text-[12px] text-slate-500">
                        {th("allIndustries")}
                      </span>
                    )}
                    {a.industryIds.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {a.industryIds.map((id) => (
                          <span
                            key={id}
                            className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pl-2.5 pr-1 text-[12px] text-slate-700"
                          >
                            {industryLabel(id)}
                            <button
                              type="button"
                              onClick={() => updateAssignment(index, { industryIds: a.industryIds.filter((x) => x !== id) })}
                              className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                              aria-label={th("removeIndustry", { name: industryLabel(id) })}
                            >
                              <X className="size-3" />
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                    <CustomSelect
                      size="sm"
                      value=""
                      onChange={(v) => v && updateAssignment(index, { industryIds: [...a.industryIds, v] })}
                      options={industryAddOpts(a)}
                      placeholder={th("addIndustry")}
                      alwaysSearchable
                      emptyText={th("noMoreIndustries")}
                      aria-label={th("addIndustry")}
                    />
                  </div>
                </Field>
                <Field label={th("assignmentRole")}>
                  <CustomSelect
                    size="sm"
                    value={a.role}
                    onChange={(v) => updateAssignment(index, { role: v as AssignmentRoleValue })}
                    options={ASSIGNMENT_ROLES.map((r) => ({ value: r, label: tlAssignmentRole(r) }))}
                    aria-label={th("assignmentRole")}
                  />
                </Field>
                <button
                  type="button"
                  onClick={() => set("assignments", values.assignments.filter((_, i) => i !== index))}
                  className="h-8 self-end rounded-md px-2 text-slate-400 hover:bg-red-50 hover:text-red-600 sm:mt-[22px] sm:self-start"
                  aria-label={th("removeAssignmentRow")}
                >
                  <Trash2 className="size-4" />
                </button>
              </div>
              {issues.length > 0 && (
                <ul className="mt-2 space-y-1" role="alert">
                  {issues.map((msg) => (
                    <li key={msg} className="flex items-start gap-1 text-[12px] text-red-600">
                      <TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden /> {msg}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        {values.assignments.length > 0 && <p className="text-[12px] text-slate-500">{th("assignmentRoleHint")}</p>}
        <Button variant="outline" size="sm" onClick={addAssignment} disabled={values.status === "RESIGNED"}>
          <Plus className="size-3.5" aria-hidden /> {th("addAssignmentRow")}
        </Button>
        {values.status === "RESIGNED" && <p className="text-[12px] text-slate-500">{tlHrMsg("resignedAssignment")}.</p>}
      </div>
    );
  } else if (step === 3) {
    body = (
      <div className="space-y-5">
        <p className="text-[12px] text-slate-500">{t("thongTinNhayCamChi")}</p>
        <div className="grid gap-4 sm:grid-cols-3">
          {personalInput("birthDate", "date")}
          <Field label={tlPersonalField("gender")}>
            <CustomSelect
              value={values.personal.gender ?? NONE}
              onChange={(v) => setPersonal("gender", v)}
              options={[{ value: NONE, label: t("chuaChon") }, ...GENDERS.map((g) => ({ value: g, label: tlGender(g) }))]}
              aria-label={t("gioiTinh")}
            />
          </Field>
          {personalInput("address", "text", 500)}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {personalInput("idNumber", "text", 20)}
          {personalInput("idIssuedDate", "date")}
          {personalInput("idIssuedPlace", "text", 200)}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {personalInput("personalPhone", "tel", 20)}
          {personalInput("personalEmail", "email", 255)}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {personalInput("emergencyName", "text", 120)}
          {personalInput("emergencyRelation", "text", 60)}
          {personalInput("emergencyPhone", "tel", 20)}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {personalInput("bankName", "text", 120)}
          {personalInput("bankAccount", "text", 40)}
          {personalInput("bankHolder", "text", 120)}
        </div>
      </div>
    );
  } else {
    const linkedUsername = initial?.accountUsername;
    const linkedUserId = initial?.accountUserId;
    body = linkedUsername ? (
      <div className="space-y-3">
        <div className="rounded-lg bg-emerald-50 px-4 py-3 text-[13px] text-emerald-800">
          {t("hoSoDaGanTai")} <span className="font-semibold">{linkedUsername}</span>.
        </div>
        {/* OGS-236: Admin / CEO đặt mật khẩu tạm — đọc tên đăng nhập ở trên cho người dùng; người dùng phải đổi khi đăng nhập. */}
        {canResetPassword && linkedUserId && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setResetTarget({ userId: linkedUserId, name: values.fullName || initial?.fullName || linkedUsername, username: linkedUsername })}
            >
              {t("datLaiMatKhau")}
            </Button>
            <span className="text-[12px] text-slate-500">{t("datLaiMatKhauHint")}</span>
          </div>
        )}
        <ResetPasswordDialog target={resetTarget} onClose={() => setResetTarget(null)} />
      </div>
    ) : (
      <div className="space-y-4">
        <label className="flex cursor-pointer items-start gap-2.5">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-blue-600"
            checked={createAccount}
            onChange={(e) => setCreateAccount(e.target.checked)}
          />
          <span>
            <span className="block text-[13px] font-medium text-slate-800">{t("taoTaiKhoanDangNhap")}</span>
            <span className="block text-[12px] text-slate-500">
              {t("tenDangNhapEmailCong", { value: normalizeEmail(values.workEmail) || t("chuaNhap") })}
            </span>
          </span>
        </label>
        {createAccount && (
          <Field
            label={t("matKhauBanDau")}
            htmlFor="password"
            error={errors.password}
            hint={t("toiThieu6KyTu")}
            className="sm:w-1/2"
          >
            <PasswordInput
              id="password"
              value={password}
              autoComplete="new-password"
              onChange={(e) => {
                setPassword(e.target.value);
                setErrors((er) => ({ ...er, password: null }));
              }}
            />
          </Field>
        )}
      </div>
    );
  }

  const last = step === STEPS.length - 1;
  return (
    <div className="space-y-5">
      <Link href={employeeId ? `/hr/employees/${employeeId}` : "/hr/employees"} className="inline-flex items-center gap-1 text-[12px] text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-3.5" aria-hidden /> {employeeId ? t("veHoSo") : t("danhSachNhanVien")}
      </Link>
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{employeeId ? t("suaHoSo", { fullName: initial?.fullName ?? "" }) : t("themNhanVien")}</h1>
        <p className="text-[13px] text-slate-500">{t("dienLanLuot5Buoc")}</p>
      </div>

      <ol className="flex flex-wrap gap-2" aria-label={t("cacBuoc")}>
        {STEPS.map((stepKey, index) => (
          <li key={stepKey}>
            <button
              type="button"
              onClick={() => goTo(index)}
              aria-current={step === index ? "step" : undefined}
              className={cn(
                "inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-[12px] font-medium transition-colors",
                step === index
                  ? "border-blue-600 bg-blue-50 text-blue-700"
                  : index < step
                    ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                    : "border-slate-200 bg-white text-slate-400 hover:bg-slate-50",
              )}
            >
              <span
                className={cn(
                  "flex size-5 items-center justify-center rounded-full text-[11px]",
                  step === index ? "bg-blue-600 text-white" : index < step ? "bg-emerald-500 text-white" : "bg-slate-100 text-slate-500",
                )}
              >
                {index < step ? <Check className="size-3" aria-hidden /> : index + 1}
              </span>
              {t(stepKey)}
            </button>
          </li>
        ))}
      </ol>

      <div className="rounded-xl border border-slate-200/70 bg-white p-5">
        <h2 className="mb-4 text-[15px] font-semibold text-slate-900">
          {t("buoc", { value: step + 1, value2: t(STEPS[step]) })}
        </h2>
        {formError && (
          <div className="mb-4 flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2.5 text-[13px] text-red-700" role="alert">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {formError}
          </div>
        )}
        {body}
      </div>

      <div className="flex items-center justify-between">
        <Button variant="ghost" size="sm" onClick={() => goTo(step - 1)} disabled={step === 0 || saving}>
          {t("quayLai")}
        </Button>
        {last ? (
          <Button size="sm" onClick={handleSave} disabled={saving}>
            {saving ? t("dangLuu") : t("luu")}
          </Button>
        ) : (
          <Button size="sm" onClick={() => goTo(step + 1)}>
            {t("tiep")}
          </Button>
        )}
      </div>
    </div>
  );
}
