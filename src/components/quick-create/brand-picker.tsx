"use client";

// Ô "Nhãn" (brand) của khách — OGS-171. Dùng chung cho hộp Tạo việc (Không gian Clients) và form Tạo task ở hồ sơ khách. Chỉ hiện nhãn
// chưa ẩn của khách đã chọn; nút "Thêm nhãn" mở ô nhập tên, lưu ngay (createQuickBrand) rồi chọn luôn nhãn vừa thêm.

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { LoaderCircle, Plus } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { createQuickBrand, type QuickCreateBrandOption } from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { BRAND_NAME_MAX } from "@/lib/tasks/task-area-model";

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";

export function BrandPicker({
  spaceId,
  customerId,
  brands,
  value,
  onChange,
  onBrandAdded,
  disabled,
  error,
  placeholder,
}: {
  /** Space Clients của khách. */
  spaceId: string;
  customerId: string;
  /** null = đang tải / chưa chọn khách. */
  brands: readonly QuickCreateBrandOption[] | null;
  value: string;
  onChange: (brandId: string) => void;
  onBrandAdded: (brand: QuickCreateBrandOption) => void;
  disabled: boolean;
  /** Câu lỗi dưới ô (vd bấm Tạo mà chưa chọn nhãn). */
  error?: string | null;
  /** Chữ gợi ý khi chưa nạp xong / chưa chọn khách. */
  placeholder?: string;
}) {
  const tr = useTranslations("components.quickCreate.quickCreateCustomerFields");
  const labelId = useId();
  const inputId = useId();
  const [adding, setAdding] = useState<{ name: string; saving: boolean; error: string | null } | null>(null);
  const options = (brands ?? []).map((b) => ({ value: b.id, label: b.name }));

  const save = async () => {
    if (!adding || adding.saving || !customerId) return;
    setAdding({ ...adding, saving: true, error: null });
    try {
      const brand = await createQuickBrand(spaceId, customerId, adding.name);
      onBrandAdded(brand);
      onChange(brand.id);
      setAdding(null);
    } catch (err) {
      setAdding((a) => (a ? { ...a, saving: false, error: actionErrorMessage(err, tr("chuaThemDuocNhan")) } : a));
    }
  };

  return (
    <div className="min-w-0" data-brand-picker>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span id={labelId} className="text-[13px] font-semibold text-slate-900">
          {tr("nhan")} <span className="text-red-600">*</span>
        </span>
        {brands && !adding && (
          <button
            type="button"
            onClick={() => setAdding({ name: "", saving: false, error: null })}
            disabled={disabled}
            className="inline-flex items-center gap-1 text-[12px] font-medium text-blue-600 hover:text-blue-700 hover:underline disabled:opacity-50"
          >
            <Plus size={12} aria-hidden /> {tr("themNhan")}
          </button>
        )}
      </div>
      {adding ? (
        <div className="flex gap-2">
          <label htmlFor={inputId} className="sr-only">
            {tr("tenNhanMoi")}
          </label>
          <input
            id={inputId}
            value={adding.name}
            onChange={(e) => setAdding({ ...adding, name: e.target.value, error: null })}
            onKeyDown={(e) => {
              // Enter trong ô này chỉ lưu nhãn, không gửi form Tạo việc.
              if (e.key === "Enter") {
                e.preventDefault();
                void save();
              }
            }}
            maxLength={BRAND_NAME_MAX}
            autoFocus
            placeholder={tr("tenNhanMoi")}
            className={INPUT}
            disabled={adding.saving}
            autoComplete="off"
          />
          <button
            type="button"
            onClick={() => void save()}
            disabled={adding.saving || !adding.name.trim()}
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-lg bg-blue-600 px-3 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
          >
            {adding.saving && <LoaderCircle size={12} className="animate-spin" aria-hidden />}
            {tr("luuNhan")}
          </button>
          <button
            type="button"
            onClick={() => setAdding(null)}
            disabled={adding.saving}
            className="h-10 shrink-0 rounded-lg border border-slate-200 px-3 text-[13px] text-slate-600 hover:bg-slate-50 disabled:opacity-50"
          >
            {tr("huy")}
          </button>
        </div>
      ) : (
        <CustomSelect
          value={value}
          onChange={onChange}
          options={options}
          placeholder={placeholder ?? (options.length ? tr("chonNhan") : tr("khachChuaCoNhan"))}
          aria-labelledby={labelId}
          alwaysSearchable
          emptyText={tr("khongCoMucNaoKhop")}
          disabled={disabled || !brands || options.length === 0}
        />
      )}
      {adding?.error && <p className="mt-1 text-[12px] text-red-700">{adding.error}</p>}
      {error && !adding && (
        <p role="alert" data-brand-error className="mt-1 text-[12px] font-medium text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
