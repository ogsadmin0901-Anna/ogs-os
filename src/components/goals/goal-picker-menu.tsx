"use client";

import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react";
import { Check } from "lucide-react";
import { getGoalOptions } from "@/actions/goals";
import { GoalIcon } from "@/components/goals/goal-ui";
import { isClosedGoalStatus } from "@/lib/goal-status";
import type { GoalPickerOption } from "@/lib/goal-types";
import { cn } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

interface GoalPickerMenuProps {
  /** Goal đang gắn: được đánh dấu ✓ và luôn có trong danh sách (kể cả goal đã khép lại). */
  currentId?: string | null;
  /** goalId đã chọn, hoặc null = "Không gắn goal". */
  onPick: (goalId: string | null) => void;
  /** Esc trong ô tìm kiếm. */
  onClose?: () => void;
  /** Khoá chọn khi đang lưu. */
  disabled?: boolean;
}

interface PickerEntry {
  id: string | null;
  title: string;
  isParent: boolean;
}

const NO_GOAL_LABEL = (t: Translate) => (t("khongGanGoal"));

/** Bỏ dấu tiếng Việt: gõ "hoan thien" vẫn ra "Hoàn thiện". */
function fold(text: string): string {
  return text.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
}

/** Tải danh sách goal mỗi lần mở menu (luôn mới, không cache). */
function useGoalOptions(): { options: GoalPickerOption[] | null; error: string | null } {
  const t = useTranslations("components.goals.goalPickerMenu");
  const [state, setState] = useState<{ options: GoalPickerOption[] | null; error: string | null }>({ options: null, error: null });
  useEffect(() => {
    let alive = true;
    getGoalOptions()
      .then((options) => { if (alive) setState({ options, error: null }); })
      .catch((err: unknown) => {
        if (alive) setState({ options: [], error: actionErrorMessage(err, t("khongTaiDuocDanhSach")) });
      });
    return () => { alive = false; };
  }, [t]);
  return state;
}

function buildEntries(t: Translate, options: GoalPickerOption[], query: string, currentId: string | null): PickerEntry[] {
  const parentIds = new Set(options.map((o) => o.parentId).filter(Boolean));
  const q = fold(query.trim());
  const goals = options
    .filter((o) => o.id === currentId || !isClosedGoalStatus(o.status))
    .filter((o) => !q || fold(o.title).includes(q))
    .map((o) => ({ id: o.id, title: o.title, isParent: parentIds.has(o.id) }));
  // Khi đang tìm thì ẩn "Không gắn goal" để Enter không vô tình gỡ goal.
  return q ? goals : [{ id: null, title: NO_GOAL_LABEL(t), isParent: false }, ...goals];
}

/**
 * Nội dung chọn Goal CÓ Ô TÌM KIẾM (giống EpicPickerMenu): "Không gắn goal" + các goal đang mở
 * (không Done/Cancelled) + goal hiện tại. Parent tự lo khung chứa (popup / dropdown).
 * ↑/↓ di chuyển, Enter chọn, Esc đóng.
 */
export function GoalPickerMenu({ currentId = null, onPick, onClose, disabled = false }: GoalPickerMenuProps) {
  const t = useTranslations("components.goals.goalPickerMenu");
  const { options, error } = useGoalOptions();
  const [query, setQuery] = useState("");
  // null = vị trí mặc định (goal hiện tại khi chưa gõ, kết quả đầu khi đang tìm).
  const [active, setActive] = useState<number | null>(null);
  const listId = useId();

  const entries = useMemo(() => (options ? buildEntries(t, options, query, currentId) : []), [options, t, query, currentId]);
  const defaultIndex = query.trim() ? 0 : Math.max(0, entries.findIndex((e) => e.id === currentId));
  const activeIndex = entries.length === 0 ? -1 : Math.min(active ?? defaultIndex, entries.length - 1);
  const optionId = (i: number) => `${listId}-opt-${i}`;

  useEffect(() => {
    if (activeIndex >= 0) document.getElementById(`${listId}-opt-${activeIndex}`)?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, listId]);

  function pick(entry: PickerEntry | undefined) {
    if (entry && !disabled) onPick(entry.id);
  }

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.nativeEvent.isComposing) return; // đang gõ dấu (Telex/VNI)
    const n = entries.length;
    if (e.key === "ArrowDown" && n > 0) { e.preventDefault(); setActive((activeIndex + 1) % n); }
    else if (e.key === "ArrowUp" && n > 0) { e.preventDefault(); setActive((activeIndex - 1 + n) % n); }
    else if (e.key === "Enter") { e.preventDefault(); pick(entries[activeIndex]); }
    else if (e.key === "Escape" && onClose) {
      // Chỉ đóng menu này — không để listener Esc khác trên document (popup, side panel phía sau) đóng theo.
      e.preventDefault();
      e.nativeEvent.stopImmediatePropagation();
      onClose();
    }
  }

  return (
    <>
      <div className="border-b border-slate-100 p-2">
        <input
          autoFocus
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeIndex >= 0 ? optionId(activeIndex) : undefined}
          aria-label={t("timGoal")}
          value={query}
          onChange={(e) => { setQuery(e.target.value); setActive(null); }}
          onKeyDown={onKeyDown}
          onClick={(e) => e.stopPropagation()}
          placeholder={t("timGoal2")}
          className="h-8 w-full rounded-md border border-slate-200 bg-white px-2.5 text-[13px] text-slate-800 outline-none transition-colors placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15"
        />
      </div>
      <div id={listId} role="listbox" aria-label={t("danhSachGoal")} aria-busy={options === null} className="max-h-[280px] overflow-y-auto py-1">
        {options === null ? (
          <p className="px-3 py-4 text-center text-[12px] text-slate-500">{t("dangTaiGoal")}</p>
        ) : error ? (
          <p role="alert" className="px-3 py-4 text-center text-[12px] text-red-600">{error}</p>
        ) : entries.length === 0 ? (
          <p className="px-3 py-4 text-center text-[12px] text-slate-500">{t("khongCoGoalPhuHop")}</p>
        ) : (
          entries.map((entry, i) => {
            const selected = entry.id === currentId;
            return (
              <button
                key={entry.id ?? "none"}
                id={optionId(i)}
                type="button"
                role="option"
                aria-selected={selected}
                tabIndex={-1}
                disabled={disabled}
                onMouseEnter={() => setActive(i)}
                onClick={(e) => { e.stopPropagation(); pick(entry); }}
                className={cn(
                  "flex w-full items-center gap-2 px-3 py-1.5 text-left text-[13px] transition-colors disabled:cursor-wait disabled:opacity-60",
                  i === activeIndex && "bg-slate-100",
                  selected ? "font-semibold text-blue-700" : entry.id ? "text-slate-700" : "text-slate-600",
                )}
              >
                {entry.id ? (
                  <GoalIcon isParent={entry.isParent} size={14} />
                ) : (
                  <span aria-hidden className="h-3.5 w-3.5 shrink-0 rounded-full border border-dashed border-slate-400" />
                )}
                <span className="min-w-0 flex-1 truncate">{entry.title}</span>
                {selected && <Check size={14} strokeWidth={2.5} aria-hidden className="shrink-0 text-blue-600" />}
              </button>
            );
          })
        )}
      </div>
    </>
  );
}
