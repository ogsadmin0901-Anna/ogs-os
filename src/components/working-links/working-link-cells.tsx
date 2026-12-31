"use client";

import type { ReactNode } from "react";
import {
  Check,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Globe,
  HardDrive,
  Link as LinkIcon,
  Presentation,
  Square,
  SquareCheck,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { Field, FORM_INPUT } from "@/components/clients/clients-form-ui";
import type { WorkingLinkColumn, WorkingLinkOption, WorkingLinkOptionColor } from "@/lib/crm/customer-working-link-column-model";
import {
  WORKING_LINK_NAME_MAX,
  WORKING_LINK_TEXT_MAX,
  WORKING_LINK_URL_MAX,
  isHttpUrl,
  type WorkingLinkCell,
  type WorkingLinkCellError,
} from "@/lib/crm/customer-working-link-model";
import { workingLinkKind, type WorkingLinkKind } from "@/lib/crm/customer-working-link-kind-model";
import { finCanOpen, finLinkLabel } from "@/lib/working-files/fin-working-file-model";
import { cn } from "@/lib/utils";

// DÙNG CHUNG (OGS-302): Working link của Khách hàng + Working File của Tài chính / Nhân sự. Chữ: messages components.workingLinks.
// Ô của bảng Working link (OGS-271) theo kiểu cột như Notion: hiển thị (CellView) + ô nhập trong form Thêm / Sửa (CellInput). Chip lựa chọn
// có màu như Notion (OptionChip). OGS-285: ô URL hiện icon + nhãn ngắn suy từ URL (UrlLabel), chấm Status cho dòng gọn (StatusDot).
// OGS-431: ô URL kiểu FIN (StudioUrlCell — Drive / Sheet / Doc / Slides / Link) dùng chung Client Studio + FIN; ô Brand (kiểu BRAND, chỉ FIN
// truyền `brands`).

/** Màu chip lựa chọn (bảng màu nhạt như Notion). */
export const OPTION_COLOR_CLASS: Readonly<Record<WorkingLinkOptionColor, string>> = {
  default: "bg-[#F1F1EF] text-[#37352F]",
  gray: "bg-[#E3E2E0] text-[#32302C]",
  brown: "bg-[#EEE0DA] text-[#442A1E]",
  orange: "bg-[#FADEC9] text-[#49290E]",
  yellow: "bg-[#FDECC8] text-[#402C1B]",
  green: "bg-[#DBEDDB] text-[#1C3829]",
  blue: "bg-[#D3E5EF] text-[#183347]",
  purple: "bg-[#E8DEEE] text-[#412454]",
  pink: "bg-[#F5E0E9] text-[#4C2337]",
  red: "bg-[#FFE2DD] text-[#5D1715]",
};

export function OptionChip({ option, className }: { option: Pick<WorkingLinkOption, "name" | "color">; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex max-w-full items-center whitespace-nowrap rounded px-1.5 py-0.5 text-[12px] font-medium leading-tight",
        OPTION_COLOR_CLASS[option.color],
        className,
      )}
    >
      <span className="min-w-0 truncate">{option.name}</span>
    </span>
  );
}

/** Màu chấm Status (màu đậm của bảng màu Notion — chấm nhỏ cần đậm hơn nền chip). */
const DOT_COLOR_CLASS: Readonly<Record<WorkingLinkOptionColor, string>> = {
  default: "bg-[#9B9A97]",
  gray: "bg-[#9B9A97]",
  brown: "bg-[#64473A]",
  orange: "bg-[#D9730D]",
  yellow: "bg-[#DFAB01]",
  green: "bg-[#0F7B6C]",
  blue: "bg-[#0B6E99]",
  purple: "bg-[#6940A5]",
  pink: "bg-[#AD1A72]",
  red: "bg-[#E03E3E]",
};

/** Chấm Status (dòng gọn trên điện thoại — OGS-285): màu theo lựa chọn, tên đọc cho trình đọc màn hình + hiện khi rê chuột. */
export function StatusDot({ option, column }: { option: Pick<WorkingLinkOption, "name" | "color">; column: string }) {
  const label = `${column}: ${option.name}`;
  return (
    <span role="img" aria-label={label} title={label} className="inline-flex size-4 shrink-0 items-center justify-center">
      <span aria-hidden className={cn("inline-block size-2 rounded-full", DOT_COLOR_CLASS[option.color])} />
    </span>
  );
}

const KIND_ICON: Readonly<Record<WorkingLinkKind, { Icon: typeof Globe; className: string }>> = {
  slides: { Icon: Presentation, className: "text-[#C88A00]" },
  sheet: { Icon: FileSpreadsheet, className: "text-[#188038]" },
  docs: { Icon: FileText, className: "text-[#1A73E8]" },
  drive: { Icon: HardDrive, className: "text-[#5F6368]" },
  pdf: { Icon: FileText, className: "text-[#D93025]" },
  domain: { Icon: Globe, className: "text-os-muted" },
  invalid: { Icon: LinkIcon, className: "text-os-muted" },
};

/** Icon loại link suy từ URL (Slides / Sheet / Docs / Drive / PDF / trang web). */
export function LinkKindIcon({ kind, size = 14, className }: { kind: WorkingLinkKind; size?: number; className?: string }) {
  const { Icon, className: color } = KIND_ICON[kind];
  return <Icon size={size} aria-hidden className={cn("shrink-0", color, className)} />;
}

/** Ô URL gọn (OGS-285): icon + nhãn ngắn thay chuỗi dài; bấm mở URL gốc ở tab mới. URL lỗi: chuỗi rút gọn, không bấm được. */
function UrlLabel({ url, rowName }: { url: string; rowName: string }) {
  const t = useTranslations("components.workingLinks");
  const { kind, label } = workingLinkKind(url);
  if (kind === "invalid") {
    return (
      <span title={url} className="inline-flex max-w-full items-center gap-1.5 text-os-ink-soft">
        <LinkKindIcon kind={kind} />
        <span className="min-w-0 truncate">{label}</span>
      </span>
    );
  }
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("moFileLoai", { name: rowName, kind: label })}
      title={url}
      className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap text-os-accent-ink underline-offset-2 hover:underline"
    >
      <LinkKindIcon kind={kind} />
      <span className="min-w-0 truncate">{label}</span>
      <ExternalLink size={12} aria-hidden className="shrink-0 opacity-70" />
    </a>
  );
}

/**
 * OGS-431 — ô URL của bảng Client Studio (tab Working link) và FIN (tab Working File): icon + nhãn Drive / Sheet / Doc / Slides / Link
 * (finLinkLabel), bấm mở tab mới. Link không mở được: chỉ hiện nhãn. Lớp `.urlcell` trong clients-links.css (khung `.cslinks`).
 */
export function StudioUrlCell({ url, rowName }: { url: string; rowName: string }) {
  const t = useTranslations("components.workingLinks");
  const { kind, label } = finLinkLabel(url);
  if (!finCanOpen(url)) return <span className="meta">{label}</span>;
  return (
    <a
      className="urlcell"
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      title={url}
      aria-label={t("moFileLoai", { name: rowName, kind: label })}
      onClick={(e) => e.stopPropagation()}
      data-studio-url
    >
      <LinkKindIcon kind={kind} />
      {label}
    </a>
  );
}

/** OGS-431 — 1 Brand chọn được ở ô Brand (đã có nhãn "Brand · Tên khách"); `archived` = Brand đã ẩn (chỉ còn vì link đang gắn). */
export interface BrandChoice {
  id: string;
  label: string;
  archived: boolean;
}

const DATE_FMT = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", day: "2-digit", month: "2-digit", year: "numeric" });
const NUMBER_FMT = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 6 });

/** "YYYY-MM-DD" → "dd/mm/yyyy". */
const dayText = (s: string) => {
  const [y, m, d] = s.split("-");
  return `${d}/${m}/${y}`;
};

const Empty = () => <span className="text-os-muted">—</span>;

/** Ô hiển thị trên bảng / tấm chi tiết. `createdByName` chỉ dùng cho cột Created time; `brands` (id → nhãn) chỉ cho cột Brand (FIN). */
export function CellView({
  column,
  value,
  rowName,
  people,
  createdByName,
  full = false,
  brands,
}: {
  column: WorkingLinkColumn;
  value: WorkingLinkCell;
  rowName: string;
  people: ReadonlyMap<string, string>;
  createdByName?: string | null;
  /** Tấm "Xem chi tiết": ô URL hiện đủ chuỗi (bảng thì hiện nhãn ngắn — OGS-285). */
  full?: boolean;
  brands?: ReadonlyMap<string, string>;
}): ReactNode {
  const t = useTranslations("components.workingLinks");
  if (column.type === "CREATED_TIME") {
    return (
      <span className="block">
        <span className="tabular-nums">{typeof value === "string" ? DATE_FMT.format(new Date(value)) : "—"}</span>
        <span className="block text-[12px] text-os-muted">{t("nguoiThem", { name: createdByName ?? "—" })}</span>
      </span>
    );
  }
  if (column.type === "CHECKBOX") {
    return value === true ? (
      <SquareCheck size={16} className="text-os-accent-ink" role="img" aria-label={t("co")} />
    ) : (
      <Square size={16} className="text-os-muted" role="img" aria-label={t("khong")} />
    );
  }
  if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) return <Empty />;
  switch (column.type) {
    case "TEXT":
      return <span className={cn("whitespace-pre-line break-words", column.key === "name" && "font-medium")}>{String(value)}</span>;
    case "URL": {
      const url = String(value);
      if (full) {
        if (!isHttpUrl(url)) return <span className="break-all">{url}</span>;
        return (
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t("moFile", { name: rowName })}
            className="inline-flex max-w-full items-start gap-1 break-all text-os-accent-ink underline-offset-2 hover:underline"
          >
            <span className="min-w-0">{url}</span>
            <ExternalLink size={12} aria-hidden className="mt-1 shrink-0" />
          </a>
        );
      }
      return <UrlLabel url={url} rowName={rowName} />;
    }
    case "NUMBER":
      return <span className="tabular-nums">{typeof value === "number" ? NUMBER_FMT.format(value) : String(value)}</span>;
    case "DATE":
      return <span className="tabular-nums">{dayText(String(value))}</span>;
    case "SELECT": {
      const opt = column.options.find((o) => o.id === value);
      return opt ? <OptionChip option={opt} /> : <Empty />;
    }
    case "MULTI_SELECT": {
      const ids = Array.isArray(value) ? value : [];
      return (
        <span className="flex flex-wrap gap-1">
          {column.options
            .filter((o) => ids.includes(o.id))
            .map((o) => (
              <OptionChip key={o.id} option={o} />
            ))}
        </span>
      );
    }
    case "PERSON": {
      const ids = Array.isArray(value) ? value : [];
      return <span className="break-words">{ids.map((id) => people.get(id) ?? "—").join(", ")}</span>;
    }
    case "BRAND": {
      const label = typeof value === "string" ? brands?.get(value) : undefined;
      return label ? <span className="break-words">{label}</span> : <Empty />;
    }
    default:
      return <Empty />;
  }
}

/** Ô nhập 1 cột trong form Thêm / Sửa. */
export function CellInput({
  column,
  value,
  onChange,
  required,
  error,
  people,
  autoFocus,
  brands,
}: {
  column: WorkingLinkColumn;
  value: unknown;
  onChange: (next: unknown) => void;
  required: boolean;
  error: WorkingLinkCellError | undefined;
  people: readonly { id: string; name: string }[];
  autoFocus?: boolean;
  /** OGS-431: danh sách chọn của ô Brand (chỉ FIN truyền). */
  brands?: readonly BrandChoice[];
}): ReactNode {
  const t = useTranslations("components.workingLinks");
  const errorText = error ? t(`loi.${error}`) : null;
  const text = typeof value === "string" ? value : "";
  const list = Array.isArray(value) ? value.filter((x): x is string => typeof x === "string") : [];

  if (column.type === "MULTI_SELECT") {
    return (
      <div className="min-w-0">
        <p className="mb-1 text-[12px] font-medium text-os-muted">
          {column.name}
          {required && <span className="text-os-danger"> *</span>}
          <span className="font-normal"> · {t("chonNhieu")}</span>
        </p>
        {column.options.length === 0 ? (
          <p className="text-[12px] text-os-muted">{t("cotChuaCoLuaChon")}</p>
        ) : (
          <div role="group" aria-label={column.name} className="flex flex-wrap gap-1.5">
            {column.options.map((o) => {
              const on = list.includes(o.id);
              return (
                <button
                  key={o.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onChange(on ? list.filter((v) => v !== o.id) : [...list, o.id])}
                  className={cn(
                    "inline-flex min-h-9 items-center gap-1 rounded-full border px-3 text-[13px] font-medium transition-colors md:min-h-8",
                    on ? cn("border-os-accent", OPTION_COLOR_CLASS[o.color]) : "border-os-line bg-os-surface text-os-ink hover:bg-os-page",
                  )}
                >
                  {on && <Check size={13} aria-hidden />}
                  {o.name}
                </button>
              );
            })}
          </div>
        )}
        {errorText && (
          <p role="alert" className="mt-1 text-[12px] text-os-danger">
            {errorText}
          </p>
        )}
      </div>
    );
  }

  if (column.type === "CHECKBOX") {
    return (
      <label className="flex min-h-9 items-center gap-2 text-[13px] text-os-ink">
        <input type="checkbox" checked={value === true} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-[var(--os-accent)]" />
        {column.name}
      </label>
    );
  }

  return (
    <Field label={column.name} required={required} error={errorText} hint={column.key === "url" ? t("urlHint") : undefined}>
      {(id, describedBy) => {
        switch (column.type) {
          case "SELECT": {
            const options = [
              { value: "", label: required ? t("chonGiaTri", { column: column.name }) : t("trong") },
              ...column.options.map((o) => ({ value: o.id, label: o.name, leading: <span aria-hidden className={cn("inline-block size-2.5 rounded-sm", OPTION_COLOR_CLASS[o.color])} /> })),
            ].filter((o) => !(required && o.value === "" && text !== ""));
            return <CustomSelect id={id} value={column.options.some((o) => o.id === text) ? text : ""} onChange={onChange} options={options} />;
          }
          case "BRAND": {
            const list = brands ?? [];
            const options = [
              { value: "", label: t("khongGanBrand") },
              ...list.map((b) => ({ value: b.id, label: b.archived ? t("brandDaAn", { name: b.label }) : b.label })),
            ];
            return <CustomSelect id={id} value={list.some((b) => b.id === text) ? text : ""} onChange={onChange} options={options} alwaysSearchable />;
          }
          case "PERSON": {
            const names = new Map(people.map((p) => [p.id, p.name]));
            const rest = people.filter((p) => !list.includes(p.id));
            return (
              <div className="space-y-1.5" aria-describedby={describedBy}>
                {list.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {list.map((pid) => (
                      <li key={pid} className="inline-flex items-center gap-1 rounded-full border border-os-line bg-os-page py-0.5 pl-2.5 pr-1 text-[13px] text-os-ink">
                        {names.get(pid) ?? "—"}
                        <button
                          type="button"
                          onClick={() => onChange(list.filter((v) => v !== pid))}
                          aria-label={t("boNguoi", { name: names.get(pid) ?? "—" })}
                          className="inline-flex size-6 items-center justify-center rounded-full text-os-muted hover:bg-os-surface hover:text-os-ink"
                        >
                          <X size={12} aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {rest.length > 0 && (
                  <CustomSelect
                    id={id}
                    value=""
                    onChange={(v) => v && onChange([...list, v])}
                    options={[{ value: "", label: t("themNguoi") }, ...rest.map((p) => ({ value: p.id, label: p.name }))]}
                    alwaysSearchable
                  />
                )}
              </div>
            );
          }
          default: {
            const isName = column.key === "name";
            const inputType = column.type === "URL" ? "url" : column.type === "DATE" ? "date" : "text";
            return (
              <input
                id={id}
                type={inputType}
                inputMode={column.type === "URL" ? "url" : column.type === "NUMBER" ? "decimal" : undefined}
                value={text}
                maxLength={isName ? WORKING_LINK_NAME_MAX : column.type === "URL" ? WORKING_LINK_URL_MAX : WORKING_LINK_TEXT_MAX}
                autoFocus={autoFocus}
                aria-invalid={!!error}
                aria-describedby={describedBy}
                placeholder={isName ? t("nameGoiY") : column.type === "URL" ? t("urlGoiY") : undefined}
                onChange={(e) => onChange(e.target.value)}
                className={FORM_INPUT}
              />
            );
          }
        }
      }}
    </Field>
  );
}
