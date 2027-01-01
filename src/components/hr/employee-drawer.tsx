"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CheckSquare, ExternalLink, LoaderCircle, Pencil, Square, UserMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { EmployeeAvatar, StatusBadge } from "@/components/hr/hr-ui";
import { useFormat } from "@/components/i18n/use-format";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { getEmployeeDrawer, resignEmployee, setOffboardingItem } from "@/actions/hr-employees";
import { actionErrorMessage } from "@/lib/action-error";
import { GENDERS, type GenderValue, type PersonalField } from "@/lib/hr/hr-model";
import { canResign, offboardingProgress, OFFBOARD_MSG, RESIGN_REASON_MAX, type OffboardingItemCode } from "@/lib/hr/offboarding-model";
import type { EmployeeDrawerData } from "@/lib/hr/queries";
import { cn } from "@/lib/utils";

// OGS-419 — Drawer hồ sơ nhân viên ở tab Nhân viên (People): 5 phần Thông tin cơ bản · Công việc · Hợp đồng · Hội nhập · Lịch sử thay đổi,
// + khối "Việc cần làm khi nghỉ việc" khi NV đang Nghỉ việc (chỉ HR quản lý). Máy tính: tấm bên phải; điện thoại: chiếm cả màn.
// Dữ liệu tải qua getEmployeeDrawer (máy chủ đã lọc theo quyền). Ô "—" = không có quyền xem (máy chủ không trả); "Chưa có dữ liệu" = được
// xem nhưng trống. Không có Lương (xem ở trang hồ sơ đầy đủ, kiểm quyền riêng).

const isGender = (value: string): value is GenderValue => (GENDERS as readonly string[]).includes(value);

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200/70 bg-white p-3.5 sm:p-4">
      <h3 className="mb-1.5 text-[13px] font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 border-b border-slate-50 py-2 text-[13px] last:border-0 sm:grid-cols-[150px_minmax(0,1fr)]">
      <dt className="text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-slate-900">{children}</dd>
    </div>
  );
}

export function EmployeeDrawer({
  employeeId,
  canManage,
  onClose,
  onChanged,
}: {
  /** null = đóng. */
  employeeId: string | null;
  canManage: boolean;
  onClose: () => void;
  /** Đã đổi dữ liệu (Nghỉ việc) — danh sách tải lại. */
  onChanged: () => void;
}) {
  const t = useTranslations("components.hr.employeeDrawer");
  const tlContractType = useTranslations("common.contractType");
  const tlGender = useTranslations("common.gender");
  const tlPersonalField = useTranslations("common.personalField");
  const tlAssignmentRole = useTranslations("common.assignmentRole");
  const th = useTranslations("common.hrText");
  const fmt = useFormat();
  const titleId = useId();
  const open = employeeId !== null;
  const panelRef = useFocusTrap<HTMLDivElement>({ active: open });
  const [data, setData] = useState<EmployeeDrawerData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resignOpen, setResignOpen] = useState(false);
  const [resignDate, setResignDate] = useState("");
  const [resignReason, setResignReason] = useState("");
  const [resignError, setResignError] = useState<string | null>(null);
  const [resigning, setResigning] = useState(false);
  const [ticking, setTicking] = useState<OffboardingItemCode | null>(null);
  const requestId = useRef(0);

  const load = useCallback(
    async (id: string, keep: boolean) => {
      const req = ++requestId.current;
      setLoading(true);
      setError(null);
      if (!keep) setData(null);
      try {
        const res = await getEmployeeDrawer(id);
        if (req === requestId.current) setData(res);
      } catch (err) {
        if (req === requestId.current) setError(actionErrorMessage(err, t("khongTaiDuoc")));
      } finally {
        if (req === requestId.current) setLoading(false);
      }
    },
    [t],
  );

  useEffect(() => {
    setResignOpen(false);
    if (employeeId) void load(employeeId, false);
    else {
      requestId.current++;
      setData(null);
      setError(null);
    }
  }, [employeeId, load]);

  useEffect(() => {
    if (!open) return;
    // Esc đã được ô chọn / hộp khác dùng (preventDefault) thì bỏ qua; đang lưu Nghỉ việc thì không đóng.
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || resigning) return;
      onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, resigning]);

  if (!open || typeof document === "undefined") return null;

  const detail = data?.detail ?? null;
  const empty = <span className="text-slate-400">{t("chuaCoDuLieu")}</span>;
  const denied = (
    <span className="text-slate-400" title={t("khongCoQuyenXem")}>
      —
    </span>
  );
  /** Ô thường: có giá trị → hiện; trống → "Chưa có dữ liệu". */
  const val = (v: ReactNode) => (v === null || v === undefined || v === "" ? empty : v);

  function personal(field: PersonalField): ReactNode {
    if (!detail?.personal) return denied;
    const v = detail.personal[field];
    if (!v) return empty;
    if (field === "birthDate") return fmt.date(v);
    if (field === "gender") return isGender(v) ? tlGender(v) : v;
    return v;
  }

  function openResign() {
    setResignDate("");
    setResignReason("");
    setResignError(null);
    setResignOpen(true);
  }

  async function confirmResign() {
    if (!detail) return;
    if (!resignDate) {
      setResignError(t("canNgayNghi"));
      return;
    }
    setResigning(true);
    try {
      await resignEmployee({ employeeId: detail.id, resignedOn: resignDate, reason: resignReason.trim() || null });
      toast.success(t("daChoNghiViec", { name: detail.fullName }));
      setResignOpen(false);
      onChanged();
      await load(detail.id, true);
    } catch (err) {
      setResignError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setResigning(false);
    }
  }

  async function toggleItem(code: OffboardingItemCode, done: boolean) {
    if (!detail) return;
    setTicking(code);
    try {
      await setOffboardingItem({ employeeId: detail.id, itemCode: code, done });
      await load(detail.id, true);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setTicking(null);
    }
  }

  const progress = data?.offboarding ? offboardingProgress(data.offboarding) : null;

  return createPortal(
    <div className="fixed inset-0 z-[100] flex justify-end bg-black/30" onMouseDown={(e) => e.target === e.currentTarget && !resigning && onClose()}>
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={loading || undefined}
        data-employee-drawer
        className="flex h-full w-full min-w-0 flex-col bg-slate-50 shadow-2xl sm:max-w-[560px] sm:border-l sm:border-slate-200"
      >
        <div className="flex items-start gap-3 border-b border-slate-200 bg-white px-4 py-3">
          {detail && <EmployeeAvatar name={detail.fullName} avatarUrl={detail.avatarUrl} size="lg" />}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 id={titleId} className="break-words text-[16px] font-semibold leading-snug text-slate-900">
                {detail?.fullName ?? t("hoSoNhanVien")}
              </h2>
              {detail && <StatusBadge status={detail.status} />}
            </div>
            {detail && (
              <p className="mt-0.5 break-words text-[12px] text-slate-500">
                <span className="font-mono">{detail.code ?? "—"}</span>
                {detail.workEmail && <> · {detail.workEmail}</>}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={resigning}
            aria-label={t("dong")}
            title={t("dong")}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 disabled:opacity-50"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        {detail && (
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-4 py-2">
            <Link
              href={`/hr/employees/${detail.id}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50"
            >
              <ExternalLink className="size-3.5" aria-hidden /> {t("moHoSoDayDu")}
            </Link>
            {canManage && (
              <Link
                href={`/hr/employees/${detail.id}/edit`}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 text-[12px] font-medium text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="size-3.5" aria-hidden /> {t("sua")}
              </Link>
            )}
            {canManage && canResign(detail.status) && (
              <button
                type="button"
                onClick={openResign}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-red-200 px-2.5 text-[12px] font-medium text-red-700 hover:bg-red-50"
              >
                <UserMinus className="size-3.5" aria-hidden /> {t("nghiViec")}
              </button>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overflow-x-hidden p-3 sm:p-4">
          {loading && !detail && (
            <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-slate-500">
              <LoaderCircle className="size-4 animate-spin" aria-hidden /> {t("dangTai")}
            </div>
          )}
          {error && !loading && (
            <div className="flex flex-col items-center gap-2 py-12 text-center" role="alert">
              <p className="text-[13px] text-red-600">{error}</p>
              {employeeId && (
                <Button variant="outline" size="sm" onClick={() => void load(employeeId, false)}>
                  {t("thuLai")}
                </Button>
              )}
            </div>
          )}

          {detail && data && (
            <>
              {resignOpen && (
                <section className="rounded-xl border border-red-200 bg-white p-3.5 sm:p-4" data-resign-form aria-labelledby="resign-title">
                  <h3 id="resign-title" className="text-[13px] font-semibold text-slate-900">
                    {t("choNghiViecTitle", { name: detail.fullName })}
                  </h3>
                  <p className="mt-1 text-[12px] leading-relaxed text-slate-500">{t("choNghiViecMoTa")}</p>
                  <div className="mt-3 space-y-3">
                    <div>
                      <label htmlFor="resign-date" className="mb-1 block text-[12px] font-semibold text-slate-600">
                        {t("ngayNghiViec")} <span className="text-red-500">*</span>
                      </label>
                      <DmyDatePicker
                        id="resign-date"
                        value={resignDate}
                        onChange={(v) => {
                          setResignDate(v);
                          setResignError(null);
                        }}
                        disabled={resigning}
                        placeholder={t("ddmmyyyy")}
                        clearLabel={t("boNgay")}
                      />
                    </div>
                    <div>
                      <label htmlFor="resign-reason" className="mb-1 block text-[12px] font-semibold text-slate-600">
                        {t("lyDoNghiTuyChon")}
                      </label>
                      <textarea
                        id="resign-reason"
                        value={resignReason}
                        maxLength={RESIGN_REASON_MAX}
                        onChange={(e) => setResignReason(e.target.value)}
                        disabled={resigning}
                        rows={3}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-[13px] outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                      />
                    </div>
                    {resignError && (
                      <p className="text-[12px] text-red-600" role="alert">
                        {resignError === OFFBOARD_MSG.dateRequired ? t("canNgayNghi") : resignError}
                      </p>
                    )}
                    <div className="flex items-center justify-end gap-2">
                      <Button variant="ghost" size="sm" onClick={() => setResignOpen(false)} disabled={resigning}>
                        {t("huy")}
                      </Button>
                      <Button
                        size="sm"
                        onClick={() => void confirmResign()}
                        disabled={resigning}
                        aria-busy={resigning || undefined}
                        className="bg-red-600 text-white hover:bg-red-700"
                      >
                        {resigning ? t("dangLuu") : t("xacNhanNghiViec")}
                      </Button>
                    </div>
                  </div>
                </section>
              )}

              {data.offboarding && progress && (
                <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 sm:p-4" data-offboarding-checklist>
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <h3 className="text-[13px] font-semibold text-slate-900">{t("viecKhiNghiViec")}</h3>
                    <span className="shrink-0 text-[12px] text-slate-600">{t("daXong", { done: progress.done, total: progress.total })}</span>
                  </div>
                  <ul className="space-y-1">
                    {data.offboarding.map((item) => {
                      const busy = ticking === item.code;
                      return (
                        <li key={item.code}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={item.done}
                            disabled={ticking !== null}
                            onClick={() => void toggleItem(item.code, !item.done)}
                            className="flex w-full items-start gap-2 rounded-lg px-1.5 py-1.5 text-left hover:bg-amber-100/60 disabled:cursor-wait"
                          >
                            {busy ? (
                              <LoaderCircle className="mt-0.5 size-4 shrink-0 animate-spin text-slate-500" aria-hidden />
                            ) : item.done ? (
                              <CheckSquare className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
                            ) : (
                              <Square className="mt-0.5 size-4 shrink-0 text-slate-400" aria-hidden />
                            )}
                            <span className="min-w-0 flex-1">
                              <span className={cn("text-[13px]", item.done ? "text-slate-500 line-through" : "text-slate-900")}>
                                {t(`muc.${item.code}`)}
                              </span>
                              {item.done && (
                                <span className="block text-[11px] text-slate-500">
                                  {t("nguoiTick", { name: item.doneByName ?? t("heThong"), time: item.doneAt ? fmt.dateTime(item.doneAt) : "—" })}
                                </span>
                              )}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <Section title={t("thongTinCoBan")}>
                <dl>
                  <Row label={t("hoTen")}>{detail.fullName}</Row>
                  <Row label={t("maNV")}>{val(detail.code)}</Row>
                  <Row label={t("emailCongViec")}>{val(detail.workEmail)}</Row>
                  <Row label={t("trangThai")}>
                    <StatusBadge status={detail.status} />
                  </Row>
                  <Row label={tlPersonalField("birthDate")}>{personal("birthDate")}</Row>
                  <Row label={tlPersonalField("gender")}>{personal("gender")}</Row>
                  <Row label={tlPersonalField("personalPhone")}>{personal("personalPhone")}</Row>
                  <Row label={tlPersonalField("personalEmail")}>{personal("personalEmail")}</Row>
                  <Row label={t("taiKhoanDangNhap")}>{detail.hasAccount ? t("daCo") : t("chuaCo")}</Row>
                </dl>
              </Section>

              <Section title={t("congViec")}>
                <dl>
                  <Row label={t("phongBan")}>
                    {detail.department || detail.secondaryDepartments.length > 0 ? (
                      <ul className="space-y-0.5">
                        {detail.department && <li>{detail.department.path}</li>}
                        {detail.secondaryDepartments.map((d) => (
                          <li key={d.id} className="text-slate-600">
                            {t("kiemNhiem", { name: d.path })}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      empty
                    )}
                  </Row>
                  <Row label={t("chucDanh")}>{val(detail.jobTitle?.name)}</Row>
                  <Row label={t("capBac")}>{val(detail.level?.name)}</Row>
                  <Row label={th("employeeType")}>{val(detail.employeeType?.name)}</Row>
                  <Row label={t("quanLy")}>{val(detail.manager?.fullName)}</Row>
                  <Row label={t("ngayVaoLam")}>{detail.startDate ? fmt.date(detail.startDate) : empty}</Row>
                  <Row label={t("kenhPhuTrach")}>
                    {detail.assignments.length === 0 ? (
                      empty
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {detail.assignments.map((a) => (
                          <span
                            key={a.id}
                            className={cn("rounded px-1.5 py-0.5 text-[11px]", a.role === "OWNER" ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600")}
                          >
                            {a.channelName} · {a.industryName ?? th("allIndustries")} · {tlAssignmentRole(a.role)}
                          </span>
                        ))}
                      </div>
                    )}
                  </Row>
                  {detail.status === "RESIGNED" && (
                    <>
                      <Row label={t("ngayNghiViec")}>{data.resignedAt ? fmt.date(data.resignedAt) : empty}</Row>
                      <Row label={t("lyDoNghi")}>{"resignReason" in data ? val(data.resignReason) : denied}</Row>
                    </>
                  )}
                </dl>
              </Section>

              <Section title={t("hopDong")}>
                <dl>
                  <Row label={t("loaiHopDong")}>
                    {"contractType" in data ? (data.contractType ? tlContractType(data.contractType) : empty) : denied}
                  </Row>
                </dl>
                {detail.contracts ? (
                  detail.contracts.length === 0 ? null : (
                    <ul className="mt-1 space-y-1.5">
                      {detail.contracts.map((c) => (
                        <li key={c.id} className="rounded-lg border border-slate-100 px-2.5 py-2 text-[12px] text-slate-700">
                          <span className="font-medium text-slate-900">{tlContractType(c.type)}</span>
                          {c.number && <> · {c.number}</>}
                          <span className="block text-slate-500">
                            {fmt.date(c.startDate)} – {c.endDate ? fmt.date(c.endDate) : t("khongThoiHan")}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )
                ) : (
                  <p className="mt-1 text-[12px] text-slate-400">{t("chiHrXem")}</p>
                )}
              </Section>

              <Section title={t("hoiNhap")}>
                <p className="py-1 text-[13px] text-slate-400">{t("chuaCoDuLieu")}</p>
              </Section>

              <Section title={t("lichSuThayDoi")}>
                {!detail.history ? (
                  <p className="py-1 text-[12px] text-slate-400">— {t("chiHrXem")}</p>
                ) : detail.history.length === 0 ? (
                  <p className="py-1 text-[13px] text-slate-400">{t("chuaCoDuLieu")}</p>
                ) : (
                  <ul className="divide-y divide-slate-50">
                    {detail.history.slice(0, 50).map((h) => (
                      <li key={h.id} className="py-2 text-[12px]">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-2 text-slate-500">
                          <span className="font-medium text-slate-800">{h.field}</span>
                          <span>
                            {fmt.dateTime(h.createdAt)} · {h.actorName ?? t("heThong")}
                          </span>
                        </div>
                        <div className="mt-0.5 break-words text-slate-700">
                          <span className="text-slate-400 line-through decoration-slate-300">{h.oldValue ?? "—"}</span>
                          <span className="mx-1.5 text-slate-400">→</span>
                          <span>{h.newValue ?? "—"}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
                {detail.history && detail.history.length > 50 && (
                  <Link href={`/hr/employees/${detail.id}`} className="mt-1 inline-block text-[12px] text-blue-600 hover:underline">
                    {t("xemTatCaLichSu", { total: detail.history.length })}
                  </Link>
                )}
              </Section>
            </>
          )}
        </div>
      </div>

    </div>,
    document.body,
  );
}
