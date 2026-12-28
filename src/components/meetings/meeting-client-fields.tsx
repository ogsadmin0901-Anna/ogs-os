"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import {
  listQuickCreateCustomers,
  listQuickCreateCustomerTargets,
  type QuickCreateBrandOption,
  type QuickCreateCustomerOption,
  type QuickCreateOption,
} from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { customerOptionLabel } from "@/lib/process-templates/apply-model";
import { ModalField } from "@/components/spaces/calendar/calendar-modal";

// OGS-371 — Client * → Brand → Project của cuộc họp khi Không gian = Khách hàng (mockup #meeting, hàng "mLinks"). Dùng lại danh sách của hộp
// Tạo việc (listQuickCreateCustomers / listQuickCreateCustomerTargets — cùng quyền xem khách). Đổi khách → xoá Brand, Project.

export interface MeetingClientValue {
  customerId: string;
  brandId: string;
  projectId: string;
}

type Load<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; data: T };
type Targets = { brands: QuickCreateBrandOption[]; projects: QuickCreateOption[] };

const NONE = "";

export function MeetingClientFields({
  spaceId,
  value,
  onChange,
  disabled,
  customerError,
}: {
  spaceId: string;
  value: MeetingClientValue;
  onChange: (value: MeetingClientValue) => void;
  disabled: boolean;
  customerError: string | null;
}) {
  const t = useTranslations("components.meetings.form");
  const ids = { customer: useId(), brand: useId(), project: useId() };
  const [customers, setCustomers] = useState<Load<QuickCreateCustomerOption[]>>({ status: "loading" });
  const [targets, setTargets] = useState<Load<Targets> | null>(null);

  useEffect(() => {
    let alive = true;
    listQuickCreateCustomers(spaceId)
      .then((data) => alive && setCustomers({ status: "ready", data }))
      .catch((err: unknown) => alive && setCustomers({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocKhach")) }));
    return () => {
      alive = false;
    };
  }, [spaceId, t]);

  const { customerId } = value;
  useEffect(() => {
    if (!customerId) return;
    let alive = true;
    listQuickCreateCustomerTargets(spaceId, customerId)
      .then((data) => alive && setTargets({ status: "ready", data: { brands: data.brands, projects: data.projects } }))
      .catch((err: unknown) => alive && setTargets({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocNhan")) }));
    return () => {
      alive = false;
    };
  }, [spaceId, customerId, t]);

  const customerOptions =
    customers.status === "ready" ? customers.data.map((c) => ({ value: c.id, label: customerOptionLabel(c) })) : [];
  const ready = customerId && targets?.status === "ready" ? targets.data : null;
  const brandOptions = [{ value: NONE, label: t("khongGan") }, ...(ready?.brands ?? []).map((b) => ({ value: b.id, label: b.name }))];
  const projectOptions = [{ value: NONE, label: t("khongGan") }, ...(ready?.projects ?? []).map((p) => ({ value: p.id, label: p.label }))];
  const targetsError = customerId && targets?.status === "error" ? targets.message : null;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" data-meeting-client>
      <ModalField
        label={t("khachHang")}
        labelId={ids.customer}
        error={customerError ?? (customers.status === "error" ? customers.message : null)}
      >
        <CustomSelect
          aria-labelledby={ids.customer}
          value={customerId}
          onChange={(id) => {
            if (id === customerId) return;
            setTargets(id ? { status: "loading" } : null);
            onChange({ customerId: id, brandId: NONE, projectId: NONE });
          }}
          options={customerOptions}
          placeholder={customers.status === "loading" ? t("dangTai") : t("chonKhach")}
          disabled={disabled || customers.status !== "ready"}
          alwaysSearchable
        />
      </ModalField>
      <ModalField label={t("nhan")} labelId={ids.brand} error={targetsError}>
        <CustomSelect
          aria-labelledby={ids.brand}
          value={value.brandId}
          onChange={(brandId) => onChange({ ...value, brandId })}
          options={brandOptions}
          placeholder={customerId ? t("khongGan") : t("chonKhachTruoc")}
          disabled={disabled || !ready}
        />
      </ModalField>
      <div className="sm:col-span-2">
        <ModalField label={t("duAn")} labelId={ids.project}>
          <CustomSelect
            aria-labelledby={ids.project}
            value={value.projectId}
            onChange={(projectId) => onChange({ ...value, projectId })}
            options={projectOptions}
            placeholder={t("khongGan")}
            disabled={disabled || !ready}
          />
        </ModalField>
      </div>
    </div>
  );
}
