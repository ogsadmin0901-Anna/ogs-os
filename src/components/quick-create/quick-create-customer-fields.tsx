"use client";

// OGS-131: ô Khách hàng (bắt buộc) / Dự án của hộp "Tạo việc" khi chọn space CRM ("Clients" — việc làm cho khách). Chọn khách → nạp dự
// án (cùng space, đã gắn khách). Khách chưa có dự án → để trống, vẫn tạo được việc. OGS-163: bỏ ô Nhóm việc (máy chủ gắn việc vào Epic
// chung của dự án) và ô Deal. Máy chủ kiểm lại hết (quick-create.ts).

import { useEffect, useId, useMemo, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import {
  listQuickCreateCustomers,
  listQuickCreateCustomerTargets,
  type QuickCreateCustomerOption,
  type QuickCreateOption,
} from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { customerOptionLabel } from "@/lib/process-templates/apply-model";

export interface QuickCreateCustomerValue {
  customerId: string;
  projectId: string;
}

export const EMPTY_QUICK_CREATE_CUSTOMER: QuickCreateCustomerValue = { customerId: "", projectId: "" };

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
  const [customers, setCustomers] = useState<Load<QuickCreateCustomerOption[]>>({ status: "loading" });
  const [targets, setTargets] = useState<Load<{ projects: QuickCreateOption[] }> | null>(null);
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
      .then((data) => alive && setTargets({ status: "ready", data: { projects: data.projects } }))
      .catch((err: unknown) => alive && setTargets({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocDuAn")) }));
    return () => {
      alive = false;
    };
  }, [spaceId, customerId, tr]);

  const customerOptions = useMemo(
    () => (customers.status === "ready" ? customers.data.map((c) => ({ value: c.id, label: customerOptionLabel(c) })) : []),
    [customers],
  );
  const ready = targets?.status === "ready" ? targets.data : null;
  const projectOptions = [{ value: NONE, label: tr("khongGanDuAn") }, ...(ready?.projects ?? []).map((p) => ({ value: p.id, label: p.label }))];
  const targetPlaceholder = !customerId ? tr("chonKhachTruoc") : targets?.status === "loading" ? tr("dangTai") : undefined;

  return (
    <div className="grid gap-4 sm:grid-cols-2" data-quick-create-customer>
      <div className="min-w-0">
        <span id={customerLabelId} className={LABEL}>
          {tr("khachHang")} <span className="text-red-600">*</span>
        </span>
        <CustomSelect
          value={customerId}
          onChange={(next) => onChange({ customerId: next, projectId: NONE })}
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

      <div className="min-w-0">
        <span id={projectLabelId} className={LABEL}>
          {tr("duAn")}
        </span>
        <CustomSelect
          value={projectId}
          onChange={(next) => onChange((v) => ({ ...v, projectId: next }))}
          options={projectOptions}
          placeholder={targetPlaceholder}
          aria-labelledby={projectLabelId}
          alwaysSearchable
          emptyText={tr("khongCoMucNaoKhop")}
          disabled={disabled || !ready}
        />
        {ready && ready.projects.length === 0 && <p className="mt-1 text-[12px] text-slate-500">{tr("khachChuaCoDuAn")}</p>}
        {targets?.status === "error" && <p className="mt-1 text-[12px] text-red-700">{targets.message}</p>}
      </div>
    </div>
  );
}
