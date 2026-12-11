"use client";

// OGS-131: ô Khách hàng (bắt buộc) / Dự án / Nhóm việc / Deal của hộp "Tạo việc" khi chọn space CRM ("Clients" — việc làm cho
// khách). Chọn khách → nạp dự án (cùng space, đã gắn khách) + deal của khách; chọn dự án → nạp nhóm việc (Epic) của dự án (bắt buộc chọn
// 1 nhóm như tạo việc trong dự án). Khách chưa có dự án / deal → để trống, vẫn tạo được việc. Máy chủ kiểm lại hết (quick-create.ts).

import { useEffect, useId, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import {
  listQuickCreateCustomers,
  listQuickCreateCustomerTargets,
  listQuickCreateProjectEpics,
  type QuickCreateCustomerOption,
  type QuickCreateEpicOption,
  type QuickCreateOption,
} from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { customerOptionLabel } from "@/lib/process-templates/apply-model";

export interface QuickCreateCustomerValue {
  customerId: string;
  projectId: string;
  epicId: string;
  dealId: string;
}

export const EMPTY_QUICK_CREATE_CUSTOMER: QuickCreateCustomerValue = { customerId: "", projectId: "", epicId: "", dealId: "" };

/** Đã chọn dự án thì phải chọn nhóm việc (Epic) — như tạo việc trong dự án. */
export function quickCreateCustomerBlocked(value: QuickCreateCustomerValue): boolean {
  return !!value.projectId && !value.epicId;
}

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };

const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";
const NONE = "";

export function QuickCreateCustomerFields({
  spaceId,
  value,
  onChange,
  disabled,
  customerError,
}: {
  spaceId: string;
  value: QuickCreateCustomerValue;
  onChange: Dispatch<SetStateAction<QuickCreateCustomerValue>>;
  disabled: boolean;
  /** Hiện dưới ô Khách hàng khi bấm Tạo mà chưa chọn khách. */
  customerError: string | null;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateCustomerFields");
  const customerLabelId = useId();
  const projectLabelId = useId();
  const epicLabelId = useId();
  const dealLabelId = useId();
  const [customers, setCustomers] = useState<Load<QuickCreateCustomerOption[]>>({ status: "loading" });
  const [targets, setTargets] = useState<Load<{ projects: QuickCreateOption[]; deals: QuickCreateOption[] }> | null>(null);
  const [epics, setEpics] = useState<Load<QuickCreateEpicOption[]> | null>(null);
  const { customerId, projectId } = value;

  useEffect(() => {
    let alive = true;
    setCustomers({ status: "loading" });
    listQuickCreateCustomers(spaceId)
      .then((data) => alive && setCustomers({ status: "ready", data }))
      .catch((err: unknown) => alive && setCustomers({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocKhach")) }));
    return () => {
      alive = false;
    };
  }, [spaceId, tr]);

  useEffect(() => {
    if (!customerId) {
      setTargets(null);
      return;
    }
    let alive = true;
    setTargets({ status: "loading" });
    listQuickCreateCustomerTargets(spaceId, customerId)
      .then((data) => alive && setTargets({ status: "ready", data }))
      .catch((err: unknown) => alive && setTargets({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocDuAn")) }));
    return () => {
      alive = false;
    };
  }, [spaceId, customerId, tr]);

  useEffect(() => {
    if (!projectId) {
      setEpics(null);
      return;
    }
    let alive = true;
    setEpics({ status: "loading" });
    listQuickCreateProjectEpics(projectId)
      .then((data) => {
        if (!alive) return;
        setEpics({ status: "ready", data });
        // Chỉ 1 nhóm việc → chọn luôn (nếu người dùng chưa đổi sang dự án khác).
        if (data.length === 1) onChange((v) => (v.projectId === projectId && !v.epicId ? { ...v, epicId: data[0].id } : v));
      })
      .catch((err: unknown) => alive && setEpics({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocNhomViec")) }));
    return () => {
      alive = false;
    };
  }, [projectId, onChange, tr]);

  const customerOptions = useMemo(
    () => (customers.status === "ready" ? customers.data.map((c) => ({ value: c.id, label: customerOptionLabel(c) })) : []),
    [customers],
  );
  const ready = targets?.status === "ready" ? targets.data : null;
  const projectOptions = [{ value: NONE, label: tr("khongGanDuAn") }, ...(ready?.projects ?? []).map((p) => ({ value: p.id, label: p.label }))];
  const dealOptions = [{ value: NONE, label: tr("khongGanCoHoi") }, ...(ready?.deals ?? []).map((d) => ({ value: d.id, label: d.label }))];
  const epicList = epics?.status === "ready" ? epics.data : [];
  const targetPlaceholder = !customerId ? tr("chonKhachTruoc") : targets?.status === "loading" ? tr("dangTai") : undefined;

  return (
    <div className="space-y-4" data-quick-create-customer>
      <div className="min-w-0">
        <span id={customerLabelId} className={LABEL}>
          {tr("khachHang")} <span className="text-red-600">*</span>
        </span>
        <CustomSelect
          value={customerId}
          onChange={(next) => onChange({ customerId: next, projectId: NONE, epicId: NONE, dealId: NONE })}
          options={customerOptions}
          placeholder={customers.status === "loading" ? tr("dangTai") : tr("chonKhachHang")}
          aria-labelledby={customerLabelId}
          alwaysSearchable
          emptyText={tr("khongTimThayKhach")}
          disabled={disabled || customers.status !== "ready"}
        />
        {customers.status === "error" && <p className="mt-1 text-[12px] text-red-700">{customers.message}</p>}
        {customerError && (
          <p role="alert" data-quick-create-customer-error className="mt-1 text-[12px] font-medium text-red-700">
            {customerError}
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <span id={projectLabelId} className={LABEL}>
            {tr("duAn")}
          </span>
          <CustomSelect
            value={projectId}
            onChange={(next) => onChange((v) => ({ ...v, projectId: next, epicId: NONE }))}
            options={projectOptions}
            placeholder={targetPlaceholder}
            aria-labelledby={projectLabelId}
            alwaysSearchable
            emptyText={tr("khongCoMucNaoKhop")}
            disabled={disabled || !ready}
          />
          {ready && ready.projects.length === 0 && <p className="mt-1 text-[12px] text-slate-500">{tr("khachChuaCoDuAn")}</p>}
        </div>
        <div className="min-w-0">
          <span id={dealLabelId} className={LABEL}>
            {tr("coHoi")}
          </span>
          <CustomSelect
            value={value.dealId}
            onChange={(next) => onChange((v) => ({ ...v, dealId: next }))}
            options={dealOptions}
            placeholder={targetPlaceholder}
            aria-labelledby={dealLabelId}
            alwaysSearchable
            emptyText={tr("khongCoMucNaoKhop")}
            disabled={disabled || !ready}
          />
        </div>
      </div>
      {targets?.status === "error" && <p className="-mt-2 text-[12px] text-red-700">{targets.message}</p>}

      {projectId && (
        <div className="min-w-0">
          <span id={epicLabelId} className={LABEL}>
            {tr("nhomViec")} <span className="text-red-600">*</span>
          </span>
          <CustomSelect
            value={value.epicId}
            onChange={(next) => onChange((v) => ({ ...v, epicId: next }))}
            options={epicList.map((ep) => ({ value: ep.id, label: ep.label }))}
            placeholder={epics?.status === "loading" ? tr("dangTai") : tr("chonNhomViec")}
            aria-labelledby={epicLabelId}
            alwaysSearchable
            emptyText={tr("khongCoMucNaoKhop")}
            disabled={disabled || epics?.status !== "ready" || epicList.length === 0}
          />
          {epics?.status === "ready" && epicList.length === 0 && <p className="mt-1 text-[12px] text-amber-700">{tr("duAnChuaCoNhom")}</p>}
          {epics?.status === "error" && <p className="mt-1 text-[12px] text-red-700">{epics.message}</p>}
        </div>
      )}
    </div>
  );
}
