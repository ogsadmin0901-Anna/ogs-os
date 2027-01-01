"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, HrModal, inputClass } from "@/components/hr/hr-ui";
import { CustomSelect } from "@/components/custom-select";
import { SalaryStatusBadge } from "@/components/hr/salary-status-badge";
import { BONUS_NOTE_MAX, versionStatuses } from "@/lib/hr/salary-board-model";
import { addEmployeeSalary, getEmployeeSalary, saveEmployeeTaxInsurance } from "@/actions/hr-salary";
import { actionErrorMessage } from "@/lib/action-error";
import {
  computeGross,
  formatMoney,
  formatMoneyInput,
  parseMoney,
  REASON_MAX,
  SALARY_MONEY_FIELDS,
  type SalaryMoneyField,
  type SalaryPanel,
} from "@/lib/hr/salary-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";

// Tab "Lương" của hồ sơ NV (OGS-68). Chỉ render khi server báo người xem có quyền lương; dữ liệu tự tải qua getEmployeeSalary
// (server kiểm quyền lần nữa + ghi log XEM). Thêm mức lương mới = thêm dòng hiệu lực (không sửa dòng cũ); Gross tự tính, chỉ đọc.
// OGS-422: thêm thưởng / commission (số + ghi chú), người duyệt (chỉ ghi lại), trạng thái Đang áp dụng / Sắp áp dụng / Hết hiệu lực;
// lịch sử đổi thành thẻ dưới md (390px không tràn ngang).


function Box({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200/70 bg-white p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-slate-900">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function Row({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) {
  return (
    <div className="grid grid-cols-[160px_1fr] gap-3 border-b border-slate-50 py-2.5 text-[13px] last:border-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className={cn("min-w-0 break-words text-slate-900", strong && "font-semibold")}>{children || "—"}</dd>
    </div>
  );
}

type SalaryDraft = Record<SalaryMoneyField, string> & {
  effectiveFrom: string;
  reason: string;
  bonusAmount: string;
  bonusNote: string;
  approvedById: string;
};
const emptySalaryDraft = (): SalaryDraft => ({
  effectiveFrom: "",
  baseSalary: "",
  phoneAllowance: "",
  travelAllowance: "",
  mealAllowance: "",
  reason: "",
  bonusAmount: "",
  bonusNote: "",
  approvedById: "",
});

interface TaxDraft {
  taxCode: string;
  dependents: string;
  socialInsuranceNumber: string;
  insuranceSalary: string;
}

function MiniItem({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <div className={cn("min-w-0", wide && "col-span-2")}>
      <dt className="text-slate-400">{label}</dt>
      <dd className="break-words tabular-nums text-slate-800">{children}</dd>
    </div>
  );
}

export function SalaryTab({ employeeId }: { employeeId: string }) {
  const fmt = useFormat();
  const tlTaxField = useTranslations("common.taxField");
  const tlSalaryField = useTranslations("common.salaryField");
  const tr = useTranslations("components.hr.salaryTab");
  const [panel, setPanel] = useState<SalaryPanel | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [draft, setDraft] = useState<SalaryDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [tax, setTax] = useState<TaxDraft | null>(null);
  const [taxSaving, setTaxSaving] = useState(false);
  const [taxError, setTaxError] = useState<string | null>(null);
  const requestId = useRef(0);

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await getEmployeeSalary(employeeId);
      if (id === requestId.current) setPanel(data);
    } catch (err) {
      if (id === requestId.current) setLoadError(actionErrorMessage(err, tr("khongTaiDuocDuLieu")));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [employeeId, tr]);

  useEffect(() => {
    void load();
  }, [load]);

  const allowanceTitle = (r: SalaryPanel["rows"][number]) =>
    SALARY_MONEY_FIELDS.filter((k) => k !== "baseSalary")
      .map((k) => `${tlSalaryField(k)}: ${fmt.number(r[k], 0)}`)
      .join(" · ");

  const amounts = draft
    ? (Object.fromEntries(SALARY_MONEY_FIELDS.map((k) => [k, parseMoney(draft[k]) ?? 0])) as Record<SalaryMoneyField, number>)
    : null;

  async function handleAddSalary() {
    if (!draft) return;
    if (!draft.effectiveFrom) return setSaveError(tr("chonNgayHieuLuc"));
    if (!draft.reason.trim()) return setSaveError(tr("nhapLyDoThayDoi"));
    setSaving(true);
    setSaveError(null);
    try {
      const data = await addEmployeeSalary({ employeeId, ...draft });
      setPanel(data);
      setDraft(null);
      toast.success(tr("daThemMucLuongMoi"));
    } catch (err) {
      // Giữ nguyên nội dung đã nhập để sửa rồi lưu lại.
      setSaveError(actionErrorMessage(err, tr("khongLuuDuocMucLuong")));
    } finally {
      setSaving(false);
    }
  }

  function openTax() {
    if (!panel) return;
    const t = panel.taxInsurance;
    setTaxError(null);
    setTax({
      taxCode: t.taxCode ?? "",
      dependents: String(t.dependents),
      socialInsuranceNumber: t.socialInsuranceNumber ?? "",
      insuranceSalary: t.insuranceSalary == null ? "" : formatMoney(t.insuranceSalary),
    });
  }

  async function handleSaveTax() {
    if (!tax) return;
    setTaxSaving(true);
    setTaxError(null);
    try {
      const data = await saveEmployeeTaxInsurance({ employeeId, ...tax });
      setPanel(data);
      setTax(null);
      toast.success(tr("daLuuThongTinThue"));
    } catch (err) {
      setTaxError(actionErrorMessage(err, tr("khongLuuDuocThongTin")));
    } finally {
      setTaxSaving(false);
    }
  }

  if (loading && !panel) {
    return (
      <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label={tr("dangTaiDuLieuLuong")}>
        {[0, 1].map((i) => (
          <div key={i} className="space-y-3 rounded-xl border border-slate-200/70 bg-white p-4">
            {Array.from({ length: 5 }).map((_, j) => (
              <div key={j} className="h-4 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ))}
      </div>
    );
  }

  if (loadError && !panel) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-xl border border-slate-200/70 bg-white px-4 py-10 text-center" role="alert">
        <p className="text-[13px] text-red-600">{loadError}</p>
        <Button variant="outline" size="sm" onClick={() => void load()}>
          {tr("thuLai")}
        </Button>
      </div>
    );
  }

  if (!panel) return null;
  const current = panel.rows.find((r) => r.id === panel.currentId) ?? null;
  const upcoming = panel.rows.filter((r) => r.effectiveFrom > panel.today);
  const t = panel.taxInsurance;
  const statuses = versionStatuses(
    panel.rows.map((r) => ({ id: r.id, effectiveDate: r.effectiveFrom, createdAt: r.createdAt })),
    panel.today,
  );
  const approverOptions = [{ value: "", label: tr("khongChon") }, ...panel.approvers.map((a) => ({ value: a.id, label: a.name }))];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500">{tr("chiNguoiCoVaiTro")}</p>
        <Button
          size="sm"
          onClick={() => {
            setSaveError(null);
            setDraft(emptySalaryDraft());
          }}
        >
          <Plus className="size-3.5" aria-hidden /> {tr("themMucLuongMoi")}
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Box title={tr("luongHienHanh")}>
          {current ? (
            <dl>
              <Row label={tlSalaryField("effectiveFrom")}>{fmt.date(current.effectiveFrom)}</Row>
              {SALARY_MONEY_FIELDS.map((k) => (
                <Row key={k} label={tlSalaryField(k)}>
                  {fmt.money(current[k])}
                </Row>
              ))}
              <Row label={tlSalaryField("gross")} strong>
                {fmt.money(current.gross)}
              </Row>
            </dl>
          ) : (
            <div className="flex flex-col items-center gap-1 py-8 text-center">
              <Wallet className="size-7 text-slate-300" aria-hidden />
              <p className="text-[13px] text-slate-500">{tr("chuaCoDuLieuLuong")}</p>
              {upcoming.length > 0 && (
                <p className="text-[12px] text-slate-400">{tr("mucLuongDauTienAp", { value: fmt.date(upcoming[upcoming.length - 1].effectiveFrom) })}</p>
              )}
            </div>
          )}
        </Box>

        <Box
          title={tr("thueBaoHiem")}
          action={
            !tax && (
              <button
                type="button"
                onClick={openTax}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100"
              >
                <Pencil className="size-3.5" aria-hidden /> {tr("sua")}
              </button>
            )
          }
        >
          {tax ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tlTaxField("taxCode")} htmlFor="tax-code">
                <input
                  id="tax-code"
                  className={inputClass}
                  value={tax.taxCode}
                  maxLength={20}
                  inputMode="numeric"
                  onChange={(e) => setTax({ ...tax, taxCode: e.target.value })}
                />
              </Field>
              <Field label={tlTaxField("dependents")} htmlFor="tax-dependents">
                <input
                  id="tax-dependents"
                  type="number" inputMode="decimal"
                  min={0}
                  max={50}
                  step={1}
                  className={inputClass}
                  value={tax.dependents}
                  onChange={(e) => setTax({ ...tax, dependents: e.target.value })}
                />
              </Field>
              <Field label={tlTaxField("socialInsuranceNumber")} htmlFor="tax-bhxh">
                <input
                  id="tax-bhxh"
                  className={inputClass}
                  value={tax.socialInsuranceNumber}
                  maxLength={20}
                  onChange={(e) => setTax({ ...tax, socialInsuranceNumber: e.target.value })}
                />
              </Field>
              <Field label={tr("nhanTien", { label: tlTaxField("insuranceSalary") })} htmlFor="tax-insurance-salary">
                <input
                  id="tax-insurance-salary"
                  className={inputClass}
                  inputMode="numeric"
                  value={tax.insuranceSalary}
                  onChange={(e) => setTax({ ...tax, insuranceSalary: formatMoneyInput(e.target.value) })}
                />
              </Field>
              {taxError && (
                <p className="text-[12px] text-red-600 sm:col-span-2" role="alert">
                  {taxError}
                </p>
              )}
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button variant="ghost" size="sm" onClick={() => setTax(null)} disabled={taxSaving}>
                  {tr("huy")}
                </Button>
                <Button size="sm" onClick={handleSaveTax} disabled={taxSaving}>
                  {taxSaving ? tr("dangLuu") : tr("luu")}
                </Button>
              </div>
            </div>
          ) : (
            <dl>
              <Row label={tlTaxField("taxCode")}>{t.taxCode}</Row>
              <Row label={tlTaxField("dependents")}>{String(t.dependents)}</Row>
              <Row label={tlTaxField("socialInsuranceNumber")}>{t.socialInsuranceNumber}</Row>
              <Row label={tlTaxField("insuranceSalary")}>{t.insuranceSalary == null ? "" : fmt.money(t.insuranceSalary)}</Row>
            </dl>
          )}
        </Box>
      </div>

      <Box title={tr("lichSuLuong", { length: panel.rows.length })}>
        {panel.rows.length === 0 ? (
          <p className="py-2 text-[13px] text-slate-400">{tr("chuaCoDuLieuLuong")}</p>
        ) : (
          <>
            {/* Máy tính: bảng. */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-[13px]">
                <thead>
                  <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <th className="py-2 pr-3">{tlSalaryField("effectiveFrom")}</th>
                    <th className="py-2 pr-3">{tr("trangThai")}</th>
                    <th className="py-2 pr-3 text-right">{tlSalaryField("baseSalary")}</th>
                    <th className="py-2 pr-3 text-right">{tr("phuCap")}</th>
                    <th className="py-2 pr-3 text-right">{tlSalaryField("gross")}</th>
                    <th className="py-2 pr-3 text-right">{tr("thuong")}</th>
                    <th className="py-2 pr-3">{tlSalaryField("reason")}</th>
                    <th className="py-2 pr-3">{tr("nguoiDuyet")}</th>
                    <th className="py-2">{tr("nguoiThem")}</th>
                  </tr>
                </thead>
                <tbody>
                  {panel.rows.map((r) => (
                    <tr key={r.id} className="border-b border-slate-50 align-top last:border-0">
                      <td className="whitespace-nowrap py-2 pr-3 text-slate-800">{fmt.date(r.effectiveFrom)}</td>
                      <td className="py-2 pr-3">
                        <SalaryStatusBadge status={statuses.get(r.id) ?? "past"} />
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-slate-700">{fmt.number(r.baseSalary, 0)}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-slate-700" title={allowanceTitle(r)}>
                        {fmt.number(r.phoneAllowance + r.travelAllowance + r.mealAllowance, 0)}
                      </td>
                      <td className="whitespace-nowrap py-2 pr-3 text-right font-semibold tabular-nums text-slate-900">{fmt.number(r.gross, 0)}</td>
                      <td className="py-2 pr-3 text-right">
                        {r.bonusAmount == null && !r.bonusNote ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <>
                            {r.bonusAmount != null && <div className="whitespace-nowrap tabular-nums text-slate-700">{fmt.number(r.bonusAmount, 0)}</div>}
                            {r.bonusNote && <div className="text-[11px] text-slate-500">{r.bonusNote}</div>}
                          </>
                        )}
                      </td>
                      <td className="max-w-[240px] break-words py-2 pr-3 text-slate-600">{r.reason}</td>
                      <td className="whitespace-nowrap py-2 pr-3 text-slate-600">{r.approvedByName ?? "—"}</td>
                      <td className="whitespace-nowrap py-2 text-[12px] text-slate-500">
                        {r.createdByName ?? "—"}
                        <div className="text-slate-400">{fmt.dateTime(r.createdAt)}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Điện thoại: mỗi dòng lịch sử 1 thẻ. */}
            <ul className="space-y-2 md:hidden">
              {panel.rows.map((r) => (
                <li key={r.id} className="rounded-lg border border-slate-100 p-3 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-semibold text-slate-900">{fmt.date(r.effectiveFrom)}</span>
                    <SalaryStatusBadge status={statuses.get(r.id) ?? "past"} />
                  </div>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5">
                    <MiniItem label={tlSalaryField("baseSalary")}>{fmt.money(r.baseSalary)}</MiniItem>
                    <MiniItem label={tr("phuCap")}>{fmt.money(r.phoneAllowance + r.travelAllowance + r.mealAllowance)}</MiniItem>
                    <MiniItem label={tlSalaryField("gross")}>{fmt.money(r.gross)}</MiniItem>
                    <MiniItem label={tr("thuong")}>
                      {r.bonusAmount == null && !r.bonusNote ? "—" : [r.bonusAmount == null ? null : fmt.money(r.bonusAmount), r.bonusNote].filter(Boolean).join(" · ")}
                    </MiniItem>
                    <MiniItem label={tlSalaryField("reason")} wide>
                      {r.reason}
                    </MiniItem>
                    <MiniItem label={tr("nguoiDuyet")}>{r.approvedByName ?? "—"}</MiniItem>
                    <MiniItem label={tr("nguoiThem")}>
                      {r.createdByName ?? "—"}
                      <span className="block text-slate-400">{fmt.dateTime(r.createdAt)}</span>
                    </MiniItem>
                  </dl>
                </li>
              ))}
            </ul>
          </>
        )}
      </Box>

      <HrModal
        open={!!draft}
        title={tr("themMucLuongMoi")}
        onClose={() => setDraft(null)}
        busy={saving}
        width={560}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              {tr("huy")}
            </Button>
            <Button size="sm" onClick={handleAddSalary} disabled={saving}>
              {saving ? tr("dangLuu") : tr("luu")}
            </Button>
          </>
        }
      >
        {draft && amounts && (
          <div className="grid gap-3 sm:grid-cols-2">
            <p className="text-[12px] text-slate-500 sm:col-span-2">
              {tr("mucMoiDuocThemThanh")}
            </p>
            <Field label={tlSalaryField("effectiveFrom")} required htmlFor="salary-effective" className="sm:col-span-2">
              <input
                id="salary-effective"
                type="date"
                className={inputClass}
                value={draft.effectiveFrom}
                onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })}
              />
            </Field>
            {SALARY_MONEY_FIELDS.map((k) => (
              <Field key={k} label={tr("nhanTien", { label: tlSalaryField(k) })} htmlFor={`salary-${k}`}>
                <input
                  id={`salary-${k}`}
                  className={inputClass}
                  inputMode="numeric"
                  placeholder="0"
                  value={draft[k]}
                  onChange={(e) => setDraft({ ...draft, [k]: formatMoneyInput(e.target.value) })}
                />
              </Field>
            ))}
            <Field label={tr("nhanTien", { label: tlSalaryField("gross") })} htmlFor="salary-gross" hint={tr("tuTinhLuongCanBan")} className="sm:col-span-2">
              <input id="salary-gross" className={cn(inputClass, "font-semibold")} value={formatMoney(computeGross(amounts))} readOnly disabled />
            </Field>
            <Field label={tlSalaryField("reason")} required htmlFor="salary-reason" className="sm:col-span-2">
              <textarea
                id="salary-reason"
                rows={2}
                maxLength={REASON_MAX}
                placeholder={tr("vdTangLuongDinhKy")}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                value={draft.reason}
                onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
              />
            </Field>
            <Field label={tr("nhanTien", { label: tr("thuong") })} htmlFor="salary-bonus" hint={tr("thuongHint")}>
              <input
                id="salary-bonus"
                className={inputClass}
                inputMode="numeric"
                placeholder={tr("deTrong")}
                value={draft.bonusAmount}
                onChange={(e) => setDraft({ ...draft, bonusAmount: formatMoneyInput(e.target.value) })}
              />
            </Field>
            <Field label={tr("ghiChuThuong")} htmlFor="salary-bonus-note">
              <input
                id="salary-bonus-note"
                className={inputClass}
                maxLength={BONUS_NOTE_MAX}
                placeholder={tr("vdBaPhanTram")}
                value={draft.bonusNote}
                onChange={(e) => setDraft({ ...draft, bonusNote: e.target.value })}
              />
            </Field>
            <Field label={tr("nguoiDuyet")} hint={tr("nguoiDuyetHint")} className="sm:col-span-2">
              <CustomSelect
                value={draft.approvedById}
                onChange={(v) => setDraft({ ...draft, approvedById: v })}
                options={approverOptions}
                placeholder={tr("khongChon")}
                aria-label={tr("nguoiDuyet")}
                alwaysSearchable
                fullWidth
              />
            </Field>
            {saveError && (
              <p className="text-[12px] text-red-600 sm:col-span-2" role="alert">
                {saveError}
              </p>
            )}
          </div>
        )}
      </HrModal>
    </div>
  );
}
