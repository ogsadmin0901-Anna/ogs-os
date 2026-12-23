"use client";

import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { ExternalLink, Info, LoaderCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { CustomSelect } from "@/components/custom-select";
import { actionErrorMessage } from "@/lib/action-error";
import { getTaskCreateSetup } from "@/actions/quick-create";
import { quickCreateMyTask } from "@/actions/my-task-quick";
import type { Ymd } from "@/lib/calendar-time";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { PLAN_PRIORITIES, PLAN_PRIORITY_VALUE, type PlanPriority } from "@/lib/my-work-plan-model";
import { spaceColor } from "@/lib/my-work-space-model";
import {
  QUICK_NOTE_MAX,
  defaultQuickSpaceValue,
  quickSpaceOptions,
  type QuickSpaceHint,
  type QuickSpaceOption,
} from "@/lib/my-task-quick-model";
import type { WorkWorkspaceValue } from "@/lib/tasks/task-area-model";
import { QUICK_INPUT, QUICK_LABEL, QUICK_PRIMARY, QUICK_SECONDARY, QuickSheetShell } from "./my-task-quick-sheet";
import { SpaceDot } from "./my-work-spaces";

// OGS-189 — form "Việc mới" của màn Việc của tôi (nút "+ Việc mới" ở đầu màn và nút + của nhóm Không gian). Gồm Tên (bắt buộc), Không gian
// (chỉ Không gian vai trò được tạo — getTaskCreateSetup, OGS-171; mặc định Không gian của nhóm → Không gian đang lọc), Ngày (mặc định
// ngày đang xem → hạn), Ưu tiên (mặc định P1), Ghi chú. Người làm = người tạo (máy chủ đặt). Lưu qua hàm tạo lõi + khoá chống trùng
// của 1 lần mở form (bấm Lưu 2 lần chỉ ra 1 việc). Không gian khách (cần Khách + Nhãn) → ghi chú + "Mở form đầy đủ" (form Tạo việc
// OGS-171, điền sẵn khách) — kiểm theo lựa chọn hiện tại nên đổi ô Không gian cũng áp dụng.

type Setup = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; options: QuickSpaceOption[] };

const PRIORITY_KEY: Record<PlanPriority, string> = { P0: "uuTienP0", P1: "uuTienP1", P2: "uuTienP2" };

function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `mt-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

export interface QuickCreateHint extends QuickSpaceHint {
  /** Khách có lựa chọn riêng trong ô Không gian (nhóm khách bấm +, ô lọc đang chọn 1 khách). */
  customers: readonly { id: string; name: string; code?: string | null }[];
}

export function MyTaskQuickCreate({
  mobile,
  hint,
  defaultDate,
  onClose,
  onCreated,
  onOpenFull,
}: {
  mobile: boolean;
  hint: QuickCreateHint;
  defaultDate: Ymd;
  onClose: () => void;
  onCreated: () => void;
  /** Không gian khách → form Tạo việc đầy đủ (OGS-171), điền sẵn khách. */
  onOpenFull: (prefill: { area: "CLIENTS"; customerId?: string }) => void;
}) {
  const t = useTranslations("components.myTasks.myTaskQuick");
  const tWs = useTranslations("common.workWorkspace");
  const tArea = useTranslations("common.workArea");
  const ids = { title: useId(), space: useId(), date: useId(), priority: useId(), note: useId() };
  const titleRef = useRef<HTMLInputElement>(null);
  const savingRef = useRef(false);
  const [setup, setSetup] = useState<Setup>({ status: "loading" });
  const [spaceValue, setSpaceValue] = useState("");
  const [title, setTitle] = useState("");
  const [titleError, setTitleError] = useState<string | null>(null);
  const [date, setDate] = useState<string>(defaultDate);
  const [priority, setPriority] = useState<PlanPriority>("P1");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(newIdempotencyKey);

  useEffect(() => {
    let alive = true;
    getTaskCreateSetup()
      .then(({ areas }) => {
        if (!alive) return;
        const options = quickSpaceOptions(
          areas.map((a) => ({ area: a.area, spaces: a.spaces.map((s) => ({ id: s.id, name: s.name, key: s.key })) })),
          hint.customers,
        );
        setSetup({ status: "ready", options });
        setSpaceValue(defaultQuickSpaceValue(options, hint));
      })
      .catch((err: unknown) => alive && setSetup({ status: "error", message: actionErrorMessage(err, t("khongTaiDuocKhongGian")) }));
    return () => {
      alive = false;
    };
    // Nạp 1 lần khi mở form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const options = useMemo(() => (setup.status === "ready" ? setup.options : []), [setup]);
  const selected = options.find((o) => o.value === spaceValue) ?? null;
  const labelOf = (o: QuickSpaceOption): string => {
    if (o.customer) return `${tWs("client")} · ${o.customer.name}`;
    if (o.area === "CLIENTS") return tWs("client");
    if (!o.spaceId) return tArea(o.area);
    const base = tWs(o.spaceKey as WorkWorkspaceValue);
    return o.spaceName ? `${base} · ${o.spaceName}` : base;
  };
  const selectOptions = options.map((o) => ({
    value: o.value,
    label: labelOf(o),
    leading: <SpaceDot color={spaceColor(o.spaceKey, o.customer ? (hint.customers.find((c) => c.id === o.customer?.id) ?? o.customer) : null)} />,
  }));
  const needsFull = selected?.needsFullForm === true;
  const busy = saving;

  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    if (savingRef.current || !selected || needsFull) return;
    if (!title.trim()) {
      setTitleError(t("nhapTenViec"));
      titleRef.current?.focus();
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError(null);
    try {
      await quickCreateMyTask({
        area: selected.area,
        spaceId: selected.spaceId ?? undefined,
        title: title.trim(),
        note: note.trim() || undefined,
        priority: PLAN_PRIORITY_VALUE[priority],
        deadline: date || undefined,
        idempotencyKey,
      });
      onCreated();
      onClose();
    } catch (err) {
      // Giữ dữ liệu đã nhập; bấm lại dùng cùng khoá chống trùng.
      setError(actionErrorMessage(err, t("chuaTaoDuoc")));
      setSaving(false);
      savingRef.current = false;
    }
  };

  const formId = `${ids.title}-form`;
  return (
    <QuickSheetShell
      mobile={mobile}
      busy={busy}
      onClose={onClose}
      dataAttr="data-task-quick-create"
      title={t("viecMoi")}
      footer={
        <div className={cn("gap-2", mobile ? "grid grid-cols-2" : "flex items-center justify-end")}>
          <button type="button" onClick={onClose} disabled={busy} className={QUICK_SECONDARY}>
            {t("dong")}
          </button>
          <button type="submit" form={formId} disabled={busy || setup.status !== "ready" || !selected || needsFull} className={QUICK_PRIMARY} data-quick-create-save>
            {saving && <LoaderCircle size={14} aria-hidden className="animate-spin" />}
            {t("luu")}
          </button>
        </div>
      }
    >
      {setup.status === "loading" ? (
        <p className="flex items-center gap-2 py-6 text-[13px] text-slate-500">
          <LoaderCircle size={14} aria-hidden className="animate-spin" /> {t("dangTaiKhongGian")}
        </p>
      ) : setup.status === "error" ? (
        <p role="alert" className="py-6 text-[13px] text-red-700">
          {setup.message}
        </p>
      ) : options.length === 0 ? (
        <p className="py-6 text-[13px] text-slate-600">{t("chuaCoKhongGian")}</p>
      ) : (
        <form id={formId} onSubmit={(e) => void submit(e)} className="space-y-3.5" noValidate>
          <div>
            <label htmlFor={ids.title} className={QUICK_LABEL}>
              {t("tenViec")} <span className="text-red-600">*</span>
            </label>
            <input
              id={ids.title}
              ref={titleRef}
              value={title}
              autoFocus={!mobile}
              maxLength={WORK_ITEM_TITLE_MAX}
              onChange={(e) => {
                setTitle(e.target.value);
                setTitleError(null);
              }}
              aria-invalid={titleError ? true : undefined}
              aria-describedby={titleError ? `${ids.title}-err` : undefined}
              disabled={busy}
              className={QUICK_INPUT}
            />
            {titleError && (
              <p id={`${ids.title}-err`} role="alert" className="mt-1 text-[12px] text-red-600">
                {titleError}
              </p>
            )}
          </div>
          <div>
            <span id={ids.space} className={QUICK_LABEL}>
              {t("khongGian")}
            </span>
            <CustomSelect aria-labelledby={ids.space} value={spaceValue} onChange={setSpaceValue} options={selectOptions} disabled={busy} />
          </div>
          {needsFull ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900" data-quick-full-form-note>
              <p className="flex items-start gap-1.5">
                <Info size={14} aria-hidden className="mt-0.5 shrink-0" />
                <span>{t("khachCanFormDayDu")}</span>
              </p>
              <button
                type="button"
                onClick={() => onOpenFull({ area: "CLIENTS", ...(selected?.customer ? { customerId: selected.customer.id } : {}) })}
                className={cn(QUICK_SECONDARY, "mt-2 w-full border-amber-300 min-[901px]:w-auto")}
                data-quick-open-full
              >
                <ExternalLink size={14} aria-hidden />
                {t("moFormDayDu")}
              </button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
                <div className="min-w-0">
                  <label htmlFor={ids.date} className={QUICK_LABEL}>
                    {t("ngay")}
                  </label>
                  <input id={ids.date} type="date" value={date} onChange={(e) => setDate(e.target.value)} disabled={busy} className={cn(QUICK_INPUT, "os-date-input px-2")} />
                </div>
                <div className="min-w-0">
                  <span id={ids.priority} className={QUICK_LABEL}>
                    {t("uuTien")}
                  </span>
                  <CustomSelect
                    aria-labelledby={ids.priority}
                    value={priority}
                    onChange={(v) => setPriority(v as PlanPriority)}
                    options={PLAN_PRIORITIES.map((p) => ({ value: p, label: t(PRIORITY_KEY[p]) }))}
                    disabled={busy}
                  />
                </div>
              </div>
              <div>
                <label htmlFor={ids.note} className={QUICK_LABEL}>
                  {t("ghiChu")}
                </label>
                <textarea
                  id={ids.note}
                  value={note}
                  rows={3}
                  maxLength={QUICK_NOTE_MAX}
                  onChange={(e) => setNote(e.target.value)}
                  disabled={busy}
                  className={cn(QUICK_INPUT, "h-auto py-2")}
                />
              </div>
            </>
          )}
          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {error}
            </p>
          )}
        </form>
      )}
    </QuickSheetShell>
  );
}
