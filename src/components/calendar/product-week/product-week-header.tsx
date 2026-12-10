"use client";

import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { personOption, type PersonOptionSource } from "@/components/ui/person-option";
import type { Ymd } from "@/lib/calendar-time";
import { weekLabel } from "@/components/calendar/work-week/work-week-format";
import { ALL_PEOPLE } from "./product-week-model";
import { ALL_PRODUCTS } from "@/lib/product-week/types";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

// Đầu tab "Theo sản phẩm": ◀ Tuần 44 · 26/10 – 1/11 ▶ · Tuần này · [Người ▾] [Sản phẩm ▾ — có "Tất cả sản phẩm"] (tìm không dấu).

const NAV_BTN =
  "inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50";

interface ProductWeekHeaderProps {
  weekStart: Ymd;
  isCurrentWeek: boolean;
  loading: boolean;
  onShift: (weeks: number) => void;
  onToday: () => void;
  products: readonly { id: string; name: string }[];
  productId: string | null;
  onProduct: (id: string) => void;
  /** Lọc theo người: người có việc / khối / tham gia sự kiện của sản phẩm trong tuần. */
  people: readonly PersonOptionSource[];
  /** "all" hoặc id người. */
  person: string;
  onPerson: (person: string) => void;
}

/** Tuỳ chọn lọc người: "Tất cả" + người trong tuần; người đã chọn (từ URL) không có việc tuần này vẫn giữ để bỏ chọn. */
export function personOptions(t: Translate, people: readonly PersonOptionSource[], person: string): CustomSelectOption[] {
  const options: CustomSelectOption[] = [{ value: ALL_PEOPLE, label: t("tatCaMoiNguoi") }, ...people.map((p) => personOption(p))];
  return person === ALL_PEOPLE || people.some((p) => p.id === person)
    ? options
    : [...options, { value: person, label: t("nguoiDaChonKhongCo") }];
}

export function ProductWeekHeader(props: ProductWeekHeaderProps) {
  const tlLibText = useTranslations("common.libText");
  const locale = useAppLocale();
  const tWorkWeekFormat = useTranslations("components.calendar.workWeek.workWeekFormat");
  const t = useTranslations("components.calendar.productWeek.productWeekHeader");
  const { weekStart, isCurrentWeek, loading, onShift, onToday, products, productId, onProduct, people, person, onPerson } = props;
  // "Tất cả sản phẩm" đầu danh sách (owner 2026-11-03): lọc theo người → người đó làm gì ở mọi sản phẩm.
  const options = products.length > 0 ? [{ value: ALL_PRODUCTS, label: tlLibText("ALL_PRODUCTS_LABEL") }, ...products.map((p) => ({ value: p.id, label: p.name }))] : [];
  return (
    <header className="flex flex-wrap items-center gap-x-2 gap-y-2 rounded-lg border border-slate-200 bg-white p-2.5 sm:p-3">
      <div className="flex items-center">
        <button type="button" onClick={() => onShift(-1)} aria-label={t("tuanTruoc")} className={NAV_BTN}>
          <ChevronLeft size={18} aria-hidden />
        </button>
        <h2 aria-live="polite" className="min-w-[10.5rem] px-1 text-center text-[15px] font-semibold tabular-nums text-slate-900">
          {weekLabel(tWorkWeekFormat, weekStart, locale)}
        </h2>
        <button type="button" onClick={() => onShift(1)} aria-label={t("tuanSau")} className={NAV_BTN}>
          <ChevronRight size={18} aria-hidden />
        </button>
      </div>
      <button
        type="button"
        onClick={onToday}
        disabled={isCurrentWeek}
        className="h-8 rounded-md border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/50 disabled:cursor-default disabled:border-slate-200 disabled:text-slate-500 disabled:hover:bg-white"
      >
        {t("tuanNay")}
      </button>
      {loading && <Loader2 size={16} aria-label={t("dangTai")} className="animate-spin text-slate-500 motion-reduce:animate-none" />}
      {options.length > 0 && (
        <div className="grid w-full min-w-0 grid-cols-2 gap-2 sm:ml-auto sm:flex sm:w-auto">
          <div className="min-w-0 sm:flex sm:max-w-[13rem] sm:justify-end" data-product-person-filter>
            <CustomSelect
              value={person}
              onChange={onPerson}
              options={personOptions(t, people, person)}
              size="sm"
              variant="filter"
              label={t("nguoi")}
              allValue={ALL_PEOPLE}
              aria-label={t("locTheoNguoi")}
            />
          </div>
          <div className="min-w-0 sm:w-64">
          <CustomSelect
            value={productId ?? ""}
            onChange={onProduct}
            options={options}
            placeholder={t("chonSanPham")}
            size="sm"
            aria-label={t("sanPham")}
          />
          </div>
        </div>
      )}
    </header>
  );
}
