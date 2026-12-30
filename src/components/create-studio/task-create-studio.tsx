"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle, X } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CustomSelect } from "@/components/custom-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { OptionAvatar, personOptions } from "@/components/ui/person-option";
import { PeopleMultiField } from "@/components/spaces/task-fields/people-multi-field";
import { WaitingFields } from "@/components/work-waiting/waiting-fields";
import {
  STUDIO_FULL,
  STUDIO_GRID,
  STUDIO_INPUT,
  StudioDetails,
  StudioDrawerBody,
  StudioDrawerFrame,
  StudioField,
  StudioSection,
  type StudioMode,
} from "@/components/create-studio/studio-drawer";
import {
  createTaskBatchFromStudio,
  createTaskFromStudio,
  getStudioCustomerLink,
  getTaskStudioSetup,
  listStudioTeams,
  type StudioCustomerLink,
  type StudioTeam,
  type TaskStudioCreated,
  type TaskStudioSetup,
} from "@/actions/task-studio";
import {
  listQuickCreateCustomers,
  listQuickCreateCustomerTargets,
  listQuickCreateSpaceOptions,
  type QuickCreateBrandOption,
  type QuickCreateCustomerOption,
  type QuickCreateMember,
  type QuickCreateOption,
} from "@/actions/quick-create";
import { actionErrorMessage, actionErrorSource } from "@/lib/action-error";
import { customerOptionLabel } from "@/lib/process-templates/apply-model";
import { normalizeSearch } from "@/lib/my-work-space-model";
import { GROWTH_SOURCE_LABEL, type GrowthSource } from "@/lib/crm/growth-source-model";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { workItemHref } from "@/lib/search/global-search-model";
import { isAreaHomeSpace, type WorkAreaValue } from "@/lib/tasks/task-area-model";
import {
  APPROVAL_FLOWS,
  BULK_ASSIGN_READY,
  GENERAL_AREA,
  STUDIO_FIELD_SECTION,
  STUDIO_PRIORITIES,
  STUDIO_REMINDS,
  STUDIO_REPEATS,
  firstStudioError,
  hasStudioAdvanced,
  initialStudioDraft,
  isStudioDirty,
  newTaskStudioKey,
  pruneStudioPeople,
  studioAreaChips,
  studioErrors,
  studioHasCustomerContext,
  studioQuickDay,
  studioServerErrorField,
  studioSubmission,
  studioTaskCount,
  withStudioArea,
  withStudioAssignMode,
  withStudioCustomer,
  withStudioPic,
  withStudioPrivate,
  withStudioRecipients,
  withStudioStartDate,
  withStudioTeam,
  withoutStudioRecipient,
  type StudioArea,
  type StudioErrorCode,
  type StudioField as FieldKey,
  type TaskStudioContext,
  type TaskStudioDraft,
} from "@/lib/tasks/task-studio-model";
import { BULK_ASSIGN_MAX } from "@/lib/tasks/task-batch-model";
import { cn } from "@/lib/utils";

// OGS-369 — form "Tạo việc" dùng chung mọi nơi (Create Studio V3 · US3) trên drawer chung OGS-367. Mọi nơi mở (My Work, "+ Tạo nhanh", Client
// Studio, Project, Lịch, Chat, cảnh báo CEO…) gọi component này với `context` khác nhau — cùng ô, cùng thứ tự, chỉ khác phần tự điền.
//  - Tạo nhanh = khối "Thông tin công việc"; Đầy đủ = thêm 3 khối thu gọn (Phối hợp & phê duyệt · Lặp lại & nhắc việc · Đang chờ).
//  - Cờ createStudio.task tắt (CREATE_STUDIO_TASK=0) → `legacy()` (form cũ của nơi mở). Chip General sau cờ riêng CREATE_STUDIO_TASK_OTHERS (OGS-355).
//  - Lưu: 1 khoá chống trùng / lần mở (bấm Lưu 2 lần / mạng chập chờn → 1 việc); Tạo & tạo tiếp → khoá mới. Lỗi máy chủ thuộc ô → dưới ô.
//  - OGS-370 (US4): Giao việc = Việc chung (1 TASK, PIC chính bắt buộc, người nhận còn lại phối hợp) hoặc Giao đồng loạt (N TASK cùng 1 đợt,
//    mỗi người nhận là PIC việc của mình — ẩn ô PIC + Người phối hợp, "Sẽ tạo N task riêng" trên nút Xác nhận, tối đa 50 người). Bộ chọn
//    người: tìm, checkbox, Chọn tất cả, Chọn cả team (phòng ban HR), "Đã chọn N người" + chip bỏ từng người.
// Luật thuần: src/lib/tasks/task-studio-model.ts; lưu: src/actions/task-studio.ts.

export interface TaskCreateStudioProps {
  /** Nơi mở + phần tự điền. */
  context: TaskStudioContext;
  onClose: () => void;
  /** Tạo xong (sau khi máy chủ báo đã lưu) — nơi mở làm mới dữ liệu. */
  onCreated?: (created: TaskStudioCreated) => void;
  /** false → form không tự báo "Đã tạo …" (nơi mở tự báo). Mặc định true. */
  notify?: boolean;
  /** Mở từ tab nguồn của Vận hành thương mại: gắn ngầm Nguồn tăng trưởng (không hiện ô). */
  sourceOfGrowth?: GrowthSource | null;
  /** Mở từ trang Project → máy chủ điền Không gian / khách / nhãn / dự án / dịch vụ theo dự án. */
  projectId?: string | null;
  /** Cờ createStudio.task tắt → form cũ của nơi mở (dòng nhập ngay tại chỗ: dùng StudioLegacySwitch). */
  legacy?: () => ReactNode;
  /**
   * Mở từ trang của 1 space (Bảng / Danh sách / Lộ trình / HR & FIN): `context.spaceId` thành nơi lưu của Không gian chứa nó (thay space
   * mặc định) nếu người dùng tạo được việc ở đó.
   */
  spaceFromContext?: boolean;
}

/**
 * Cờ createStudio.task tắt → nơi mở quay về form cũ ngay tại chỗ (vd dòng nhập tên ở cột Bảng): gọi `run` đúng 1 lần rồi không vẽ gì.
 */
export function StudioLegacySwitch({ run }: { run: () => void }) {
  const ran = useRef(false);
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    runRef.current();
  }, []);
  return null;
}

type Load = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; setup: TaskStudioSetup };

export function TaskCreateStudio(props: TaskCreateStudioProps) {
  const t = useTranslations("components.createStudio.task");
  const [load, setLoad] = useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const projectId = props.projectId ?? null;
  const pageSpaceId = props.spaceFromContext ? (props.context.spaceId ?? null) : null;

  useEffect(() => {
    let alive = true;
    setLoad({ status: "loading" });
    getTaskStudioSetup({ projectId, spaceId: pageSpaceId })
      .then((setup) => alive && setLoad({ status: "ready", setup }))
      .catch((err: unknown) => alive && setLoad({ status: "error", message: actionErrorMessage(err, t("khongMoDuocForm")) }));
    return () => {
      alive = false;
    };
  }, [projectId, pageSpaceId, attempt, t]);

  const header = { crumb: t(`crumb.${props.context.source}`), title: t("tieuDe"), subtitle: t("dongPhu") };
  if (load.status === "ready" && !load.setup.on) return <>{props.legacy?.() ?? null}</>;
  // OGS-407: 1 vỏ khung suốt từ lúc mở — chỉ thay ruột "Đang tải…" → form (khung trượt vào, lớp phủ hiện đúng 1 lần).
  let body: ReactNode;
  if (load.status !== "ready" || load.setup.areas.length === 0) {
    body = (
      <StudioDrawerBody
        header={header}
        mode="quick"
        onModeChange={() => {}}
        dirty={false}
        saving={false}
        canSubmit={false}
        error={load.status === "error" ? load.message : null}
        onSubmit={() => {}}
        onClose={props.onClose}
      >
        {load.status === "loading" ? (
          <p role="status" className="flex items-center gap-2 py-6 text-[14px] text-os-muted">
            <LoaderCircle size={15} className="animate-spin" aria-hidden />
            {t("dangTai")}
          </p>
        ) : load.status === "error" ? (
          <button type="button" onClick={() => setAttempt((n) => n + 1)} className="text-[14px] font-semibold text-os-accent hover:underline">
            {t("thuLai")}
          </button>
        ) : (
          <p className="py-6 text-[14px] text-os-muted">{t("chuaCoKhongGian")}</p>
        )}
      </StudioDrawerBody>
    );
  } else {
    const context = load.setup.projectHint ? { ...load.setup.projectHint, ...stripEmpty(props.context) } : props.context;
    body = <TaskStudioForm {...props} context={context} setup={load.setup} header={header} />;
  }
  return <StudioDrawerFrame>{body}</StudioDrawerFrame>;
}

/** Bỏ ô trống của ngữ cảnh nơi mở để không đè phần điền theo dự án. */
function stripEmpty(ctx: TaskStudioContext): TaskStudioContext {
  return Object.fromEntries(Object.entries(ctx).filter(([, v]) => v !== undefined && v !== null && v !== "")) as unknown as TaskStudioContext;
}

type People = { spaceId: string; status: "loading" | "ready" | "error"; assignees: QuickCreateMember[]; members: QuickCreateMember[] };
/** OGS-370: phòng ban (Chọn cả team) của nơi lưu — lỗi nạp thì không có nút, không chặn form. */
type Teams = { spaceId: string; list: StudioTeam[] };
type Customers = { spaceId: string; status: "loading" | "ready" | "error"; list: QuickCreateCustomerOption[] };
/** OGS-369 v3: khách của ngữ cảnh + nhãn — ô Client / Brand tuỳ chọn khi Không gian khác Khách hàng. */
type Link = { customerId: string; status: "loading" | "ready" | "error"; data: StudioCustomerLink | null };
type Targets = {
  key: string;
  status: "loading" | "ready" | "error";
  brands: QuickCreateBrandOption[];
  projects: QuickCreateOption[];
  services: QuickCreateOption[];
};

const CHIP = cn(
  "inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-os-line bg-os-surface px-3.5 text-[13px] font-semibold text-os-ink transition-colors",
  "hover:bg-os-page disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-3 focus-visible:outline-offset-1 focus-visible:outline-os-accent/40",
);
const CHIP_ON = "border-os-accent bg-os-accent-soft text-os-accent-ink";

function TaskStudioForm({
  context,
  setup,
  header,
  onClose,
  onCreated,
  notify = true,
  sourceOfGrowth = null,
}: TaskCreateStudioProps & { setup: TaskStudioSetup; header: { crumb: string; title: string; subtitle: string } }) {
  const t = useTranslations("components.createStudio.task");
  const router = useRouter();
  const viewerId = setup.viewer.id;
  const chips = useMemo(() => studioAreaChips(setup.areas, setup.othersOn), [setup.areas, setup.othersOn]);
  const initial = useRef<TaskStudioDraft>(initialStudioDraft(chips, context, viewerId));
  const [draft, setDraft] = useState<TaskStudioDraft>(initial.current);
  const [mode, setMode] = useState<StudioMode>("quick");
  const [openSections, setOpenSections] = useState({ collab: false, repeat: false, waiting: false });
  const [errors, setErrors] = useState<Partial<Record<FieldKey, StudioErrorCode>>>({});
  const [serverField, setServerField] = useState<{ field: FieldKey; message: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [people, setPeople] = useState<People | null>(null);
  const [customers, setCustomers] = useState<Customers | null>(null);
  const [targets, setTargets] = useState<Targets | null>(null);
  const [link, setLink] = useState<Link | null>(null);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [teams, setTeams] = useState<Teams | null>(null);
  const keyRef = useRef(newTaskStudioKey());
  const savingRef = useRef(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const fieldRefs = useRef<Partial<Record<FieldKey, HTMLElement | null>>>({});

  const areaSpaces = chips.find((a) => a.area === draft.area)?.spaces ?? [];
  // Nơi lưu khác space mặc định của Không gian (mở từ space dự án / HR & FIN…) → ghi rõ dưới chip.
  const pickedSpace = areaSpaces.find((s) => s.id === draft.spaceId) ?? null;
  const customPlace = !!pickedSpace && !!draft.area && !isAreaHomeSpace(draft.area as WorkAreaValue, pickedSpace.key);
  const clients = draft.area === "CLIENTS";
  // OGS-369 v3: mở từ ngữ cảnh 1 khách → đổi Không gian giữ Client / Brand; Không gian khác Khách hàng hiện 2 ô tuỳ chọn + "Bỏ gắn khách".
  const customerContext = studioHasCustomerContext(context);
  const showLink = customerContext && !!draft.area && !clients;
  const spaceId = draft.spaceId;
  const dirty = isStudioDirty(draft, initial.current);

  const update = useCallback((fn: (d: TaskStudioDraft) => TaskStudioDraft, fields: FieldKey[] = []) => {
    setDraft(fn);
    if (fields.length) setErrors((e) => (fields.some((f) => e[f]) ? Object.fromEntries(Object.entries(e).filter(([k]) => !fields.includes(k as FieldKey))) : e));
    setServerField((s) => (s && fields.includes(s.field) ? null : s));
  }, []);

  // Người của nơi lưu: Người nhận (CEO / Quản lý — cả công ty, OGS-375) + thành viên (phối hợp / duyệt / nhắc). Đổi nơi lưu → nạp lại.
  useEffect(() => {
    if (!spaceId) return;
    let alive = true;
    setPeople({ spaceId, status: "loading", assignees: [], members: [] });
    listQuickCreateSpaceOptions(spaceId)
      .then((o) => {
        if (!alive) return;
        const assignees = o.assignees ?? o.members;
        setPeople({ spaceId, status: "ready", assignees, members: o.members });
        const allowed = new Set([...assignees, ...o.members].map((p) => p.id));
        setDraft((d) => pruneStudioPeople(d, allowed, viewerId));
        // Bản nháp lúc mở cũng được làm sạch theo danh sách → không tính là "đã sửa".
        initial.current = pruneStudioPeople(initial.current, allowed, viewerId);
      })
      .catch(() => alive && setPeople({ spaceId, status: "error", assignees: [], members: [] }));
    return () => {
      alive = false;
    };
  }, [spaceId, viewerId]);

  // OGS-370: phòng ban của nơi lưu cho nút "Chọn cả team" (chỉ người giao được ở nơi lưu).
  useEffect(() => {
    if (!spaceId) return;
    let alive = true;
    listStudioTeams(spaceId)
      .then((list) => alive && setTeams({ spaceId, list }))
      .catch(() => alive && setTeams({ spaceId, list: [] }));
    return () => {
      alive = false;
    };
  }, [spaceId]);

  // Khách của space Clients.
  useEffect(() => {
    if (!clients || !spaceId) return;
    let alive = true;
    setCustomers({ spaceId, status: "loading", list: [] });
    listQuickCreateCustomers(spaceId)
      .then((list) => alive && setCustomers({ spaceId, status: "ready", list }))
      .catch(() => alive && setCustomers({ spaceId, status: "error", list: [] }));
    return () => {
      alive = false;
    };
  }, [clients, spaceId]);

  // Nhãn / dự án / dịch vụ của khách. Giá trị điền sẵn không có trong danh sách → bỏ (vd nhãn của dự án không thuộc khách).
  const customerId = clients ? draft.customerId : "";
  useEffect(() => {
    if (!customerId || !spaceId) return;
    const key = `${spaceId}:${customerId}`;
    let alive = true;
    setTargets({ key, status: "loading", brands: [], projects: [], services: [] });
    listQuickCreateCustomerTargets(spaceId, customerId)
      .then((r) => {
        if (!alive) return;
        setTargets({ key, status: "ready", brands: r.brands, projects: r.projects, services: r.services });
        const fix = (d: TaskStudioDraft): TaskStudioDraft => {
          if (d.customerId !== customerId) return d;
          const brandId = r.brands.some((b) => b.id === d.brandId) ? d.brandId : r.brands.length === 1 ? r.brands[0].id : "";
          const projectId = r.projects.some((p) => p.id === d.projectId) ? d.projectId : "";
          const serviceId = r.services.some((s) => s.id === d.serviceId) ? d.serviceId : "";
          return brandId === d.brandId && projectId === d.projectId && serviceId === d.serviceId ? d : { ...d, brandId, projectId, serviceId };
        };
        setDraft(fix);
        initial.current = fix(initial.current);
      })
      .catch(() => alive && setTargets({ key, status: "error", brands: [], projects: [], services: [] }));
    return () => {
      alive = false;
    };
  }, [customerId, spaceId]);

  // OGS-369 v3: khách đang gắn (bỏ gắn rồi → khách của ngữ cảnh, để gắn lại) + nhãn — chỉ cần xem được khách.
  const linkCustomerId = showLink ? draft.customerId || (context.customerId ?? "") : "";
  useEffect(() => {
    if (!linkCustomerId) return;
    let alive = true;
    setLink({ customerId: linkCustomerId, status: "loading", data: null });
    getStudioCustomerLink(linkCustomerId)
      .then((data) => {
        if (!alive) return;
        setLink({ customerId: linkCustomerId, status: data ? "ready" : "error", data });
        // Nhãn điền sẵn không còn trong danh sách (đã ẩn / không thuộc khách) → bỏ; không tự chọn nhãn (ô tuỳ chọn).
        const fix = (d: TaskStudioDraft): TaskStudioDraft =>
          d.customerId === linkCustomerId && d.brandId && !data?.brands.some((b) => b.id === d.brandId) ? { ...d, brandId: "" } : d;
        setDraft(fix);
        initial.current = fix(initial.current);
      })
      .catch(() => alive && setLink({ customerId: linkCustomerId, status: "error", data: null }));
    return () => {
      alive = false;
    };
  }, [linkCustomerId]);

  const peopleReady = people?.spaceId === spaceId && people.status === "ready" ? people : null;
  const assigneeList = useMemo(() => peopleReady?.assignees ?? [], [peopleReady]);
  const memberList = useMemo(() => peopleReady?.members ?? [], [peopleReady]);
  const nameOf = (id: string) => [...assigneeList, ...memberList].find((p) => p.id === id)?.name ?? (id === viewerId ? setup.viewer.name : "");
  const personLabel = (p: { id: string; name: string }) => (p.id === viewerId ? t("toi", { name: p.name }) : p.name);
  const customersReady = customers?.spaceId === spaceId ? customers : null;
  const targetsReady = targets?.key === `${spaceId}:${customerId}` ? targets : null;
  const linkReady = link?.customerId === linkCustomerId ? link : null;

  const focusField = (field: FieldKey) => {
    const section = STUDIO_FIELD_SECTION[field];
    if (section !== "main") {
      setMode("full");
      setOpenSections((s) => ({ ...s, [section]: true }));
    }
    requestAnimationFrame(() => {
      const el = field === "title" ? titleRef.current : fieldRefs.current[field];
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      (el?.matches("input,textarea,button,[tabindex]") ? el : el?.querySelector<HTMLElement>("input,button,[role=combobox],textarea"))?.focus();
    });
  };

  function resetForNext() {
    // Tạo & tạo tiếp: giữ Không gian / khách / nhãn / dự án / dịch vụ / người nhận (thường tạo nhiều việc cùng chỗ), xoá phần còn lại.
    const fresh = initialStudioDraft(chips, context, viewerId);
    const next: TaskStudioDraft = {
      ...fresh,
      area: draft.area,
      spaceId: draft.spaceId,
      customerId: draft.customerId,
      brandId: draft.brandId,
      projectId: draft.projectId,
      serviceId: draft.serviceId,
      recipientIds: draft.recipientIds,
      picId: draft.picId,
      isPrivate: draft.isPrivate,
      assignMode: draft.assignMode,
    };
    initial.current = next;
    setDraft(next);
    setErrors({});
    setServerField(null);
    setFormError(null);
    keyRef.current = newTaskStudioKey();
    requestAnimationFrame(() => titleRef.current?.focus());
  }

  async function submit(next: boolean) {
    if (savingRef.current) return;
    const found = studioErrors(draft, { viewerId, hasSpace: areaSpaces.length > 0, mode });
    setErrors(found);
    setServerField(null);
    setFormError(null);
    const bad = firstStudioError(found);
    if (bad) {
      focusField(bad);
      return;
    }
    savingRef.current = true;
    setSaving(true);
    try {
      const submission = studioSubmission(draft, {
        idempotencyKey: keyRef.current,
        sourceOfGrowth: sourceOfGrowth ? GROWTH_SOURCE_LABEL[sourceOfGrowth] : null,
        mode,
        context,
      });
      let created: TaskStudioCreated;
      let message: string;
      if (submission.kind === "bulk") {
        // OGS-370: Giao đồng loạt — N task cùng 1 đợt; báo "Đã tạo N task".
        const batch = await createTaskBatchFromStudio(submission.payload);
        created = batch.tasks[0];
        const n = batch.tasks.length;
        message = batch.reused ? t("dotDaCo", { n }) : next ? t("daTaoNTiep", { n }) : t("daTaoN", { n });
      } else {
        created = await createTaskFromStudio(submission.payload);
        message = created.reused ? t("daCo", { code: created.code }) : next ? t("daTaoTiep", { code: created.code }) : t("daTao", { code: created.code });
      }
      if (notify && created) {
        const first = created;
        toast.success(message, {
          duration: 10_000,
          action: { label: t("moViec"), onClick: () => router.push(workItemHref(first.spaceId, first.id)) },
        });
      }
      if (created) onCreated?.(created);
      router.refresh();
      if (next) resetForNext();
      else onClose();
    } catch (err) {
      const message = actionErrorMessage(err, t("khongLuuDuoc"));
      const field = studioServerErrorField(actionErrorSource(err));
      if (field) {
        setServerField({ field, message });
        focusField(field);
      } else setFormError(message);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const ref = (field: FieldKey) => (el: HTMLElement | null) => {
    fieldRefs.current[field] = el;
  };
  const err = (field: FieldKey): string | null =>
    serverField?.field === field ? serverField.message : errors[field] ? t(`loi.${errors[field]}`) : null;

  // ---------- Lựa chọn ----------

  const customerOptions = (customersReady?.list ?? []).map((c) => ({ value: c.id, label: customerOptionLabel(c) }));
  const brandOptions = (targetsReady?.brands ?? []).map((b) => ({ value: b.id, label: b.name }));
  const linkCustomer = linkReady?.data?.customer ?? null;
  const linkCustomerOptions = linkCustomer ? [{ value: linkCustomer.id, label: customerOptionLabel(linkCustomer) }] : [];
  const linkBrandOptions = [{ value: "", label: t("chuaChonNhan") }, ...(linkReady?.data?.brands ?? []).map((b) => ({ value: b.id, label: b.name }))];
  const projectOptions = [{ value: "", label: t("chuaGanProject") }, ...(targetsReady?.projects ?? []).map((p) => ({ value: p.id, label: p.label }))];
  const serviceOptions = [{ value: "", label: t("chuaChonDichVu") }, ...(targetsReady?.services ?? []).map((s) => ({ value: s.id, label: s.label }))];
  const recipientPeople = useMemo(() => {
    const q = normalizeSearch(peopleQuery);
    return q ? assigneeList.filter((p) => normalizeSearch(p.name).includes(q)) : assigneeList;
  }, [assigneeList, peopleQuery]);
  const teamsReady = teams?.spaceId === spaceId ? teams.list : [];
  const assignableIds = useMemo(() => new Set(assigneeList.map((p) => p.id)), [assigneeList]);
  const teamOptions = teamsReady.map((tm) => ({ value: tm.id, label: t("teamSoNguoi", { name: tm.name, n: tm.userIds.filter((u) => assignableIds.has(u)).length }) }));
  const bulk = draft.assignMode === "bulk" && !draft.isPrivate;
  const taskCount = studioTaskCount(draft);
  const picOptions = draft.recipientIds.map((id) => ({ value: id, label: personLabel({ id, name: nameOf(id) }), leading: <OptionAvatar name={nameOf(id)} /> }));
  const memberOptions = personOptions(memberList);
  const lockPeople = draft.isPrivate || saving;

  const toggleRecipient = (id: string, on: boolean) =>
    update((d) => withStudioRecipients(d, on ? [...d.recipientIds, id] : d.recipientIds.filter((x) => x !== id)), ["recipients", "pic"]);

  return (
    <StudioDrawerBody
      header={header}
      mode={mode}
      onModeChange={setMode}
      dirty={dirty}
      saving={saving}
      error={formError}
      onSubmit={(next) => void submit(next)}
      onClose={onClose}
      submitLabel={bulk ? t("xacNhan") : undefined}
      footerNote={bulk && taskCount > 0 ? t("seTaoNTask", { n: taskCount }) : undefined}
    >
      <StudioSection title={t("khoiThongTin")}>
        <div className={STUDIO_GRID}>
          <StudioField full label={t("tenViec")} required error={err("title")}>
            {(id, describedBy) => (
              <input
                ref={titleRef}
                id={id}
                autoFocus
                required
                aria-describedby={describedBy}
                aria-invalid={!!err("title") || undefined}
                value={draft.title}
                maxLength={WORK_ITEM_TITLE_MAX}
                placeholder={t("tenViecGoiY")}
                disabled={saving}
                onChange={(e) => update((d) => ({ ...d, title: e.target.value }), ["title"])}
                className={cn(STUDIO_INPUT, err("title") && "border-os-danger")}
                autoComplete="off"
              />
            )}
          </StudioField>

          <StudioField full label={t("khongGian")} required error={err("area")}>
            {(id, describedBy) => (
              <div ref={ref("area")} id={id} role="radiogroup" aria-describedby={describedBy} className="flex flex-wrap gap-2" data-task-studio-areas>
                {chips.map((a) => (
                  <button
                    key={a.area}
                    type="button"
                    role="radio"
                    aria-checked={draft.area === a.area}
                    disabled={saving}
                    data-area={a.area}
                    onClick={() =>
                      update(
                        (d) => withStudioArea(d, a.area as StudioArea, chips, { keepCustomer: customerContext, spaceId: context.spaceId }),
                        ["area", "customer", "brand"],
                      )
                    }
                    className={cn(CHIP, draft.area === a.area && CHIP_ON)}
                  >
                    {t(`area.${a.area}`)}
                  </button>
                ))}
              </div>
            )}
          </StudioField>
        </div>

        {customPlace && pickedSpace && (
          <p className="mt-2 text-[12px] text-os-muted" data-task-studio-place>
            {t("luuVaoSpace", { name: pickedSpace.name })}
          </p>
        )}

        {draft.area === GENERAL_AREA && (
          <p className="mt-3 rounded-[9px] border border-os-line bg-os-accent-soft px-3.5 py-[11px] text-[13px] leading-normal text-os-accent-ink" data-task-studio-general>
            {t("generalGhiChu")}
          </p>
        )}

        {clients && (
          <div className={cn(STUDIO_GRID, "mt-3.5")} data-task-studio-links>
            <StudioField label={t("client")} required error={err("customer") ?? (customersReady?.status === "error" ? t("khongTaiDuocKhach") : null)}>
              {(id) => (
                <div ref={ref("customer")}>
                  <CustomSelect
                    id={id}
                    value={draft.customerId}
                    onChange={(v) => update((d) => withStudioCustomer(d, v), ["customer", "brand"])}
                    options={customerOptions}
                    placeholder={customersReady?.status === "ready" ? t("chonKhach") : t("dangTai")}
                    emptyText={t("khongCoKhachKhop")}
                    alwaysSearchable
                    disabled={saving || customersReady?.status !== "ready"}
                  />
                </div>
              )}
            </StudioField>
            <StudioField
              label={t("brand")}
              required
              error={err("brand")}
              hint={targetsReady?.status === "ready" && targetsReady.brands.length === 0 ? t("khachChuaCoNhan") : undefined}
            >
              {(id) => (
                <div ref={ref("brand")}>
                  <CustomSelect
                    id={id}
                    value={draft.brandId}
                    onChange={(v) => update((d) => ({ ...d, brandId: v }), ["brand"])}
                    options={brandOptions}
                    placeholder={draft.customerId ? t("chonBrand") : t("chonKhachTruoc")}
                    disabled={saving || !draft.customerId || targetsReady?.status !== "ready"}
                  />
                </div>
              )}
            </StudioField>
            <StudioField label={t("project")}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={draft.projectId}
                  onChange={(v) => update((d) => ({ ...d, projectId: v }))}
                  options={projectOptions}
                  placeholder={t("chuaGanProject")}
                  disabled={saving || !draft.customerId || targetsReady?.status !== "ready"}
                />
              )}
            </StudioField>
            <StudioField label={t("dichVu")}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={draft.serviceId}
                  onChange={(v) => update((d) => ({ ...d, serviceId: v }))}
                  options={serviceOptions}
                  placeholder={t("chuaChonDichVu")}
                  disabled={saving || !draft.customerId || targetsReady?.status !== "ready"}
                />
              )}
            </StudioField>
          </div>
        )}

        {showLink && (
          <div className={cn(STUDIO_GRID, "mt-3.5")} data-task-studio-customer-link>
            <StudioField
              label={t("client")}
              hint={t("ganKhachGoiY")}
              error={err("customer") ?? (linkReady?.status === "error" ? t("khongTaiDuocKhachGan") : null)}
            >
              {(id) => (
                <div ref={ref("customer")} className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <CustomSelect
                      id={id}
                      value={draft.customerId}
                      onChange={(v) => update((d) => withStudioCustomer(d, v), ["customer", "brand"])}
                      options={linkCustomerOptions}
                      placeholder={linkReady?.status === "loading" || !linkReady ? t("dangTai") : t("chuaGanKhach")}
                      disabled={saving || linkReady?.status !== "ready"}
                    />
                  </div>
                  {draft.customerId && (
                    <button
                      type="button"
                      onClick={() => update((d) => withStudioCustomer(d, ""), ["customer", "brand"])}
                      disabled={saving}
                      className="min-h-[38px] shrink-0 rounded-[9px] border border-os-line bg-os-surface px-3 text-[13px] font-semibold text-os-ink hover:bg-os-page disabled:opacity-50"
                      data-task-studio-unlink
                    >
                      {t("boGanKhach")}
                    </button>
                  )}
                </div>
              )}
            </StudioField>
            <StudioField label={t("brand")} error={err("brand")}>
              {(id) => (
                <div ref={ref("brand")}>
                  <CustomSelect
                    id={id}
                    value={draft.brandId}
                    onChange={(v) => update((d) => ({ ...d, brandId: v }), ["brand"])}
                    options={linkBrandOptions}
                    placeholder={draft.customerId ? t("chuaChonNhan") : t("chonKhachTruoc")}
                    disabled={saving || !draft.customerId || linkReady?.status !== "ready"}
                  />
                </div>
              )}
            </StudioField>
          </div>
        )}

        <div className={cn(STUDIO_GRID, "mt-3.5")}>
          <StudioField full label={t("giaoViec")} required hint={bulk ? t("giaoDongLoatGoiY", { max: BULK_ASSIGN_MAX }) : t("giaoViecGoiY")}>
            {(id, describedBy) => (
              <div id={id} role="radiogroup" aria-describedby={describedBy} className="flex flex-wrap gap-2" data-task-studio-assign-mode={draft.assignMode}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={!bulk}
                  className={cn(CHIP, !bulk && CHIP_ON)}
                  disabled={saving}
                  onClick={() => update((d) => withStudioAssignMode(d, "single"), ["recipients", "pic", "reviewer"])}
                  data-task-studio-single
                >
                  {t("viecChung")}
                </button>
                {/* OGS-370: Riêng tư khoá Giao đồng loạt (chỉ "Tôi"). */}
                <button
                  type="button"
                  role="radio"
                  aria-checked={bulk}
                  disabled={!BULK_ASSIGN_READY || draft.isPrivate || saving}
                  className={cn(CHIP, bulk && CHIP_ON)}
                  onClick={() => update((d) => withStudioAssignMode(d, "bulk"), ["recipients", "pic", "reviewer"])}
                  data-task-studio-bulk
                >
                  {t("giaoDongLoat")}
                </button>
              </div>
            )}
          </StudioField>

          <StudioField
            full
            label={t("nguoiNhan")}
            required
            error={err("recipients") ?? (people?.spaceId === spaceId && people.status === "error" ? t("khongTaiDuocNguoi") : null)}
            hint={draft.isPrivate ? t("riengTuKhoaNguoi") : undefined}
          >
            {(id, describedBy) => (
              <div ref={ref("recipients")} id={id} aria-describedby={describedBy} className="rounded-lg border border-os-line bg-os-surface" data-task-studio-recipients>
                {!spaceId ? null : !peopleReady ? (
                  <p role="status" className="flex items-center gap-2 px-3 py-2.5 text-[13px] text-os-muted">
                    <LoaderCircle size={14} className="animate-spin" aria-hidden />
                    {t("dangTaiNguoi")}
                  </p>
                ) : draft.isPrivate ? (
                  <label className="flex items-center gap-2 px-3 py-2.5 text-[14px]">
                    <input type="checkbox" checked disabled className="size-4 accent-os-accent" />
                    {t("toi", { name: setup.viewer.name })}
                  </label>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 border-b border-os-line p-2">
                      <input
                        type="search"
                        value={peopleQuery}
                        onChange={(e) => setPeopleQuery(e.target.value)}
                        placeholder={t("timNguoi")}
                        aria-label={t("timNguoi")}
                        className={cn(STUDIO_INPUT, "min-h-9 min-w-[160px] flex-1 py-1.5")}
                        data-task-studio-people-search
                      />
                      {teamOptions.length > 0 && (
                        <div className="w-[190px] max-[640px]:w-full" data-task-studio-team>
                          <CustomSelect
                            value=""
                            onChange={(teamId) => {
                              const team = teamsReady.find((tm) => tm.id === teamId);
                              if (team) update((d) => withStudioTeam(d, team.userIds, assignableIds), ["recipients", "pic"]);
                            }}
                            options={teamOptions}
                            placeholder={t("chonCaTeam")}
                            aria-label={t("chonCaTeam")}
                            emptyText={t("khongCoTeam")}
                            disabled={lockPeople}
                            size="sm"
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        disabled={lockPeople || recipientPeople.length === 0}
                        onClick={() => update((d) => withStudioRecipients(d, [...d.recipientIds, ...recipientPeople.map((p) => p.id)]), ["recipients", "pic"])}
                        className={cn(CHIP, "min-h-9")}
                      >
                        {t("chonTatCa")}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-os-line px-2 py-2" data-task-studio-picked>
                      <span className="mr-1 text-[13px] font-semibold text-os-ink" data-task-studio-picked-count={draft.recipientIds.length}>
                        {t("daChonNguoi", { n: draft.recipientIds.length })}
                      </span>
                      {draft.recipientIds.map((pid) => {
                        const name = nameOf(pid);
                        return (
                          <span key={pid} className="inline-flex min-h-8 items-center gap-1 rounded-full border border-os-accent bg-os-accent-soft py-0.5 pl-1.5 pr-1 text-[12px] font-semibold text-os-accent-ink">
                            <OptionAvatar name={name} />
                            {personLabel({ id: pid, name })}
                            {!bulk && pid === draft.picId && <span className="rounded-full bg-os-surface px-1.5 text-[10px] uppercase text-os-accent">{t("picNhan")}</span>}
                            <button
                              type="button"
                              disabled={lockPeople}
                              onClick={() => update((d) => withoutStudioRecipient(d, pid), ["recipients", "pic"])}
                              aria-label={t("boNguoi", { name: personLabel({ id: pid, name }) })}
                              className="inline-flex size-6 items-center justify-center rounded-full hover:bg-os-surface disabled:opacity-50"
                            >
                              <X size={12} aria-hidden />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                    <div className="flex max-h-48 flex-wrap gap-1.5 overflow-y-auto p-2">
                      {recipientPeople.length === 0 && <p className="px-1 py-1 text-[13px] text-os-muted">{t("khongCoAi")}</p>}
                      {recipientPeople.map((p) => {
                        const on = draft.recipientIds.includes(p.id);
                        return (
                          <label
                            key={p.id}
                            className={cn(
                              "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[13px]",
                              on ? CHIP_ON : "border-os-line text-os-ink hover:bg-os-page",
                            )}
                          >
                            <input type="checkbox" checked={on} disabled={lockPeople} onChange={(e) => toggleRecipient(p.id, e.target.checked)} className="size-4 accent-os-accent" />
                            <OptionAvatar name={p.name} avatarUrl={p.avatarUrl} />
                            {personLabel(p)}
                          </label>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </StudioField>

          {/* OGS-370: Giao đồng loạt — mỗi người nhận là PIC việc của mình → ẩn ô PIC chính. */}
          {!bulk && (
            <StudioField label={t("pic")} required error={err("pic")}>
              {(id) => (
                <div ref={ref("pic")}>
                  <CustomSelect
                    id={id}
                    value={draft.picId}
                    onChange={(v) => update((d) => withStudioPic(d, v), ["pic", "recipients"])}
                    options={picOptions}
                    placeholder={t("chonPic")}
                    disabled={lockPeople || !peopleReady}
                  />
                </div>
              )}
            </StudioField>
          )}
          <StudioField label={t("uuTien")}>
            {(id) => (
              <CustomSelect
                id={id}
                value={draft.priority}
                onChange={(v) => update((d) => ({ ...d, priority: v as TaskStudioDraft["priority"] }))}
                options={STUDIO_PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) }))}
                disabled={saving}
              />
            )}
          </StudioField>

          <StudioField label={t("ngayLam")}>
            {(id) => (
              <div>
                <DmyDatePicker
                  id={id}
                  value={draft.startDate}
                  onChange={(v) => update((d) => withStudioStartDate(d, v))}
                  disabled={saving}
                  placeholder={t("dinhDangNgay")}
                  clearLabel={t("boNgayLam")}
                />
                <div role="group" aria-label={t("chonNhanhNgayLam")} className="mt-[7px] flex flex-wrap gap-1.5" data-task-studio-quick-days>
                  {(["today", "tomorrow"] as const).map((key) => {
                    const ymd = studioQuickDay(key);
                    return (
                      <button
                        key={key}
                        type="button"
                        aria-pressed={draft.startDate === ymd}
                        disabled={saving}
                        onClick={() => update((d) => withStudioStartDate(d, studioQuickDay(key)))}
                        className={cn(CHIP, "min-h-8 px-3 text-[12px]", draft.startDate === ymd && CHIP_ON)}
                      >
                        {t(key === "today" ? "homNay" : "mai")}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </StudioField>
          <StudioField label={t("deadline")} error={err("deadlineTime")} hint={t("deadlineGoiY")}>
            {(id, describedBy) => (
              <div ref={ref("deadlineTime")} className="flex gap-2" aria-describedby={describedBy}>
                <DmyDatePicker
                  id={id}
                  value={draft.deadline}
                  // Xoá ngày → xoá luôn giờ hạn (giờ chỉ có nghĩa khi có ngày).
                  onChange={(v) => update((d) => ({ ...d, deadline: v, deadlineTime: v ? d.deadlineTime : "" }), ["deadlineTime"])}
                  disabled={saving}
                  placeholder={t("dinhDangNgay")}
                  clearLabel={t("boDeadline")}
                  className="min-w-0 flex-1"
                />
                <input
                  type="time"
                  aria-label={t("gioHan")}
                  title={t("gioHan")}
                  value={draft.deadlineTime}
                  disabled={saving || !draft.deadline}
                  onChange={(e) => update((d) => ({ ...d, deadlineTime: e.target.value }), ["deadlineTime"])}
                  className={cn(STUDIO_INPUT, "os-date-input w-[112px] shrink-0")}
                  data-task-studio-deadline-time
                />
              </div>
            )}
          </StudioField>

          <div className={STUDIO_FULL}>
            <span className="mb-[5px] block text-[14px] font-semibold text-os-ink">{t("moTa")}</span>
            {/* Việc chưa có nên chưa dán / tải ảnh được (upload = null). */}
            <RichTextEditor value={draft.description} onChange={(v) => update((d) => ({ ...d, description: v }))} placeholder={t("moTaGoiY")} upload={null} compact />
          </div>
          <StudioField full label={t("linkDauVao")} error={err("inputLink")}>
            {(id, describedBy) => (
              <input
                ref={ref("inputLink")}
                id={id}
                type="url"
                inputMode="url"
                aria-describedby={describedBy}
                aria-invalid={!!err("inputLink") || undefined}
                value={draft.inputLink}
                maxLength={2000}
                placeholder={t("linkGoiY")}
                disabled={saving}
                onChange={(e) => update((d) => ({ ...d, inputLink: e.target.value }), ["inputLink"])}
                className={cn(STUDIO_INPUT, err("inputLink") && "border-os-danger")}
              />
            )}
          </StudioField>

          <div className={cn(STUDIO_FULL, "flex flex-wrap items-center justify-between gap-1.5 rounded-[9px] border border-os-line bg-os-page px-[13px] py-2.5 text-[13px]")}>
            <span data-task-studio-status={draft.status}>
              {t.rich(draft.status === "IN_PROGRESS" ? "trangThaiCot" : "trangThaiMacDinh", { b: (chunks) => <b className="text-os-accent">{chunks}</b> })}
            </span>
            <span className="text-os-muted">{t("maTask")}</span>
            {context.placeLabel && (
              <span className="basis-full text-os-muted" data-task-studio-placement>
                {t("viTri", { label: context.placeLabel })}
              </span>
            )}
          </div>

          <label className={cn(STUDIO_FULL, "flex cursor-pointer items-start gap-2.5 text-[14px]")} data-task-studio-private>
            <input
              type="checkbox"
              checked={draft.isPrivate}
              disabled={saving}
              onChange={(e) => update((d) => withStudioPrivate(d, e.target.checked, viewerId), ["pic", "recipients"])}
              className="mt-0.5 size-4 shrink-0 accent-os-accent"
            />
            <span>
              <span className="font-semibold">{t("riengTu")}</span>
              <small className="mt-0.5 block text-[12px] leading-snug text-os-muted">{t("riengTuGoiY")}</small>
            </span>
          </label>
          {mode === "quick" && hasStudioAdvanced(draft) && (
            <p className={cn(STUDIO_FULL, "rounded-[9px] border border-os-line bg-os-page px-3.5 py-2.5 text-[13px] text-os-muted")} role="note" data-task-studio-hidden-note>
              {t("anKhoiKhongLuu")}
            </p>
          )}
        </div>
      </StudioSection>

      {mode === "full" && (
        <>
          <StudioDetails title={t("khoiPhoiHop")} open={openSections.collab} onToggle={(o) => setOpenSections((s) => ({ ...s, collab: o }))}>
            {/* OGS-370: Giao đồng loạt không có Người phối hợp chung (spec G5). */}
            {!bulk && (
              <StudioField label={t("nguoiPhoiHop")}>
                {() => (
                  <PeopleMultiField
                    label={t("nguoiPhoiHop")}
                    value={draft.collaboratorIds}
                    members={memberList}
                    disabled={lockPeople || !peopleReady}
                    placeholder={t("chuaChon")}
                    onSave={(ids) => update((d) => ({ ...d, collaboratorIds: ids.filter((x) => x !== d.picId) }))}
                  />
                )}
              </StudioField>
            )}
            <StudioField label={t("luongDuyet")} hint={draft.isPrivate ? t("riengTuKhongDuyet") : undefined}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={draft.approvalFlow}
                  onChange={(v) => update((d) => ({ ...d, approvalFlow: v as TaskStudioDraft["approvalFlow"], reviewerId: v === "os" ? "" : d.reviewerId }), ["reviewer"])}
                  options={APPROVAL_FLOWS.map((f) => ({ value: f, label: t(`flow.${f}`) }))}
                  disabled={saving || draft.isPrivate}
                />
              )}
            </StudioField>
            {draft.approvalFlow === "managerCeo" && (
              <StudioField full label={t("nguoiDuyet")} required error={err("reviewer")}>
                {(id) => (
                  <div ref={ref("reviewer")}>
                    <CustomSelect
                      id={id}
                      value={draft.reviewerId}
                      onChange={(v) => update((d) => ({ ...d, reviewerId: v }), ["reviewer"])}
                      options={memberOptions}
                      placeholder={t("chuaChon")}
                      alwaysSearchable
                      disabled={saving || !peopleReady}
                    />
                  </div>
                )}
              </StudioField>
            )}
            <StudioField full label={t("linkKetQua")} error={err("resultLink")}>
              {(id, describedBy) => (
                <input
                  ref={ref("resultLink")}
                  id={id}
                  type="url"
                  inputMode="url"
                  aria-describedby={describedBy}
                  aria-invalid={!!err("resultLink") || undefined}
                  value={draft.resultLink}
                  maxLength={2000}
                  placeholder={t("linkGoiY")}
                  disabled={saving}
                  onChange={(e) => update((d) => ({ ...d, resultLink: e.target.value }), ["resultLink"])}
                  className={cn(STUDIO_INPUT, err("resultLink") && "border-os-danger")}
                />
              )}
            </StudioField>
            <p className={cn(STUDIO_FULL, "rounded-[9px] border border-os-line bg-os-accent-soft px-3.5 py-[11px] text-[13px] leading-normal text-os-accent-ink")}>
              {t("phoiHopGhiChu")}
            </p>
          </StudioDetails>

          <StudioDetails title={t("khoiLapLai")} open={openSections.repeat} onToggle={(o) => setOpenSections((s) => ({ ...s, repeat: o }))}>
            <StudioField label={t("lapLai")}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={draft.repeat}
                  onChange={(v) => update((d) => ({ ...d, repeat: v as TaskStudioDraft["repeat"] }))}
                  options={STUDIO_REPEATS.map((r) => ({ value: r, label: t(`repeat.${r}`) }))}
                  disabled={saving}
                />
              )}
            </StudioField>
            <StudioField label={t("nhacTruoc")}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={draft.remindBefore}
                  onChange={(v) => update((d) => ({ ...d, remindBefore: v as TaskStudioDraft["remindBefore"] }))}
                  options={STUDIO_REMINDS.map((r) => ({ value: r, label: t(`remind.${r}`) }))}
                  disabled={saving}
                />
              )}
            </StudioField>
            <StudioField label={t("nhacAi")} hint={draft.isPrivate ? t("riengTuNhacToi") : bulk ? t("dongLoatNhacPic") : undefined}>
              {(id) => (
                <CustomSelect
                  id={id}
                  value={bulk ? "" : draft.remindUserId}
                  onChange={(v) => update((d) => ({ ...d, remindUserId: v }))}
                  options={[{ value: "", label: t("nhacPic") }, ...memberOptions]}
                  disabled={saving || !peopleReady || draft.isPrivate || bulk}
                />
              )}
            </StudioField>
            <StudioField label={t("nhacLuc")} error={err("remindAt")}>
              {(id, describedBy) => (
                <input
                  ref={ref("remindAt")}
                  id={id}
                  type="datetime-local"
                  aria-describedby={describedBy}
                  value={draft.remindAt}
                  disabled={saving}
                  onChange={(e) => update((d) => ({ ...d, remindAt: e.target.value }), ["remindAt"])}
                  className={cn(STUDIO_INPUT, "os-date-input", err("remindAt") && "border-os-danger")}
                />
              )}
            </StudioField>
          </StudioDetails>

          <StudioDetails title={t("khoiDangCho")} open={openSections.waiting} onToggle={(o) => setOpenSections((s) => ({ ...s, waiting: o }))}>
            <div ref={ref("waiting")} className={STUDIO_FULL}>
              <WaitingFields value={draft.waiting} onChange={(v) => update((d) => ({ ...d, waiting: v }), ["waiting"])} disabled={saving} />
              {err("waiting") && <p className="mt-[5px] text-[12px] text-os-danger">{err("waiting")}</p>}
            </div>
          </StudioDetails>
        </>
      )}
    </StudioDrawerBody>
  );
}
