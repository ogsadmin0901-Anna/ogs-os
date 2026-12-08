"use client";

// 3 hộp thoại của tab "Dự án & Việc" (OGS-61): Gắn dự án có sẵn · Gắn task có sẵn (tìm theo mã OGS-55 hoặc tiêu đề) · Tạo task
// (form chuẩn như nút "Tạo việc": loại User Story / Task, tên, mô tả, người làm + điền sẵn khách / dự án + Hạn ngày giờ GMT+7).
// Hộp thoại createPortal ra document.body, Esc / nút X đóng (không đóng khi đang lưu).

import { useCallback, useEffect, useId, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LoaderCircle, Search, X } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { EmptyOptionAvatar, personOptions } from "@/components/ui/person-option";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { BTN_OUTLINE, BTN_SOLID, FOCUS_RING } from "@/components/sales/customer/customer-styles";
import { taskStatusLabel, taskStatusTone } from "@/components/projects/project-ui";
import {
  createCustomerTask,
  linkCustomerProject,
  linkCustomerTask,
  listCustomerProjectEpics,
  searchCustomerLinkableProjects,
  searchCustomerLinkableTasks,
  type CustomerProjectEpic,
  type CustomerWorkProject,
  type LinkableProject,
  type LinkableTask,
} from "@/actions/crm-customer-work";
import { listQuickCreateSpaceOptions, listQuickCreateSpaces, type QuickCreateSpaceOptions } from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import { ALREADY_LINKED, LINK_NOT_FOUND, parseVnDateTimeInput } from "@/lib/crm/customer-work-model";
import { initialQuickCreateTypeId, quickCreateDescription, type QuickCreateSpace } from "@/lib/quick-create/quick-create-model";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { cn } from "@/lib/utils";

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-500 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100 disabled:opacity-60";
const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";
const SEARCH_DEBOUNCE_MS = 300;

// ---------- Khung hộp thoại ----------

function DialogShell({
  title,
  onClose,
  busy = false,
  wide = false,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  busy?: boolean;
  wide?: boolean;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const titleId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });
  useEffect(() => {
    // Esc của ô chọn đang mở (CustomSelect gọi preventDefault) chỉ đóng ô chọn.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || busy) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-3 py-4 sm:px-4 sm:py-6">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy}
        className={cn("flex max-h-full w-full flex-col rounded-xl border border-slate-200 bg-white shadow-2xl", wide ? "max-w-2xl" : "max-w-xl")}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <h2 id={titleId} className="text-[16px] font-semibold text-slate-900">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Đóng"
            className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 ${FOCUS_RING}`}
          >
            <X size={16} aria-hidden />
          </button>
        </div>
        {children}
        {footer && <div className="flex justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ---------- Tìm + gắn (dùng chung cho dự án / task) ----------

type SearchState<T> = { status: "idle" } | { status: "loading" } | { status: "error"; message: string } | { status: "ready"; items: T[] };

function useDebouncedSearch<T>(query: string, search: (q: string) => Promise<T[]>, allowEmpty: boolean): [SearchState<T>, (fn: (items: T[]) => T[]) => void] {
  const [state, setState] = useState<SearchState<T>>(allowEmpty ? { status: "loading" } : { status: "idle" });
  useEffect(() => {
    const q = query.trim();
    if (!q && !allowEmpty) {
      setState({ status: "idle" });
      return;
    }
    let alive = true;
    setState({ status: "loading" });
    const timer = setTimeout(() => {
      search(q)
        .then((items) => alive && setState({ status: "ready", items }))
        .catch((err: unknown) => alive && setState({ status: "error", message: actionErrorMessage(err, "Không tìm được — thử lại") }));
    }, q ? SEARCH_DEBOUNCE_MS : 0);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, search, allowEmpty]);
  const update = useCallback((fn: (items: T[]) => T[]) => setState((s) => (s.status === "ready" ? { status: "ready", items: fn(s.items) } : s)), []);
  return [state, update];
}

function ResultList<T extends { id: string; linked: boolean }>({
  state,
  hint,
  pendingId,
  onLink,
  render,
}: {
  state: SearchState<T>;
  hint: string;
  pendingId: string | null;
  onLink: (item: T) => void;
  render: (item: T) => ReactNode;
}) {
  if (state.status === "idle") return <p className="px-5 py-6 text-[13px] text-slate-500">{hint}</p>;
  if (state.status === "loading")
    return (
      <p className="flex items-center gap-2 px-5 py-6 text-[13px] text-slate-500" role="status">
        <LoaderCircle size={14} className="animate-spin" aria-hidden /> Đang tìm…
      </p>
    );
  if (state.status === "error")
    return (
      <p role="alert" className="px-5 py-6 text-[13px] text-red-700">
        {state.message}
      </p>
    );
  if (state.items.length === 0) return <p className="px-5 py-6 text-[13px] font-medium text-slate-600">{LINK_NOT_FOUND}</p>;
  return (
    <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto px-2 py-1" aria-label="Kết quả tìm">
      {state.items.map((item) => (
        <li key={item.id} className="flex items-center gap-3 rounded-md px-3 py-2.5 hover:bg-slate-50">
          <div className="min-w-0 flex-1">{render(item)}</div>
          {item.linked ? (
            <span className="shrink-0 rounded-md bg-emerald-50 px-2 py-1 text-[12px] font-semibold text-emerald-700">{ALREADY_LINKED}</span>
          ) : (
            <button type="button" onClick={() => onLink(item)} disabled={pendingId !== null} className={cn(BTN_OUTLINE, "h-8 shrink-0")}>
              {pendingId === item.id && <LoaderCircle size={13} className="animate-spin" aria-hidden />}
              Gắn
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function SearchBox({ value, onChange, placeholder, label }: { value: string; onChange: (v: string) => void; placeholder: string; label: string }) {
  return (
    <div className="border-b border-slate-100 px-5 py-3">
      <div className="relative">
        <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={label}
          autoFocus
          autoComplete="off"
          className={cn(INPUT, "pl-9")}
        />
      </div>
    </div>
  );
}

interface LinkDialogProps {
  spaceId: string;
  customerId: string;
  onClose: () => void;
  /** Gắn xong 1 mục (để tải lại tab). */
  onLinked: () => void;
}

export function LinkTaskDialog({ spaceId, customerId, onClose, onLinked }: LinkDialogProps) {
  const [query, setQuery] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const search = useCallback((q: string) => searchCustomerLinkableTasks(spaceId, customerId, q), [spaceId, customerId]);
  const [state, update] = useDebouncedSearch<LinkableTask>(query, search, false);

  const link = async (item: LinkableTask) => {
    setPendingId(item.id);
    try {
      const res = await linkCustomerTask(spaceId, customerId, item.id);
      if (res.status === "already") toast.info(`${item.code || item.title}: ${res.message}`);
      else toast.success(`Đã gắn ${item.code || item.title}`);
      update((items) => items.map((x) => (x.id === item.id ? { ...x, linked: true } : x)));
      onLinked();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Chưa gắn được task — thử lại"));
    } finally {
      setPendingId(null);
    }
  };

  return (
    <DialogShell title="Gắn task có sẵn" onClose={onClose} busy={pendingId !== null} footer={<button type="button" onClick={onClose} className={BTN_OUTLINE}>Xong</button>}>
      <SearchBox value={query} onChange={setQuery} placeholder="Nhập mã (vd OGS-55) hoặc tiêu đề task" label="Tìm task theo mã hoặc tiêu đề" />
      <div className="flex min-h-[200px] flex-col">
        <ResultList
          state={state}
          hint="Tìm trong mọi space bạn xem được, kể cả task ở Backlog."
          pendingId={pendingId}
          onLink={link}
          render={(t) => (
            <>
              <p className="truncate text-[13px] text-slate-800">
                <span className="font-semibold text-blue-700">{t.code}</span> {t.title}
              </p>
              <p className="mt-0.5 flex items-center gap-2 text-[12px] text-slate-500">
                <span className="truncate">{t.spaceName}</span>
                <span className={cn("rounded px-1.5 py-px text-[11px] font-semibold", taskStatusTone(t.status))}>{taskStatusLabel(t.status)}</span>
              </p>
            </>
          )}
        />
      </div>
    </DialogShell>
  );
}

export function LinkProjectDialog({ spaceId, customerId, onClose, onLinked }: LinkDialogProps) {
  const [query, setQuery] = useState("");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const search = useCallback((q: string) => searchCustomerLinkableProjects(spaceId, customerId, q), [spaceId, customerId]);
  const [state, update] = useDebouncedSearch<LinkableProject>(query, search, true);

  const link = async (item: LinkableProject) => {
    setPendingId(item.id);
    try {
      const res = await linkCustomerProject(spaceId, customerId, item.id);
      if (res.status === "already") toast.info(`${item.name}: ${res.message}`);
      else toast.success(`Đã gắn dự án ${item.name}`);
      update((items) => items.map((x) => (x.id === item.id ? { ...x, linked: true } : x)));
      onLinked();
    } catch (err) {
      toast.error(actionErrorMessage(err, "Chưa gắn được dự án — thử lại"));
    } finally {
      setPendingId(null);
    }
  };

  return (
    <DialogShell title="Gắn dự án có sẵn" onClose={onClose} busy={pendingId !== null} footer={<button type="button" onClick={onClose} className={BTN_OUTLINE}>Xong</button>}>
      <SearchBox value={query} onChange={setQuery} placeholder="Tìm theo tên dự án" label="Tìm dự án theo tên" />
      <div className="flex min-h-[200px] flex-col">
        <ResultList
          state={state}
          hint=""
          pendingId={pendingId}
          onLink={link}
          render={(p) => (
            <>
              <p className="truncate text-[13px] font-semibold text-slate-800">{p.name}</p>
              <p className="mt-0.5 truncate text-[12px] text-slate-500">
                {p.spaceName}
                {p.service ? ` · ${p.service}` : ""}
              </p>
            </>
          )}
        />
      </div>
    </DialogShell>
  );
}

// ---------- Tạo task ----------

const NO_PROJECT = "";
type Loadable<T> = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; value: T };

export function CreateCustomerTaskDialog({
  spaceId,
  customerId,
  customerName,
  projects,
  onClose,
  onCreated,
}: {
  spaceId: string;
  customerId: string;
  customerName: string;
  /** Dự án đã gắn khách — chọn để task vào dự án đó. */
  projects: CustomerWorkProject[];
  onClose: () => void;
  onCreated: (created: { id: string; code: string; spaceId: string }) => void;
}) {
  const nameId = useId();
  const deadlineId = useId();
  const projectLabelId = useId();
  const epicLabelId = useId();
  const spaceLabelId = useId();
  const typeLabelId = useId();
  const assigneeLabelId = useId();

  const [spaces, setSpaces] = useState<Loadable<QuickCreateSpace[]>>({ status: "loading" });
  const [projectId, setProjectId] = useState(NO_PROJECT);
  const [epics, setEpics] = useState<{ projectId: string; state: Loadable<CustomerProjectEpic[]> } | null>(null);
  const [epicId, setEpicId] = useState("");
  const [pickedSpaceId, setPickedSpaceId] = useState("");
  const [typeId, setTypeId] = useState("");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [deadline, setDeadline] = useState("");
  const [options, setOptions] = useState<{ spaceId: string; state: Loadable<QuickCreateSpaceOptions> } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    listQuickCreateSpaces()
      .then((list) => alive && setSpaces({ status: "ready", value: list }))
      .catch((err: unknown) => alive && setSpaces({ status: "error", message: actionErrorMessage(err, "Không tải được danh sách space — đóng hộp và thử lại") }));
    return () => {
      alive = false;
    };
  }, []);

  const project = projects.find((p) => p.id === projectId) ?? null;
  const spaceList = useMemo(() => (spaces.status === "ready" ? spaces.value : []), [spaces]);
  // Có dự án → task vào space của dự án; không → người dùng chọn space.
  const targetSpaceId = project ? project.spaceId : pickedSpaceId;
  const targetSpace = spaceList.find((s) => s.id === targetSpaceId) ?? null;
  const projectSpaceDenied = !!project && spaces.status === "ready" && !targetSpace;

  // Đổi space đích → chọn lại loại mặc định, nạp người làm của space đó.
  useEffect(() => {
    setTypeId(initialQuickCreateTypeId(targetSpace));
    setAssigneeId("");
    if (!targetSpace) return;
    let alive = true;
    const id = targetSpace.id;
    setOptions({ spaceId: id, state: { status: "loading" } });
    listQuickCreateSpaceOptions(id)
      .then((value) => alive && setOptions({ spaceId: id, state: { status: "ready", value } }))
      .catch((err: unknown) => alive && setOptions({ spaceId: id, state: { status: "error", message: actionErrorMessage(err) } }));
    return () => {
      alive = false;
    };
  }, [targetSpace]);

  // Chọn dự án → nạp nhóm việc (Epic) của dự án.
  useEffect(() => {
    setEpicId("");
    if (!projectId) return;
    let alive = true;
    setEpics({ projectId, state: { status: "loading" } });
    listCustomerProjectEpics(spaceId, customerId, projectId)
      .then((value) => {
        if (!alive) return;
        setEpics({ projectId, state: { status: "ready", value } });
        if (value.length === 1) setEpicId(value[0].id);
      })
      .catch((err: unknown) => alive && setEpics({ projectId, state: { status: "error", message: actionErrorMessage(err) } }));
    return () => {
      alive = false;
    };
  }, [projectId, spaceId, customerId]);

  const epicState = epics?.projectId === projectId ? epics.state : null;
  const epicList = epicState?.status === "ready" ? epicState.value : [];
  const memberState = options?.spaceId === targetSpaceId ? options.state : null;
  const assigneeOptions = useMemo(
    () => [{ value: "", label: "Chưa giao", leading: <EmptyOptionAvatar /> }, ...personOptions(memberState?.status === "ready" ? memberState.value.members : [])],
    [memberState],
  );
  const deadlineValue = parseVnDateTimeInput(deadline);
  const deadlineInvalid = deadlineValue === undefined;
  const canSubmit =
    !saving && !!targetSpace && !!typeId && !!title.trim() && !deadlineInvalid && (!project || !!epicId);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSaving(true);
    setError(null);
    try {
      const created = await createCustomerTask(spaceId, customerId, {
        typeId,
        title: title.trim(),
        description: quickCreateDescription(description),
        assigneeId: assigneeId || undefined,
        projectId: project?.id,
        epicId: project ? epicId : undefined,
        targetSpaceId: project ? undefined : targetSpaceId,
        deadlineAt: deadlineValue ? deadlineValue.toISOString() : undefined,
      });
      onCreated(created);
    } catch (err) {
      setError(actionErrorMessage(err, "Chưa tạo được task — thử lại"));
      setSaving(false);
    }
  };

  const formId = `${nameId}-form`;
  return (
    <DialogShell
      title="Tạo task"
      onClose={onClose}
      busy={saving}
      wide
      footer={
        <>
          <button type="button" onClick={onClose} disabled={saving} className={BTN_OUTLINE}>
            Huỷ
          </button>
          <button type="submit" form={formId} disabled={!canSubmit} className={cn(BTN_SOLID, "min-w-[88px]")}>
            {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
            {saving ? "Đang tạo…" : "Tạo"}
          </button>
        </>
      }
    >
      {spaces.status === "loading" ? (
        <p className="flex items-center gap-2 px-5 py-8 text-[13px] text-slate-500" role="status">
          <LoaderCircle size={14} className="animate-spin" aria-hidden /> Đang tải…
        </p>
      ) : spaces.status === "error" ? (
        <p role="alert" className="px-5 py-8 text-[13px] text-red-700">
          {spaces.message}
        </p>
      ) : (
        <form id={formId} onSubmit={submit} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <span className={LABEL}>Khách hàng</span>
              <p className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{customerName}</p>
            </div>
            <div className="min-w-0">
              <span id={projectLabelId} className={LABEL}>
                Dự án
              </span>
              <CustomSelect
                value={projectId}
                onChange={setProjectId}
                options={[
                  { value: NO_PROJECT, label: "Không chọn (task follow up)" },
                  ...projects.map((p) => ({ value: p.id, label: `${p.name} · ${p.spaceName}` })),
                ]}
                placeholder="Không chọn (task follow up)"
                aria-labelledby={projectLabelId}
                emptyText="Không có dự án nào khớp"
                disabled={saving}
              />
            </div>
          </div>

          {project ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <span className={LABEL}>Space</span>
                <p className="flex h-10 items-center truncate rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">{project.spaceName}</p>
              </div>
              <div className="min-w-0">
                <span id={epicLabelId} className={LABEL}>
                  Nhóm việc (Epic) <span className="text-red-600">*</span>
                </span>
                <CustomSelect
                  value={epicId}
                  onChange={setEpicId}
                  options={epicList.map((ep) => ({ value: ep.id, label: ep.code ? `${ep.code} ${ep.title}` : ep.title }))}
                  placeholder={epicState?.status === "loading" ? "Đang tải…" : "Chọn nhóm việc"}
                  aria-labelledby={epicLabelId}
                  alwaysSearchable
                  emptyText="Không có nhóm việc nào khớp"
                  disabled={saving || epicState?.status !== "ready" || epicList.length === 0}
                />
                {epicState?.status === "ready" && epicList.length === 0 && (
                  <p className="mt-1 text-[12px] text-amber-700">Dự án chưa có nhóm việc (Epic) — thêm ở trang dự án, hoặc bỏ chọn dự án.</p>
                )}
                {epicState?.status === "error" && <p className="mt-1 text-[12px] text-red-700">{epicState.message}</p>}
              </div>
            </div>
          ) : (
            <div className="min-w-0">
              <span id={spaceLabelId} className={LABEL}>
                Space <span className="text-red-600">*</span>
              </span>
              <CustomSelect
                value={pickedSpaceId}
                onChange={setPickedSpaceId}
                options={spaceList.map((s) => ({ value: s.id, label: `${s.name} (${s.key})` }))}
                placeholder="Chọn space lưu task"
                aria-labelledby={spaceLabelId}
                emptyText="Không có space nào khớp"
                disabled={saving}
              />
            </div>
          )}
          {projectSpaceDenied && (
            <p role="alert" className="-mt-2 text-[12px] text-red-700">
              Bạn không có quyền tạo việc ở space của dự án này.
            </p>
          )}

          <div>
            <span id={typeLabelId} className={LABEL}>
              Loại <span className="text-red-600">*</span>
            </span>
            <div role="radiogroup" aria-labelledby={typeLabelId} className="flex h-10 gap-2 sm:max-w-sm">
              {(targetSpace?.types ?? []).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="radio"
                  aria-checked={typeId === t.id}
                  onClick={() => setTypeId(t.id)}
                  disabled={saving}
                  className={cn(
                    "flex-1 rounded-lg border px-3 text-[13px] font-semibold transition-colors disabled:opacity-60",
                    FOCUS_RING,
                    typeId === t.id ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300",
                  )}
                >
                  {t.label}
                </button>
              ))}
              {!targetSpace && <p className="self-center text-[13px] text-slate-500">{project ? "—" : "Chọn space trước"}</p>}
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
              placeholder="Tên task cần làm"
              className={INPUT}
              autoComplete="off"
            />
          </div>

          <div>
            <span className={LABEL}>Mô tả</span>
            <RichTextEditor value={description} onChange={setDescription} placeholder="Mô tả task…" upload={null} />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="min-w-0">
              <span id={assigneeLabelId} className={LABEL}>
                Người làm
              </span>
              <CustomSelect
                value={assigneeId}
                onChange={setAssigneeId}
                options={assigneeOptions}
                placeholder={!targetSpace ? "Chọn space trước" : memberState?.status === "loading" ? "Đang tải…" : "Chưa giao"}
                aria-labelledby={assigneeLabelId}
                alwaysSearchable
                emptyText="Không có ai khớp"
                disabled={!targetSpace || saving || memberState?.status !== "ready"}
              />
            </div>
            <div className="min-w-0">
              <label htmlFor={deadlineId} className={LABEL}>
                Hạn (ngày giờ) <span className="font-normal text-slate-500">GMT+7</span>
              </label>
              <input
                id={deadlineId}
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                disabled={saving}
                aria-invalid={deadlineInvalid}
                className={cn(INPUT, deadlineInvalid && "border-red-400")}
              />
              {deadlineInvalid && <p className="mt-1 text-[12px] text-red-700">Hạn chưa đúng dạng ngày giờ</p>}
            </div>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">
              {error}
            </p>
          )}
        </form>
      )}
    </DialogShell>
  );
}
