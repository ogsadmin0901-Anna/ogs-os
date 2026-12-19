"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { CustomSelect } from "@/components/custom-select";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { createHrFinWorkItem, listHrFinEmployeeOptions } from "@/actions/hr-fin";
import { actionErrorMessage } from "@/lib/action-error";
import { hrFinWorkTypeLabelKey, isHttpUrl, type HrFinGroupValue } from "@/lib/hr-fin/hr-fin-model";
import { EmployeeMultiField, type EmployeeOption } from "@/components/hr-fin/employee-multi-field";
import { PeriodField, type PeriodValue } from "@/components/hr-fin/period-field";
import { SensitiveNumberWarning } from "@/components/hr-fin/sensitive-number-warning";

type Person = { id: string; name: string };
type WorkType = { id: string; name: string };

/** Mô tả nhập chữ thường → HTML đoạn văn (như trình soạn thảo của panel việc). */
function textToHtml(text: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return text
    .split(/\n{2,}/)
    .map((para) => para.trim())
    .filter(Boolean)
    .map((para) => `<p>${esc(para).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/**
 * Form "Tạo việc" của space HR & FIN (OGS-148): tên, loại, nhóm, kỳ, người làm, người duyệt, hạn, link tài liệu, nhân viên liên quan,
 * mô tả (cảnh báo vàng khi có dãy giống số tài khoản / CCCD — vẫn lưu được). Không có ô lương / số tài khoản / CCCD / MST.
 */
export function HrFinCreateDialog({ open, onClose, spaceId, members, workTypes, defaultGroup }: {
  open: boolean;
  onClose: () => void;
  spaceId: string;
  members: readonly Person[];
  workTypes: readonly WorkType[];
  defaultGroup?: HrFinGroupValue | null;
}) {
  if (!open || typeof document === "undefined") return null;
  return createPortal(<DialogBody onClose={onClose} spaceId={spaceId} members={members} workTypes={workTypes} defaultGroup={defaultGroup ?? null} />, document.body);
}

function Field({ label, htmlFor, required = false, children }: { label: string; htmlFor?: string; required?: boolean; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={htmlFor} className="block text-[12px] font-medium text-slate-600">
        {label}{required && <span className="text-red-500"> *</span>}
      </label>
      {children}
    </div>
  );
}

function DialogBody({ onClose, spaceId, members, workTypes, defaultGroup }: {
  onClose: () => void;
  spaceId: string;
  members: readonly Person[];
  workTypes: readonly WorkType[];
  defaultGroup: HrFinGroupValue | null;
}) {
  const t = useTranslations("components.hrFin.hrFinCreateDialog");
  const tType = useTranslations("common.hrFinWorkType");
  const router = useRouter();
  const titleId = useId();
  const nameId = useId();
  const deadlineId = useId();
  const urlId = useId();
  const descId = useId();
  const nameRef = useRef<HTMLInputElement>(null);
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true, initialFocusRef: nameRef });
  const [title, setTitle] = useState("");
  const [typeId, setTypeId] = useState(workTypes[0]?.id ?? "");
  const [group, setGroup] = useState<string>(defaultGroup ?? "");
  const [period, setPeriod] = useState<PeriodValue>({ type: null, key: null });
  const [assigneeId, setAssigneeId] = useState("");
  const [reviewerId, setReviewerId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [docUrl, setDocUrl] = useState("");
  const [description, setDescription] = useState("");
  const [employeeIds, setEmployeeIds] = useState<string[]>([]);
  const [employeeOptions, setEmployeeOptions] = useState<EmployeeOption[]>([]);
  const [busy, setBusy] = useState(false);
  const docUrlInvalid = docUrl.trim() !== "" && !isHttpUrl(docUrl.trim());

  useEffect(() => {
    let alive = true;
    listHrFinEmployeeOptions(spaceId).then((rows) => alive && setEmployeeOptions(rows)).catch(() => {});
    return () => { alive = false; };
  }, [spaceId]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (!busy) onClose();
    };
    window.addEventListener("keydown", handler, true);
    return () => window.removeEventListener("keydown", handler, true);
  }, [onClose, busy]);

  const people = [{ value: "", label: t("chuaChon") }, ...members.map((m) => ({ value: m.id, label: m.name }))];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || docUrlInvalid) return;
    setBusy(true);
    try {
      const created = await createHrFinWorkItem({
        spaceId,
        title: title.trim(),
        typeId: typeId || undefined,
        assigneeId: assigneeId || undefined,
        reviewerId: reviewerId || null,
        deadline: deadline || undefined,
        description: description.trim() ? textToHtml(description) : undefined,
        opsGroup: (group || null) as HrFinGroupValue | null,
        periodType: period.type,
        periodKey: period.key,
        docUrl: docUrl.trim() || null,
        employeeIds,
      });
      toast.success(t("daTaoViec"));
      onClose();
      router.push(`/spaces/${spaceId}/work-items/${created.id}`);
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongTaoDuoc")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center">
      <div className="absolute inset-0 bg-black/30 backdrop-blur-[1px]" onClick={busy ? undefined : onClose} />
      <div ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="relative max-h-[92vh] w-[min(94vw,560px)] overflow-y-auto rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
        <h3 id={titleId} className="text-[15px] font-semibold text-slate-900">{t("taoViec")}</h3>
        <form onSubmit={submit} className="mt-4 space-y-3">
          <Field label={t("tenViec")} htmlFor={nameId} required>
            <input id={nameId} ref={nameRef} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required
              placeholder={t("vdChayLuongThang")}
              className="h-10 w-full rounded-md border border-slate-200 px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t("loaiViec")}>
              <CustomSelect value={typeId} onChange={setTypeId} aria-label={t("loaiViec")}
                options={workTypes.map((w) => { const key = hrFinWorkTypeLabelKey(w.name); return { value: w.id, label: key ? tType(key) : w.name }; })} />
            </Field>
            <Field label={t("nhom")}>
              <CustomSelect value={group} onChange={setGroup} aria-label={t("nhom")}
                options={[{ value: "", label: t("chuaChon") }, { value: "HR", label: t("nhomHr") }, { value: "FIN", label: t("nhomFin") }]} />
            </Field>
            <Field label={t("nguoiLam")}>
              <CustomSelect value={assigneeId} onChange={setAssigneeId} options={people} aria-label={t("nguoiLam")} />
            </Field>
            <Field label={t("nguoiDuyet")}>
              <CustomSelect value={reviewerId} onChange={setReviewerId} options={people} aria-label={t("nguoiDuyet")} />
              {!reviewerId && <p className="text-[11px] text-slate-500">{t("deTrongChuSpaceDuyet")}</p>}
            </Field>
            <Field label={t("han")} htmlFor={deadlineId}>
              <input id={deadlineId} type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)}
                className="h-10 w-full rounded-md border border-slate-200 px-3 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
            </Field>
          </div>
          <Field label={t("ky")}>
            <PeriodField value={period} onChange={setPeriod} size="md" />
          </Field>
          <Field label={t("linkTaiLieu")} htmlFor={urlId}>
            <input id={urlId} type="url" value={docUrl} onChange={(e) => setDocUrl(e.target.value)} aria-invalid={docUrlInvalid}
              placeholder={t("danLinkDriveHoacModule")}
              className={`h-10 w-full rounded-md border px-3 text-[13px] focus:outline-none focus:ring-1 ${docUrlInvalid ? "border-red-300 focus:ring-red-300" : "border-slate-200 focus:ring-blue-400"}`} />
            {docUrlInvalid && <p className="text-[11px] text-red-600">{t("linkPhaiLaHttp")}</p>}
          </Field>
          <Field label={t("nhanVienLienQuan")}>
            <EmployeeMultiField value={employeeIds} selected={[]} options={employeeOptions} onSave={setEmployeeIds} />
          </Field>
          <Field label={t("moTa")} htmlFor={descId}>
            <textarea id={descId} value={description} onChange={(e) => setDescription(e.target.value)} rows={4}
              placeholder={t("moTaGoiY")}
              className="w-full resize-y rounded-md border border-slate-200 px-3 py-2 text-[13px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
            <SensitiveNumberWarning text={description} />
          </Field>
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" size="sm" onClick={onClose} disabled={busy}>{t("huy")}</Button>
            <Button type="submit" size="sm" disabled={busy || !title.trim() || docUrlInvalid}>{busy ? t("dangTao") : t("tao")}</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
