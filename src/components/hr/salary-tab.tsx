"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Pencil, Plus, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, HrModal, inputClass } from "@/components/hr/hr-ui";
import { addEmployeeSalary, getEmployeeSalary, saveEmployeeTaxInsurance } from "@/actions/hr-salary";
import { actionErrorMessage } from "@/lib/action-error";
import { formatDay, parseYmd } from "@/lib/hr/hr-model";
import {
  computeGross,
  formatMoney,
  formatMoneyInput,
  parseMoney,
  REASON_MAX,
  SALARY_FIELD_LABEL,
  SALARY_MONEY_FIELDS,
  salaryRowStatus,
  TAX_FIELD_LABEL,
  type SalaryMoneyField,
  type SalaryPanel,
} from "@/lib/hr/salary-model";
import { cn } from "@/lib/utils";

// Tab "Lương" của hồ sơ NV (OGS-68). Chỉ render khi server báo người xem có quyền lương; dữ liệu tự tải qua getEmployeeSalary
// (server kiểm quyền lần nữa + ghi log XEM). Thêm mức lương mới = thêm dòng hiệu lực (không sửa dòng cũ); Gross tự tính, chỉ đọc.

const day = (ymd: string | null | undefined) => (ymd ? formatDay(parseYmd(ymd)) : "—");
const vnd = (n: number | null | undefined) => (n == null ? "—" : `${formatMoney(n)} ₫`);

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

type SalaryDraft = Record<SalaryMoneyField, string> & { effectiveFrom: string; reason: string };
const emptySalaryDraft = (): SalaryDraft => ({
  effectiveFrom: "",
  baseSalary: "",
  phoneAllowance: "",
  travelAllowance: "",
  mealAllowance: "",
  reason: "",
});

interface TaxDraft {
  taxCode: string;
  dependents: string;
  socialInsuranceNumber: string;
  insuranceSalary: string;
}

const STATUS_BADGE = {
  current: { label: "Hiện hành", className: "bg-emerald-50 text-emerald-700" },
  upcoming: { label: "Sắp áp dụng", className: "bg-amber-50 text-amber-700" },
  past: null,
} as const;

export function SalaryTab({ employeeId }: { employeeId: string }) {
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
      if (id === requestId.current) setLoadError(actionErrorMessage(err, "Không tải được dữ liệu lương"));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [employeeId]);

  useEffect(() => {
    void load();
  }, [load]);

  const amounts = draft
    ? (Object.fromEntries(SALARY_MONEY_FIELDS.map((k) => [k, parseMoney(draft[k]) ?? 0])) as Record<SalaryMoneyField, number>)
    : null;

  async function handleAddSalary() {
    if (!draft) return;
    if (!draft.effectiveFrom) return setSaveError("Chọn ngày hiệu lực");
    if (!draft.reason.trim()) return setSaveError("Nhập lý do thay đổi lương");
    setSaving(true);
    setSaveError(null);
    try {
      const data = await addEmployeeSalary({ employeeId, ...draft });
      setPanel(data);
      setDraft(null);
      toast.success("Đã thêm mức lương mới");
    } catch (err) {
      // Giữ nguyên nội dung đã nhập để sửa rồi lưu lại.
      setSaveError(actionErrorMessage(err, "Không lưu được mức lương"));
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
      toast.success("Đã lưu thông tin thuế & bảo hiểm");
    } catch (err) {
      setTaxError(actionErrorMessage(err, "Không lưu được thông tin thuế & bảo hiểm"));
    } finally {
      setTaxSaving(false);
    }
  }

  if (loading && !panel) {
    return (
      <div className="grid gap-4 lg:grid-cols-2" aria-busy="true" aria-label="Đang tải dữ liệu lương">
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
          Thử lại
        </Button>
      </div>
    );
  }

  if (!panel) return null;
  const current = panel.rows.find((r) => r.id === panel.currentId) ?? null;
  const upcoming = panel.rows.filter((r) => r.effectiveFrom > panel.today);
  const t = panel.taxInsurance;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-slate-500">Chỉ người có vai trò HR hoặc CEO xem được. Mỗi lần xem, sửa đều được ghi nhật ký.</p>
        <Button
          size="sm"
          onClick={() => {
            setSaveError(null);
            setDraft(emptySalaryDraft());
          }}
        >
          <Plus className="size-3.5" aria-hidden /> Thêm mức lương mới
        </Button>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Box title="Lương hiện hành">
          {current ? (
            <dl>
              <Row label={SALARY_FIELD_LABEL.effectiveFrom}>{day(current.effectiveFrom)}</Row>
              {SALARY_MONEY_FIELDS.map((k) => (
                <Row key={k} label={SALARY_FIELD_LABEL[k]}>
                  {vnd(current[k])}
                </Row>
              ))}
              <Row label={SALARY_FIELD_LABEL.gross} strong>
                {vnd(current.gross)}
              </Row>
            </dl>
          ) : (
            <div className="flex flex-col items-center gap-1 py-8 text-center">
              <Wallet className="size-7 text-slate-300" aria-hidden />
              <p className="text-[13px] text-slate-500">Chưa có dữ liệu lương</p>
              {upcoming.length > 0 && (
                <p className="text-[12px] text-slate-400">Mức lương đầu tiên áp dụng từ {day(upcoming[upcoming.length - 1].effectiveFrom)}</p>
              )}
            </div>
          )}
        </Box>

        <Box
          title="Thuế & bảo hiểm"
          action={
            !tax && (
              <button
                type="button"
                onClick={openTax}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100"
              >
                <Pencil className="size-3.5" aria-hidden /> Sửa
              </button>
            )
          }
        >
          {tax ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={TAX_FIELD_LABEL.taxCode} htmlFor="tax-code">
                <input
                  id="tax-code"
                  className={inputClass}
                  value={tax.taxCode}
                  maxLength={20}
                  inputMode="numeric"
                  onChange={(e) => setTax({ ...tax, taxCode: e.target.value })}
                />
              </Field>
              <Field label={TAX_FIELD_LABEL.dependents} htmlFor="tax-dependents">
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
              <Field label={TAX_FIELD_LABEL.socialInsuranceNumber} htmlFor="tax-bhxh">
                <input
                  id="tax-bhxh"
                  className={inputClass}
                  value={tax.socialInsuranceNumber}
                  maxLength={20}
                  onChange={(e) => setTax({ ...tax, socialInsuranceNumber: e.target.value })}
                />
              </Field>
              <Field label={`${TAX_FIELD_LABEL.insuranceSalary} (₫)`} htmlFor="tax-insurance-salary">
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
                  Huỷ
                </Button>
                <Button size="sm" onClick={handleSaveTax} disabled={taxSaving}>
                  {taxSaving ? "Đang lưu…" : "Lưu"}
                </Button>
              </div>
            </div>
          ) : (
            <dl>
              <Row label={TAX_FIELD_LABEL.taxCode}>{t.taxCode}</Row>
              <Row label={TAX_FIELD_LABEL.dependents}>{String(t.dependents)}</Row>
              <Row label={TAX_FIELD_LABEL.socialInsuranceNumber}>{t.socialInsuranceNumber}</Row>
              <Row label={TAX_FIELD_LABEL.insuranceSalary}>{t.insuranceSalary == null ? "" : vnd(t.insuranceSalary)}</Row>
            </dl>
          )}
        </Box>
      </div>

      <Box title={`Lịch sử lương (${panel.rows.length})`}>
        {panel.rows.length === 0 ? (
          <p className="py-2 text-[13px] text-slate-400">Chưa có dữ liệu lương</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[900px] text-[13px]">
              <thead>
                <tr className="border-b border-slate-100 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  <th className="py-2 pr-3">{SALARY_FIELD_LABEL.effectiveFrom}</th>
                  {SALARY_MONEY_FIELDS.map((k) => (
                    <th key={k} className="py-2 pr-3 text-right">
                      {SALARY_FIELD_LABEL[k]}
                    </th>
                  ))}
                  <th className="py-2 pr-3 text-right">{SALARY_FIELD_LABEL.gross}</th>
                  <th className="py-2 pr-3">{SALARY_FIELD_LABEL.reason}</th>
                  <th className="py-2">Người thêm</th>
                </tr>
              </thead>
              <tbody>
                {panel.rows.map((r) => {
                  const badge = STATUS_BADGE[salaryRowStatus(r, panel.currentId, panel.today)];
                  return (
                    <tr key={r.id} className="border-b border-slate-50 align-top last:border-0">
                      <td className="whitespace-nowrap py-2 pr-3 text-slate-800">
                        {day(r.effectiveFrom)}
                        {badge && <span className={cn("ml-1.5 rounded px-1.5 py-0.5 text-[10px] font-medium", badge.className)}>{badge.label}</span>}
                      </td>
                      {SALARY_MONEY_FIELDS.map((k) => (
                        <td key={k} className="whitespace-nowrap py-2 pr-3 text-right tabular-nums text-slate-700">
                          {formatMoney(r[k])}
                        </td>
                      ))}
                      <td className="whitespace-nowrap py-2 pr-3 text-right font-semibold tabular-nums text-slate-900">{formatMoney(r.gross)}</td>
                      <td className="max-w-[240px] py-2 pr-3 text-slate-600">{r.reason}</td>
                      <td className="whitespace-nowrap py-2 text-[12px] text-slate-500">
                        {r.createdByName ?? "—"}
                        <div className="text-slate-400">{new Date(r.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short" })}</div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Box>

      <HrModal
        open={!!draft}
        title="Thêm mức lương mới"
        onClose={() => setDraft(null)}
        busy={saving}
        width={560}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              Huỷ
            </Button>
            <Button size="sm" onClick={handleAddSalary} disabled={saving}>
              {saving ? "Đang lưu…" : "Lưu"}
            </Button>
          </>
        }
      >
        {draft && amounts && (
          <div className="grid gap-3 sm:grid-cols-2">
            <p className="text-[12px] text-slate-500 sm:col-span-2">
              Mức mới được thêm thành 1 dòng lịch sử, các dòng cũ giữ nguyên. Ngày hiệu lực ở tương lai thì mức hiện hành giữ tới ngày đó.
            </p>
            <Field label={SALARY_FIELD_LABEL.effectiveFrom} required htmlFor="salary-effective" className="sm:col-span-2">
              <input
                id="salary-effective"
                type="date"
                className={inputClass}
                value={draft.effectiveFrom}
                onChange={(e) => setDraft({ ...draft, effectiveFrom: e.target.value })}
              />
            </Field>
            {SALARY_MONEY_FIELDS.map((k) => (
              <Field key={k} label={`${SALARY_FIELD_LABEL[k]} (₫)`} htmlFor={`salary-${k}`}>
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
            <Field label={`${SALARY_FIELD_LABEL.gross} (₫)`} htmlFor="salary-gross" hint="Tự tính = lương căn bản + 3 phụ cấp" className="sm:col-span-2">
              <input id="salary-gross" className={cn(inputClass, "font-semibold")} value={formatMoney(computeGross(amounts))} readOnly disabled />
            </Field>
            <Field label={SALARY_FIELD_LABEL.reason} required htmlFor="salary-reason" className="sm:col-span-2">
              <textarea
                id="salary-reason"
                rows={2}
                maxLength={REASON_MAX}
                placeholder="Vd: tăng lương định kỳ, lên cấp, điều chỉnh phụ cấp…"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                value={draft.reason}
                onChange={(e) => setDraft({ ...draft, reason: e.target.value })}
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
