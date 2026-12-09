"use client";

// Nút nổi "Tạo việc" (EXC-1731) — mọi trang dashboard. Bấm →
// hộp tạo nhanh User Story / Task: Space (chọn sẵn space đang mở), Loại, Tên, Mô tả (editor như màn chi tiết việc), Người làm,
// Sprint, Ngày làm (2 ô sau theo góp ý binh.lt 2026-11-26). Không chọn sprint → vào Backlog (src/actions/quick-create.ts →
// createWorkItem). Tạo xong: toast "Đã tạo <mã>" + "Mở việc" mở popup sửa việc ngay tại trang đang đứng (không chuyển trang).
// Vị trí (đo từ đáy / mép phải màn hình): md+ 24–72px đáy, 84–132px mép phải; màn hẹp 140–180px đáy (thấp hơn sẽ đè
// MobileNav, nút Gửi phản hồi và khung soạn tin /chat).

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { LoaderCircle, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { EmptyOptionAvatar, personOptions } from "@/components/ui/person-option";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useRoadmapPanel } from "@/components/roadmap/roadmap-panel-host";
import {
  listQuickCreateSpaceOptions,
  listQuickCreateSpaces,
  quickCreateWorkItem,
  type QuickCreateResult,
  type QuickCreateSpaceOptions,
} from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import {
  canSubmitQuickCreate,
  initialQuickCreateSpaceId,
  initialQuickCreateTypeId,
  quickCreateDescription,
  spaceIdFromPath,
  type QuickCreateSpace,
} from "@/lib/quick-create/quick-create-model";
import { cn } from "@/lib/utils";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";

const BUTTON_BASE =
  "no-print fixed right-7 z-50 flex h-10 w-10 items-center justify-center rounded-full bg-blue-600 text-white shadow-lg transition-all hover:scale-105 hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 focus-visible:ring-offset-2 active:scale-95 md:right-[5.25rem] md:h-12 md:w-12";
const BUTTON_POSITION = "bottom-[8.75rem] md:bottom-6";

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";
const EMPTY_SPACES = "Bạn chưa ở space nào tạo được US / Task";

export function QuickCreateButton() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  // Popup sửa việc (panel chi tiết bên phải) — dùng chung với Roadmap: tự nạp đúng loại, thành viên, sprint của space chứa việc.
  // Đặt ở nút (luôn có trên trang) chứ không ở hộp, vì hộp đã đóng khi người dùng bấm "Mở việc".
  const { openItem, element: editPanel } = useRoadmapPanel();
  const onCreated = useCallback(
    (created: QuickCreateResult) => {
      toast.success(`Đã tạo ${created.code}`, {
        duration: 10_000,
        action: { label: "Mở việc", onClick: () => void openItem(created.id) },
      });
    },
    [openItem],
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Tạo việc"
        title="Tạo việc"
        aria-haspopup="dialog"
        className={cn(BUTTON_BASE, BUTTON_POSITION)}
      >
        <Plus className="size-5 md:size-6" aria-hidden />
      </button>
      {open && <QuickCreateDialog onClose={close} onCreated={onCreated} />}
      {editPanel}
    </>
  );
}

type SpacesState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; spaces: QuickCreateSpace[] };
type OptionsState = { spaceId: string; status: "loading" | "ready" | "error" } & QuickCreateSpaceOptions;
const NO_OPTIONS: QuickCreateSpaceOptions = { members: [], sprints: [] };

/** Hộp tạo nhanh — nạp lại danh sách space mỗi lần mở (quyền / space mới đổi đều thấy). */
export function QuickCreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (created: QuickCreateResult) => void }) {
  const router = useRouter();
  const pathname = usePathname();
  const titleId = useId();
  const nameId = useId();
  const spaceLabelId = useId();
  const typeLabelId = useId();
  const assigneeLabelId = useId();
  const sprintLabelId = useId();
  const startDateId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });

  const [spacesState, setSpacesState] = useState<SpacesState>({ status: "loading" });
  const [spaceId, setSpaceId] = useState("");
  const [typeId, setTypeId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [sprintId, setSprintId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [optionsState, setOptionsState] = useState<OptionsState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const spaces = useMemo(() => (spacesState.status === "ready" ? spacesState.spaces : []), [spacesState]);
  const space = spaces.find((s) => s.id === spaceId) ?? null;

  useEffect(() => {
    let alive = true;
    listQuickCreateSpaces()
      .then((list) => {
        if (!alive) return;
        setSpacesState({ status: "ready", spaces: list });
        const initial = initialQuickCreateSpaceId(list, spaceIdFromPath(pathname));
        setSpaceId(initial);
        setTypeId(initialQuickCreateTypeId(list.find((s) => s.id === initial)));
      })
      .catch((err: unknown) => {
        if (alive) setSpacesState({ status: "error", message: actionErrorMessage(err, "Không tải được danh sách space — đóng hộp và thử lại") });
      });
    return () => {
      alive = false;
    };
    // Chỉ nạp 1 lần khi mở hộp; chuyển trang trong lúc mở không đổi space đã chọn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Đổi space → nạp lại người làm + sprint của space đó (lựa chọn cũ đã bị xoá ở onSpaceChange).
  useEffect(() => {
    if (!spaceId) return;
    let alive = true;
    setOptionsState({ spaceId, status: "loading", ...NO_OPTIONS });
    listQuickCreateSpaceOptions(spaceId)
      .then((options) => alive && setOptionsState({ spaceId, status: "ready", ...options }))
      .catch(() => alive && setOptionsState({ spaceId, status: "error", ...NO_OPTIONS }));
    return () => {
      alive = false;
    };
  }, [spaceId]);

  useEffect(() => {
    // Bubble trên window: Esc của ô chọn đang mở (CustomSelect gọi preventDefault) chỉ đóng ô chọn, không đóng hộp.
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented || saving) return;
      e.preventDefault();
      onClose();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, saving]);

  const onSpaceChange = (next: string) => {
    if (next === spaceId) return;
    setSpaceId(next);
    setTypeId(initialQuickCreateTypeId(spaces.find((s) => s.id === next)));
    setAssigneeId("");
    setSprintId("");
    setError(null);
  };

  const options = optionsState?.spaceId === spaceId ? optionsState : null;
  const optionsReady = options?.status === "ready";
  const assigneeOptions = useMemo(
    () => [{ value: "", label: "Chưa giao", leading: <EmptyOptionAvatar /> }, ...personOptions(options?.members ?? [])],
    [options],
  );
  const sprintOptions = useMemo(
    () => [{ value: "", label: "Chưa xếp sprint (Backlog)" }, ...(options?.sprints ?? []).map((sp) => ({ value: sp.id, label: sp.label }))],
    [options],
  );
  const pendingPlaceholder = (ready: string) => (!spaceId ? "Chọn space trước" : options?.status === "loading" ? "Đang tải…" : ready);
  const canSubmit = canSubmitQuickCreate({ spaceId, typeId, title, saving });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      const created = await quickCreateWorkItem({
        spaceId,
        typeId,
        title: title.trim(),
        description: quickCreateDescription(description),
        assigneeId: assigneeId || undefined,
        sprintId: sprintId || undefined,
        startDate: startDate || undefined,
      });
      onCreated(created);
      // Đang xem chính space đó (vd Backlog) → làm mới để thấy việc vừa tạo.
      if (spaceIdFromPath(pathname) === created.spaceId) router.refresh();
      onClose();
    } catch (err) {
      // Giữ nguyên dữ liệu đã nhập để sửa rồi bấm lại.
      setError(actionErrorMessage(err, "Chưa tạo được việc — thử lại"));
      setSaving(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-3 py-4 sm:px-4 sm:py-6">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={spacesState.status === "loading" || saving}
        className="flex max-h-full w-full max-w-2xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <h2 id={titleId} className="text-[16px] font-semibold text-slate-900">
            Tạo việc
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Đóng"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
          >
            <X size={16} aria-hidden />
          </button>
        </div>

        {spacesState.status === "loading" ? (
          <p className="flex items-center gap-2 px-5 py-8 text-[13px] text-slate-500">
            <LoaderCircle size={14} className="animate-spin" aria-hidden /> Đang tải danh sách space…
          </p>
        ) : spacesState.status === "error" ? (
          <p role="alert" className="px-5 py-8 text-[13px] text-red-700">
            {spacesState.message}
          </p>
        ) : spaces.length === 0 ? (
          <p className="px-5 py-8 text-[13px] text-slate-600">{EMPTY_SPACES}</p>
        ) : (
          <form id={`${titleId}-form`} onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <span id={spaceLabelId} className={LABEL}>
                  Space <span className="text-red-600">*</span>
                </span>
                <CustomSelect
                  value={spaceId}
                  onChange={onSpaceChange}
                  options={spaces.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))}
                  placeholder="Chọn space"
                  aria-labelledby={spaceLabelId}
                  emptyText="Không có space nào khớp"
                  disabled={saving}
                />
              </div>
              <div className="min-w-0">
                <span id={typeLabelId} className={LABEL}>
                  Loại <span className="text-red-600">*</span>
                </span>
                <div role="radiogroup" aria-labelledby={typeLabelId} className="flex h-10 gap-2">
                  {(space?.types ?? []).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      role="radio"
                      aria-checked={typeId === t.id}
                      onClick={() => setTypeId(t.id)}
                      disabled={saving}
                      className={cn(
                        "flex-1 rounded-lg border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60",
                        typeId === t.id ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300",
                      )}
                    >
                      {t.label}
                    </button>
                  ))}
                  {!space && <p className="self-center text-[13px] text-slate-500">Chọn space trước</p>}
                </div>
              </div>
            </div>

            <div>
              <label htmlFor={nameId} className={LABEL}>
                Tên <span className="text-red-600">*</span>
              </label>
              <input
                id={nameId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={WORK_ITEM_TITLE_MAX}
                required
                autoFocus
                placeholder="Tên việc cần làm"
                className={INPUT}
                autoComplete="off"
              />
            </div>

            <div>
              <span className={LABEL}>Mô tả</span>
              {/* Việc chưa có nên chưa dán / tải ảnh được — editor tự nhắc tạo việc trước (upload = null). */}
              <RichTextEditor value={description} onChange={setDescription} placeholder="Mô tả việc cần làm…" upload={null} />
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="min-w-0">
                <span id={assigneeLabelId} className={LABEL}>
                  Người làm
                </span>
                <CustomSelect
                  value={assigneeId}
                  onChange={setAssigneeId}
                  options={assigneeOptions}
                  placeholder={pendingPlaceholder("Chưa giao")}
                  aria-labelledby={assigneeLabelId}
                  alwaysSearchable
                  emptyText="Không có ai khớp"
                  disabled={!spaceId || saving || !optionsReady}
                />
              </div>
              <div className="min-w-0">
                <span id={sprintLabelId} className={LABEL}>
                  Sprint
                </span>
                <CustomSelect
                  value={sprintId}
                  onChange={setSprintId}
                  options={sprintOptions}
                  placeholder={pendingPlaceholder("Chưa xếp sprint (Backlog)")}
                  aria-labelledby={sprintLabelId}
                  alwaysSearchable
                  emptyText="Không có sprint nào khớp"
                  disabled={!spaceId || saving || !optionsReady}
                />
              </div>
              <div className="min-w-0">
                <label htmlFor={startDateId} className={LABEL}>
                  Ngày làm
                </label>
                <input
                  id={startDateId}
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  disabled={saving}
                  className={cn(INPUT, "disabled:opacity-60")}
                />
              </div>
            </div>
            {options?.status === "error" && (
              <p className="-mt-2 text-[12px] text-red-700">
                Không tải được danh sách người làm / sprint — vẫn tạo được, chọn sau ở màn chi tiết.
              </p>
            )}

            {error && (
              <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
                {error}
              </p>
            )}
          </form>
        )}

        <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="h-9 rounded-lg border border-slate-200 px-4 text-[14px] font-medium text-slate-600 transition-colors hover:bg-slate-50 disabled:opacity-50"
          >
            Huỷ
          </button>
          {spaces.length > 0 && (
            <button
              type="submit"
              form={`${titleId}-form`}
              disabled={!canSubmit}
              className="inline-flex h-9 min-w-[88px] items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[14px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
              {saving ? "Đang tạo…" : "Tạo"}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
