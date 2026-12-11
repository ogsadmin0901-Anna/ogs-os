"use client";

import { useState, type ReactNode } from "react";
import { LEAD_PHASE_COLOR, LEAD_PHASE_LABEL, type LeadPhase } from "@/lib/crm/lead-phase";
import { EmptyOptionAvatar, OptionAvatar } from "@/components/ui/person-option";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Cột deal cho tab Sheets (sheet "Sale Funnel" của space CRM — kiểu Jira Sheets): Doanh thu DK, GP DK, Product line,
// Stage, Phase, Khách hàng, Win %, Nguồn lead, Người mang lead về, Ngày nhận lead, Mã Jira. Sửa tại ô như các cột
// có sẵn của Sheets: bấm ô → ô nhập / danh sách chọn (có tìm); Enter lưu, Esc huỷ. Lưu qua updateWorkItem.

export interface DealSheetOptions {
  stages: { id: string; name: string; color: string; phase: LeadPhase }[];
  customers: { id: string; name: string }[];
  /** Product line (sản phẩm của hệ thống) gắn trên deal. */
  products: { id: string; name: string }[];
  sources: { id: string; name: string }[];
  members: { id: string; name: string; avatarUrl?: string | null }[];
}

/** Cột thêm vào ALL_COLUMNS của Sheets (dealValue / stage / customer / probability đã có sẵn). */
// Khoá cột → khoá chữ (namespace components.crm.sheetDealCells).
const DEAL_SHEET_COLUMN_DEFS: { key: string; labelKey: string; width: number }[] = [
  { key: "externalKey", labelKey: "maJira", width: 100 },
  { key: "product", labelKey: "productLine", width: 170 },
  { key: "profit", labelKey: "gpDk", width: 120 },
  { key: "phase", labelKey: "phase", width: 90 },
  { key: "leadSource", labelKey: "nguonLead", width: 140 },
  { key: "leadBy", labelKey: "nguoiMangLeadVe", width: 150 },
  { key: "leadDate", labelKey: "ngayNhanLead", width: 110 },
];

/** Cột thêm vào ALL_COLUMNS của Sheets — nhãn theo ngôn ngữ giao diện (OGS-130). */
export const DEAL_SHEET_COLUMNS = (tr: Translate): { key: string; label: string; width: number }[] =>
  DEAL_SHEET_COLUMN_DEFS.map((c) => ({ key: c.key, label: tr(c.labelKey), width: c.width }));

/** Mọi cột do module này vẽ (kể cả 4 cột deal có sẵn — giờ sửa được). */
export const DEAL_CELL_KEYS = new Set(["dealValue", "stage", "customer", "probability", ...DEAL_SHEET_COLUMN_DEFS.map((c) => c.key)]);

export interface DealSheetItem {
  id: string;
  dealValue: number | null;
  profit?: number | null;
  probability: number | null;
  externalKey?: string | null;
  leadDate?: Date | string | null;
  createdAt: Date | string;
  stage: { id: string; name: string; color: string; phase?: LeadPhase } | null;
  customer: { id: string; name: string } | null;
  product?: { id: string; name: string } | null;
  leadSource?: { id: string; name: string } | null;
  leadBy?: { id: string; name: string } | null;
  workItemType: { name: string } | null;
}

export interface DealCellCtx {
  editingCell: string | null;
  setEditingCell: (v: string | null) => void;
  onEdit: (id: string, patch: Record<string, unknown>) => void;
  options: DealSheetOptions | null;
  cell: string;
  editableCell: string;
  /** Thiếu "issue.edit" → ô chỉ hiển thị (không mở ô nhập / danh sách chọn). Server (updateWorkItem) vẫn kiểm lại. */
  readOnly?: boolean;
}

const EMPTY = <span className="text-slate-300">—</span>;
const INPUT = "w-full h-6 rounded border border-blue-400 bg-white px-1.5 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400";
const ymd = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : "");
const money = (v: number | null | undefined) => (v != null ? v.toLocaleString("vi-VN") : null);
const parseMoney = (v: string): number | null | "bad" => {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t.replace(/[.,\s₫đ]/gi, ""));
  return Number.isFinite(n) ? n : "bad";
};

type PopoverOption = { id: string; label: string; leading?: ReactNode };

/** Danh sách chọn có ô tìm (giống các popover của Sheets). `leading` = avatar người (cột Người mang lead về). */
function SelectPopover({ options, current, onPick, emptyLabel }: {
  options: PopoverOption[];
  current: string | null;
  onPick: (id: string | null) => void;
  emptyLabel: string;
}) {
  const tr = useTranslations("components.crm.sheetDealCells");
  const [q, setQ] = useState("");
  const list = q.trim() ? options.filter((o) => o.label.toLowerCase().includes(q.trim().toLowerCase())) : options;
  const hasLeading = options.some((o) => o.leading);
  return (
    <div className="absolute left-0 top-full z-40 mt-0.5 w-[240px] rounded-lg border border-slate-200 bg-white py-1 shadow-lg" onClick={(e) => e.stopPropagation()}>
      {options.length > 8 && (
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={tr("tim")} className="mx-2 mb-1 h-7 w-[calc(100%-16px)] rounded border border-slate-200 px-2 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
      )}
      <div className="max-h-[260px] overflow-y-auto">
        <button type="button" onClick={() => onPick(null)} className="flex w-full items-center gap-2 px-3 py-1.5 text-[12px] text-slate-400 hover:bg-slate-50">
          {hasLeading && <EmptyOptionAvatar />}{emptyLabel}
        </button>
        {list.map((o) => (
          <button key={o.id} type="button" onClick={() => onPick(o.id)}
            className={`flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-slate-50 ${current === o.id ? "bg-blue-50 font-medium text-blue-700" : "text-slate-700"}`}>
            {o.leading}
            <span className="truncate">{o.label}</span>
          </button>
        ))}
        {list.length === 0 && <p className="px-3 py-2 text-[12px] text-slate-400">{tr("khongCoKetQua")}</p>}
      </div>
    </div>
  );
}

/** Vẽ ô deal; null = không phải cột deal (Sheets tự vẽ). Item không phải Deal → ô xám, không sửa. */
export function renderDealCell(tr: Translate, item: DealSheetItem, colKey: string, ctx: DealCellCtx): ReactNode | null {
  if (!DEAL_CELL_KEYS.has(colKey)) return null;
  const { cell, editableCell, editingCell, setEditingCell, onEdit, options, readOnly } = ctx;
  const isDeal = item.workItemType?.name === "Deal";
  const id = `${item.id}-${colKey}`;
  const editing = editingCell === id;
  const ro = (content: ReactNode, extra = "") => <td key={colKey} className={`${cell} bg-slate-50 ${extra}`}>{content}</td>;
  if (!isDeal) return ro(EMPTY);

  const textInput = (opts: { value: string; type?: string; right?: boolean; onSave: (v: string) => void }) => (
    <input autoFocus type={opts.type ?? "text"} defaultValue={opts.value} className={`${INPUT} ${opts.right ? "text-right" : ""}`}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => { setEditingCell(null); if (e.target.value !== opts.value) opts.onSave(e.target.value); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); if (e.key === "Escape") { (e.target as HTMLInputElement).value = opts.value; setEditingCell(null); } }} />
  );
  const view = (content: ReactNode, extra = "") => <td key={colKey} className={`${cell} ${extra}`}>{content}</td>;
  const editable = (content: ReactNode, editor: ReactNode, extra = "") => readOnly ? view(content, extra) : (
    <td key={colKey} className={`${editableCell} relative ${extra}`} onClick={() => setEditingCell(id)}>
      {editing ? editor : content}
    </td>
  );
  const select = (content: ReactNode, opts: PopoverOption[], current: string | null, field: string, emptyLabel = tr("trong")) => readOnly ? view(content) : (
    <td key={colKey} className={`${editableCell} relative ${editing ? "z-30 !overflow-visible" : ""}`} onClick={() => setEditingCell(id)}>
      {content}
      {editing && <SelectPopover options={opts} current={current} emptyLabel={emptyLabel}
        onPick={(v) => { setEditingCell(null); if (v !== current) onEdit(item.id, { [field]: v }); }} />}
    </td>
  );

  switch (colKey) {
    case "externalKey": return ro(<span className="font-mono text-[11px] text-slate-500">{item.externalKey ?? "—"}</span>);
    case "dealValue":
    case "profit": {
      const v = colKey === "dealValue" ? item.dealValue : item.profit ?? null;
      const shown = <span className="block text-right tabular-nums text-[12px] font-medium text-slate-700">{money(v) ?? EMPTY}</span>;
      return editable(shown, textInput({
        value: v != null ? String(v) : "", right: true,
        onSave: (s) => {
          const n = parseMoney(s);
          if (n === "bad" || (colKey === "dealValue" && n != null && n < 0)) return;
          onEdit(item.id, { [colKey]: n });
        },
      }));
    }
    case "probability":
      return editable(<span className="block text-center text-[12px] text-slate-600">{item.probability != null ? `${item.probability}%` : EMPTY}</span>, textInput({
        value: item.probability != null ? String(item.probability) : "", right: true,
        onSave: (s) => {
          const n = s.trim() === "" ? null : Math.round(Number(s.replace("%", "")));
          if (n != null && (!Number.isFinite(n) || n < 0 || n > 100)) return;
          onEdit(item.id, { probability: n });
        },
      }));
    case "leadDate": {
      const v = ymd(item.leadDate ?? item.createdAt);
      return editable(<span className="text-[11px]">{v ? v.split("-").reverse().join("/") : EMPTY}</span>,
        textInput({ value: v, type: "date", onSave: (s) => { if (s) onEdit(item.id, { leadDate: s }); } }));
    }
    case "stage": {
      const content = item.stage
        ? <span className="inline-flex items-center gap-1.5 text-[12px]"><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.stage.color }} /><span className="truncate">{item.stage.name}</span></span>
        : EMPTY;
      return select(content, (options?.stages ?? []).map((s) => ({ id: s.id, label: `${s.name} · ${LEAD_PHASE_LABEL[s.phase]}` })), item.stage?.id ?? null, "stageId", tr("khongCoStage"));
    }
    case "phase": {
      const p = item.stage?.phase ?? "LEAD";
      return ro(<span className="inline-flex items-center gap-1.5 text-[11px] text-slate-600"><span className="h-2 w-2 rounded-full" style={{ backgroundColor: LEAD_PHASE_COLOR[p] }} />{LEAD_PHASE_LABEL[p]}</span>);
    }
    case "customer":
      return select(<span className="block truncate text-[12px] text-slate-700">{item.customer?.name ?? EMPTY}</span>,
        (options?.customers ?? []).map((c) => ({ id: c.id, label: c.name })), item.customer?.id ?? null, "customerId");
    case "product":
      return select(<span className="block truncate text-[12px] text-slate-700">{item.product?.name ?? EMPTY}</span>,
        (options?.products ?? []).map((p) => ({ id: p.id, label: p.name })), item.product?.id ?? null, "productId");
    case "leadSource":
      return select(<span className="block truncate text-[12px] text-slate-700">{item.leadSource?.name ?? EMPTY}</span>,
        (options?.sources ?? []).map((s) => ({ id: s.id, label: s.name })), item.leadSource?.id ?? null, "leadSourceId");
    case "leadBy":
      return select(<span className="block truncate text-[12px] text-slate-700">{item.leadBy?.name ?? EMPTY}</span>,
        (options?.members ?? []).map((m) => ({ id: m.id, label: m.name, leading: <OptionAvatar name={m.name} avatarUrl={m.avatarUrl} /> })), item.leadBy?.id ?? null, "leadById");
  }
  return null;
}

/** Ô tổng (Sum-up) cho cột tiền. */
export function dealSumUp(items: DealSheetItem[], colKey: string): ReactNode | null {
  if (colKey !== "dealValue" && colKey !== "profit") return null;
  const sum = items.reduce((s, i) => s + ((colKey === "dealValue" ? i.dealValue : i.profit) ?? 0), 0);
  return <span className="block text-right font-semibold tabular-nums text-slate-700">{sum.toLocaleString("vi-VN")}</span>;
}
