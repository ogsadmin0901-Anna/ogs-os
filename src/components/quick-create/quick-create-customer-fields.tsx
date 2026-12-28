"use client";

// OGS-131 / OGS-171: ô Khách hàng → Nhãn (OGS-354: không bắt buộc; OGS-332: tick được nhiều nhãn) → Dự án / Dịch vụ (tuỳ chọn) của hộp "Tạo việc" khi Không gian = Clients. Chọn khách → nạp
// nhãn (chưa ẩn), dự án (cùng space, đã gắn khách), dịch vụ. Đổi khách → xoá Nhãn, Dự án, Dịch vụ (AC2 — withCustomer). Khách chưa có
// nhãn → nút "Thêm nhãn" (nhập tên, lưu ngay rồi chọn luôn). Máy chủ kiểm lại hết (hàm tạo lõi).

import { useEffect, useId, useMemo, useState, type Dispatch, type Ref, type SetStateAction } from "react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { BrandPicker, type BrandPickerHandle } from "@/components/quick-create/brand-picker";
import {
  listQuickCreateCustomers,
  listQuickCreateCustomerTargets,
  type QuickCreateBrandOption,
  type QuickCreateCustomerOption,
  type QuickCreateOption,
} from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { customerOptionLabel } from "@/lib/process-templates/apply-model";
import { cn } from "@/lib/utils";

export interface QuickCreateCustomerValue {
  customerId: string;
  /** OGS-332: các nhãn đã tick — mỗi nhãn ra 1 việc riêng; [] = việc không gắn nhãn. */
  brandIds: string[];
  projectId: string;
  serviceId: string;
}

export const EMPTY_QUICK_CREATE_CUSTOMER: QuickCreateCustomerValue = { customerId: "", brandIds: [], projectId: "", serviceId: "" };

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };
type Targets = { brands: QuickCreateBrandOption[]; projects: QuickCreateOption[]; services: QuickCreateOption[] };

const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";
const NONE = "";

export function QuickCreateCustomerFields({
  spaceId,
  value,
  onChange,
  disabled,
  customerError,
  brandError,
  brandRef,
}: {
  spaceId: string;
  value: QuickCreateCustomerValue;
  onChange: Dispatch<SetStateAction<QuickCreateCustomerValue>>;
  disabled: boolean;
  /** Hiện dưới ô Khách hàng khi bấm Tạo mà chưa chọn khách. */
  customerError: string | null;
  /** Hiện dưới ô Nhãn khi bấm Tạo mà chưa chọn nhãn. */
  brandError?: string | null;
  /** OGS-327: form cha đọc tên nhãn gõ dở chưa Lưu và tự lưu khi bấm Tạo. */
  brandRef?: Ref<BrandPickerHandle>;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateCustomerFields");
  const customerLabelId = useId();
  const projectLabelId = useId();
  const serviceLabelId = useId();
  const [customers, setCustomers] = useState<Load<QuickCreateCustomerOption[]>>({ status: "loading" });
  const [targets, setTargets] = useState<Load<Targets> | null>(null);
  const { customerId, brandIds, projectId, serviceId } = value;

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
      .then((data) => alive && setTargets({ status: "ready", data: { brands: data.brands, projects: data.projects, services: data.services } }))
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
  const serviceOptions = [{ value: NONE, label: tr("khongChonDichVu") }, ...(ready?.services ?? []).map((sv) => ({ value: sv.id, label: sv.label }))];
  const targetPlaceholder = !customerId ? tr("chonKhachTruoc") : targets?.status === "loading" ? tr("dangTai") : undefined;

  // Đổi khách → xoá Nhãn, Dự án, Dịch vụ (AC2).
  const pickCustomer = (next: string) => onChange((v) => (next === v.customerId ? v : { customerId: next, brandIds: [], projectId: NONE, serviceId: NONE }));

  return (
    <div className="grid gap-4 sm:grid-cols-2" data-quick-create-customer>
      <div className="min-w-0" data-quick-create-field="customer">
        <span id={customerLabelId} className={LABEL}>
          {tr("khachHang")} <span className="text-red-600">*</span>
        </span>
        <div className={cn("rounded-lg", customerError && "ring-2 ring-red-400")}>
          <CustomSelect
            value={customerId}
            onChange={pickCustomer}
            options={customerOptions}
            placeholder={customers.status === "loading" ? tr("dangTai") : tr("chonKhachHang")}
            aria-labelledby={customerLabelId}
            alwaysSearchable
            emptyText={tr("khongTimThayKhach")}
            disabled={disabled || customers.status !== "ready"}
          />
        </div>
        {customers.status === "error" && <p className="mt-1 text-[12px] text-red-700">{customers.message}</p>}
        {customerError && (
          <p role="alert" data-quick-create-customer-error className="mt-1 text-[12px] font-medium text-red-700">
            {customerError}
          </p>
        )}
      </div>

      <BrandPicker
        ref={brandRef}
        spaceId={spaceId}
        customerId={customerId}
        brands={ready?.brands ?? null}
        multiple
        values={brandIds}
        onChangeMany={(next) => onChange((v) => ({ ...v, brandIds: next }))}
        onBrandAdded={(brand) =>
          setTargets((t) =>
            t?.status === "ready"
              ? { status: "ready", data: { ...t.data, brands: [...t.data.brands.filter((x) => x.id !== brand.id), brand].sort((x, y) => x.name.localeCompare(y.name, "vi")) } }
              : t,
          )
        }
        disabled={disabled}
        error={brandError}
        placeholder={targetPlaceholder}
      />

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

      <div className="min-w-0">
        <span id={serviceLabelId} className={LABEL}>
          {tr("dichVu")}
        </span>
        <CustomSelect
          value={serviceId}
          onChange={(next) => onChange((v) => ({ ...v, serviceId: next }))}
          options={serviceOptions}
          placeholder={targetPlaceholder}
          aria-labelledby={serviceLabelId}
          alwaysSearchable
          emptyText={tr("khongCoMucNaoKhop")}
          disabled={disabled || !ready}
        />
      </div>
    </div>
  );
}
