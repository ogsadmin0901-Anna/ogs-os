"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Briefcase, Clock, Flag, Hand, Heart, PawPrint, Pizza, Search, Smile, Trophy, type LucideIcon } from "lucide-react";
import { useDropdownPosition } from "@/hooks/use-dropdown-position";
import { cn } from "@/lib/utils";
import { ALL_EMOJIS, EMOJI_CATEGORIES, emojiLabel, type EmojiCategoryId } from "@/components/chat/emoji-data";
import {
  adjacentIndex,
  pushRecent,
  readRecentEmojis,
  saveRecentEmojis,
  searchEmojis,
  type GridArrowKey,
} from "@/components/chat/emoji-picker-model";
import { useLocale, useTranslations } from "next-intl";

// Bộ chọn emoji dùng chung (ô soạn tin, thả cảm xúc): popover portal ra body, bám nút mở bằng useDropdownPosition
// (tự lật trên / dưới, kẹp trong màn hình), đóng khi bấm ra ngoài / Esc và trả focus về nút mở.
// Tìm không dấu Việt / Anh, tab nhóm cuộn tới nhóm, "Dùng gần đây" nhớ trên máy.
// Phím: ↓ từ ô tìm vào lưới, mũi tên di chuyển trong lưới, Enter chọn (ở ô tìm: chọn kết quả đầu).

type SectionId = EmojiCategoryId | "recent";

interface Section {
  id: SectionId;
  label: string;
  emojis: readonly string[];
}

const TAB_ICONS: Record<SectionId, LucideIcon> = {
  recent: Clock,
  smileys: Smile,
  people: Hand,
  symbols: Heart,
  nature: PawPrint,
  food: Pizza,
  activities: Trophy,
  objects: Briefcase,
  flags: Flag,
};

const CATEGORY_SECTIONS: readonly Section[] = EMOJI_CATEGORIES.map((c) => ({
  id: c.id,
  label: c.label,
  emojis: c.items.map((item) => item.emoji),
}));

const ARROW_KEYS = new Set<string>(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]);
const CELL_SELECTOR = "[data-emoji-cell]";

/** Cuộn vùng lưới để nhóm `id` nằm ở đầu. */
function scrollToSection(box: HTMLElement | null, id: SectionId) {
  const section = box?.querySelector<HTMLElement>(`[data-section="${id}"]`);
  if (box && section) box.scrollTop = section.offsetTop;
}

interface EmojiPickerProps {
  /** Nút mở — popover bám theo, bấm vào nó không tính là "bấm ra ngoài" (để nút tự bật / tắt). */
  anchorRef: RefObject<HTMLElement | null>;
  onSelect: (emoji: string) => void;
  onClose: () => void;
  label?: string;
}

export function EmojiPicker({ anchorRef, onSelect, onClose, label: labelProp }: EmojiPickerProps) {
  const tEmojiData = useTranslations("components.chat.emojiData");
  const t = useTranslations("components.chat.emojiPicker");
  const label = labelProp ?? t("chonEmoji");
  const pickerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const pendingJump = useRef<SectionId | null>(null);
  const [query, setQuery] = useState("");
  const [recent, setRecent] = useState<string[]>(readRecentEmojis);
  const [activeTab, setActiveTab] = useState<SectionId>(() => (recent.length > 0 ? "recent" : "smileys"));
  const { style } = useDropdownPosition(true, anchorRef, pickerRef, { flipX: true });

  const sections = useMemo<Section[]>(
    () => {
      // Tên nhóm theo ngôn ngữ giao diện (OGS-130): khoá = id nhóm.
      const categories = CATEGORY_SECTIONS.map((c) => ({ ...c, label: tEmojiData(c.id) }));
      return recent.length > 0 ? [{ id: "recent", label: t("dungGanDay"), emojis: recent }, ...categories] : categories;
    },
    [recent, t, tEmojiData],
  );
  const searching = query.trim().length > 0;
  const results = useMemo(() => searchEmojis(ALL_EMOJIS, query).map((item) => item.emoji), [query]);

  const onCloseRef = useRef(onClose);
  useLayoutEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const anchor = anchorRef.current;
    const picker = pickerRef.current;
    if (!picker) return;
    // Chuột → focus ô tìm để gõ ngay; màn cảm ứng → không focus (khỏi bật bàn phím ảo che popover).
    if (window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus({ preventScroll: true });
    const onPointer = (e: PointerEvent) => {
      const target = e.target as Node;
      if (!picker.contains(target) && !anchor?.contains(target)) onCloseRef.current();
    };
    // Esc cả khi focus đang ở ngoài popover.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      onCloseRef.current();
    };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer, true);
      document.removeEventListener("keydown", onKey);
      // Focus rơi về body (popover vừa gỡ) → trả về nút mở. Nơi dùng đã chủ động focus chỗ khác (ô soạn tin) → giữ nguyên.
      const active = document.activeElement;
      if ((!active || active === document.body || picker.contains(active)) && anchor?.isConnected) anchor.focus({ preventScroll: true });
    };
  }, [anchorRef]);

  // Bấm tab nhóm khi đang tìm: xoá ô tìm trước, lưới các nhóm render xong mới cuộn được.
  useLayoutEffect(() => {
    if (searching || !pendingJump.current) return;
    scrollToSection(scrollRef.current, pendingJump.current);
    pendingJump.current = null;
  }, [searching]);

  function jumpTo(id: SectionId) {
    setActiveTab(id);
    if (!searching) {
      scrollToSection(scrollRef.current, id);
      return;
    }
    pendingJump.current = id;
    setQuery("");
  }

  /** Tab sáng theo nhóm đang ở đầu vùng cuộn (cuộn chạm đáy → nhóm cuối, vì nhóm cuối ngắn không lên tới đầu được). */
  function syncActiveTab() {
    const box = scrollRef.current;
    if (!box || searching) return;
    const nodes = Array.from(box.querySelectorAll<HTMLElement>("[data-section]"));
    const atBottom = box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
    const current = atBottom ? nodes[nodes.length - 1] : nodes.findLast((n) => n.offsetTop <= box.scrollTop + 4);
    const id = current?.dataset.section as SectionId | undefined;
    if (id) setActiveTab(id);
  }

  function changeQuery(next: string) {
    setQuery(next);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
    setActiveTab(sections[0].id);
  }

  function pick(emoji: string) {
    const next = pushRecent(recent, emoji);
    setRecent(next);
    saveRecentEmojis(next);
    onSelect(emoji);
  }

  const gridCells = () => Array.from(scrollRef.current?.querySelectorAll<HTMLElement>(CELL_SELECTOR) ?? []);

  function handleKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    const target = e.target as HTMLElement;
    if (target === searchRef.current) {
      if (e.nativeEvent.isComposing) return; // đang gõ bộ gõ (IME) → Enter là xác nhận chữ
      if (e.key === "Enter" && results[0]) {
        e.preventDefault();
        pick(results[0]);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        gridCells()[0]?.focus();
      }
      return;
    }
    if (!ARROW_KEYS.has(e.key) || !target.matches(CELL_SELECTOR)) return;
    e.preventDefault();
    const cells = gridCells();
    const positions = cells.map((cell) => ({ top: cell.offsetTop, left: cell.offsetLeft }));
    const next = adjacentIndex(positions, cells.indexOf(target), e.key as GridArrowKey);
    if (next >= 0) cells[next].focus();
    else if (e.key === "ArrowUp") searchRef.current?.focus();
  }

  return createPortal(
    <div
      ref={pickerRef}
      role="dialog"
      aria-label={label}
      onKeyDown={handleKeyDown}
      style={style}
      className="flex w-[296px] max-w-[calc(100vw-16px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-[0_10px_28px_-6px_rgba(15,23,42,0.22),0_2px_6px_rgba(15,23,42,0.08)]"
    >
      <div className="shrink-0 p-2 pb-1.5">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            ref={searchRef}
            type="text"
            value={query}
            onChange={(e) => changeQuery(e.target.value)}
            placeholder={t("timEmojiCuoiTimOk")}
            aria-label={t("timEmoji")}
            autoComplete="off"
            spellCheck={false}
            className="h-8 w-full rounded-lg border border-slate-200 bg-slate-50 pl-8 pr-2 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-300 focus:bg-white focus:ring-2 focus:ring-blue-100"
          />
        </div>
      </div>

      <nav aria-label={t("nhomEmoji")} className="flex shrink-0 border-b border-slate-100 px-1">
        {sections.map((section) => {
          const Icon = TAB_ICONS[section.id];
          const active = !searching && activeTab === section.id;
          return (
            <button
              key={section.id}
              type="button"
              onClick={() => jumpTo(section.id)}
              aria-label={section.label}
              aria-current={active ? "true" : undefined}
              title={section.label}
              className={cn(
                "relative flex h-8 flex-1 items-center justify-center rounded-md transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-200",
                active ? "text-blue-600" : "text-slate-400 hover:text-slate-700",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {active && <span className="absolute inset-x-1.5 -bottom-px h-0.5 rounded-full bg-blue-500" aria-hidden />}
            </button>
          );
        })}
      </nav>

      <div ref={scrollRef} onScroll={syncActiveTab} className="relative h-[264px] min-h-0 shrink overflow-y-auto overscroll-contain px-2 pb-2">
        {searching ? (
          results.length > 0 ? (
            <EmojiSection id="results" label={t("ketQua", { length: results.length })} emojis={results} firstTabbable onPick={pick} />
          ) : (
            <p className="px-2 py-10 text-center text-[12px] text-slate-400">{t("khongTimThayEmojiPhu")}</p>
          )
        ) : (
          sections.map((section, i) => (
            <EmojiSection key={section.id} id={section.id} label={section.label} emojis={section.emojis} firstTabbable={i === 0} onPick={pick} />
          ))
        )}
      </div>
    </div>,
    document.body,
  );
}

interface EmojiSectionProps {
  id: string;
  label: string;
  emojis: readonly string[];
  /** Ô đầu tiên nhận Tab (các ô khác đi bằng phím mũi tên) — tránh phải Tab qua hàng trăm nút. */
  firstTabbable: boolean;
  onPick: (emoji: string) => void;
}

function EmojiSection({ id, label, emojis, firstTabbable, onPick }: EmojiSectionProps) {
  const locale = useLocale();
  return (
    <div role="group" aria-label={label} data-section={id}>
      <div aria-hidden className="sticky top-0 z-[1] bg-white/95 px-1 pb-1 pt-2 text-[11px] font-semibold text-slate-500 backdrop-blur-sm">
        {label}
      </div>
      <div className="grid grid-cols-8 justify-items-center">
        {emojis.map((emoji, i) => {
          const name = emojiLabel(emoji, locale);
          return (
            <button
              key={emoji}
              type="button"
              data-emoji-cell
              tabIndex={firstTabbable && i === 0 ? 0 : -1}
              onClick={() => onPick(emoji)}
              aria-label={name}
              title={name}
              className="flex size-8 items-center justify-center rounded-lg text-[20px] leading-none transition hover:bg-slate-100 focus:outline-none focus-visible:bg-slate-100 focus-visible:ring-2 focus-visible:ring-blue-300 active:scale-90"
            >
              {emoji}
            </button>
          );
        })}
      </div>
    </div>
  );
}
