"use client";

import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/custom-select";
import { Field, HrModal, inputClass } from "@/components/hr/hr-ui";
import { useFormat } from "@/components/i18n/use-format";
import { SalaryStatusBadge } from "@/components/hr/salary-status-badge";
import { addInsuranceRate, addSalaryPolicy } from "@/actions/hr-salary";
import { actionErrorMessage } from "@/lib/action-error";
import {
  groupVersions,
  INSURANCE_KINDS,
  parseRate,
  POLICY_CONTENT_MAX,
  SALARY_POLICY_TYPES,
  type InsuranceKind,
  type InsuranceRateView,
  type SalaryPolicyType,
  type SalaryPolicyView,
  type VersionLike,
} from "@/lib/hr/salary-board-model";
import { cn } from "@/lib/utils";

// Tab 6 (OGS-422): khu Chính sách (lương tháng 13 / phúc lợi / incentive) và khu Tỷ lệ BH. Sửa = thêm BẢN MỚI có ngày hiệu lực, bản cũ giữ
// nguyên (máy chủ chỉ có lệnh thêm; DB chặn sửa). Dữ liệu đã được máy chủ kiểm quyền lương trước khi tới đây.

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-xl border border-slate-200/70 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[13px] font-semibold text-slate-900">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function VersionMeta({ row, status }: { row: VersionLike & { createdByName: string | null }; status: "current" | "upcoming" | "past" }) {
  const tr = useTranslations("components.hr.salarySettings");
  const fmt = useFormat();
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-slate-500">
      <SalaryStatusBadge status={status} />
      <span>{tr("hieuLucTu", { date: fmt.date(row.effectiveDate) })}</span>
      <span className="text-slate-400">{tr("themBoi", { name: row.createdByName ?? "—", time: fmt.dateTime(row.createdAt) })}</span>
    </div>
  );
}

/** Nút "Các bản cũ (n)" mở / đóng danh sách. */
function PastToggle({ count, children }: { count: number; children: ReactNode }) {
  const tr = useTranslations("components.hr.salarySettings");
  const [open, setOpen] = useState(false);
  if (count === 0) return null;
  return (
    <div className="mt-3 border-t border-slate-100 pt-2">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex items-center gap-1 text-[12px] font-medium text-slate-600 hover:text-slate-900"
      >
        <ChevronDown className={cn("size-3.5 transition-transform", open && "rotate-180")} aria-hidden />
        {open ? tr("anBanCu") : tr("cacBanCu", { count })}
      </button>
      {open && <div className="mt-2 space-y-3">{children}</div>}
    </div>
  );
}

// ---------- Chính sách ----------

export function SalaryPoliciesPanel({
  today,
  policies,
  onChange,
}: {
  today: string;
  policies: SalaryPolicyView[];
  onChange: (next: SalaryPolicyView[]) => void;
}) {
  const tr = useTranslations("components.hr.salarySettings");
  const [draft, setDraft] = useState<{ type: SalaryPolicyType; content: string; effectiveDate: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function open(type: SalaryPolicyType) {
    const current = groupVersions(policies.filter((p) => p.type === type), today).current;
    setError(null);
    setDraft({ type, content: current?.content ?? "", effectiveDate: today });
  }

  async function save() {
    if (!draft) return;
    if (!draft.content.trim()) return setError(tr("nhapNoiDung"));
    if (!draft.effectiveDate) return setError(tr("chonNgay"));
    setSaving(true);
    setError(null);
    try {
      onChange(await addSalaryPolicy(draft));
      setDraft(null);
      toast.success(tr("daLuuChinhSach"));
    } catch (err) {
      setError(actionErrorMessage(err, tr("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">{tr("chinhSachHint")}</p>
      <div className="grid gap-4 lg:grid-cols-3">
        {SALARY_POLICY_TYPES.map((type) => {
          const g = groupVersions(policies.filter((p) => p.type === type), today);
          return (
            <Section
              key={type}
              title={tr(`policyType.${type}`)}
              action={
                <Button variant="outline" size="sm" onClick={() => open(type)}>
                  <Plus className="size-3.5" aria-hidden /> {tr("capNhat")}
                </Button>
              }
            >
              {!g.current && g.upcoming.length === 0 ? (
                <p className="py-4 text-center text-[13px] text-slate-400">{tr("chuaCoDuLieu")}</p>
              ) : (
                <div className="space-y-3">
                  {g.current && <PolicyItem row={g.current} status="current" />}
                  {g.upcoming.map((p) => (
                    <PolicyItem key={p.id} row={p} status="upcoming" />
                  ))}
                </div>
              )}
              <PastToggle count={g.past.length}>
                {g.past.map((p) => (
                  <PolicyItem key={p.id} row={p} status="past" />
                ))}
              </PastToggle>
            </Section>
          );
        })}
      </div>

      <HrModal
        open={!!draft}
        title={draft ? tr("capNhatChinhSach", { name: tr(`policyType.${draft.type}`) }) : ""}
        onClose={() => setDraft(null)}
        busy={saving}
        width={560}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              {tr("huy")}
            </Button>
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? tr("dangLuu") : tr("luu")}
            </Button>
          </>
        }
      >
        {draft && (
          <div className="space-y-3">
            <p className="text-[12px] text-slate-500">{tr("banMoiHint")}</p>
            <Field label={tr("ngayHieuLuc")} required htmlFor="policy-effective">
              <input
                id="policy-effective"
                type="date"
                className={inputClass}
                value={draft.effectiveDate}
                onChange={(e) => setDraft({ ...draft, effectiveDate: e.target.value })}
              />
            </Field>
            <Field label={tr("noiDung")} required htmlFor="policy-content">
              <textarea
                id="policy-content"
                rows={8}
                maxLength={POLICY_CONTENT_MAX}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                value={draft.content}
                onChange={(e) => setDraft({ ...draft, content: e.target.value })}
              />
            </Field>
            {error && (
              <p className="text-[12px] text-red-600" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </HrModal>
    </div>
  );
}

function PolicyItem({ row, status }: { row: SalaryPolicyView; status: "current" | "upcoming" | "past" }) {
  return (
    <div className="min-w-0 space-y-1">
      <VersionMeta row={row} status={status} />
      <p className={cn("whitespace-pre-wrap break-words text-[13px]", status === "past" ? "text-slate-500" : "text-slate-800")}>{row.content}</p>
    </div>
  );
}

// ---------- Tỷ lệ bảo hiểm ----------

export function InsuranceRatesPanel({
  today,
  rates,
  onChange,
}: {
  today: string;
  rates: InsuranceRateView[];
  onChange: (next: InsuranceRateView[]) => void;
}) {
  const tr = useTranslations("components.hr.salarySettings");
  const fmt = useFormat();
  const [draft, setDraft] = useState<{ kind: InsuranceKind; employeeRate: string; employerRate: string; effectiveDate: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pct = (v: number) => `${fmt.number(v, 2)}%`;

  function open(kind: InsuranceKind = "BHXH") {
    setError(null);
    setDraft({ kind, employeeRate: "", employerRate: "", effectiveDate: today });
  }

  async function save() {
    if (!draft) return;
    if (parseRate(draft.employeeRate) === null || parseRate(draft.employerRate) === null) return setError(tr("nhapTyLe"));
    if (!draft.effectiveDate) return setError(tr("chonNgay"));
    setSaving(true);
    setError(null);
    try {
      onChange(await addInsuranceRate(draft));
      setDraft(null);
      toast.success(tr("daLuuTyLe"));
    } catch (err) {
      setError(actionErrorMessage(err, tr("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-[12px] text-slate-500">{tr("tyLeHint")}</p>
      <div className="grid gap-4 lg:grid-cols-3">
        {INSURANCE_KINDS.map((kind) => {
          const g = groupVersions(rates.filter((r) => r.kind === kind), today);
          return (
            <Section
              key={kind}
              title={kind}
              action={
                <Button variant="outline" size="sm" onClick={() => open(kind)}>
                  <Plus className="size-3.5" aria-hidden /> {tr("capNhat")}
                </Button>
              }
            >
              {g.current ? (
                <RateItem row={g.current} status="current" pct={pct} />
              ) : (
                <p className="py-2 text-[13px] text-slate-400">{tr("chuaCoDuLieu")}</p>
              )}
              {g.upcoming.length > 0 && (
                <div className="mt-3 space-y-3">
                  {g.upcoming.map((r) => (
                    <RateItem key={r.id} row={r} status="upcoming" pct={pct} />
                  ))}
                </div>
              )}
              <PastToggle count={g.past.length}>
                {g.past.map((r) => (
                  <RateItem key={r.id} row={r} status="past" pct={pct} />
                ))}
              </PastToggle>
            </Section>
          );
        })}
      </div>

      <HrModal
        open={!!draft}
        title={tr("capNhatTyLe")}
        onClose={() => setDraft(null)}
        busy={saving}
        width={480}
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saving}>
              {tr("huy")}
            </Button>
            <Button size="sm" onClick={save} disabled={saving}>
              {saving ? tr("dangLuu") : tr("luu")}
            </Button>
          </>
        }
      >
        {draft && (
          <div className="grid gap-3 sm:grid-cols-2">
            <p className="text-[12px] text-slate-500 sm:col-span-2">{tr("banMoiHint")}</p>
            <Field label={tr("loaiBH")} required className="sm:col-span-2">
              <CustomSelect
                value={draft.kind}
                onChange={(v) => setDraft({ ...draft, kind: v as InsuranceKind })}
                options={INSURANCE_KINDS.map((k) => ({ value: k, label: k }))}
                aria-label={tr("loaiBH")}
                fullWidth
              />
            </Field>
            <Field label={tr("phanNld")} required htmlFor="rate-employee">
              <input
                id="rate-employee"
                className={inputClass}
                inputMode="decimal"
                placeholder="0"
                value={draft.employeeRate}
                onChange={(e) => setDraft({ ...draft, employeeRate: e.target.value })}
              />
            </Field>
            <Field label={tr("phanCty")} required htmlFor="rate-employer">
              <input
                id="rate-employer"
                className={inputClass}
                inputMode="decimal"
                placeholder="0"
                value={draft.employerRate}
                onChange={(e) => setDraft({ ...draft, employerRate: e.target.value })}
              />
            </Field>
            <Field label={tr("ngayHieuLuc")} required htmlFor="rate-effective" className="sm:col-span-2">
              <input
                id="rate-effective"
                type="date"
                className={inputClass}
                value={draft.effectiveDate}
                onChange={(e) => setDraft({ ...draft, effectiveDate: e.target.value })}
              />
            </Field>
            {error && (
              <p className="text-[12px] text-red-600 sm:col-span-2" role="alert">
                {error}
              </p>
            )}
          </div>
        )}
      </HrModal>
    </div>
  );
}

function RateItem({ row, status, pct }: { row: InsuranceRateView; status: "current" | "upcoming" | "past"; pct: (v: number) => string }) {
  const tr = useTranslations("components.hr.salarySettings");
  return (
    <div className="min-w-0 space-y-1.5">
      <VersionMeta row={row} status={status} />
      <dl className={cn("grid grid-cols-2 gap-2 text-[13px]", status === "past" ? "text-slate-500" : "text-slate-800")}>
        <div>
          <dt className="text-[11px] text-slate-400">{tr("nld")}</dt>
          <dd className="font-semibold tabular-nums">{pct(row.employeeRate)}</dd>
        </div>
        <div>
          <dt className="text-[11px] text-slate-400">{tr("congTy")}</dt>
          <dd className="font-semibold tabular-nums">{pct(row.employerRate)}</dd>
        </div>
      </dl>
    </div>
  );
}
