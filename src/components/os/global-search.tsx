"use client";

// Ô tìm chung trên thanh trên (OGS-62) — "Tìm khách, dự án hoặc việc". Gõ từ 2 ký tự → gợi ý gom nhóm Khách · Deal · Dự án · Task
// (mỗi nhóm ≤ 5 dòng + số đếm, đã lọc quyền ở server — searchGlobal). Mã gõ đủ (CUS / KH… / DEAL / OGS-…) đứng đầu. Bấm dòng
// (hoặc ↑ ↓ + Enter) mở bản ghi gốc. Hộp gợi ý portal ra document.body, bám ngay dưới ô (mobile: ô rộng hết ngang → hộp cũng vậy).

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { LoaderCircle, Search, X } from "lucide-react";
import { searchGlobal } from "@/actions/global-search";
import { canSearch, flattenSearchHits, normalizeSearchQuery, searchGroupCountText, SEARCH_EMPTY, SEARCH_ERROR, SEARCH_MIN_CHARS, type SearchGroup, type SearchHit } from "@/lib/search/global-search-model";
import { cn } from "@/lib/utils";
import { useTranslations } from "next-intl";
import { OPEN_SEARCH_EVENT } from "@/components/os/shell-events";

const DEBOUNCE_MS = 250;

type State =
  | { status: "idle" }
  | { status: "loading"; query: string; groups: SearchGroup[] }
  | { status: "ready"; query: string; groups: SearchGroup[] }
  | { status: "error"; query: string };

interface Box {
  left: number;
  top: number;
  width: number;
}

export function GlobalSearch({
  className,
  autoFocus = false,
  listenShortcut = false,
  shortcutHint = false,
}: {
  className?: string;
  /** Ô tìm full màn trên điện thoại: con trỏ vào ô ngay khi mở. */
  autoFocus?: boolean;
  /** Ô trên thanh trên của máy tính: phím "/" hoặc Ctrl/Cmd+K (OPEN_SEARCH_EVENT) đưa con trỏ vào ô. */
  listenShortcut?: boolean;
  /** Hiện gợi ý phím "Ctrl K" ở cuối ô (thanh trên máy tính — theme tối giản OGS-183). */
  shortcutHint?: boolean;
}) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.os.globalSearch");
  const router = useRouter();
  const pathname = usePathname();
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const seq = useRef(0);
  const [value, setValue] = useState("");
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ status: "idle" });
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<Box | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!listenShortcut) return;
    const onOpen = () => {
      const input = inputRef.current;
      // Ô đang ẩn (điện thoại — thanh trên dùng nút kính lúp) → để chỗ khác xử lý.
      if (!input || input.offsetParent === null) return;
      input.focus();
      input.select();
    };
    window.addEventListener(OPEN_SEARCH_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_SEARCH_EVENT, onOpen);
  }, [listenShortcut]);

  const query = normalizeSearchQuery(value);
  const searchable = canSearch(query);

  // Gõ → chờ 250ms rồi tìm; chỉ nhận kết quả của lần gõ mới nhất.
  useEffect(() => {
    if (!searchable) {
      seq.current++;
      setState({ status: "idle" });
      return;
    }
    const id = ++seq.current;
    setState((prev) => ({ status: "loading", query, groups: prev.status === "ready" || prev.status === "loading" ? prev.groups : [] }));
    const t = setTimeout(() => {
      searchGlobal(query)
        .then((res) => {
          if (seq.current !== id) return;
          setState({ status: "ready", query, groups: res.groups });
          setActive(-1);
        })
        .catch(() => seq.current === id && setState({ status: "error", query }));
    }, DEBOUNCE_MS);
    return () => clearTimeout(t);
  }, [query, searchable, retry]);

  // Chuyển trang → đóng hộp gợi ý.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  const groups = useMemo(() => (state.status === "ready" || state.status === "loading" ? state.groups : []), [state]);
  const hits = useMemo(() => flattenSearchHits(groups), [groups]);
  const showPanel = open && value.trim().length > 0;

  // Vị trí hộp gợi ý: ngay dưới ô, cùng chiều rộng (tối thiểu 360px trên màn rộng, không tràn mép phải).
  const place = useCallback(() => {
    const el = wrapRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const width = Math.min(Math.max(r.width, Math.min(420, vw - 16)), vw - 16);
    const left = Math.max(8, Math.min(r.left, vw - width - 8));
    setBox({ left, top: r.bottom + 6, width });
  }, []);
  useLayoutEffect(() => {
    if (!showPanel) return;
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [showPanel, place]);

  // Bấm ra ngoài ô + hộp → đóng.
  useEffect(() => {
    if (!showPanel) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [showPanel]);

  const go = (hit: SearchHit) => {
    setOpen(false);
    inputRef.current?.blur();
    router.push(hit.href);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        setOpen(false);
      }
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (hits.length === 0) return;
      e.preventDefault();
      setOpen(true);
      setActive((i) => (e.key === "ArrowDown" ? (i + 1) % hits.length : (i - 1 + hits.length) % hits.length));
      return;
    }
    if (e.key === "Enter") {
      const hit = hits[active] ?? (hits.length > 0 && hits[0].exact ? hits[0] : null);
      if (hit) {
        e.preventDefault();
        go(hit);
      }
    }
  };

  const activeId = active >= 0 && hits[active] ? `${listId}-${active}` : undefined;

  return (
    <div
      ref={wrapRef}
      className={cn(
        "relative h-8 min-w-0 items-center gap-2 rounded-lg border border-os-line bg-os-page px-3 transition-colors focus-within:border-os-accent/50 focus-within:bg-os-surface focus-within:ring-2 focus-within:ring-os-accent/20",
        className,
      )}
    >
      <Search size={16} strokeWidth={1.75} className="shrink-0 text-os-muted" aria-hidden />
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-label={tlLibText("SEARCH_PLACEHOLDER")}
        aria-expanded={showPanel}
        aria-controls={showPanel ? listId : undefined}
        aria-activedescendant={showPanel ? activeId : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        autoFocus={autoFocus}
        enterKeyHint="search" // i18n-ignore — mã phím Enter của bàn phím ảo
        value={value}
        placeholder={tlLibText("SEARCH_PLACEHOLDER")}
        onChange={(e) => {
          setValue(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-os-ink placeholder:text-os-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
      />
      {shortcutHint && !value && (
        <kbd aria-hidden className="hidden shrink-0 rounded-md border border-os-line bg-os-surface px-1.5 py-0.5 font-sans text-[11px] font-medium text-os-muted lg:inline-block">
          {tr("phimTatTim")}
        </kbd>
      )}
      {state.status === "loading" && <LoaderCircle size={14} className="shrink-0 animate-spin text-slate-400" aria-hidden />}
      {value && (
        <button
          type="button"
          onClick={() => {
            setValue("");
            inputRef.current?.focus();
          }}
          aria-label={tr("xoaTuKhoa")}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-slate-400 hover:bg-slate-200 hover:text-slate-600"
        >
          <X size={12} aria-hidden />
        </button>
      )}
      {showPanel &&
        box &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            ref={panelRef}
            style={{ left: box.left, top: box.top, width: box.width }}
            className="fixed z-[70] max-h-[min(70vh,520px)] overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.18)]"
          >
            <SearchPanel
              listId={listId}
              state={state}
              searchable={searchable}
              groups={groups}
              active={active}
              onHover={setActive}
              onPick={go}
              onRetry={() => setRetry((n) => n + 1)}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}

function SearchPanel({
  listId,
  state,
  searchable,
  groups,
  active,
  onHover,
  onPick,
  onRetry,
}: {
  listId: string;
  state: State;
  searchable: boolean;
  groups: SearchGroup[];
  active: number;
  onHover: (index: number) => void;
  onPick: (hit: SearchHit) => void;
  onRetry: () => void;
}) {
  const tlLibText = useTranslations("common.libText");
  const tr = useTranslations("components.os.globalSearch");
  if (!searchable) {
    return <p className="px-3 py-2.5 text-[12px] text-slate-500">{tr("goItNhatKyTu", { SEARCH_MIN_CHARS })}</p>;
  }
  if (state.status === "error") {
    return (
      <div role="alert" className="flex items-center gap-3 px-3 py-2.5 text-[13px] text-red-700">
        <span className="min-w-0 flex-1">{tlLibText("SEARCH_ERROR")}</span>
        <button type="button" onClick={onRetry} className="shrink-0 rounded-md border border-red-200 px-2 py-0.5 text-[12px] font-semibold hover:bg-red-50">
          {tr("thuLai")}
        </button>
      </div>
    );
  }
  if (groups.length === 0) {
    return state.status === "ready" ? (
      <p role="status" className="px-3 py-2.5 text-[13px] text-slate-500">
        {tlLibText("SEARCH_EMPTY")}
      </p>
    ) : (
      <p role="status" className="flex items-center gap-2 px-3 py-2.5 text-[13px] text-slate-500">
        <LoaderCircle size={14} className="animate-spin" aria-hidden /> {tr("dangTim")}
      </p>
    );
  }
  let index = -1;
  return (
    <div id={listId} role="listbox" aria-label={tr("ketQuaTimKiem")} aria-busy={state.status === "loading"}>
      {groups.map((group) => (
        <div key={group.key} role="group" aria-label={tr("ketQua", { label: group.label, value: searchGroupCountText(group) })} className="py-1">
          <div className="flex items-center justify-between px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            <span>{group.label}</span>
            <span className="tabular-nums">{searchGroupCountText(group)}</span>
          </div>
          {group.hits.map((hit) => {
            index++;
            const i = index;
            return (
              <div
                key={hit.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={active === i}
                onMouseEnter={() => onHover(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(hit)}
                className={cn("flex cursor-pointer items-start gap-2 px-3 py-1.5", active === i ? "bg-os-accent-soft" : "hover:bg-slate-50")}
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-medium text-slate-900">{hit.title}</p>
                  {hit.meta && <p className="truncate text-[11px] text-slate-500">{hit.meta}</p>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-0.5 pt-0.5">
                  {hit.code && <span className="font-mono text-[11px] font-semibold text-slate-700">{hit.code}</span>}
                  {hit.oldCode && (
                    <span className="text-[10px] text-slate-500">
                      {tr("maCu")} <span className="font-mono">{hit.oldCode}</span>
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}
