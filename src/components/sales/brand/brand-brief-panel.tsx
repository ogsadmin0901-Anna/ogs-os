"use client";

import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { ImageUp, LoaderCircle, Pipette, Plus, Trash2 } from "lucide-react";
import { saveBrandBrief, type BrandBriefView } from "@/actions/brand-brief";
import type { ProposalDraftView } from "@/actions/proposal-draft";
import { KpiCard, KpiGrid, OS_INPUT_CLASS, SectionCard } from "@/components/os/os-ui";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { BTN_OUTLINE, BTN_SOLID } from "@/components/sales/customer/customer-styles";
import { formatVnDateTime } from "@/components/sales/customer/customer-format";
import { BrandBriefCover } from "@/components/sales/brand/brand-brief-cover";
import { BrandBriefDraft } from "@/components/sales/brand/brand-brief-draft";
import { actionErrorMessage } from "@/lib/action-error";
import { cn } from "@/lib/utils";
import {
  BRIEF_FIELDS,
  BRIEF_REQUIRED_TOTAL,
  BRIEF_SECTIONS,
  BRIEF_STORED_CODES,
  CHANNEL_NUMBER_COLUMNS,
  CHANNEL_STATUSES,
  COMPETITORS_MAX,
  COMPETITOR_CHANNELS,
  CUSTOM_CHANNEL,
  CUSTOM_CHANNELS_MAX,
  THEME_MODES,
  YES_NO,
  appliedTheme,
  appliedThemeColor,
  briefMonths,
  channelRowsForForm,
  channelTotals,
  coverAgency,
  dominantColor,
  isHexColor,
  parseBriefInput,
  showThemeSection,
  type BriefChannelRow,
  type BriefCompetitorRow,
  type BriefFieldDef,
  type BriefIssue,
  type BriefIssueCode,
  type BriefStatus,
  type BriefTheme,
  type ChannelNumberColumn,
  type ThemeMode,
} from "@/lib/crm/brand-brief-model";

// Tab "Brief đề xuất" của trang Nhãn hàng (OGS-199, W41 / mục 03c): hàng 4 ô KPI (theo bản ĐÃ LƯU) + form Phần 1 (35 mã A01…H03), Phần 2
// Kênh, Phần 3 Đối thủ, Phần 4 Dịch vụ (không giá), theme deck + xem trước bìa, nút Lưu. Kiểm dữ liệu ngay trên trình duyệt bằng đúng luật
// máy chủ (brand-brief-model.ts parseBriefInput) — lỗi hiện dưới ô; máy chủ kiểm lại quyền + dữ liệu (brand-brief-server.ts). Lưu lỗi → báo
// lỗi, giữ nguyên dữ liệu đang nhập. Ô Discount (%) chỉ mở cho CEO / Commercial Manager (can_discount).
// OGS-200: khối "Bản DRAFT" (brand-brief-draft.tsx) dưới brief — chỉ khi can_draft (CEO / Manager rà báo giá của khách); dữ liệu DRAFT
// tải riêng (initialDraft — API /api/v1/brands/<id>/proposal-draft), trạng thái brief đổi theo Soạn / Yêu cầu sửa.

type Num = number | undefined;
type FieldValue = string | number | undefined;

interface ServiceDraft {
  checked: boolean;
  qty?: number;
  months?: number;
  discount?: number;
  note?: string;
}

interface Draft {
  fields: Record<string, FieldValue>;
  channels: BriefChannelRow[];
  competitors: BriefCompetitorRow[];
  theme: BriefTheme;
  services: Record<string, ServiceDraft>;
}

const STATUS_CLASS: Record<BriefStatus, string> = { DANG_DIEN: "text-amber-700", DU_THONG_TIN: "text-emerald-700", AGENT_DANG_SOAN: "text-os-ink", DA_CO_DRAFT: "text-os-ink" };
const THEME_DOT: Record<Exclude<ThemeMode, "AUTO" | "BRAND">, string> = { PMAX: "#0A14F0", OGS: "#377301" };
const MONEY_COLUMNS: ReadonlySet<ChannelNumberColumn> = new Set(["nmv", "ads", "target_nmv"]);
const CELL_INPUT = cn(OS_INPUT_CLASS, "min-w-[96px]");
const AREA_CLASS =
  "w-full rounded-lg border border-os-line bg-os-surface px-2.5 py-2 text-[12px] text-slate-800 placeholder:text-slate-400 focus:border-os-accent focus:outline-none focus:ring-2 focus:ring-os-accent/20 disabled:opacity-60";

function draftOf(view: BrandBriefView): Draft {
  const b = view.brief;
  const services: Record<string, ServiceDraft> = {};
  for (const s of b?.services ?? []) {
    services[s.service_id] = {
      checked: true,
      qty: s.qty_per_month ?? undefined,
      months: s.months ?? undefined,
      discount: s.discount_pct ?? undefined,
      note: s.note ?? undefined,
    };
  }
  return {
    fields: { ...(b?.fields ?? {}) },
    channels: channelRowsForForm(b?.channels ?? []),
    competitors: [...(b?.competitors ?? [])],
    theme: b?.theme ?? { mode: "AUTO" },
    services,
  };
}

const defined = <T extends object>(row: T): T => Object.fromEntries(Object.entries(row).filter(([, v]) => v !== undefined && v !== "")) as T;

/** Bản nháp → thân PUT (cùng dạng API). Kênh cố định chưa nhập gì không gửi. */
function bodyOf(draft: Draft, canDiscount: boolean): Record<string, unknown> {
  const fields: Record<string, unknown> = {};
  for (const code of BRIEF_STORED_CODES) {
    const v = draft.fields[code];
    if (v !== undefined && v !== "") fields[code] = v;
  }
  const channels = draft.channels.map(defined).filter((r) => r.key === CUSTOM_CHANNEL || Object.keys(r).length > 1);
  const services = Object.entries(draft.services)
    .filter(([, s]) => s.checked)
    .map(([id, s]) => ({
      service_id: id,
      qty_per_month: s.qty ?? null,
      months: s.months ?? null,
      note: s.note ?? null,
      ...(canDiscount ? { discount_pct: s.discount ?? null } : {}),
    }));
  return { fields, channels, competitors: draft.competitors.map(defined), theme: defined(draft.theme), services };
}

/** Lỗi theo chỗ trên form — chỉ lỗi đầu tiên của mỗi chỗ. */
function issueMap(issues: readonly BriefIssue[]): Record<string, BriefIssueCode> {
  const out: Record<string, BriefIssueCode> = {};
  for (const i of issues) if (!out[i.path]) out[i.path] = i.code;
  return out;
}

export function BrandBriefPanel({ initial, initialDraft = null }: { initial: BrandBriefView; initialDraft?: ProposalDraftView | null }) {
  const t = useTranslations("components.sales.brandPage.brief");
  const locale = useLocale();
  const uid = useId();
  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState<Draft>(() => draftOf(initial));
  const [errors, setErrors] = useState<Record<string, BriefIssueCode>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [picking, setPicking] = useState(false);
  const [localLogo, setLocalLogo] = useState<string | null>(null);
  const [draftView, setDraftView] = useState<ProposalDraftView | null>(initialDraft);
  const fileRef = useRef<HTMLInputElement>(null);
  const canEdit = view.can_edit;
  const canDiscount = view.can_discount;
  const numberFmt = useMemo(() => new Intl.NumberFormat(locale === "en" ? "en-US" : "vi-VN"), [locale]);

  const update = (fn: (d: Draft) => Draft) => {
    setDraft((d) => fn(d));
    setDirty(true);
  };
  const setField = (code: string, value: FieldValue) =>
    update((d) => {
      const fields = { ...d.fields, [code]: value };
      if (code === "G02" && value !== "YES") delete fields.G03; // G03 chỉ mở khi G02 = Có
      return { ...d, fields };
    });
  const setTheme = (patch: Partial<BriefTheme>) => update((d) => ({ ...d, theme: { ...d.theme, ...patch } }));
  const errOf = (path: string) => {
    const code = errors[path];
    return code ? t(`err.${code}`, { code: path.replace(/^fields\./, "") }) : null;
  };

  const months = briefMonths(draft.fields.B04, draft.fields.B05);
  const a05 = draft.fields.A05;
  const a07 = draft.fields.A07;
  const applied = appliedTheme(a05, draft.theme.mode);
  const themeColor = appliedThemeColor(applied, draft.theme);
  const themeVisible = showThemeSection(a07);
  const catalogIds = useMemo(() => new Set(view.catalog.map((c) => c.id)), [view.catalog]);
  const selectedCount = Object.entries(draft.services).filter(([id, s]) => s.checked && catalogIds.has(id)).length;

  // ---------- Lưu ----------

  const save = async () => {
    if (saving || !canEdit) return;
    const body = bodyOf(draft, canDiscount);
    const local = parseBriefInput(body, { fields: {}, channels: [], competitors: [], theme: { mode: "AUTO" }, services: [] }, {
      profile: { name: view.brand.name, industry: view.brand.industry },
      catalog: new Map(view.catalog.map((c) => [c.id, { id: c.id, unit: c.is_percent ? "%" : c.unit, active: c.active, isExternal: true }])),
      current: new Map((view.brief?.services ?? []).map((s) => [s.service_id, { discountPct: s.discount_pct }])),
      canDiscount,
      logoAllowed: () => true,
    });
    if (!local.ok) {
      setErrors(issueMap(local.issues));
      setSaveError(t("conLoi", { count: local.issues.length }));
      return;
    }
    setErrors({});
    setSaveError(null);
    setSaving(true);
    try {
      const next = await saveBrandBrief(view.brand.id, body);
      setView(next);
      setDraft(draftOf(next));
      setDirty(false);
      toast.success(t("daLuu"));
    } catch (err) {
      // Lưu lỗi: báo lỗi, giữ nguyên dữ liệu đang nhập.
      setSaveError(actionErrorMessage(err, t("khongLuuDuoc")));
    } finally {
      setSaving(false);
    }
  };

  // ---------- Logo ----------

  const uploadLogo = async (file: File) => {
    setUploading(true);
    try {
      const form = new FormData();
      form.append("brandId", view.brand.id);
      form.append("file", file);
      const res = await fetch("/api/upload-brand-brief-logo", { method: "POST", body: form });
      const data = (await res.json().catch(() => null)) as { fileUrl?: string; error?: string } | null;
      if (!res.ok || !data?.fileUrl) throw new Error(data?.error || t("khongTaiDuocLogo"));
      setLocalLogo((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(file);
      });
      setTheme({ logo_url: data.fileUrl });
    } catch (err) {
      toast.error(err instanceof Error && err.message ? err.message : t("khongTaiDuocLogo"));
    } finally {
      setUploading(false);
    }
  };

  /** Lấy màu nổi bật nhất của logo ngay trên trình duyệt (canvas) — điền vào Màu chính. */
  const pickColor = async () => {
    const src = localLogo ?? draft.theme.logo_url;
    if (!src) return;
    setPicking(true);
    try {
      const img = new Image();
      img.crossOrigin = "anonymous";
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("load"));
        img.src = src;
      });
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(img, 0, 0, 64, 64);
      const color = dominantColor(ctx.getImageData(0, 0, 64, 64).data);
      if (!color) throw new Error("empty");
      setTheme({ primary: color });
    } catch {
      toast.error(t("khongLayDuocMau"));
    } finally {
      setPicking(false);
    }
  };

  // ---------- Ô Phần 1 ----------

  const optionLabel = (def: BriefFieldDef, v: string) => t(`opt.${def.code === "G02" || def.code === "G04" ? "ynu" : def.code}.${v}`);
  const themeLabel = (key: ThemeMode | "AUTO_NONE") => t(`theme.mode.${key}`);
  const a06 = () => {
    const left = typeof a05 === "string" ? t(`opt.A05.${a05}`) : "—";
    if (!themeVisible) return `${left} · ${t("a06KhongDeck")}`;
    return `${left} · ${applied ? themeLabel(applied) : "—"}`;
  };

  const readOnlyValue = (code: string): string => {
    if (code === "A01") return view.brand.name || "—";
    if (code === "A03") return view.brand.industry || "—";
    if (code === "A06") return a06();
    if (code === "B06") return months ? t("soThang", { count: months }) : "—";
    return "—";
  };

  const renderInput = (def: BriefFieldDef, id: string): ReactNode => {
    const v = draft.fields[def.code];
    const disabled = !canEdit;
    switch (def.kind) {
      case "profile":
      case "computed":
        return (
          <p id={id} className="flex min-h-8 items-center rounded-lg border border-dashed border-os-line bg-os-soft px-2.5 text-[12px] text-os-ink" data-readonly={def.code}>
            {readOnlyValue(def.code)}
          </p>
        );
      case "longtext":
        return <textarea id={id} rows={3} className={AREA_CLASS} value={typeof v === "string" ? v : ""} disabled={disabled} onChange={(e) => setField(def.code, e.target.value)} />;
      case "select":
        return (
          <CustomSelect
            id={id}
            size="sm"
            value={typeof v === "string" ? v : ""}
            disabled={disabled}
            onChange={(val) => setField(def.code, val || undefined)}
            options={[{ value: "", label: t("chuaChon") }, ...(def.options ?? []).map((o) => ({ value: o, label: optionLabel(def, o) }))]}
          />
        );
      case "date":
        return <input id={id} type="date" className={OS_INPUT_CLASS} value={typeof v === "string" ? v : ""} disabled={disabled} onChange={(e) => setField(def.code, e.target.value || undefined)} />;
      case "money":
        return <MoneyInput id={id} value={typeof v === "number" ? v : undefined} disabled={disabled} fmt={numberFmt} onChange={(n) => setField(def.code, n)} />;
      case "hours":
        return (
          <NumberInput
            id={id}
            value={typeof v === "number" ? v : undefined}
            disabled={disabled || draft.fields.G02 !== "YES"}
            step="0.5"
            onChange={(n) => setField(def.code, n)}
            placeholder={draft.fields.G02 !== "YES" ? t("g03ChiMoKhiCo") : undefined}
          />
        );
      case "link":
        return (
          <input
            id={id}
            type="url"
            inputMode="url"
            className={OS_INPUT_CLASS}
            placeholder={t("linkPlaceholder")}
            value={typeof v === "string" ? v : ""}
            disabled={disabled}
            onChange={(e) => setField(def.code, e.target.value)}
          />
        );
      default:
        return <input id={id} type="text" className={OS_INPUT_CLASS} value={typeof v === "string" ? v : ""} disabled={disabled} onChange={(e) => setField(def.code, e.target.value)} />;
    }
  };

  // ---------- Kênh ----------

  const customCount = draft.channels.filter((r) => r.key === CUSTOM_CHANNEL).length;
  const totals = channelTotals(draft.channels);
  const setChannel = (i: number, patch: Partial<BriefChannelRow>) =>
    update((d) => ({ ...d, channels: d.channels.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const channelName = (r: BriefChannelRow) => (r.key === CUSTOM_CHANNEL ? r.name : t(`channel.${r.key}`));

  // ---------- Đối thủ ----------

  const setCompetitor = (i: number, patch: Partial<BriefCompetitorRow>) =>
    update((d) => ({ ...d, competitors: d.competitors.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));

  // ---------- Dịch vụ ----------

  const setService = (id: string, patch: Partial<ServiceDraft>) =>
    update((d) => {
      const cur = d.services[id] ?? { checked: false };
      const next = { ...cur, ...patch };
      // Tích chọn lần đầu: Số tháng mặc định = B06.
      if (patch.checked && !cur.checked && next.months === undefined && months) next.months = months;
      return { ...d, services: { ...d.services, [id]: next } };
    });

  const kpiMissing = view.missing.length;
  const onDraftChange = (next: ProposalDraftView) => {
    setDraftView(next);
    setView((v) => ({ ...v, status: next.status }));
  };
  const draftFiles = view.can_draft && draftView ? draftView.files.length : 0;
  const yesNoOptions = (prefix: "yn" | "channelStatus", values: readonly string[]): CustomSelectOption[] => [
    { value: "", label: t("chuaChon") },
    ...values.map((v) => ({ value: v, label: t(`opt.${prefix}.${v}`) })),
  ];

  return (
    <div className="min-w-0 pb-20" data-brand-brief>
      <KpiGrid cols={4} className="mb-[var(--os-block-gap)]">
        <KpiCard
          label={t("kpi.trangThai")}
          value={
            <span className={cn("flex items-center gap-1.5 break-words text-[18px] leading-snug", STATUS_CLASS[view.status])} data-kpi="status" data-status={view.status}>
              {view.status === "AGENT_DANG_SOAN" && <LoaderCircle size={16} className="shrink-0 animate-spin" aria-hidden />}
              {t(`status.${view.status}`)}
            </span>
          }
        />
        <KpiCard
          label={t("kpi.oBatBuoc")}
          value={<span data-kpi="missing">{t("kpi.oBatBuocGiaTri", { missing: kpiMissing, total: BRIEF_REQUIRED_TOTAL })}</span>}
          hint={kpiMissing ? t("kpi.conTrong", { codes: view.missing.join(", ") }) : t("kpi.daDu")}
        />
        <KpiCard label={t("kpi.dichVu")} value={<span data-kpi="services">{view.brief?.services.length ?? 0}</span>} />
        <KpiCard label={t("kpi.fileDraft")} value={<span className="text-[18px]" data-kpi="draft">{draftFiles ? t("kpi.soFile", { count: draftFiles }) : t("kpi.chuaCo")}</span>} />
      </KpiGrid>

      {/* Phần 1 */}
      <SectionCard title={t("phan1")} subtitle={t("phan1GoiY")}>
        <div className="space-y-5">
          {BRIEF_SECTIONS.map((section) => (
            <fieldset key={section} className="min-w-0" data-brief-section={section}>
              <legend className="mb-2 text-[13px] font-semibold text-os-ink">{t(`section.${section}`)}</legend>
              <div className="grid min-w-0 grid-cols-1 gap-3 md:grid-cols-2">
                {BRIEF_FIELDS.filter((d) => d.section === section).map((def) => {
                  const id = `${uid}-${def.code}`;
                  const error = errOf(`fields.${def.code}`);
                  return (
                    <div key={def.code} className={cn("min-w-0", def.kind === "longtext" && "md:col-span-2")} data-field={def.code}>
                      <label htmlFor={id} className="mb-1 flex items-baseline gap-1.5 text-[12px] font-medium text-slate-600">
                        <span className="font-mono text-[11px] text-os-muted">{def.code}</span>
                        <span className="min-w-0">{t(`field.${def.code}`)}</span>
                        {def.required && (
                          <span className="text-os-danger" aria-label={t("batBuoc")}>
                            *
                          </span>
                        )}
                      </label>
                      {renderInput(def, id)}
                      {def.code === "H03" && <p className="mt-1 text-[11px] text-os-muted">{t("h03GhiChu")}</p>}
                      {error && (
                        <p className="mt-1 text-[11px] text-os-danger" role="alert">
                          {error}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            </fieldset>
          ))}
        </div>
      </SectionCard>

      {/* Phần 2 — Kênh */}
      <SectionCard
        title={t("phan2")}
        subtitle={t("phan2GoiY", { max: CUSTOM_CHANNELS_MAX })}
        action={
          canEdit && (
            <button
              type="button"
              className={BTN_OUTLINE}
              disabled={customCount >= CUSTOM_CHANNELS_MAX}
              onClick={() => update((d) => ({ ...d, channels: [...d.channels, { key: CUSTOM_CHANNEL, name: "" }] }))}
            >
              <Plus size={14} aria-hidden />
              {t("themKenh")}
            </button>
          )
        }
      >
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full min-w-[1400px] border-collapse text-[12px]" data-brief-channels>
            <thead>
              <tr className="border-b border-os-line bg-os-soft text-left text-[11px] font-semibold text-os-muted">
                <th className="px-2 py-2">{t("col.kenh")}</th>
                <th className="px-2 py-2">{t("col.trangThai")}</th>
                <th className="px-2 py-2">{t("col.duaVaoDeXuat")}</th>
                {CHANNEL_NUMBER_COLUMNS.map((c) => (
                  <th key={c} className="px-2 py-2 text-right">
                    {t(`col.${c}`)}
                  </th>
                ))}
                <th className="px-2 py-2">{t("col.linkShop")}</th>
                <th className="px-2 py-2">{t("col.nguon")}</th>
                <th className="px-2 py-2">{t("col.ghiChu")}</th>
                <th className="px-2 py-2" />
              </tr>
            </thead>
            <tbody>
              {draft.channels.map((r, i) => {
                const nameErr = errOf(`channels.${i}.name`) ?? errOf(`channels.${i}`);
                return (
                  <tr key={r.key === CUSTOM_CHANNEL ? `c-${i}` : r.key} className="border-b border-os-line align-top" data-channel={r.key}>
                    <td className="min-w-[180px] px-2 py-1.5">
                      {r.key === CUSTOM_CHANNEL ? (
                        <input
                          className={CELL_INPUT}
                          aria-label={t("col.tenKenh")}
                          placeholder={t("col.tenKenh")}
                          value={r.name ?? ""}
                          disabled={!canEdit}
                          onChange={(e) => setChannel(i, { name: e.target.value })}
                        />
                      ) : (
                        <span className="flex min-h-8 items-center font-medium text-os-ink">{channelName(r)}</span>
                      )}
                      {nameErr && <p className="mt-1 text-[11px] text-os-danger">{nameErr}</p>}
                    </td>
                    <td className="min-w-[130px] px-2 py-1.5">
                      <CustomSelect
                        size="sm"
                        aria-label={t("col.trangThai")}
                        value={r.status ?? ""}
                        disabled={!canEdit}
                        onChange={(v) => setChannel(i, { status: (v || undefined) as BriefChannelRow["status"] })}
                        options={yesNoOptions("channelStatus", CHANNEL_STATUSES)}
                      />
                    </td>
                    <td className="min-w-[110px] px-2 py-1.5">
                      <CustomSelect
                        size="sm"
                        aria-label={t("col.duaVaoDeXuat")}
                        value={r.include ?? ""}
                        disabled={!canEdit}
                        onChange={(v) => setChannel(i, { include: (v || undefined) as BriefChannelRow["include"] })}
                        options={yesNoOptions("yn", YES_NO)}
                      />
                    </td>
                    {CHANNEL_NUMBER_COLUMNS.map((c) => (
                      <td key={c} className="px-2 py-1.5">
                        {MONEY_COLUMNS.has(c) ? (
                          <MoneyInput value={r[c]} fmt={numberFmt} disabled={!canEdit} ariaLabel={t(`col.${c}`)} onChange={(n) => setChannel(i, { [c]: n })} />
                        ) : (
                          <NumberInput value={r[c]} integer disabled={!canEdit} ariaLabel={t(`col.${c}`)} onChange={(n) => setChannel(i, { [c]: n })} />
                        )}
                      </td>
                    ))}
                    <td className="px-2 py-1.5">
                      <input
                        type="url"
                        className={cn(CELL_INPUT, "min-w-[160px]")}
                        aria-label={t("col.linkShop")}
                        value={r.link ?? ""}
                        disabled={!canEdit}
                        onChange={(e) => setChannel(i, { link: e.target.value })}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className={CELL_INPUT} aria-label={t("col.nguon")} value={r.source ?? ""} disabled={!canEdit} onChange={(e) => setChannel(i, { source: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      <input className={cn(CELL_INPUT, "min-w-[140px]")} aria-label={t("col.ghiChu")} value={r.note ?? ""} disabled={!canEdit} onChange={(e) => setChannel(i, { note: e.target.value })} />
                    </td>
                    <td className="px-2 py-1.5">
                      {r.key === CUSTOM_CHANNEL && canEdit && (
                        <RemoveButton label={t("xoaDong")} onClick={() => update((d) => ({ ...d, channels: d.channels.filter((_, j) => j !== i) }))} />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-os-soft font-semibold text-os-ink" data-channel-total>
                <td className="px-2 py-2">{t("col.tongCong")}</td>
                <td className="px-2 py-2" />
                <td className="px-2 py-2">{t("col.soKenhDeXuat", { count: totals.included })}</td>
                {CHANNEL_NUMBER_COLUMNS.map((c) => (
                  <td key={c} className="px-2 py-2 text-right tabular-nums">
                    {numberFmt.format(totals.sums[c])}
                  </td>
                ))}
                <td colSpan={4} />
              </tr>
            </tfoot>
          </table>
        </div>
        {errOf("channels") && <p className="mt-2 text-[12px] text-os-danger">{errOf("channels")}</p>}
      </SectionCard>

      {/* Phần 3 — Đối thủ */}
      <SectionCard
        title={t("phan3")}
        subtitle={t("phan3GoiY", { max: COMPETITORS_MAX })}
        action={
          canEdit && (
            <button
              type="button"
              className={BTN_OUTLINE}
              disabled={draft.competitors.length >= COMPETITORS_MAX}
              onClick={() => update((d) => ({ ...d, competitors: [...d.competitors, {}] }))}
            >
              <Plus size={14} aria-hidden />
              {t("themDoiThu")}
            </button>
          )
        }
      >
        {draft.competitors.length === 0 ? (
          <p className="text-[13px] text-os-muted">{t("chuaCoDoiThu")}</p>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full min-w-[1300px] border-collapse text-[12px]" data-brief-competitors>
              <thead>
                <tr className="border-b border-os-line bg-os-soft text-left text-[11px] font-semibold text-os-muted">
                  <th className="px-2 py-2">{t("comp.name")}</th>
                  <th className="px-2 py-2">{t("comp.channel")}</th>
                  <th className="px-2 py-2">{t("comp.price_range")}</th>
                  <th className="px-2 py-2 text-right">{t("comp.nmv")}</th>
                  <th className="px-2 py-2">{t("comp.strengths")}</th>
                  <th className="px-2 py-2">{t("comp.weaknesses")}</th>
                  <th className="px-2 py-2">{t("comp.selling")}</th>
                  <th className="px-2 py-2">{t("comp.source")}</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody>
                {draft.competitors.map((r, i) => {
                  const rowErr = errOf(`competitors.${i}.name`) ?? errOf(`competitors.${i}`);
                  return (
                    <tr key={i} className="border-b border-os-line align-top">
                      <td className="min-w-[160px] px-2 py-1.5">
                        <input className={CELL_INPUT} aria-label={t("comp.name")} value={r.name ?? ""} disabled={!canEdit} onChange={(e) => setCompetitor(i, { name: e.target.value })} />
                        {rowErr && <p className="mt-1 text-[11px] text-os-danger">{rowErr}</p>}
                      </td>
                      <td className="min-w-[150px] px-2 py-1.5">
                        <CustomSelect
                          size="sm"
                          aria-label={t("comp.channel")}
                          value={r.channel ?? ""}
                          disabled={!canEdit}
                          onChange={(v) => setCompetitor(i, { channel: (v || undefined) as BriefCompetitorRow["channel"] })}
                          options={[{ value: "", label: t("chuaChon") }, ...COMPETITOR_CHANNELS.map((c) => ({ value: c, label: t(`channel.${c}`) }))]}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input
                          className={cn(CELL_INPUT, "min-w-[150px]")}
                          aria-label={t("comp.price_range")}
                          placeholder={t("comp.pricePlaceholder")}
                          value={r.price_range ?? ""}
                          disabled={!canEdit}
                          onChange={(e) => setCompetitor(i, { price_range: e.target.value })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <MoneyInput value={r.nmv} fmt={numberFmt} disabled={!canEdit} ariaLabel={t("comp.nmv")} onChange={(n) => setCompetitor(i, { nmv: n })} />
                      </td>
                      {(["strengths", "weaknesses", "selling", "source"] as const).map((c) => (
                        <td key={c} className="px-2 py-1.5">
                          <input className={cn(CELL_INPUT, "min-w-[150px]")} aria-label={t(`comp.${c}`)} value={r[c] ?? ""} disabled={!canEdit} onChange={(e) => setCompetitor(i, { [c]: e.target.value })} />
                        </td>
                      ))}
                      <td className="px-2 py-1.5">
                        {canEdit && <RemoveButton label={t("xoaDong")} onClick={() => update((d) => ({ ...d, competitors: d.competitors.filter((_, j) => j !== i) }))} />}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {errOf("competitors") && <p className="mt-2 text-[12px] text-os-danger">{errOf("competitors")}</p>}
      </SectionCard>

      {/* Phần 4 — Dịch vụ (không giá) */}
      <SectionCard title={t("phan4")} subtitle={canDiscount ? t("phan4GoiY") : t("phan4GoiYStaff")}>
        {view.catalog.length === 0 ? (
          <p className="text-[13px] text-os-muted">{t("chuaCoDichVu")}</p>
        ) : (
          <div className="min-w-0 overflow-x-auto">
            <table className="w-full min-w-[1000px] border-collapse text-[12px]" data-brief-services>
              <thead>
                <tr className="border-b border-os-line bg-os-soft text-left text-[11px] font-semibold text-os-muted">
                  <th className="w-10 px-2 py-2">
                    <span className="sr-only">{t("svc.chon")}</span>
                  </th>
                  <th className="px-2 py-2">{t("svc.no")}</th>
                  <th className="px-2 py-2">{t("svc.nhom")}</th>
                  <th className="px-2 py-2">{t("svc.ten")}</th>
                  <th className="px-2 py-2">{t("svc.donVi")}</th>
                  <th className="px-2 py-2 text-right">{t("svc.soLuong")}</th>
                  <th className="px-2 py-2 text-right">{t("svc.soThang")}</th>
                  <th className="px-2 py-2">{t("svc.ghiChu")}</th>
                  <th className="px-2 py-2 text-right">{t("svc.discount")}</th>
                </tr>
              </thead>
              <tbody>
                {view.catalog.map((c) => {
                  const s = draft.services[c.id] ?? { checked: false };
                  const on = s.checked && canEdit;
                  const rowErr = errOf(`services.${c.id}`);
                  return (
                    <tr key={c.id} className={cn("border-b border-os-line align-top", s.checked && "bg-os-soft/60")} data-service={c.id}>
                      <td className="px-2 py-2">
                        <input
                          type="checkbox"
                          className="size-4 accent-[var(--os-accent)]"
                          aria-label={t("svc.chonDichVu", { name: c.name })}
                          checked={s.checked}
                          disabled={!canEdit}
                          onChange={(e) => setService(c.id, { checked: e.target.checked })}
                        />
                      </td>
                      <td className="px-2 py-2 tabular-nums">{c.no}</td>
                      <td className="px-2 py-2">{c.group_name}</td>
                      <td className="min-w-[200px] px-2 py-2">
                        <span className="font-medium text-os-ink">{c.name}</span>
                        {!c.active && (
                          <span className="ml-1.5 inline-flex rounded border border-os-line px-1.5 text-[10px] font-medium text-os-muted" data-service-inactive>
                            {t("svc.ngungDung")}
                          </span>
                        )}
                        {rowErr && <p className="mt-1 text-[11px] text-os-danger">{rowErr}</p>}
                      </td>
                      <td className="px-2 py-2">{c.unit}</td>
                      <td className="px-2 py-1.5">
                        {c.is_percent ? (
                          <span className="block text-right text-os-muted">—</span>
                        ) : (
                          <NumberInput value={s.qty} step="any" disabled={!on} ariaLabel={t("svc.soLuong")} onChange={(n) => setService(c.id, { qty: n })} />
                        )}
                      </td>
                      <td className="px-2 py-1.5">
                        <NumberInput
                          value={s.months}
                          integer
                          disabled={!on}
                          ariaLabel={t("svc.soThang")}
                          placeholder={months ? String(months) : undefined}
                          onChange={(n) => setService(c.id, { months: n })}
                        />
                      </td>
                      <td className="px-2 py-1.5">
                        <input className={cn(CELL_INPUT, "min-w-[160px]")} aria-label={t("svc.ghiChu")} value={s.note ?? ""} disabled={!on} onChange={(e) => setService(c.id, { note: e.target.value })} />
                      </td>
                      <td className="px-2 py-1.5">
                        <NumberInput
                          value={s.discount}
                          step="any"
                          disabled={!on || !canDiscount}
                          ariaLabel={t("svc.discount")}
                          onChange={(n) => setService(c.id, { discount: n })}
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-[12px] text-os-muted">{t("svc.daChon", { count: selectedCount })}</p>
      </SectionCard>

      {/* Theme deck — ẩn khi Đầu ra là Chỉ báo giá */}
      {themeVisible ? (
        <SectionCard title={t("theme.tieuDe")} subtitle={t("theme.goiY")}>
          <div className="grid min-w-0 grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,420px)]" data-brief-theme>
            <div className="min-w-0 space-y-4">
              <div role="radiogroup" aria-label={t("theme.tieuDe")} className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
                {THEME_MODES.map((mode) => {
                  const active = draft.theme.mode === mode;
                  const dot = mode === "AUTO" ? appliedThemeColor(appliedTheme(a05, "AUTO"), draft.theme) : mode === "BRAND" ? (isHexColor(draft.theme.primary) ? draft.theme.primary : null) : THEME_DOT[mode];
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      disabled={!canEdit}
                      onClick={() => setTheme({ mode })}
                      className={cn(
                        "flex min-w-0 items-center gap-2 rounded-lg border px-3 py-2 text-left text-[13px] transition-colors",
                        active ? "border-os-accent bg-os-soft font-semibold text-os-ink" : "border-os-line text-slate-700 hover:bg-os-soft",
                      )}
                      data-theme-mode={mode}
                    >
                      <span className="size-3 shrink-0 rounded-full border border-os-line" style={{ backgroundColor: dot ?? "transparent" }} aria-hidden />
                      <span className="min-w-0">
                        {themeLabel(mode)}
                        {mode === "AUTO" && <span className="block text-[11px] font-normal text-os-muted">{t("theme.autoGoiY")}</span>}
                      </span>
                    </button>
                  );
                })}
              </div>
              {draft.theme.mode === "BRAND" && (
                <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2" data-theme-brand>
                  <div className="min-w-0 sm:col-span-2">
                    <label htmlFor={`${uid}-concept`} className="mb-1 block text-[12px] font-medium text-slate-600">
                      {t("theme.concept")} <span className="text-os-danger">*</span>
                    </label>
                    <input
                      id={`${uid}-concept`}
                      className={OS_INPUT_CLASS}
                      value={draft.theme.concept_name ?? ""}
                      disabled={!canEdit}
                      onChange={(e) => setTheme({ concept_name: e.target.value })}
                    />
                    {errOf("theme.concept_name") && <p className="mt-1 text-[11px] text-os-danger">{errOf("theme.concept_name")}</p>}
                  </div>
                  <div className="min-w-0 sm:col-span-2">
                    <p className="mb-1 text-[12px] font-medium text-slate-600">{t("theme.logo")}</p>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {(localLogo ?? draft.theme.logo_url) && (
                        // eslint-disable-next-line @next/next/no-img-element -- ảnh xem trước logo vừa chọn / đã tải
                        <img src={localLogo ?? draft.theme.logo_url} alt={t("theme.logo")} className="h-10 max-w-[140px] rounded border border-os-line bg-white object-contain p-1" />
                      )}
                      <input
                        ref={fileRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) void uploadLogo(file);
                        }}
                      />
                      <button type="button" className={BTN_OUTLINE} disabled={!canEdit || uploading} onClick={() => fileRef.current?.click()}>
                        {uploading ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <ImageUp size={14} aria-hidden />}
                        {draft.theme.logo_url ? t("theme.doiLogo") : t("theme.taiLogo")}
                      </button>
                      <button
                        type="button"
                        className={BTN_OUTLINE}
                        disabled={!canEdit || picking || !(localLogo ?? draft.theme.logo_url)}
                        onClick={() => void pickColor()}
                        data-pick-color
                      >
                        {picking ? <LoaderCircle size={14} className="animate-spin" aria-hidden /> : <Pipette size={14} aria-hidden />}
                        {t("theme.layMau")}
                      </button>
                      {draft.theme.logo_url && canEdit && (
                        <button type="button" className={BTN_OUTLINE} onClick={() => { setLocalLogo(null); setTheme({ logo_url: undefined }); }}>
                          {t("theme.boLogo")}
                        </button>
                      )}
                    </div>
                    <p className="mt-1 text-[11px] text-os-muted">{t("theme.logoGoiY")}</p>
                    {errOf("theme.logo_url") && <p className="mt-1 text-[11px] text-os-danger">{errOf("theme.logo_url")}</p>}
                  </div>
                  <ColorField
                    id={`${uid}-primary`}
                    label={t("theme.mauChinh")}
                    required
                    value={draft.theme.primary}
                    disabled={!canEdit}
                    placeholder={t("theme.mauPlaceholder")}
                    error={errOf("theme.primary")}
                    onChange={(v) => setTheme({ primary: v })}
                  />
                  <ColorField
                    id={`${uid}-secondary`}
                    label={t("theme.mauPhu")}
                    value={draft.theme.secondary}
                    disabled={!canEdit}
                    placeholder={t("theme.mauPlaceholder")}
                    error={errOf("theme.secondary")}
                    onChange={(v) => setTheme({ secondary: v })}
                  />
                </div>
              )}
            </div>
            <div className="min-w-0">
              <p className="mb-1.5 text-[12px] font-medium text-slate-600">{t("theme.xemTruocBia")}</p>
              <BrandBriefCover
                brandName={view.brand.name}
                conceptName={draft.theme.mode === "BRAND" ? draft.theme.concept_name : undefined}
                logoUrl={draft.theme.mode === "BRAND" ? (localLogo ?? draft.theme.logo_url ?? view.brand.logo_url) : view.brand.logo_url}
                color={themeColor}
                secondary={draft.theme.mode === "BRAND" && isHexColor(draft.theme.secondary) ? draft.theme.secondary : undefined}
                lang={typeof draft.fields.A08 === "string" ? draft.fields.A08 : undefined}
                start={typeof draft.fields.B04 === "string" ? draft.fields.B04 : undefined}
                end={typeof draft.fields.B05 === "string" ? draft.fields.B05 : undefined}
                target={typeof draft.fields.B03 === "number" ? draft.fields.B03 : undefined}
                agency={coverAgency(a05)}
              />
            </div>
          </div>
        </SectionCard>
      ) : (
        <SectionCard title={t("theme.tieuDe")}>
          <p className="text-[13px] text-os-muted" data-theme-hidden>
            {t("theme.anKhiChiBaoGia")}
          </p>
        </SectionCard>
      )}

      {/* Bản DRAFT (OGS-200) — chỉ CEO / Manager rà báo giá */}
      {view.can_draft && draftView && <BrandBriefDraft view={draftView} status={view.status} briefMissing={view.missing} dirty={dirty} onChange={onDraftChange} />}

      {/* Thanh Lưu */}
      <div className="sticky bottom-0 z-10 -mx-1 mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-os-line bg-os-surface/95 px-4 py-3 backdrop-blur" data-brief-savebar>
        <div className="min-w-0 text-[12px]">
          {saveError ? (
            <p className="text-os-danger" role="alert">
              {saveError}
            </p>
          ) : dirty ? (
            <p className="text-amber-700">{t("chuaLuu")}</p>
          ) : view.brief ? (
            <p className="text-os-muted">{t("luuLanCuoi", { time: formatVnDateTime(view.brief.updated_at), name: view.brief.updated_by ?? "—" })}</p>
          ) : (
            <p className="text-os-muted">{t("chuaCoBrief")}</p>
          )}
        </div>
        {canEdit && (
          <button type="button" className={BTN_SOLID} disabled={saving} onClick={() => void save()} data-brief-save>
            {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
            {t("luu")}
          </button>
        )}
      </div>
    </div>
  );
}

// ---------- Ô nhập ----------

function NumberInput({
  id,
  value,
  onChange,
  disabled,
  integer,
  step,
  ariaLabel,
  placeholder,
}: {
  id?: string;
  value: Num;
  onChange: (v: Num) => void;
  disabled?: boolean;
  integer?: boolean;
  step?: string;
  ariaLabel?: string;
  placeholder?: string;
}) {
  return (
    <input
      id={id}
      type="number"
      min={0}
      step={integer ? 1 : (step ?? "any")}
      inputMode={integer ? "numeric" : "decimal"}
      aria-label={ariaLabel}
      placeholder={placeholder}
      className={cn(CELL_INPUT, "text-right tabular-nums")}
      value={value ?? ""}
      disabled={disabled}
      onChange={(e) => {
        const raw = e.target.value;
        const n = raw === "" ? undefined : Number(raw);
        onChange(n === undefined || Number.isNaN(n) ? undefined : n);
      }}
    />
  );
}

/** Ô tiền (₫): chỉ nhận chữ số, hiện có dấu phân cách hàng nghìn. */
function MoneyInput({ id, value, onChange, disabled, fmt, ariaLabel }: { id?: string; value: Num; onChange: (v: Num) => void; disabled?: boolean; fmt: Intl.NumberFormat; ariaLabel?: string }) {
  return (
    <input
      id={id}
      type="text"
      inputMode="numeric"
      aria-label={ariaLabel}
      className={cn(CELL_INPUT, "min-w-[130px] text-right tabular-nums")}
      value={value === undefined ? "" : fmt.format(value)}
      disabled={disabled}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, 16);
        onChange(digits ? Number(digits) : undefined);
      }}
    />
  );
}

function ColorField({
  id,
  label,
  value,
  onChange,
  disabled,
  required,
  placeholder,
  error,
}: {
  id: string;
  label: string;
  value: string | undefined;
  onChange: (v: string | undefined) => void;
  disabled?: boolean;
  required?: boolean;
  placeholder: string;
  error: string | null;
}) {
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1 block text-[12px] font-medium text-slate-600">
        {label} {required && <span className="text-os-danger">*</span>}
      </label>
      <div className="flex min-w-0 items-center gap-2">
        <input
          type="color"
          aria-label={label}
          className="h-8 w-10 shrink-0 cursor-pointer rounded border border-os-line bg-white p-0.5 disabled:cursor-not-allowed"
          value={isHexColor(value) ? value.toLowerCase() : "#ffffff"}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.toUpperCase())}
        />
        <input
          id={id}
          className={cn(OS_INPUT_CLASS, "font-mono uppercase")}
          placeholder={placeholder}
          maxLength={7}
          value={value ?? ""}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value.trim() || undefined)}
        />
      </div>
      {error && <p className="mt-1 text-[11px] text-os-danger">{error}</p>}
    </div>
  );
}

function RemoveButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex size-8 items-center justify-center rounded-md text-os-muted hover:bg-os-soft hover:text-os-danger focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/40"
    >
      <Trash2 size={14} aria-hidden />
    </button>
  );
}
