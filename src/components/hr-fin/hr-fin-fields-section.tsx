"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { PanelSection as Section } from "@/components/panel/panel-kit";
import { EmployeeMultiField, type EmployeeOption } from "@/components/hr-fin/employee-multi-field";
import { PeriodField, type PeriodValue } from "@/components/hr-fin/period-field";
import { getWorkItemEmployees, listHrFinEmployeeOptions, setWorkItemEmployees } from "@/actions/hr-fin";
import { actionErrorMessage } from "@/lib/action-error";
import { isHttpUrl, type HrFinGroupValue, type HrFinPeriodTypeValue } from "@/lib/hr-fin/hr-fin-model";

export interface HrFinFieldValues {
  id: string;
  periodType?: string | null;
  periodKey?: string | null;
  opsGroup?: string | null;
  docUrl?: string | null;
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_minmax(0,1fr)] items-start gap-3 py-1.5">
      <span className="pt-2 text-[12px] font-medium text-slate-500">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/**
 * Mục "HR & FIN" của panel việc (OGS-148): Kỳ, Nhóm, Link tài liệu (mở tab mới), Nhân viên liên quan (chọn từ hồ sơ — chỉ lưu id).
 * Mỗi ô lưu ngay (autoSave của panel). Không có ô lương / số tài khoản / CCCD / mã số thuế (spec AC7).
 */
export function HrFinFieldsSection({ item, spaceId, readOnly, autoSave }: {
  item: HrFinFieldValues;
  spaceId: string;
  readOnly: boolean;
  autoSave: (patch: Record<string, unknown>, revert?: () => void) => Promise<void>;
}) {
  const t = useTranslations("components.hrFin.hrFinFieldsSection");
  const [period, setPeriod] = useState<PeriodValue>({ type: (item.periodType as HrFinPeriodTypeValue | null) ?? null, key: item.periodKey ?? null });
  const [group, setGroup] = useState(item.opsGroup ?? "");
  const [docUrl, setDocUrl] = useState(item.docUrl ?? "");
  const [savedDocUrl, setSavedDocUrl] = useState(item.docUrl ?? "");
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [options, setOptions] = useState<EmployeeOption[]>([]);
  const docUrlInvalid = docUrl.trim() !== "" && !isHttpUrl(docUrl.trim());

  useEffect(() => {
    let alive = true;
    getWorkItemEmployees(item.id).then((rows) => alive && setEmployees(rows)).catch(() => {});
    listHrFinEmployeeOptions(spaceId).then((rows) => alive && setOptions(rows)).catch(() => {});
    return () => { alive = false; };
  }, [item.id, spaceId]);

  function savePeriod(next: PeriodValue) {
    const prev = period;
    setPeriod(next);
    void autoSave({ periodType: next.type, periodKey: next.key }, () => setPeriod(prev));
  }
  function saveGroup(next: string) {
    const prev = group;
    setGroup(next);
    void autoSave({ opsGroup: (next || null) as HrFinGroupValue | null }, () => setGroup(prev));
  }
  function saveDocUrl() {
    const next = docUrl.trim();
    if (next === savedDocUrl || docUrlInvalid) return;
    const prev = savedDocUrl;
    setSavedDocUrl(next);
    void autoSave({ docUrl: next || null }, () => { setSavedDocUrl(prev); setDocUrl(prev); });
  }
  async function saveEmployees(ids: string[]) {
    const prev = employees;
    const byId = new Map([...employees, ...options].map((e) => [e.id, e]));
    setEmployees(ids.map((id) => byId.get(id)).filter((e): e is EmployeeOption => !!e));
    try {
      await setWorkItemEmployees(item.id, ids);
    } catch (err) {
      setEmployees(prev);
      toast.error(actionErrorMessage(err, t("khongLuuDuoc")));
    }
  }

  return (
    <Section title={t("hrFin")}>
      <fieldset disabled={readOnly} className="min-w-0">
        <Row label={t("ky")}>
          <PeriodField value={period} onChange={savePeriod} disabled={readOnly} />
        </Row>
        <Row label={t("nhom")}>
          <div className="w-[160px]">
            <CustomSelect value={group} onChange={saveGroup} size="sm" disabled={readOnly} aria-label={t("nhom")}
              options={[{ value: "", label: t("chuaChon") }, { value: "HR", label: t("nhomHr") }, { value: "FIN", label: t("nhomFin") }]} />
          </div>
        </Row>
        <Row label={t("linkTaiLieu")}>
          <div className="flex items-center gap-2">
            <input type="url" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} onBlur={saveDocUrl}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); saveDocUrl(); } }}
              placeholder={t("danLinkDriveHoacModule")} aria-invalid={docUrlInvalid} aria-label={t("linkTaiLieu")}
              className={`h-8 min-w-0 flex-1 rounded-md border px-2 text-[12px] focus:outline-none focus:ring-1 ${docUrlInvalid ? "border-red-300 focus:ring-red-300" : "border-slate-200 focus:ring-blue-400"}`} />
            {savedDocUrl && isHttpUrl(savedDocUrl) && (
              <a href={savedDocUrl} target="_blank" rel="noopener noreferrer" className="shrink-0 text-[12px] font-medium text-blue-600 hover:underline">{t("mo")}</a>
            )}
          </div>
          {docUrlInvalid && <p className="mt-1 text-[11px] text-red-600">{t("linkPhaiLaHttp")}</p>}
        </Row>
        <Row label={t("nhanVienLienQuan")}>
          <EmployeeMultiField value={employees.map((e) => e.id)} selected={employees} options={options} onSave={(ids) => void saveEmployees(ids)} disabled={readOnly} />
        </Row>
      </fieldset>
    </Section>
  );
}
