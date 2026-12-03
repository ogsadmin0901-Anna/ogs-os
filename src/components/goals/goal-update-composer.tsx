"use client";

import { useId, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import type { GoalStatus } from "@prisma/client";
import { createGoalUpdate } from "@/actions/goal-updates";
import { GoalStatusLozenge } from "@/components/goals/goal-ui";
import { BTN_PRIMARY, MODAL_TEXTAREA } from "@/components/goals/goal-modal";
import { GoalScorePicker } from "@/components/goals/goal-score-picker";
import { GoalUpdateStatusMenu } from "@/components/goals/goal-update-status-menu";
import { GoalUpdateDateField } from "@/components/goals/goal-update-date-field";
import { GoalUpdateInfoTip } from "@/components/goals/goal-update-info-tip";
import { GoalUpdateCurrentField } from "@/components/goals/goal-update-current-field";
import { CharCounter, UPDATE_MAX_CHARS } from "@/components/goals/goal-update-counter";
import { statusForScore } from "@/lib/goal-status";
import { fmtDateVN, toYmd } from "@/lib/date-range";
import { KR_NUMBER_ERROR, krNumberDraft, readKrNumberDraft, type KrNumberDraft } from "@/lib/kr-metric";
import { cn } from "@/lib/utils";
import { actionErrorMessage } from "@/lib/action-error";

// Ô đăng update kiểu Atlassian Goals: 10 chấm + lozenge + "•••", ngày mục tiêu, (KR) Current, nội dung ≤280 ký tự.
// Trạng thái/điểm/ngày/Current CHỈ đổi khi đăng — ô này không tự tính gì (Current không suy ra điểm).

export type GoalUpdateTarget = { goalId: string } | { keyResultId: string };

export interface GoalUpdateComposerProps {
  target: GoalUpdateTarget;
  /** Trạng thái/điểm/ngày hiện tại của goal/KR = giá trị mặc định. */
  status: GoalStatus;
  score: number | null;
  targetDate: Date | null;
  startDate: Date | null;
  /** Chỉ KR: số Current hiện tại (mặc định của ô Current) + Target để hiện "/ 200 ≈ 60%". */
  currentValue?: number | null;
  targetValue?: number | null;
  /** Nội dung update mới nhất — cho lệnh /last. */
  lastBody: string | null;
  /** Đang làm mới dữ liệu trang sau khi đăng/sửa/xoá → khoá nút đăng. */
  refreshing?: boolean;
  /** Gọi sau khi đăng thành công (không được throw). */
  onPosted: () => Promise<void> | void;
}

interface Draft {
  status: GoalStatus;
  score: number | null;
  /** "YYYY-MM-DD" — "" = không có ngày mục tiêu. */
  ymd: string;
  /** Chỉ KR — ô Current. */
  current: KrNumberDraft;
}

const LAST_COMMAND = "/last";
const isScoredStatus = (s: GoalStatus) => s === "ON_TRACK" || s === "AT_RISK" || s === "OFF_TRACK";

/**
 * Bản nháp trạng thái/điểm/ngày. Goal/KR đổi ở server (đăng xong, xoá update mới nhất…) → nháp theo giá trị mới.
 * Đăng xong thì server = nháp → lựa chọn vừa đăng thành mặc định cho lần sau.
 */
function useDraft(status: GoalStatus, score: number | null, targetDate: Date | null, current: number | null) {
  const baseYmd = toYmd(targetDate);
  const key = `${status}|${score ?? ""}|${baseYmd}|${current ?? ""}`;
  const initial = (): Draft => ({ status, score, ymd: baseYmd, current: krNumberDraft(current) });
  const [syncedKey, setSyncedKey] = useState(key);
  const [draft, setDraft] = useState<Draft>(initial);
  if (syncedKey !== key) {
    setSyncedKey(key);
    setDraft(initial());
  }
  return { draft, setDraft, baseYmd };
}

/** undefined = giữ ngày hiện tại · null = bỏ ngày · "YYYY-MM-DD" = đổi ngày. */
function targetDatePayload(ymd: string, baseYmd: string): string | null | undefined {
  if (ymd === baseYmd) return undefined;
  return ymd || null;
}

/** undefined = giữ Current (goal, hoặc KR không đổi số) · null = bỏ số · number = số mới. */
function currentValuePayload(draft: KrNumberDraft, base: number | null): number | null | undefined {
  const next = readKrNumberDraft(draft);
  return next === "invalid" || next === base ? undefined : next;
}

interface PostArgs {
  target: GoalUpdateTarget;
  draft: Draft;
  baseYmd: string;
  /** null = goal (không có Current); { value } = KR với Current hiện tại. */
  baseCurrent: { value: number | null } | null;
  text: string;
  onSuccess: () => Promise<void> | void;
}

function usePostUpdate() {
  const [posting, setPosting] = useState(false);

  async function post({ target, draft, baseYmd, baseCurrent, text, onSuccess }: PostArgs) {
    setPosting(true);
    try {
      await createGoalUpdate({
        ...target,
        status: draft.status,
        score: draft.score,
        targetDate: targetDatePayload(draft.ymd, baseYmd),
        currentValue: baseCurrent ? currentValuePayload(draft.current, baseCurrent.value) : undefined,
        body: text,
      });
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không đăng được cập nhật"));
      setPosting(false);
      return;
    }
    toast.success("Đã đăng cập nhật");
    try {
      await onSuccess();
    } finally {
      setPosting(false);
    }
  }

  return { posting, post };
}

export function GoalUpdateComposer(props: GoalUpdateComposerProps) {
  const { target, startDate, lastBody, refreshing = false, onPosted } = props;
  const isKr = "keyResultId" in target;
  const baseCurrentValue = props.currentValue ?? null;
  const { draft, setDraft, baseYmd } = useDraft(props.status, props.score, props.targetDate, baseCurrentValue);
  const [body, setBody] = useState("");
  const { posting, post } = usePostUpdate();

  const startYmd = toYmd(startDate);
  const dateError =
    draft.ymd && startYmd && draft.ymd < startYmd ? `Không được trước ngày bắt đầu (${fmtDateVN(startDate)})` : null;
  // Chưa từng cập nhật (Pending) → phải chấm điểm hoặc chốt Done/Paused/Cancelled mới đăng được.
  const needsScore = (isScoredStatus(draft.status) || draft.status === "PENDING") && draft.score == null;
  const currentError = isKr && readKrNumberDraft(draft.current) === "invalid" ? KR_NUMBER_ERROR : null;
  const text = body.trim();
  // Đang làm mới trang (sau đăng/sửa/xoá) → chỉ khoá nút đăng, không làm mờ các control khác.
  const canPost = !posting && !refreshing && !needsScore && !dateError && !currentError && text.length > 0;

  function submit() {
    if (!canPost) return;
    void post({
      target,
      draft,
      baseYmd,
      baseCurrent: isKr ? { value: baseCurrentValue } : null,
      text,
      onSuccess: () => {
        setBody("");
        return onPosted();
      },
    });
  }

  return (
    <form
      aria-label="Đăng cập nhật"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
      className="rounded-lg border border-slate-200 bg-white p-4"
    >
      <div className="flex flex-wrap items-start gap-x-10 gap-y-4">
        <StatusBlock
          draft={draft}
          disabled={posting}
          onScore={(score) => setDraft((d) => ({ ...d, score, status: statusForScore(score) }))}
          onStatus={(status) => setDraft((d) => ({ ...d, status }))}
        />
        <DateBlock
          value={draft.ymd}
          min={startYmd}
          error={dateError}
          disabled={posting}
          onChange={(ymd) => setDraft((d) => ({ ...d, ymd }))}
        />
        {isKr ? (
          <GoalUpdateCurrentField
            value={draft.current}
            onChange={(current) => setDraft((d) => ({ ...d, current }))}
            target={props.targetValue ?? null}
            error={currentError}
            disabled={posting}
          />
        ) : null}
      </div>
      <BodyField value={body} onChange={setBody} lastBody={lastBody} readOnly={posting} onSubmit={submit} />
      <button type="submit" disabled={!canPost} className={cn(BTN_PRIMARY, "mt-3 w-full")}>
        {posting ? "Đang đăng…" : needsScore ? "Hãy chấm điểm" : "Đăng cập nhật"}
      </button>
    </form>
  );
}

function StatusBlock({
  draft,
  disabled,
  onScore,
  onStatus,
}: {
  draft: Draft;
  disabled: boolean;
  onScore: (score: number) => void;
  onStatus: (status: GoalStatus) => void;
}) {
  const labelId = useId();
  return (
    <div className="min-w-0">
      <div className="relative flex h-5 items-center gap-1">
        <span id={labelId} className="text-[12px] font-medium text-slate-500">Trạng thái</span>
        <GoalUpdateInfoTip />
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-2">
        <GoalScorePicker labelledBy={labelId} status={draft.status} score={draft.score} onChange={onScore} disabled={disabled} />
        <div className="flex items-center gap-1.5">
          <GoalStatusLozenge status={draft.status} score={draft.score} />
          <GoalUpdateStatusMenu status={draft.status} onSelect={onStatus} disabled={disabled} />
        </div>
      </div>
    </div>
  );
}

function DateBlock({
  value,
  min,
  error,
  disabled,
  onChange,
}: {
  value: string;
  min: string;
  error: string | null;
  disabled: boolean;
  onChange: (ymd: string) => void;
}) {
  const errorId = useId();
  return (
    <div className="min-w-0">
      <span className="flex h-5 items-center text-[12px] font-medium text-slate-500">Ngày mục tiêu</span>
      <div className="mt-1.5">
        <GoalUpdateDateField
          value={value}
          min={min}
          onChange={onChange}
          invalid={error != null}
          describedBy={error ? errorId : undefined}
          disabled={disabled}
        />
      </div>
      {error ? (
        <p id={errorId} role="alert" className="mt-1 text-[12px] font-medium text-red-600">{error}</p>
      ) : null}
    </div>
  );
}

/** Ô nội dung: Ctrl/⌘+Enter đăng; gõ đúng "/last" rồi Enter/Tab → chép nội dung update mới nhất. */
function BodyField({
  value,
  onChange,
  lastBody,
  readOnly,
  onSubmit,
}: {
  value: string;
  onChange: (value: string) => void;
  lastBody: string | null;
  readOnly: boolean;
  onSubmit: () => void;
}) {
  const counterId = useId();

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSubmit();
      return;
    }
    const commandKey = e.key === "Enter" || (e.key === "Tab" && !e.shiftKey);
    if (!commandKey || e.altKey || e.metaKey || e.ctrlKey || value.trim() !== LAST_COMMAND) return;
    e.preventDefault();
    if (lastBody) onChange(lastBody.slice(0, UPDATE_MAX_CHARS));
    else toast.info("Chưa có cập nhật trước để chép");
  }

  return (
    <>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={handleKeyDown}
        maxLength={UPDATE_MAX_CHARS}
        rows={3}
        readOnly={readOnly}
        placeholder="Viết cập nhật tối đa 280 ký tự. Gõ /last để chép cập nhật trước."
        aria-label="Nội dung cập nhật"
        aria-describedby={counterId}
        className={cn(MODAL_TEXTAREA, "mt-4 block min-h-[84px] leading-relaxed")}
      />
      <div className="mt-1.5 flex items-center gap-3">
        <span className="hidden text-[12px] text-slate-500 sm:inline">Ctrl/⌘ + Enter để đăng</span>
        <CharCounter id={counterId} count={value.length} className="ml-auto" />
      </div>
    </>
  );
}
