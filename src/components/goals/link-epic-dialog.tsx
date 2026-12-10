"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, Goal as GoalGlyph, LoaderCircle, Search } from "lucide-react";
import { getEpicGoalPickerData, searchEpicsToLink, setEpicGoal } from "@/actions/goal-epics";
import { CustomSelect } from "@/components/custom-select";
import { BTN_SECONDARY, GoalModal, MODAL_INPUT } from "@/components/goals/goal-modal";
import { WorkItemTypeIcon } from "@/components/spaces/work-item-type-icon";
import { EPIC_STATUS_BADGE } from "@/lib/constants";
import { isClosedGoalStatus } from "@/lib/goal-status";
import type { GoalEpicItem, GoalPickerOption, GoalRef } from "@/lib/goal-types";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";

// Liên kết Epic ↔ Goal — thủ công, KHÔNG tính gì tự động từ epic.
// - LinkEpicDialog: phía goal (tab Epic) — tìm epic chưa gắn goal rồi gắn.
// - EpicGoalPicker: phía epic (side-panel epic, trang work item) — chọn goal cho epic.
// - EpicGlyph / EpicStatusBadge: hiển thị epic dùng chung.

const SEARCH_DEBOUNCE_MS = 250;
const NO_GOAL_LABEL = (t: Translate) => (t("khongGanGoal"));
const SEARCH_ERROR = (t: Translate) => (t("khongTaiDuocDanhSach"));
const EPIC_TYPE = { id: "epic", name: "Epic", icon: "⚡", color: "#8b5cf6" };
const EPIC_STATUS_LABEL = (t: Translate): Record<string, string> => ({
  TODO: t("toDo"),
  IN_PROGRESS: t("inProgress"),
  DONE: t("done"),
  CANCELLED: t("cancelled"),
});

function errorMessage(err: unknown, fallback: string): string {
  return actionErrorMessage(err, fallback);
}

/** Icon epic kiểu Jira (ô tím + tia sét). */
export function EpicGlyph({ size = 16 }: { size?: number }) {
  return <WorkItemTypeIcon type={EPIC_TYPE} size={size} />;
}

/** Trạng thái work item của epic (khác từ vựng trạng thái goal). */
export function EpicStatusBadge({ status }: { status: string }) {
  const t = useTranslations("components.goals.linkEpicDialog");
  return (
    <span
      className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full border px-1.5 py-px text-[10px] font-semibold uppercase leading-4 tracking-wide ${
        EPIC_STATUS_BADGE[status] ?? "border-slate-200 bg-slate-100 text-slate-600"
      }`}
    >
      {EPIC_STATUS_LABEL(t)[status] ?? status.replace(/_/g, " ")}
    </span>
  );
}

// ───────────────────────── Phía goal: popup gắn epic ─────────────────────────

export interface LinkEpicDialogProps {
  goalId: string;
  goalTitle: string;
  onClose: () => void;
}

type SearchResult =
  | { phase: "loading"; items: GoalEpicItem[] }
  | { phase: "ready"; items: GoalEpicItem[] }
  | { phase: "error"; items: GoalEpicItem[]; message: string };

/** Popup tìm epic chưa gắn goal → "Gắn". Giữ mở để gắn nhiều epic liên tiếp. Mount khi mở. */
export function LinkEpicDialog({ goalId, goalTitle, onClose }: LinkEpicDialogProps) {
  const t = useTranslations("components.goals.linkEpicDialog");
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<SearchResult>({ phase: "loading", items: [] });
  const [linkingId, setLinkingId] = useState<string | null>(null);
  const [linkedCount, setLinkedCount] = useState(0);
  const requestSeq = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const term = query.trim();

  // Bẫy focus của GoalModal (requestAnimationFrame) có thể kéo focus về nút "Đóng" (VD StrictMode ở dev)
  // → đặt lại focus vào ô tìm SAU khung hình đó. Effect của component cha chạy sau effect của GoalModal.
  useEffect(() => {
    const frame = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  // Ô trống → epic cập nhật gần đây (gọi ngay); có chữ → debounce. Bỏ kết quả của request cũ.
  useEffect(() => {
    const seq = ++requestSeq.current;
    const timer = setTimeout(async () => {
      try {
        const items = await searchEpicsToLink(term);
        if (seq === requestSeq.current) setResult({ phase: "ready", items });
      } catch (err) {
        if (seq === requestSeq.current) {
          setResult({ phase: "error", items: [], message: errorMessage(err, SEARCH_ERROR(t)) });
        }
      }
    }, term ? SEARCH_DEBOUNCE_MS : 0);
    return () => clearTimeout(timer);
  }, [term, attempt, t]);

  function changeQuery(next: string) {
    setQuery(next);
    if (next.trim() !== term) setResult((r) => ({ phase: "loading", items: r.items }));
  }

  function retry() {
    setResult({ phase: "loading", items: [] });
    setAttempt((a) => a + 1);
  }

  async function link(epic: GoalEpicItem) {
    setLinkingId(epic.id);
    try {
      await setEpicGoal(epic.id, goalId);
      setResult((r) => ({ ...r, items: r.items.filter((i) => i.id !== epic.id) }));
      setLinkedCount((c) => c + 1);
      toast.success(t("daGanEpic"));
      router.refresh();
    } catch (err) {
      toast.error(errorMessage(err, t("khongGanDuocEpic")));
    } finally {
      setLinkingId(null);
    }
  }

  const loading = result.phase === "loading";

  return (
    <GoalModal
      open
      title={t("ganEpicVaoGoal")}
      subtitle={<>{t("goal")} <span className="font-medium text-slate-700">{goalTitle}</span></>}
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <p className="min-w-0 flex-1 text-[12px] font-medium text-emerald-700" role="status">
            {linkedCount > 0 ? t("daGanEpicVaoGoal", { linkedCount }) : ""}
          </p>
          <button type="button" onClick={onClose} className={`${BTN_SECONDARY} focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40`}>
            {t("xong")}
          </button>
        </>
      }
    >
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden>
          {loading ? <LoaderCircle size={15} className="motion-safe:animate-spin" /> : <Search size={15} />}
        </span>
        <input
          ref={searchRef}
          type="search"
          autoFocus
          value={query}
          onChange={(e) => changeQuery(e.target.value)}
          placeholder={t("timEpicTheoTenHoac")}
          aria-label={t("timEpicTheoTenHoac2")}
          aria-controls={listId}
          className={`${MODAL_INPUT} pl-9`}
        />
      </div>
      <p className="mb-1 mt-3 text-[12px] font-medium text-slate-500">
        {term ? t("epicChuaGanGoalKhop", { term }) : t("epicCapNhatGanDay")}
      </p>
      <SearchResults
        listId={listId}
        result={result}
        term={term}
        linkedAny={linkedCount > 0}
        linkingId={linkingId}
        onLink={link}
        onRetry={retry}
      />
    </GoalModal>
  );
}

function SearchResults({
  listId,
  result,
  term,
  linkedAny,
  linkingId,
  onLink,
  onRetry,
}: {
  listId: string;
  result: SearchResult;
  term: string;
  /** Đã gắn ≥1 epic trong lần mở popup này (đổi câu chữ khi danh sách hết). */
  linkedAny: boolean;
  linkingId: string | null;
  onLink: (epic: GoalEpicItem) => void;
  onRetry: () => void;
}) {
  const t = useTranslations("components.goals.linkEpicDialog");
  if (result.phase === "error") {
    return (
      <div key="error" id={listId} role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-3 text-[13px] text-red-700">
        <p className="font-medium">{SEARCH_ERROR(t)}</p>
        {result.message !== SEARCH_ERROR(t) && <p className="mt-0.5 text-[12px]">{result.message}</p>}
        <button type="button" onClick={onRetry} className="mt-1.5 rounded text-[12px] font-semibold text-red-700 underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500/40">
          {t("thuLai")}
        </button>
      </div>
    );
  }
  if (result.items.length === 0) {
    if (result.phase === "loading") {
      return (
        <div key="loading" id={listId} aria-busy="true" aria-label={t("dangTaiEpic")} className="space-y-1 py-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 rounded-lg bg-slate-100 motion-safe:animate-pulse" />
          ))}
        </div>
      );
    }
    return (
      <div key="empty" id={listId} className="rounded-lg border border-dashed border-slate-200 px-4 py-6 text-center">
        <p className="text-[13px] font-medium text-slate-700">
          {!term
            ? t("khongConEpicNaoChua")
            : linkedAny
              ? t("khongConEpicChuaGan")
              : t("khongCoEpicChuaGan")}
        </p>
        <p className="mt-1 text-[12px] text-slate-500">
          {t("chiHienEpicThuocSpace")}
        </p>
      </div>
    );
  }
  return (
    <ul key="list" id={listId} aria-label={t("epicCoTheGan")} className="-mx-2 max-h-[min(50vh,420px)] overflow-y-auto">
      {result.items.map((epic) => (
        <li key={epic.id} className="flex items-center gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-slate-50">
          <EpicGlyph />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              {epic.key && <span className="shrink-0 font-mono text-[11px] text-slate-600">{epic.key}</span>}
              <span className="min-w-0 truncate text-[13px] font-medium text-slate-800">{epic.title}</span>
            </div>
            <div className="mt-0.5 flex min-w-0 items-center gap-2">
              <EpicStatusBadge status={epic.status} />
              {epic.space && <span className="min-w-0 truncate text-[12px] text-slate-500">{epic.space.name}</span>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onLink(epic)}
            disabled={linkingId !== null}
            aria-label={t("ganEpic", { value: epic.key ?? epic.title })}
            className="inline-flex h-8 shrink-0 items-center rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 transition-colors hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {linkingId === epic.id ? t("dangGan") : t("gan")}
          </button>
        </li>
      ))}
    </ul>
  );
}

// ───────────────────────── Phía epic: chọn goal ─────────────────────────

function goalOptionLabel(g: GoalPickerOption, tlGoalStatus: Translate): string {
  return isClosedGoalStatus(g.status) ? `${g.title} (${tlGoalStatus(`${g.status}.hint`).toLowerCase()})` : g.title;
}

/** "Không gắn goal" + goal đang mở; goal đang gắn / đang chọn vẫn giữ dù đã Done/Cancelled. */
function epicGoalOptions(t: Translate, tlGoalStatus: Translate, goals: GoalPickerOption[] | null, initial: GoalRef | null, selectedId: string) {
  const none = { value: "", label: NO_GOAL_LABEL(t) };
  if (!goals) return initial ? [none, { value: initial.id, label: initial.title }] : [none];
  const pinned = new Set([initial?.id, selectedId]);
  const usable = goals.filter((g) => !isClosedGoalStatus(g.status) || pinned.has(g.id));
  return [none, ...usable.map((g) => ({ value: g.id, label: goalOptionLabel(g, tlGoalStatus) }))];
}

export interface EpicGoalPickerProps {
  epicId: string;
  /** Goal đang gắn lúc mở panel. */
  goal: GoalRef | null;
}

/**
 * Ô chọn goal cho 1 epic: lưu ngay qua setEpicGoal (server kiểm quyền sửa epic), lỗi thì trả lại giá trị cũ.
 * Không sửa được epic → chỉ hiện goal đang gắn; không có quyền xem Goals → chỉ hiện tên, không link.
 */
export function EpicGoalPicker({ epicId, goal }: EpicGoalPickerProps) {
  const tlGoalStatus = useTranslations("common.goalStatus");
  const t = useTranslations("components.goals.linkEpicDialog");
  const router = useRouter();
  const uid = useId();
  const [value, setValue] = useState(goal?.id ?? "");
  const [goals, setGoals] = useState<GoalPickerOption[] | null>(null);
  const [access, setAccess] = useState<{ canView: boolean; canEdit: boolean } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    getEpicGoalPickerData(epicId)
      .then((data) => {
        if (!active) return;
        setGoals(data.goals);
        setAccess({ canView: data.canView, canEdit: data.canEdit });
      })
      .catch((err) => {
        if (active) toast.error(errorMessage(err, t("khongTaiDuocDanhSach2")));
      });
    return () => {
      active = false;
    };
  }, [epicId, t]);

  const options = useMemo(() => epicGoalOptions(t, tlGoalStatus, goals, goal, value), [t, tlGoalStatus, goals, goal, value]);

  async function change(next: string) {
    if (next === value) return;
    const previous = value;
    setValue(next);
    setSaving(true);
    try {
      await setEpicGoal(epicId, next || null);
      router.refresh();
    } catch (err) {
      setValue(previous);
      toast.error(errorMessage(err, t("khongDoiDuocGoalCua")));
    } finally {
      setSaving(false);
    }
  }

  if (access && !access.canEdit) {
    return <ReadOnlyEpicGoal goal={goal} linkable={access.canView} />;
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <span id={`${uid}-label`} className="sr-only">{t("goal2")}</span>
      <div className="relative min-w-0 flex-1 [&_button]:pl-7">
        <GoalGlyph size={14} aria-hidden className="pointer-events-none absolute left-2 top-1/2 z-10 -translate-y-1/2 text-slate-500" />
        <CustomSelect
          id={`${uid}-trigger`}
          aria-labelledby={`${uid}-label ${uid}-trigger`}
          value={value}
          onChange={change}
          options={options}
          placeholder={NO_GOAL_LABEL(t)}
          disabled={saving || access === null}
        />
      </div>
      {value && (
        <Link
          href={`/goals/${value}`}
          aria-label={t("moTrangGoal")}
          title={t("moTrangGoal")}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
        >
          <ArrowUpRight size={15} aria-hidden />
        </Link>
      )}
    </div>
  );
}

/** Goal của epic khi user không sửa được epic (hoặc không có quyền xem Goals). */
function ReadOnlyEpicGoal({ goal, linkable }: { goal: GoalRef | null; linkable: boolean }) {
  const t = useTranslations("components.goals.linkEpicDialog");
  if (!goal) return <span className="px-2 text-[13px] text-slate-400">{NO_GOAL_LABEL(t)}</span>;
  const content = (
    <>
      <GoalGlyph size={14} aria-hidden className="shrink-0 text-slate-500" />
      <span className="min-w-0 truncate">{goal.title}</span>
    </>
  );
  if (!linkable) {
    return <span className="flex min-w-0 items-center gap-1.5 px-2 text-[13px] text-slate-700">{content}</span>;
  }
  return (
    <Link
      href={`/goals/${goal.id}`}
      title={t("banKhongCoQuyenSua")}
      className="flex min-w-0 items-center gap-1.5 rounded px-2 py-1 text-[13px] text-slate-700 transition-colors hover:bg-slate-100 hover:text-blue-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40"
    >
      {content}
    </Link>
  );
}
