"use client";

import { useState, type DragEvent, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { localizeActionText } from "@/lib/action-error";
import { AppWindow, Eye, EyeOff, GripVertical, Plus, Trash2, X, ExternalLink } from "lucide-react";
import { IconPicker } from "@/components/menu/menu-icon";
import {
  MENU_LIMITS,
  builtinDef,
  guessLinkLabel,
  isExternalItem,
  moveItem,
  moveSection,
  newMenuId,
  normalizeMenuLink,
  opensInNewTab,
  type ItemPos,
  type MenuItem,
  type MenuLayout,
} from "@/lib/menu/menu-layout";
import { CustomSelect } from "@/components/custom-select";
import { useTranslations } from "next-intl";

// Sửa bố cục Left Menu (QMSDEV-14): kéo thả mục / nhóm (HTML5 native, như roadmap), phím ↑ ↓ trên tay nắm,
// đổi tên tại chỗ, chọn icon, ẩn / hiện, dán link để thêm mục. Controlled: cha giữ `value`, lưu khi bấm Lưu.

type Drag = { type: "item"; from: ItemPos } | { type: "section"; from: number };
type Drop = { type: "item"; to: ItemPos } | { type: "section"; to: number };

const focusLater = (selector: string, select = false) =>
  requestAnimationFrame(() => {
    const el = document.querySelector<HTMLElement>(selector);
    el?.focus();
    if (select && el instanceof HTMLInputElement) el.select();
  });

export function MenuLayoutEditor({ value, onChange, compact = false }: {
  value: MenuLayout;
  onChange: (next: MenuLayout) => void;
  /** Trong sidebar (hẹp): ẩn chữ phụ. */
  compact?: boolean;
}) {
  const t = useTranslations("components.menu.menuLayoutEditor");
  const [armed, setArmed] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [link, setLink] = useState("");
  const [target, setTarget] = useState<string>(value[0]?.id ?? "");
  const targetIndex = Math.max(0, value.findIndex((s) => s.id === target));

  const updateItem = (si: number, ii: number, patch: Partial<MenuItem>) =>
    onChange(value.map((s, i) => (i !== si ? s : { ...s, items: s.items.map((it, j) => (j === ii ? ({ ...it, ...patch } as MenuItem) : it)) })));
  const updateSection = (si: number, label: string) => onChange(value.map((s, i) => (i === si ? { ...s, label } : s)));

  const endDrag = () => {
    setArmed(null);
    setDrag(null);
    setDrop(null);
  };

  function onItemDragOver(e: DragEvent, si: number, ii: number) {
    if (drag?.type !== "item") return;
    e.preventDefault();
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const index = e.clientY > r.top + r.height / 2 ? ii + 1 : ii;
    if (drop?.type !== "item" || drop.to.section !== si || drop.to.index !== index) setDrop({ type: "item", to: { section: si, index } });
  }
  function onSectionDragOver(e: DragEvent, si: number) {
    if (!drag) return;
    e.preventDefault();
    if (drag.type === "item") {
      // vùng trống của nhóm (nhóm rỗng / dưới mục cuối) → cuối nhóm
      if (drop?.type !== "item" || drop.to.section !== si) setDrop({ type: "item", to: { section: si, index: value[si].items.length } });
      return;
    }
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const to = e.clientY > r.top + r.height / 2 ? si + 1 : si;
    if (drop?.type !== "section" || drop.to !== to) setDrop({ type: "section", to });
  }
  function onDropAny(e: DragEvent) {
    e.preventDefault();
    if (drag?.type === "item" && drop?.type === "item") onChange(moveItem(value, drag.from, drop.to));
    if (drag?.type === "section" && drop?.type === "section") onChange(moveSection(value, drag.from, drop.to));
    endDrag();
  }

  function onItemKey(e: KeyboardEvent, si: number, ii: number, id: string) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const len = value[si].items.length;
    let to: ItemPos | null = null;
    if (e.key === "ArrowUp") to = ii > 0 ? { section: si, index: ii - 1 } : si > 0 ? { section: si - 1, index: value[si - 1].items.length } : null;
    else to = ii < len - 1 ? { section: si, index: ii + 2 } : si < value.length - 1 ? { section: si + 1, index: 0 } : null;
    if (!to) return;
    onChange(moveItem(value, { section: si, index: ii }, to));
    focusLater(`[data-grip="${id}"]`);
  }
  function onSectionKey(e: KeyboardEvent, si: number, id: string) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    if (e.key === "ArrowUp" && si > 0) onChange(moveSection(value, si, si - 1));
    else if (e.key === "ArrowDown" && si < value.length - 1) onChange(moveSection(value, si, si + 2));
    else return;
    focusLater(`[data-grip="${id}"]`);
  }

  function removeItem(si: number, ii: number) {
    onChange(value.map((s, i) => (i === si ? { ...s, items: s.items.filter((_, j) => j !== ii) } : s)));
  }
  function removeSection(si: number) {
    if (value.length <= 1) return;
    // Mục của nhóm bị xoá dồn sang nhóm liền trước (nhóm đầu → nhóm sau) để không mất trang.
    const into = si > 0 ? si - 1 : 1;
    const next = value.map((s, i) => (i === into ? { ...s, items: [...s.items, ...value[si].items].slice(0, MENU_LIMITS.itemsPerSection) } : s));
    onChange(next.filter((_, i) => i !== si));
  }
  function addSection() {
    if (value.length >= MENU_LIMITS.sections) return toast.error(t("toiDaNhom", { sections: MENU_LIMITS.sections }));
    const id = newMenuId("s");
    onChange([...value, { id, label: t("nhomMoi"), items: [] }]);
    focusLater(`[data-label="${id}"]`, true);
  }

  function addLink() {
    const r = normalizeMenuLink(link, window.location.origin);
    if (!r.ok) return toast.error(localizeActionText(r.error));
    if (r.builtinKey) {
      // Trang có sẵn → không thêm bản trùng, chỉ bật hiện lại mục built-in đó.
      for (let si = 0; si < value.length; si++) {
        const ii = value[si].items.findIndex((it) => it.kind === "builtin" && it.key === r.builtinKey);
        if (ii < 0) continue;
        const it = value[si].items[ii];
        if (it.hidden) updateItem(si, ii, { hidden: false });
        toast.success(t("daCoTrongMenu", { label: builtinDef(r.builtinKey)?.label ?? "", value: it.hidden ? t("daBatHienLai") : "" }));
        setLink("");
        focusLater(`[data-label="${it.id}"]`);
        return;
      }
      return toast.error(t("banKhongCoQuyenVao"));
    }
    const sec = value[targetIndex];
    if (!sec) return;
    if (sec.items.length >= MENU_LIMITS.itemsPerSection) return toast.error(t("moiNhomToiDaMuc", { itemsPerSection: MENU_LIMITS.itemsPerSection }));
    const id = newMenuId("i");
    onChange(value.map((s, i) => (i === targetIndex ? { ...s, items: [...s.items, { id, kind: "link", url: r.url, label: guessLinkLabel(r.url) }] } : s)));
    setLink("");
    focusLater(`[data-label="${id}"]`, true);
  }

  const indicator = <div className="pointer-events-none mx-1 h-0.5 rounded bg-blue-500" />;

  return (
    <div className="space-y-2" onDragEnd={endDrag}>
      {value.map((section, si) => (
        <div key={section.id}>
          {drop?.type === "section" && drop.to === si && indicator}
          <div
            onDragOver={(e) => onSectionDragOver(e, si)}
            onDrop={onDropAny}
            className={`rounded-lg border bg-white ${drag?.type === "section" && drag.from === si ? "opacity-40" : ""} ${drag?.type === "item" && drop?.type === "item" && drop.to.section === si ? "border-blue-300" : "border-slate-200"}`}
          >
            <div
              draggable={armed === section.id}
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", section.id);
                setDrag({ type: "section", from: si });
              }}
              className="flex items-center gap-1 border-b border-slate-100 px-1 py-1"
            >
              <button type="button" data-grip={section.id} aria-label={t("sapXepNhomKeoHoac", { value: section.label || t("khongTen") })}
                onMouseDown={() => setArmed(section.id)} onMouseUp={() => setArmed(null)} onKeyDown={(e) => onSectionKey(e, si, section.id)}
                className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center rounded text-slate-400 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing">
                <GripVertical className="h-4 w-4" />
              </button>
              <input data-label={section.id} value={section.label} maxLength={MENU_LIMITS.label}
                onChange={(e) => updateSection(si, e.target.value)} placeholder={t("nhomKhongTieuDe")} aria-label={t("tenNhom")}
                className="h-7 min-w-0 flex-1 rounded bg-transparent px-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-600 outline-none placeholder:normal-case placeholder:tracking-normal placeholder:font-normal placeholder:text-slate-400 hover:bg-slate-50 focus:bg-white focus:ring-2 focus:ring-blue-500/30" />
              <button type="button" onClick={() => removeSection(si)} disabled={value.length <= 1}
                aria-label={t("xoaNhomMucDonSang", { value: section.label || t("khongTen") })} title={t("xoaNhomCacMucDon")}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600 disabled:invisible">
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <ul className="min-h-[36px] space-y-0.5 p-1">
              {section.items.map((it, ii) => {
                const def = it.kind === "builtin" ? builtinDef(it.key) : undefined;
                const external = isExternalItem(it);
                const newTab = opensInNewTab(it);
                const fallbackIcon = def?.icon ?? (external ? "external-link" : "link");
                const name = it.label?.trim() || def?.label || "";
                const dragging = drag?.type === "item" && drag.from.section === si && drag.from.index === ii;
                return (
                  <li key={it.id} onDragOver={(e) => onItemDragOver(e, si, ii)} onDrop={onDropAny}>
                    {drop?.type === "item" && drop.to.section === si && drop.to.index === ii && indicator}
                    <div
                      draggable={armed === it.id}
                      onDragStart={(e) => {
                        e.stopPropagation();
                        e.dataTransfer.effectAllowed = "move";
                        e.dataTransfer.setData("text/plain", it.id);
                        setDrag({ type: "item", from: { section: si, index: ii } });
                      }}
                      className={`group flex items-center gap-0.5 rounded-md px-0.5 hover:bg-slate-50 ${dragging ? "opacity-40" : ""} ${it.hidden ? "opacity-60" : ""}`}
                    >
                      <button type="button" data-grip={it.id} aria-label={t("sapXepKeoHoacPhim", { name })}
                        onMouseDown={() => setArmed(it.id)} onMouseUp={() => setArmed(null)} onKeyDown={(e) => onItemKey(e, si, ii, it.id)}
                        className="flex h-7 w-5 shrink-0 cursor-grab items-center justify-center rounded text-slate-300 hover:bg-slate-100 hover:text-slate-600 active:cursor-grabbing group-hover:text-slate-400">
                        <GripVertical className="h-4 w-4" />
                      </button>
                      <IconPicker value={it.icon} fallback={fallbackIcon} label={t("chonIconCho", { name })}
                        onChange={(icon) => updateItem(si, ii, { icon })} />
                      <input data-label={it.id} value={it.label ?? ""} maxLength={MENU_LIMITS.label}
                        placeholder={def?.label ?? t("tenMuc")} aria-label={def ? t("tenHienThiCua", { label: def.label }) : t("tenMuc")}
                        title={it.kind === "link" ? it.url : def?.href}
                        onChange={(e) => updateItem(si, ii, { label: e.target.value })}
                        onBlur={(e) => { if (it.kind === "link" && !e.target.value.trim()) updateItem(si, ii, { label: guessLinkLabel(it.url) }); }}
                        className={`h-7 min-w-0 flex-1 rounded bg-transparent px-1.5 text-[13px] text-slate-800 outline-none placeholder:text-slate-700 hover:bg-white focus:bg-white focus:ring-2 focus:ring-blue-500/30 ${it.hidden ? "line-through" : ""}`} />
                      <button type="button" onClick={() => updateItem(si, ii, { newTab: !newTab })} aria-pressed={newTab}
                        aria-label={t("moTabMoi", { name })} title={newTab ? t("moTabMoiBamDe") : t("moNgayTaiTrangBam")}
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded hover:bg-slate-200/70 ${newTab ? "text-blue-600" : "text-slate-400 hover:text-slate-700"}`}>
                        {newTab ? <ExternalLink className="h-3.5 w-3.5" /> : <AppWindow className="h-3.5 w-3.5" />}
                      </button>
                      <button type="button" onClick={() => updateItem(si, ii, { hidden: !it.hidden })} aria-pressed={!!it.hidden}
                        aria-label={it.hidden ? t("hien", { name }) : t("an", { name })} title={it.hidden ? t("dangAnBamDeHien") : t("anKhoiMenu")}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200/70 hover:text-slate-700">
                        {it.hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                      {it.kind === "link" ? (
                        <button type="button" onClick={() => removeItem(si, ii)} aria-label={t("xoa", { name })} title={t("xoaLink")}
                          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-red-50 hover:text-red-600">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      ) : (
                        <span className="w-7 shrink-0" aria-hidden />
                      )}
                    </div>
                  </li>
                );
              })}
              {drop?.type === "item" && drop.to.section === si && drop.to.index === section.items.length && indicator}
              {section.items.length === 0 && <li className="px-2 py-1.5 text-[12px] text-slate-400">{t("keoMucVaoDay")}</li>}
            </ul>
          </div>
          {si === value.length - 1 && drop?.type === "section" && drop.to === value.length && indicator}
        </div>
      ))}

      <button type="button" onClick={addSection}
        className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 py-1.5 text-[12px] font-medium text-slate-500 hover:border-slate-400 hover:bg-slate-50 hover:text-slate-700">
        <Plus className="h-3.5 w-3.5" /> {t("themNhom")}
      </button>

      <form onSubmit={(e) => { e.preventDefault(); addLink(); }} className="space-y-1.5 rounded-lg border border-slate-200 bg-slate-50/60 p-2">
        <label htmlFor="menu-add-link" className="block text-[12px] font-medium text-slate-600">{t("themLink")}</label>
        <input id="menu-add-link" value={link} onChange={(e) => setLink(e.target.value)} placeholder={t("danLinkTrangQMSHoac")}
          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2 text-[13px] outline-none placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15" />
        <div className="flex items-center gap-1.5">
          <label htmlFor="menu-add-target" className="sr-only">{t("themVaoNhom")}</label>
          <div className="min-w-0 flex-1">
            <CustomSelect id="menu-add-target" size="sm" value={value[targetIndex]?.id ?? ""} onChange={setTarget}
              options={value.map((s) => ({ value: s.id, label: s.label || t("nhomKhongTieuDe") }))} />
          </div>
          <button type="submit" disabled={!link.trim()}
            className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-blue-600 px-2.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            <Plus className="h-3.5 w-3.5" /> {t("them")}
          </button>
        </div>
        {!compact && <p className="text-[11px] text-slate-500">{t("macDinhLinkTrongQMS")}</p>}
      </form>
    </div>
  );
}
