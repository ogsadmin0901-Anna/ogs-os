"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Building2, CalendarDays, ChevronDown, Clock3, Flag, LoaderCircle, MoreHorizontal, NotebookPen, Plus, UserRound } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { CustomSelect, type CustomSelectOption } from "@/components/custom-select";
import { actionErrorMessage } from "@/lib/action-error";
import { getTaskCreateSetup, listQuickCreateSpaceOptions } from "@/actions/quick-create";
import { listQuickClientsSetup, quickCreateMyTask, type QuickCreatedTask } from "@/actions/my-task-quick";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { PLAN_PRIORITIES, PLAN_PRIORITY_VALUE, type PlanPriority } from "@/lib/my-work-plan-model";
import { spaceColor } from "@/lib/my-work-space-model";
import {
  QUICK_NOTE_MAX,
  defaultQuickClient,
  defaultQuickSpaceValue,
  parseQuickClientValue,
  quickAssigneeValue,
  quickClientError,
  quickClientOptions,
  quickClientValue,
  quickClientsAllowed,
  quickCreatedNotice,
  quickSpaceOptions,
  quickTarget,
  quickTargetSpaceId,
  type QuickClient,
  type QuickClientPick,
  type QuickClientProblem,
  type QuickSpaceHint,
  type QuickSpaceOption,
} from "@/lib/my-task-quick-model";
import type { WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { EMPTY_RECURRENCE, recurrenceDraftBlocked, recurrenceInputOf, type RecurrenceDraft } from "@/components/quick-create/quick-create-recurrence-fields";
import { QuickRecurrenceChip, QuickRecurrenceSection } from "@/components/quick-create/quick-recurrence-picker";
import { QUICK_INPUT, QUICK_PRIMARY, QUICK_SECONDARY, QuickSheetShell } from "./my-task-quick-sheet";
import { SpaceDot } from "./my-work-spaces";

// OGS-313 — Quick Add của Việc của tôi (thay form "Việc mới" của OGS-189). Component TỰ ĐỨNG: chỉ nhận props (gợi ý nơi lưu, ngày mặc
// định, onCreated), không đọc state của màn — trang mới OGS-318 đặt thẳng vào là dùng được.
//  - QuickAddBar: máy tính, 1 dòng ở đầu màn. Gõ tên → Enter là tạo; PIC / Khách · Nhãn / Ngày / Ưu tiên / Ghi chú là nút nhỏ có biểu
//    tượng, "Thêm" có ô Không gian.
//  - QuickAddSheet: form gọn 1 màn (điện thoại: tấm từ dưới lên, vừa vùng nhìn thấy khi bàn phím mở; máy tính: hộp nổi — nút + của nhóm
//    Không gian, Không gian chọn sẵn).
// Lưu qua quickCreateMyTask → hàm tạo lõi (quyền Không gian, Khách → Nhãn, PIC là thành viên nơi lưu, luồng duyệt, khoá chống trùng của
// lần gửi). Luật thuần: src/lib/my-task-quick-model.ts.
// OGS-335: ô Lặp lại — bản 1 dòng: nút nhỏ cạnh ô Ngày mở hộp nổi; form gọn: khối thu gọn. Có lặp mà chưa chọn ngày → hạn hôm nay 17:00.
// OGS-350: form gọn mở từ ô ngày của Lịch (`workDate`) → 2 ô "Ngày làm" (điền sẵn ngày đó, lưu thành Ngày làm) + "Hạn" (theo `defaultDate`: Lịch V3 để trống, Lịch W14 điền sẵn ngày đó) thay ô Ngày.
// Chặn lưu 2 lần: cờ đang lưu (savingRef) + nút Tạo khoá khi đang lưu + khoá chống trùng của lần gửi (máy chủ trả lại việc đã tạo).
// OGS-354: ô Giờ (tuỳ chọn) cạnh ô Ngày — chỉ dùng được khi đã có ngày; có giờ → giờ hạn (Lặp lại: giờ đã chọn, trống = 17:00). Khách
// không bắt buộc Nhãn (dòng "Khách · Không nhãn").

const PRIORITY_KEY: Record<PlanPriority, string> = { P0: "uuTienP0", P1: "uuTienP1", P2: "uuTienP2" };

function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `mt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Props dùng chung của Quick Add (bản 1 dòng + bản form gọn). */
export interface QuickAddProps {
  /** Gợi ý nơi lưu: Không gian của nhóm bấm + / đang lọc (khoá khách "client:<id>" → chọn sẵn khách). */
  hint?: QuickSpaceHint;
  /** Ngày mặc định (lưu thành hạn) — thường là ngày đang xem. null = không đặt hạn. */
  defaultDate: Ymd | null;
  /** OGS-350: mở từ ô ngày của Lịch — ô "Ngày làm" điền sẵn ngày này (lưu thành Ngày làm, không đụng Hạn). */
  workDate?: Ymd | null;
  /** Tạo xong (đã báo "Đã tạo…") — màn cha nạp lại danh sách. */
  onCreated?: (task: QuickCreatedTask) => void;
}

type Setup =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; spaces: QuickSpaceOption[]; clientsAllowed: boolean; clients: QuickClient[] };

interface Member {
  id: string;
  name: string;
}

/** Thành viên nơi lưu (PIC) theo space — nạp 1 lần / space trong 1 lần mở. */
type Members = { spaceId: string | null; viewerId: string | null; list: Member[] | null };

/** Lựa chọn người dùng đã đổi (chưa đổi → lấy mặc định theo props). */
interface Draft {
  title: string;
  note: string;
  spaceValue?: string;
  client?: QuickClientPick | null;
  assignee?: string;
  date?: string;
  /** OGS-350 — ô Ngày làm (chỉ khi mở từ ô ngày của Lịch). */
  workDate?: string;
  /** OGS-354 — giờ hạn "HH:mm" (trống = chỉ ngày). */
  time?: string;
  priority?: PlanPriority;
  /** OGS-335 — ô Lặp lại (khối của form "+ Tạo nhanh"). */
  recurrence?: RecurrenceDraft;
}

const EMPTY_DRAFT: Draft = { title: "", note: "" };

/** Trạng thái + thao tác của 1 Quick Add (dùng chung bản 1 dòng / form gọn). */
function useQuickAdd({ hint, defaultDate, workDate: defaultWorkDate, onCreated }: QuickAddProps, onDone?: () => void) {
  const t = useTranslations("components.myTasks.myTaskQuick");
  const tRec = useTranslations("components.quickCreate.recurrence");
  const [setup, setSetup] = useState<Setup>({ status: "loading" });
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [members, setMembers] = useState<Members>({ spaceId: null, viewerId: null, list: null });
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [clientTouched, setClientTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Khoá chống trùng của bản nháp đang gửi: lỗi → gửi lại cùng khoá; tạo xong → khoá mới.
  const keyRef = useRef<string>("");
  if (!keyRef.current) keyRef.current = newIdempotencyKey();
  const membersCache = useRef(new Map<string, { viewerId: string; list: Member[] }>());

  useEffect(() => {
    let alive = true;
    getTaskCreateSetup()
      .then(async ({ areas }) => {
        const setupAreas = areas.map((a) => ({ area: a.area, spaces: a.spaces.map((s) => ({ id: s.id, name: s.name, key: s.key })) }));
        const clientsAllowed = quickClientsAllowed(setupAreas);
        const { clients, keepWhenEmpty } = clientsAllowed ? await listQuickClientsSetup() : { clients: [], keepWhenEmpty: false };
        // OGS-330: CEO chưa có khách nào vẫn thấy ô Khách hàng (kèm hướng dẫn tạo khách) — vai khác: không có khách → ẩn ô như cũ.
        if (alive) setSetup({ status: "ready", spaces: quickSpaceOptions(setupAreas), clientsAllowed: clientsAllowed && (clients.length > 0 || keepWhenEmpty), clients });
      })
      .catch((err: unknown) => alive && setSetup({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocKhongGian")) }));
    return () => {
      alive = false;
    };
    // Nạp 1 lần khi gắn vào màn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ready = setup.status === "ready" ? setup : null;
  const spaces = useMemo(() => ready?.spaces ?? [], [ready]);
  const clients = useMemo(() => ready?.clients ?? [], [ready]);
  const hintKey = `${hint?.groupKey ?? ""}|${hint?.spaceId ?? ""}|${hint?.selectedKey ?? ""}`;
  // Mặc định theo props (đổi bộ lọc / ngày đang xem → mặc định đổi theo, trừ ô người dùng đã tự chọn).
  const defaults = useMemo(
    () => ({
      spaceValue: defaultQuickSpaceValue(spaces, hint),
      client: defaultQuickClient(clients, hint),
    }),
    // hint là object mới mỗi lần vẽ — so theo nội dung.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [spaces, clients, hintKey],
  );
  const spaceValue = draft.spaceValue ?? defaults.spaceValue;
  const space = spaces.find((o) => o.value === spaceValue) ?? null;
  const client = draft.client !== undefined ? draft.client : defaults.client;
  const date = draft.date ?? defaultDate ?? "";
  const withWorkDate = defaultWorkDate !== undefined && defaultWorkDate !== null;
  const workDate = draft.workDate ?? defaultWorkDate ?? "";
  // OGS-350: việc chưa xong, không Hạn, Ngày làm đã qua → Lịch V3 xếp vào ô hôm nay (v3DayOf / effectiveWorkDate) → báo trước trong form.
  // Có Hạn thì lịch xếp theo Hạn → không báo.
  const workDatePast = withWorkDate && !!workDate && !date && workDate < vnToday();
  // Giờ chỉ có nghĩa khi có ngày (ô Giờ khoá khi chưa chọn ngày).
  const time = date ? (draft.time ?? "") : "";
  const priority = draft.priority ?? "P1";
  const recurrence = draft.recurrence ?? EMPTY_RECURRENCE;
  const target = quickTarget({ clients, client, space });
  const targetSpaceId = quickTargetSpaceId(target);
  const memberList = members.spaceId === targetSpaceId ? members.list : null;
  const assignee = quickAssigneeValue(draft.assignee ?? "", targetSpaceId ? memberList : []);
  const clientProblem: QuickClientProblem | null = quickClientError(clients, client);

  // PIC = thành viên nơi lưu: nạp khi nơi lưu đổi (space chưa có → chỉ chọn được mình).
  useEffect(() => {
    if (!targetSpaceId) return;
    const cached = membersCache.current.get(targetSpaceId);
    if (cached) {
      setMembers({ spaceId: targetSpaceId, ...cached });
      return;
    }
    let alive = true;
    listQuickCreateSpaceOptions(targetSpaceId)
      .then((res) => {
        // OGS-375: ô PIC = người nhận — CEO / Quản lý thấy người cả công ty.
        const list = (res.assignees ?? res.members).filter((m) => !m.isAgent).map((m) => ({ id: m.id, name: m.name }));
        const entry = { viewerId: res.viewerId ?? "", list };
        membersCache.current.set(targetSpaceId, entry);
        if (alive) setMembers({ spaceId: targetSpaceId, ...entry });
      })
      .catch(() => {
        // Không nạp được thành viên → chỉ chọn được mình (máy chủ vẫn kiểm khi lưu).
        if (alive) setMembers({ spaceId: targetSpaceId, viewerId: null, list: [] });
      });
    return () => {
      alive = false;
    };
  }, [targetSpaceId]);

  const viewerId = members.spaceId === targetSpaceId ? members.viewerId : null;
  const others = (memberList ?? []).filter((m) => m.id !== viewerId);
  const assigneeName = assignee ? (others.find((m) => m.id === assignee)?.name ?? null) : null;

  const set = useCallback((patch: Partial<Draft>) => {
    setDraft((d) => ({ ...d, ...patch }));
    setError(null);
  }, []);
  const setTitle = useCallback((title: string) => {
    setDraft((d) => ({ ...d, title }));
    setTitleError(null);
    setError(null);
  }, []);
  const setClient = useCallback((pick: QuickClientPick | null) => {
    setDraft((d) => ({ ...d, client: pick }));
    setClientTouched(true);
    setError(null);
  }, []);

  /** Gửi. Trả true khi tạo xong (bản 1 dòng giữ tiêu điểm ở ô tên). */
  const submit = async (e?: FormEvent): Promise<boolean> => {
    e?.preventDefault();
    if (savingRef.current || !ready) return false;
    if (!draft.title.trim()) {
      setTitleError(t("nhapTenViec"));
      return false;
    }
    if (clientProblem) {
      setClientTouched(true);
      return false;
    }
    if (!target) {
      setError(t("chuaCoKhongGian"));
      return false;
    }
    if (recurrenceDraftBlocked(recurrence)) {
      setError(tRec("chuaDu"));
      return false;
    }
    const recurrenceInput = recurrenceInputOf(recurrence);
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      const created = await quickCreateMyTask({
        area: target.area,
        ...(target.spaceId ? { spaceId: target.spaceId } : {}),
        ...(target.area === "CLIENTS" ? { customerId: target.customerId, ...(target.brandId ? { brandId: target.brandId } : {}) } : {}),
        ...(assignee ? { assigneeId: assignee } : {}),
        title: draft.title.trim(),
        note: draft.note.trim() || undefined,
        priority: PLAN_PRIORITY_VALUE[priority],
        deadline: date || undefined,
        ...(withWorkDate && workDate ? { startDate: workDate } : {}),
        ...(time ? { time } : {}),
        // OGS-335: có lặp mà chưa chọn ngày → máy chủ đặt hạn hôm nay 17:00.
        ...(recurrenceInput ? { recurrence: recurrenceInput, remindBefore: recurrence.remindBefore } : {}),
        idempotencyKey: keyRef.current,
      });
      const notice = quickCreatedNotice({ viewerId, assigneeId: created.mine ? null : (created.assignee?.id ?? null), assigneeName: created.assignee?.name ?? null });
      toast.success(notice.kind === "mine" ? t("daTaoViecMa", { code: created.code }) : t("daTaoGiaoCho", { name: notice.name }));
      // Xoá trống để nhập việc tiếp + khoá chống trùng mới.
      keyRef.current = newIdempotencyKey();
      setDraft(EMPTY_DRAFT);
      setClientTouched(false);
      setTitleError(null);
      onCreated?.(created);
      onDone?.();
      return true;
    } catch (err) {
      // Giữ chữ đã nhập; gửi lại dùng cùng khoá chống trùng.
      setError(actionErrorMessage(err, t("chuaTaoDuoc")));
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return {
    t,
    setup,
    ready,
    spaces,
    clients,
    draft,
    set,
    setTitle,
    setClient,
    spaceValue,
    space,
    client,
    clientProblem: clientTouched ? clientProblem : null,
    date,
    withWorkDate,
    workDate,
    workDatePast,
    time,
    priority,
    recurrence,
    target,
    assignee,
    assigneeName,
    others,
    membersLoading: !!targetSpaceId && memberList === null,
    saving,
    titleError,
    error,
    submit,
  };
}

type QuickAdd = ReturnType<typeof useQuickAdd>;

// ---------- Ô chọn dùng chung ----------

const CHIP =
  "inline-flex h-8 max-w-[180px] shrink-0 items-center gap-1 rounded-md border px-2 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:cursor-not-allowed disabled:opacity-60";
const CHIP_IDLE = "border-transparent text-slate-600 hover:bg-slate-100 hover:text-slate-900";
const CHIP_SET = "border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100";
const CHIP_ERROR = "border-red-300 bg-red-50 text-red-700";
const FIELD_TRIGGER = cn(QUICK_INPUT, "flex items-center gap-1.5 text-left");

function ChipText({ icon, text, chevron }: { icon: ReactNode; text: ReactNode; chevron?: boolean }) {
  return (
    <>
      <span aria-hidden className="shrink-0">
        {icon}
      </span>
      <span className="min-w-0 truncate">{text}</span>
      {chevron && <ChevronDown size={14} aria-hidden className="ml-auto shrink-0 text-slate-400" />}
    </>
  );
}

function useQuickOptions(q: QuickAdd) {
  const tWs = useTranslations("common.workWorkspace");
  const tArea = useTranslations("common.workArea");
  const { t } = q;
  const spaceLabel = (o: QuickSpaceOption): string => {
    if (!o.spaceId) return tArea(o.area);
    const base = tWs(o.spaceKey as WorkWorkspaceValue);
    return o.spaceName ? `${base} · ${o.spaceName}` : base;
  };
  const spaceOptions: CustomSelectOption[] = q.spaces.map((o) => ({ value: o.value, label: spaceLabel(o), leading: <SpaceDot color={spaceColor(o.spaceKey, null)} /> }));
  const picOptions: CustomSelectOption[] = [{ value: "", label: t("minh") }, ...q.others.map((m) => ({ value: m.id, label: m.name }))];
  const priorityOptions: CustomSelectOption[] = PLAN_PRIORITIES.map((p) => ({ value: p, label: t(PRIORITY_KEY[p]) }));
  const rawClient = quickClientOptions(q.clients);
  // Khách đã chọn mà chưa có nhãn → dòng của khách đó (không nhãn + các nhãn) lên đầu danh sách.
  const pickedId = q.client && !q.client.brandId ? q.client.customerId : null;
  const ofPicked = (value: string) => value === pickedId || value.startsWith(`${pickedId}|`);
  const ordered = pickedId ? [...rawClient.filter((o) => ofPicked(o.value)), ...rawClient.filter((o) => !ofPicked(o.value))] : rawClient;
  const clientOptions: CustomSelectOption[] = [
    { value: "", label: t("khongGanKhach") },
    ...ordered.map((o) => ({ value: o.value, label: `${o.customer} · ${o.brand ?? t("khongNhan")}`, keywords: o.keywords, disabled: o.disabled })),
    // OGS-330: chưa có khách nào (CEO vẫn thấy ô) → dòng hướng dẫn, không chọn được.
    ...(q.clients.length === 0 ? [{ value: "__no-client__", label: t("chuaCoKhachHang"), disabled: true }] : []),
  ];
  const clientObj = q.client ? q.clients.find((c) => c.id === q.client?.customerId) : undefined;
  const brandName = clientObj && q.client?.brandId ? (clientObj.brands.find((b) => b.id === q.client?.brandId)?.name ?? null) : null;
  const clientText = clientObj ? `${clientObj.name} · ${brandName ?? t("khongNhan")}` : t("khachNhan");
  const picText = q.assignee ? (q.assigneeName ?? "…") : t("minh");
  const clientErrorText = q.clientProblem ? t("loiKhachKhongCon") : null;
  return { spaceOptions, picOptions, priorityOptions, clientOptions, clientText, picText, clientErrorText, spaceLabel };
}

/**
 * OGS-330: ô Không gian (mục "Thêm") không có Khách hàng — việc của khách chọn ở ô Khách · Nhãn. Ghi rõ dưới ô cho người có Không gian Khách
 * hàng; chưa có khách nào → hướng dẫn tạo khách trước.
 */
function ClientSpaceHint({ q }: { q: QuickAdd }) {
  if (!q.ready?.clientsAllowed) return null;
  return (
    <p className="mt-1 text-[12px] text-slate-500" data-quick-add-client-hint>
      {q.clients.length === 0 ? q.t("chuaCoKhachHang") : q.t("khachChonOKhachNhan")}
    </p>
  );
}

// ---------- Bản 1 dòng (máy tính) ----------

/** Ô Quick Add 1 dòng ở đầu màn (máy tính). Gõ tên → Enter là tạo; các ô khác lấy mặc định. */
export function QuickAddBar(props: QuickAddProps & { className?: string }) {
  const q = useQuickAdd(props);
  const { t } = q;
  const o = useQuickOptions(q);
  const titleRef = useRef<HTMLInputElement>(null);
  const ids = { title: useId(), note: useId(), error: useId() };
  const [extra, setExtra] = useState<{ note: boolean; more: boolean }>({ note: false, more: false });
  const busy = q.saving;
  const ready = q.ready !== null;

  const onSubmit = async (e: FormEvent) => {
    const ok = await q.submit(e);
    if (ok) setExtra({ note: false, more: false });
    titleRef.current?.focus();
  };

  const fieldError = q.titleError ?? o.clientErrorText;
  return (
    <form onSubmit={(e) => void onSubmit(e)} noValidate className={cn("rounded-xl border border-slate-200 bg-white shadow-sm", props.className)} data-quick-add="bar" aria-busy={busy}>
      <div className="flex min-w-0 items-center gap-1 px-2 py-1.5">
        <Plus size={16} aria-hidden className="ml-1 shrink-0 text-slate-400" />
        <input
          id={ids.title}
          ref={titleRef}
          value={q.draft.title}
          maxLength={WORK_ITEM_TITLE_MAX}
          onChange={(e) => q.setTitle(e.target.value)}
          readOnly={busy}
          placeholder={t("quickAddPlaceholder")}
          aria-label={t("tenViec")}
          aria-invalid={q.titleError ? true : undefined}
          aria-describedby={fieldError || q.error ? ids.error : undefined}
          className="h-9 min-w-[160px] flex-1 border-0 bg-transparent px-1.5 text-[14px] text-slate-900 placeholder:text-slate-400 focus:outline-none"
          data-quick-add-title
        />
        {ready && (
          <div className="flex min-w-0 shrink items-center gap-0.5 overflow-x-auto">
            <CustomSelect
              value={q.assignee}
              onChange={(v) => q.set({ assignee: v })}
              options={q.membersLoading ? [{ value: "", label: t("minh") }] : o.picOptions}
              disabled={busy}
              alwaysSearchable
              aria-label={t("picLabel", { name: o.picText })}
              triggerContent={<ChipText icon={<UserRound size={14} />} text={o.picText} />}
              triggerClassName={cn(CHIP, q.assignee ? CHIP_SET : CHIP_IDLE)}
              menuMinWidth={240}
            />
            {q.ready?.clientsAllowed && (
              <CustomSelect
                value={quickClientValue(q.client)}
                onChange={(v) => q.setClient(parseQuickClientValue(v))}
                options={o.clientOptions}
                disabled={busy}
                alwaysSearchable
                aria-label={o.clientText}
                triggerContent={<ChipText icon={<Building2 size={14} />} text={o.clientText} />}
                triggerClassName={cn(CHIP, o.clientErrorText ? CHIP_ERROR : q.client ? CHIP_SET : CHIP_IDLE)}
                menuMinWidth={300}
              />
            )}
            <label className={cn(CHIP, "relative cursor-pointer", q.date ? CHIP_SET : CHIP_IDLE)} title={t("ngay")}>
              <CalendarDays size={14} aria-hidden className="shrink-0" />
              <input
                type="date"
                value={q.date}
                onChange={(e) => q.set({ date: e.target.value, ...(e.target.value ? {} : { time: "" }) })}
                disabled={busy}
                aria-label={t("ngay")}
                className="os-date-input w-[112px] min-w-0 cursor-pointer border-0 bg-transparent p-0 text-[12px] focus:outline-none"
              />
            </label>
            <label
              className={cn(CHIP, "relative", q.date ? "cursor-pointer" : "cursor-not-allowed opacity-60", q.time ? CHIP_SET : CHIP_IDLE)}
              title={q.date ? t("gio") : t("chonNgayTruoc")}
              data-quick-add-time
            >
              <Clock3 size={14} aria-hidden className="shrink-0" />
              <input
                type="time"
                value={q.time}
                onChange={(e) => q.set({ time: e.target.value })}
                disabled={busy || !q.date}
                aria-label={q.date ? t("gio") : t("chonNgayTruoc")}
                className="os-date-input w-[68px] min-w-0 cursor-pointer border-0 bg-transparent p-0 text-[12px] focus:outline-none disabled:cursor-not-allowed"
              />
            </label>
            <QuickRecurrenceChip
              value={q.recurrence}
              onChange={(r) => q.set({ recurrence: r })}
              disabled={busy}
              className={CHIP}
              idleClassName={CHIP_IDLE}
              activeClassName={CHIP_SET}
            />
            <CustomSelect
              value={q.priority}
              onChange={(v) => q.set({ priority: v as PlanPriority })}
              options={o.priorityOptions}
              disabled={busy}
              aria-label={`${t("uuTien")}: ${q.priority}`}
              triggerContent={<ChipText icon={<Flag size={14} />} text={q.priority} />}
              triggerClassName={cn(CHIP, q.priority !== "P1" ? CHIP_SET : CHIP_IDLE)}
              menuMinWidth={180}
            />
            <button
              type="button"
              onClick={() => setExtra((x) => ({ ...x, note: !x.note }))}
              aria-expanded={extra.note}
              aria-controls={ids.note}
              disabled={busy}
              className={cn(CHIP, q.draft.note.trim() ? CHIP_SET : CHIP_IDLE)}
              data-quick-add-note-toggle
            >
              <ChipText icon={<NotebookPen size={14} />} text={t("ghiChuLink")} />
            </button>
            <button
              type="button"
              onClick={() => setExtra((x) => ({ ...x, more: !x.more }))}
              aria-expanded={extra.more}
              disabled={busy}
              className={cn(CHIP, CHIP_IDLE)}
              data-quick-add-more
            >
              <ChipText icon={<MoreHorizontal size={14} />} text={t("them")} />
            </button>
          </div>
        )}
        <button type="submit" disabled={busy || !ready} className={cn(QUICK_PRIMARY, "ml-1 shrink-0 px-3")} data-quick-add-submit>
          {busy || q.setup.status === "loading" ? <LoaderCircle size={14} aria-hidden className="animate-spin" /> : null}
          {t("tao")}
        </button>
      </div>
      {(extra.note || extra.more) && ready && (
        <div className="flex flex-wrap items-start gap-3 border-t border-slate-100 px-3 py-2">
          {extra.note && (
            <textarea
              id={ids.note}
              value={q.draft.note}
              rows={2}
              maxLength={QUICK_NOTE_MAX}
              onChange={(e) => q.set({ note: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void onSubmit(e as unknown as FormEvent);
              }}
              readOnly={busy}
              placeholder={t("ghiChuPlaceholder")}
              aria-label={t("ghiChuLink")}
              className={cn(QUICK_INPUT, "h-auto min-w-[260px] flex-1 py-2")}
            />
          )}
          {extra.more && (
            <div className="w-[260px] shrink-0">
              <span className="mb-1 block text-[12px] font-semibold text-slate-600">{t("khongGian")}</span>
              {q.target?.area === "CLIENTS" ? (
                <p className="text-[12px] text-slate-600" data-quick-add-client-space>
                  {t("khongGianKhach")}
                </p>
              ) : (
                <>
                  <CustomSelect value={q.spaceValue} onChange={(v) => q.set({ spaceValue: v })} options={o.spaceOptions} disabled={busy} size="sm" aria-label={t("khongGian")} />
                  <ClientSpaceHint q={q} />
                </>
              )}
            </div>
          )}
        </div>
      )}
      {(fieldError || q.error || q.setup.status === "error") && (
        <p id={ids.error} role="alert" className="border-t border-slate-100 px-3 py-1.5 text-[12px] text-red-600" data-quick-add-error>
          {fieldError ?? q.error ?? (q.setup.status === "error" ? q.setup.message : null)}
        </p>
      )}
    </form>
  );
}

// ---------- Bản form gọn (điện thoại + nút + của nhóm) ----------

/** Form gọn 1 màn: điện thoại = tấm từ dưới lên (vừa vùng nhìn thấy khi bàn phím mở), máy tính = hộp nổi. */
export function QuickAddSheet({ mobile, onClose, ...props }: QuickAddProps & { mobile: boolean; onClose: () => void }) {
  const q = useQuickAdd(props, onClose);
  const { t } = q;
  const o = useQuickOptions(q);
  const ids = { form: useId(), title: useId(), client: useId(), note: useId() };
  const [more, setMore] = useState(false);
  const busy = q.saving;
  const ready = q.ready;
  const spaceText = q.target?.area === "CLIENTS" ? t("khongGianKhachNgan") : q.space ? o.spaceLabel(q.space) : t("khongGian");

  return (
    <QuickSheetShell
      mobile={mobile}
      fitKeyboard
      busy={busy}
      onClose={onClose}
      dataAttr="data-task-quick-create"
      title={t("viecMoi")}
      footer={
        <div className={cn("gap-2", mobile ? "grid grid-cols-2" : "flex items-center justify-end")}>
          <button type="button" onClick={onClose} disabled={busy} className={QUICK_SECONDARY}>
            {t("dong")}
          </button>
          <button type="submit" form={ids.form} disabled={busy || !ready} className={QUICK_PRIMARY} data-quick-create-save>
            {busy && <LoaderCircle size={14} aria-hidden className="animate-spin" />}
            {t("tao")}
          </button>
        </div>
      }
    >
      {q.setup.status === "loading" ? (
        <p className="flex items-center gap-2 py-6 text-[13px] text-slate-500">
          <LoaderCircle size={14} aria-hidden className="animate-spin" /> {t("dangTaiKhongGian")}
        </p>
      ) : q.setup.status === "error" ? (
        <p role="alert" className="py-6 text-[13px] text-red-700">
          {q.setup.message}
        </p>
      ) : q.spaces.length === 0 && !ready?.clientsAllowed ? (
        <p className="py-6 text-[13px] text-slate-600">{t("chuaCoKhongGian")}</p>
      ) : (
        <form id={ids.form} onSubmit={(e) => void q.submit(e)} className="space-y-2.5" noValidate data-quick-add="form">
          <div>
            <input
              id={ids.title}
              value={q.draft.title}
              autoFocus={!mobile}
              maxLength={WORK_ITEM_TITLE_MAX}
              onChange={(e) => q.setTitle(e.target.value)}
              readOnly={busy}
              placeholder={t("tenViecPlaceholder")}
              aria-label={t("tenViec")}
              aria-invalid={q.titleError ? true : undefined}
              aria-describedby={q.titleError ? `${ids.title}-err` : undefined}
              className={QUICK_INPUT}
              data-quick-add-title
            />
            {q.titleError && (
              <p id={`${ids.title}-err`} role="alert" className="mt-1 text-[12px] text-red-600">
                {q.titleError}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <CustomSelect
              value={q.assignee}
              onChange={(v) => q.set({ assignee: v })}
              options={q.membersLoading ? [{ value: "", label: t("minh") }] : o.picOptions}
              disabled={busy}
              alwaysSearchable
              aria-label={t("picLabel", { name: o.picText })}
              triggerContent={<ChipText icon={<UserRound size={15} className="text-slate-400" />} text={o.picText} chevron />}
              triggerClassName={FIELD_TRIGGER}
              menuMinWidth={240}
            />
            <CustomSelect
              value={q.priority}
              onChange={(v) => q.set({ priority: v as PlanPriority })}
              options={o.priorityOptions}
              disabled={busy}
              aria-label={`${t("uuTien")}: ${q.priority}`}
              triggerContent={<ChipText icon={<Flag size={15} className="text-slate-400" />} text={t(PRIORITY_KEY[q.priority])} chevron />}
              triggerClassName={FIELD_TRIGGER}
              menuMinWidth={180}
            />
          </div>
          {ready?.clientsAllowed && (
            <div>
              <CustomSelect
                value={quickClientValue(q.client)}
                onChange={(v) => q.setClient(parseQuickClientValue(v))}
                options={o.clientOptions}
                disabled={busy}
                alwaysSearchable
                aria-label={o.clientText}
                triggerContent={<ChipText icon={<Building2 size={15} className={o.clientErrorText ? "text-red-500" : "text-slate-400"} />} text={o.clientText} chevron />}
                triggerClassName={cn(FIELD_TRIGGER, o.clientErrorText && "border-red-300", !q.client && "text-slate-500")}
                menuMinWidth={280}
              />
              {o.clientErrorText && (
                <p id={ids.client} role="alert" className="mt-1 text-[12px] text-red-600" data-quick-add-client-error>
                  {o.clientErrorText}
                </p>
              )}
              {q.clients.length === 0 && (
                <p className="mt-1 text-[12px] text-slate-500" data-quick-add-no-client>
                  {t("chuaCoKhachHang")}
                </p>
              )}
            </div>
          )}
          {q.withWorkDate && (
            // OGS-350: mở từ ô ngày của Lịch — Ngày làm điền sẵn, Hạn theo defaultDate (đổi Ngày làm không đụng Deadline gốc).
            <div className="grid grid-cols-2 gap-2" data-quick-add-dates>
              <label className="min-w-0">
                <span className="mb-1 block text-[12px] font-semibold text-slate-600">{t("ngayLam")}</span>
                <span className={cn(FIELD_TRIGGER, "relative cursor-pointer")}>
                  <CalendarDays size={15} aria-hidden className="shrink-0 text-slate-400" />
                  <input
                    type="date"
                    value={q.workDate}
                    onChange={(e) => q.set({ workDate: e.target.value })}
                    disabled={busy}
                    aria-label={t("ngayLam")}
                    className="os-date-input min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit focus:outline-none"
                    data-quick-add-work-date
                  />
                </span>
              </label>
              <label className="min-w-0">
                <span className="mb-1 block text-[12px] font-semibold text-slate-600">{t("han")}</span>
                <span className={cn(FIELD_TRIGGER, "relative cursor-pointer")}>
                  <CalendarDays size={15} aria-hidden className="shrink-0 text-slate-400" />
                  <input
                    type="date"
                    value={q.date}
                    onChange={(e) => q.set({ date: e.target.value, ...(e.target.value ? {} : { time: "" }) })}
                    disabled={busy}
                    aria-label={t("han")}
                    className="os-date-input min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit focus:outline-none"
                    data-quick-add-deadline
                  />
                </span>
              </label>
              {q.workDatePast && (
                <p className="col-span-2 text-[12px] text-slate-500" data-quick-add-work-date-past>
                  {t("ngayLamDaQua")}
                </p>
              )}
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            {!q.withWorkDate && (
              <label className={cn(FIELD_TRIGGER, "relative cursor-pointer")}>
                <CalendarDays size={15} aria-hidden className="shrink-0 text-slate-400" />
                <input
                  type="date"
                  value={q.date}
                  onChange={(e) => q.set({ date: e.target.value, ...(e.target.value ? {} : { time: "" }) })}
                  disabled={busy}
                  aria-label={t("ngay")}
                  className="os-date-input min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit focus:outline-none"
                />
              </label>
            )}
            <label
              className={cn(FIELD_TRIGGER, "relative", q.date ? "cursor-pointer" : "cursor-not-allowed opacity-60", q.withWorkDate && "col-span-2")}
              title={q.date ? t("gio") : t("chonNgayTruoc")}
              data-quick-add-time
            >
              <Clock3 size={15} aria-hidden className="shrink-0 text-slate-400" />
              <input
                type="time"
                value={q.time}
                onChange={(e) => q.set({ time: e.target.value })}
                disabled={busy || !q.date}
                aria-label={q.date ? t("gio") : t("chonNgayTruoc")}
                className="os-date-input min-w-0 flex-1 border-0 bg-transparent p-0 text-inherit focus:outline-none disabled:cursor-not-allowed"
              />
            </label>
            <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} disabled={busy} className={cn(FIELD_TRIGGER, "col-span-2 justify-between")} data-quick-add-more>
              <ChipText icon={<MoreHorizontal size={15} className="text-slate-400" />} text={more ? t("them") : spaceText} />
              <ChevronDown size={14} aria-hidden className={cn("shrink-0 text-slate-400 transition-transform", more && "rotate-180")} />
            </button>
          </div>
          {more &&
            (q.target?.area === "CLIENTS" ? (
              <p className="text-[12px] text-slate-600" data-quick-add-client-space>
                {t("khongGianKhach")}
              </p>
            ) : (
              <div>
                <CustomSelect value={q.spaceValue} onChange={(v) => q.set({ spaceValue: v })} options={o.spaceOptions} disabled={busy} aria-label={t("khongGian")} />
                <ClientSpaceHint q={q} />
              </div>
            ))}
          <QuickRecurrenceSection value={q.recurrence} onChange={(r) => q.set({ recurrence: r })} disabled={busy} triggerClassName={FIELD_TRIGGER} />
          <textarea
            id={ids.note}
            value={q.draft.note}
            rows={2}
            maxLength={QUICK_NOTE_MAX}
            onChange={(e) => q.set({ note: e.target.value })}
            readOnly={busy}
            placeholder={t("ghiChuPlaceholder")}
            aria-label={t("ghiChuLink")}
            className={cn(QUICK_INPUT, "h-auto py-2")}
          />
          {q.error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {q.error}
            </p>
          )}
        </form>
      )}
    </QuickSheetShell>
  );
}
