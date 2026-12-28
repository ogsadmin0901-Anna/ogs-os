"use client";

// Ô "Nhãn" (brand) của khách — OGS-171. Dùng chung cho hộp Tạo việc (Không gian Clients) và form Tạo task ở hồ sơ khách. Chỉ hiện nhãn
// chưa ẩn của khách đã chọn; nút "Thêm nhãn" mở ô nhập tên, lưu ngay (createQuickBrand) rồi chọn luôn nhãn vừa thêm.
// OGS-327: lỗi của ô luôn hiện (kể cả lúc đang gõ nhãn mới) + viền đỏ. `ref` cho form cha biết tên đang gõ dở chưa Lưu và tự lưu nhãn
// đó khi người dùng bấm Tạo (pendingName / savePending).
// OGS-332: chế độ `multiple` (hộp Tạo việc ở Clients + form Tạo task trong hồ sơ khách) — tick nhiều nhãn, có "Chọn tất cả"; đã tick từ 2
// nhãn thì ô hiện gọn "N nhãn". Nhãn vừa "Thêm nhãn" được tick luôn. Không tick nhãn nào = việc không gắn nhãn (OGS-354).

import { useId, useImperativeHandle, useRef, useState, type Ref } from "react";
import { useTranslations } from "next-intl";
import { ChevronDown, LoaderCircle, Plus } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectMenu } from "@/components/filters/multi-select-menu";
import { createQuickBrand, type QuickCreateBrandOption } from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { BRAND_NAME_MAX } from "@/lib/tasks/task-area-model";
import { brandSelectionLabel, toggleBrandId, uniqueBrandIds, withBrandId } from "@/lib/quick-create/multi-brand-model";
import { cn } from "@/lib/utils";

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const INPUT_INVALID = "border-red-400 focus:border-red-500 focus:ring-red-100";

/** Thao tác form cha gọi khi bấm Tạo (OGS-327). */
export interface BrandPickerHandle {
  /** Tên nhãn đang gõ dở trong ô "Thêm nhãn" mà chưa bấm Lưu ("" = không có). */
  pendingName(): string;
  /** Lưu nhãn đang gõ dở rồi chọn luôn. Trả id nhãn; lỗi (vd trùng tên) → null, câu lỗi hiện đỏ dưới ô. */
  savePending(): Promise<string | null>;
  /** OGS-332: tên nhãn theo id (kể cả nhãn vừa thêm) — để báo "nhãn nào lỗi". Không biết → "". */
  nameOf(brandId: string): string;
}

/** Chọn 1 nhãn (mặc định) hoặc tick nhiều nhãn (OGS-332). */
type BrandPickerValue =
  | { multiple?: false; value: string; onChange: (brandId: string) => void }
  | { multiple: true; values: readonly string[]; onChangeMany: (brandIds: string[]) => void };

export function BrandPicker(props: {
  ref?: Ref<BrandPickerHandle>;
  /** Space Clients của khách. */
  spaceId: string;
  customerId: string;
  /** null = đang tải / chưa chọn khách. */
  brands: readonly QuickCreateBrandOption[] | null;
  onBrandAdded: (brand: QuickCreateBrandOption) => void;
  disabled: boolean;
  /** Câu lỗi dưới ô (vd bấm Tạo mà chưa chọn nhãn) — hiện cả lúc đang gõ nhãn mới. */
  error?: string | null;
  /** Chữ gợi ý khi chưa nạp xong / chưa chọn khách. */
  placeholder?: string;
} & BrandPickerValue) {
  const { ref, spaceId, customerId, brands, onBrandAdded, disabled, error, placeholder } = props;
  const tr = useTranslations("components.quickCreate.quickCreateCustomerFields");
  const labelId = useId();
  const inputId = useId();
  const errorId = useId();
  const triggerId = useId();
  const [adding, setAdding] = useState<{ name: string; saving: boolean; error: string | null } | null>(null);
  // Chặn lưu 2 lần cùng lúc (bấm Lưu rồi bấm Tạo ngay).
  const savingRef = useRef(false);
  // Nhãn vừa thêm (danh sách `brands` của form cha chỉ cập nhật ở lần vẽ sau) — để nameOf luôn ra tên.
  const addedNamesRef = useRef(new Map<string, string>());
  const anchorRef = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const selected = props.multiple ? props.values : [];
  /** Tick thêm nhãn vừa lưu / chọn nhãn vừa lưu. */
  const pick = (brandId: string) => (props.multiple ? props.onChangeMany(withBrandId(props.values, brandId)) : props.onChange(brandId));
  // OGS-354: Nhãn không bắt buộc — có nhãn thì thêm dòng "Không chọn nhãn" để bỏ chọn.
  const brandOptions = (brands ?? []).map((b) => ({ value: b.id, label: b.name }));
  const options = brandOptions.length ? [{ value: "", label: tr("khongChonNhan") }, ...brandOptions] : brandOptions;

  const saveName = async (name: string): Promise<string | null> => {
    if (savingRef.current || !customerId || !name.trim()) return null;
    savingRef.current = true;
    setAdding((a) => (a ? { ...a, saving: true, error: null } : a));
    try {
      const brand = await createQuickBrand(spaceId, customerId, name);
      addedNamesRef.current.set(brand.id, brand.name);
      onBrandAdded(brand);
      pick(brand.id);
      setAdding(null);
      return brand.id;
    } catch (err) {
      setAdding((a) => (a ? { ...a, saving: false, error: actionErrorMessage(err, tr("chuaThemDuocNhan")) } : a));
      return null;
    } finally {
      savingRef.current = false;
    }
  };
  const save = () => (adding && !adding.saving ? saveName(adding.name) : Promise.resolve(null));

  useImperativeHandle(ref, () => ({
    pendingName: () => (adding ? adding.name.trim() : ""),
    savePending: () => (adding ? saveName(adding.name) : Promise.resolve(null)),
    nameOf: (brandId) => brands?.find((b) => b.id === brandId)?.name ?? addedNamesRef.current.get(brandId) ?? "",
  }));

  // Lỗi lưu nhãn (vd trùng tên) ưu tiên hơn lỗi của form ("Chọn hoặc Lưu nhãn…").
  const shownError = adding?.error ?? error ?? null;
  const multiLabel = brandSelectionLabel(selected, brands ?? []);

  return (
    <div className="min-w-0" data-brand-picker>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span id={labelId} className="text-[13px] font-semibold text-slate-900">
          {tr("nhan")}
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
        <div className="flex gap-2" data-brand-field>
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
            className={cn(INPUT, shownError && INPUT_INVALID)}
            disabled={adding.saving}
            autoComplete="off"
            aria-invalid={shownError ? true : undefined}
            aria-describedby={shownError ? errorId : undefined}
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
      ) : props.multiple ? (
        // OGS-332: ô tick nhiều nhãn — menu đứng mở để tick liền tay, chân menu có "Chọn tất cả" / "Bỏ chọn".
        <div data-brand-field className={cn("rounded-lg", shownError && "ring-2 ring-red-400")}>
          <button
            ref={anchorRef}
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            disabled={disabled || !brands || brandOptions.length === 0}
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            aria-labelledby={`${labelId} ${triggerId}`}
            data-brand-multi
            className={cn(
              "flex h-10 w-full items-center justify-between rounded-lg border px-3 text-sm transition-all",
              menuOpen ? "border-blue-500 bg-white" : "border-slate-200 bg-slate-50/50 hover:border-slate-300",
              "disabled:cursor-not-allowed disabled:opacity-60",
            )}
          >
            <span id={triggerId} className={cn("min-w-0 flex-1 truncate text-left", multiLabel.kind === "none" ? "text-slate-500" : "text-slate-900")}>
              {multiLabel.kind === "one"
                ? multiLabel.name
                : multiLabel.kind === "many"
                  ? tr("soNhan", { count: multiLabel.count })
                  : (placeholder ?? (brandOptions.length ? tr("khongChonNhan") : tr("khachChuaCoNhan")))}
            </span>
            <ChevronDown size={14} aria-hidden className={cn("ml-2 shrink-0 text-slate-400 transition-transform", menuOpen && "rotate-180")} />
          </button>
          <MultiSelectMenu
            open={menuOpen && !!brands && !disabled}
            anchorRef={anchorRef}
            options={brandOptions}
            selected={selected}
            label={tr("nhan")}
            minWidth={240}
            emptyText={tr("khachChuaCoNhan")}
            onToggle={(id) => props.onChangeMany(toggleBrandId(props.values, id))}
            onSelectAll={() => props.onChangeMany(uniqueBrandIds([...props.values, ...brandOptions.map((o) => o.value)]))}
            onClear={() => props.onChangeMany([])}
            onClose={(returnFocus) => {
              setMenuOpen(false);
              if (returnFocus) anchorRef.current?.focus();
            }}
          />
        </div>
      ) : (
        // Viền đỏ quanh ô chọn khi có lỗi (CustomSelect không có kiểu "sai").
        <div data-brand-field className={cn("rounded-lg", shownError && "ring-2 ring-red-400")}>
          <CustomSelect
            value={props.value}
            onChange={props.onChange}
            options={options}
            placeholder={placeholder ?? (options.length ? tr("chonNhan") : tr("khachChuaCoNhan"))}
            aria-labelledby={labelId}
            alwaysSearchable
            emptyText={tr("khongCoMucNaoKhop")}
            disabled={disabled || !brands || options.length === 0}
          />
        </div>
      )}
      {shownError && (
        <p id={errorId} role="alert" data-brand-error className="mt-1 text-[12px] font-medium text-red-700">
          {shownError}
        </p>
      )}
    </div>
  );
}
