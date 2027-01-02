"use client";

// Nút "+ Tạo nhanh" trên thanh trên (OGS-71 — thay nút nổi góc phải dưới của EXC-1731). OGS-62: bấm → menu Khách / Deal / Task
// (chỉ loại người dùng có quyền tạo — quyền tính ở server: getQuickCreateMenu; chỉ 1 loại → mở thẳng form; không loại nào → ẩn nút).
// Ngữ cảnh đọc từ đường dẫn: hồ sơ khách → điền sẵn khách (Deal, Task); dự án → điền sẵn dự án (Task). Khách / Deal dùng lại form
// của tab CRM (quick-create-flows.tsx), lưu xong mở hồ sơ vừa tạo. Task: hộp tạo nhanh User Story / Task: Space (chọn sẵn space đang
// mở), Loại, Tên, Mô tả (editor chế độ gọn — OGS-228), Người làm, Ngày làm. OGS-228: form của người dùng KHÔNG có ô Sprint → việc
// vào nhóm chưa xếp sprint (API / bot vẫn gắn sprint được — src/actions/quick-create.ts → createWorkItem). Tạo xong: toast "Đã tạo
// <mã>" + "Mở việc" mở popup sửa việc ngay tại trang đang đứng (không chuyển trang).
// OGS-413: mục "Cuộc họp" (sau Việc) → drawer Create Studio tạo cuộc họp (meeting-create-studio.tsx).

import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent, type SetStateAction } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Building2, CalendarClock, ChevronDown, Handshake, ListTodo, LoaderCircle, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { CustomSelect } from "@/components/custom-select";
import { RichTextEditor } from "@/components/rich-text-editor";
import { EmptyOptionAvatar, personOptions } from "@/components/ui/person-option";
import { useFocusTrap } from "@/hooks/use-focus-trap";
import { useRoadmapPanel } from "@/components/roadmap/roadmap-panel-host";
import { QuickCreateCustomerFlow, QuickCreateDealFlow } from "@/components/quick-create/quick-create-flows";
import {
  getQuickCreateMenu,
  getTaskCreateSetup,
  listQuickCreateSpaceOptions,
  quickCreateWorkItem,
  type QuickCreateResult,
  type QuickCreateSpaceOptions,
  type TaskCreateArea,
} from "@/actions/quick-create";
import { actionErrorMessage } from "@/lib/action-error";
import {
  defaultQuickAssignee,
  initialQuickCreateTypeId,
  quickCreateDescription,
  spaceIdFromPath,
  type QuickCreateSpace,
} from "@/lib/quick-create/quick-create-model";
import {
  EMPTY_TASK_TARGET,
  autoSpaceId,
  initialTaskTarget,
  withArea,
  withCustomer,
  withSpace,
  type TaskTargetDraft,
  type WorkAreaValue,
} from "@/lib/tasks/task-area-model";
import {
  EMPTY_QUICK_CREATE_MENU,
  quickCreateContextFromPath,
  quickCreateContextKey,
  quickCreateMenuMode,
  type QuickCreateMenu,
  type QuickCreateMenuKind,
} from "@/lib/quick-create/quick-create-menu-model";
import { cn } from "@/lib/utils";
import { OPEN_QUICK_CREATE_EVENT } from "@/components/os/shell-events";
import { GROWTH_SOURCE_LABEL, type GrowthSource } from "@/lib/crm/growth-source-model";
import { WORK_ITEM_TITLE_MAX } from "@/lib/work-item-title";
import { fromVnLocalInput } from "@/lib/vn-datetime-input";
import { quickCreateDeadlineInput } from "@/lib/quick-create-extra";
import {
  EMPTY_QUICK_CREATE_EXTRA,
  QuickCreateExtraFields,
  quickCreateExtraBlocked,
  type QuickCreateExtra,
} from "@/components/quick-create/quick-create-extra-fields";
import { DevSpaceStaffWarning } from "@/components/work-kind/dev-space-staff-warning";
import { DmyDatePicker } from "@/components/ui/dmy-date-picker";
import { QUICK_START_DATE_KEYS, quickStartDate, type QuickStartDateKey } from "@/lib/quick-create/quick-start-date-model";
import {
  EMPTY_RECURRENCE,
  QuickCreateRecurrenceFields,
  recurrenceDraftBlocked,
  recurrenceInputOf,
  type RecurrenceDraft,
} from "@/components/quick-create/quick-create-recurrence-fields";
import { PrivateWorkToggle } from "@/components/spaces/private-work-toggle";
import {
  EMPTY_WAITING_FORM,
  WaitingFields,
  waitingFormFilled,
  waitingFormInvalid,
  waitingPayload,
  type WaitingFormValue,
} from "@/components/work-waiting/waiting-fields";
import { privateAssigneeBlocked } from "@/lib/private-work-model";
import {
  QuickCreateCustomerFields,
  type QuickCreateCustomerValue,
} from "@/components/quick-create/quick-create-customer-fields";
import type { BrandPickerHandle } from "@/components/quick-create/brand-picker";
import { revealField } from "@/components/quick-create/reveal-field";
import {
  brandIdempotencyKey,
  brandRuns,
  createPerBrand,
  summarizeBrandOutcomes,
  withBrandId,
  type BrandRun,
} from "@/lib/quick-create/multi-brand-model";
import {
  quickCreateBlockingField,
  quickCreateClientsInput,
  quickCreateProblems,
  shouldAutoSaveBrand,
  type QuickCreateField,
} from "@/lib/quick-create/quick-create-submit-model";
import { useTranslations } from "next-intl";
import { compactAssignee, compactFormActive, compactToggleKind, isCompactWorkItem } from "@/lib/work-item-compact-form-model";
import type { Translate } from "@/i18n/translate";
import { TaskCreateStudio } from "@/components/create-studio/task-create-studio";
import { MeetingCreateStudio } from "@/components/meetings/meeting-create-studio";
import { studioContextOfPath, type TaskStudioSource } from "@/lib/tasks/task-studio-model";

// Máy tính / tablet: nút "+ Tạo nhanh" trên thanh trên. Điện thoại (< 768px — OGS-74 / UX-05): nút tròn nổi 56px góc phải dưới, nằm
// ngay trên thanh đáy (chừa safe-area iPhone); vùng nội dung có lề đáy (MainContent) để nút không đè nội dung cuối trang.
const BUTTON_CLASS = cn(
  "no-print shrink-0 items-center justify-center font-semibold text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-os-accent/50 focus-visible:ring-offset-1",
  "fixed right-4 bottom-[calc(var(--os-tabbar-h)+env(safe-area-inset-bottom)+16px)] z-40 inline-flex h-14 w-14 rounded-full bg-os-primary shadow-[var(--os-shadow-pop)] active:bg-os-primary-pressed",
  // Theme tối giản (OGS-183): nút xanh (màu nhấn) cao 44px bo 10px trên thanh trên máy tính. Màu theo token thanh trên (OGS-184):
  // theme "Thanh trên xanh" → nút trắng chữ màu chủ đạo để vẫn nổi trên nền xanh.
  "md:static md:z-auto md:h-[var(--os-control-h)] md:w-auto md:gap-1.5 md:rounded-lg md:px-4 md:text-[14px] md:shadow-none md:bg-os-topbar-cta md:text-os-topbar-cta-ink md:hover:bg-os-topbar-cta-hover md:active:bg-os-topbar-cta-pressed",
);

const INPUT =
  "h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-400 focus:outline-none focus:ring-2 focus:ring-blue-100";
const LABEL = "mb-1.5 block text-[13px] font-semibold text-slate-900";
const FIELD_ERROR = "mt-1 text-[12px] font-medium text-red-700";
/** Viền đỏ quanh ô chọn / nhóm nút đang sai (OGS-327). */
const INVALID_RING = "rounded-lg ring-2 ring-red-400 ring-offset-2";
/** Chỗ cuộn tới khi bấm Tạo thất bại (OGS-327): ô sai đầu tiên hoặc thông báo lỗi từ máy chủ. */
const REVEAL_SELECTOR = (target: QuickCreateField | "error") =>
  target === "brand" ? "[data-brand-picker] [data-brand-field]" : `[data-quick-create-field="${target}"]`;
const EMPTY_SPACES = (tr: Translate) => (tr("banChuaOSpaceNao"));
const NO_PROJECT = "";
/** Khoá chữ (i18n) của nút nhanh dưới ô Ngày làm (OGS-300). */
const QUICK_START_DATE_LABEL: Record<QuickStartDateKey, "nhanhHomNay" | "nhanhMai" | "nhanhThuHaiToi"> = {
  today: "nhanhHomNay",
  tomorrow: "nhanhMai",
  nextMonday: "nhanhThuHaiToi",
};

const KIND_ICON: Record<QuickCreateMenuKind, typeof Building2> = { customer: Building2, deal: Handshake, task: ListTodo, meeting: CalendarClock };
const KIND_HINT = (tr: Translate): Record<QuickCreateMenuKind, string> => ({
  customer: tr("themKhachHangMoi"),
  deal: tr("coHoiBanVoiKhach"),
  task: tr("yeuCauNguoiDungViec"),
  meeting: tr("hopVoiDongNghiepKhach"),
});

/** Menu theo ngữ cảnh trang: trang thường dùng menu của layout; hồ sơ khách / dự án hỏi lại server (quyền + điền sẵn). */
function useQuickCreateMenu(initialMenu: QuickCreateMenu | null) {
  const pathname = usePathname();
  // OGS-447: Client 360 / màn Khách hàng ghi khách đang chọn ở ?customer= → điền sẵn khách cho Thương vụ / Task.
  const customerParam = useSearchParams()?.get("customer") ?? null;
  const ctx = useMemo(() => quickCreateContextFromPath(pathname, customerParam), [pathname, customerParam]);
  const key = quickCreateContextKey(ctx);
  // Layout không tính được (lỗi) → tự hỏi server 1 lần với khoá "base".
  const fetchKey = key || (initialMenu ? "" : "base");
  const [loaded, setLoaded] = useState<{ key: string; menu: QuickCreateMenu } | null>(null);
  useEffect(() => {
    if (!fetchKey) return;
    let alive = true;
    getQuickCreateMenu(key ? ctx : undefined)
      .then((menu) => alive && setLoaded({ key: fetchKey, menu }))
      .catch((err: unknown) => console.error("[quick-create] không tải được menu", err));
    return () => {
      alive = false;
    };
    // ctx suy ra từ fetchKey/key — chỉ nạp lại khi đổi khoá.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchKey]);
  const menu = (loaded && loaded.key === fetchKey ? loaded.menu : null) ?? initialMenu ?? EMPTY_QUICK_CREATE_MENU;
  return { ctx, menu };
}

export function QuickCreateButton({ initialMenu = null }: { initialMenu?: QuickCreateMenu | null }) {
  const tlQuickCreateKind = useTranslations("common.quickCreateKind");
  const tr = useTranslations("components.quickCreate.quickCreateButton");
  const { ctx, menu } = useQuickCreateMenu(initialMenu);
  // 09 Chat trên điện thoại: ô soạn tin nằm sát đáy → không hiện nút tròn nổi (đè nút Gửi); tạo nhanh vẫn có ở trang khác.
  const onChat = /^\/chat(\/|$)/.test(usePathname());
  const mode = quickCreateMenuMode(menu.kinds);
  const [menuOpen, setMenuOpen] = useState(false);
  const [flow, setFlow] = useState<QuickCreateMenuKind | null>(null);
  const close = useCallback(() => setFlow(null), []);
  const wrapRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  // Popup sửa việc (panel chi tiết bên phải) — dùng chung với Roadmap: tự nạp đúng loại, thành viên, sprint của space chứa việc.
  // Đặt ở nút (luôn có trên trang) chứ không ở hộp, vì hộp đã đóng khi người dùng bấm "Mở việc".
  const { openItem, element: editPanel } = useRoadmapPanel();
  const onCreated = useCallback(
    (created: QuickCreateResult) => {
      toast.success(tr("daTao", { code: created.code }), {
        duration: 10_000,
        action: { label: tr("moViec"), onClick: () => void openItem(created.id) },
      });
    },
    [openItem, tr],
  );

  // Bấm ra ngoài / Esc → đóng menu.
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setMenuOpen(false);
      wrapRef.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const pick = (kind: QuickCreateMenuKind) => {
    setMenuOpen(false);
    setFlow(kind);
  };

  // Phím tắt "C" (OGS-74): 1 loại → mở thẳng form; nhiều loại → mở menu (Enter / ↑ ↓ để chọn).
  const kinds = menu.kinds;
  useEffect(() => {
    const onOpen = () => {
      if (mode === "hidden" || flow) return;
      if (mode === "direct") setFlow(kinds[0]);
      else setMenuOpen(true);
    };
    window.addEventListener(OPEN_QUICK_CREATE_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_QUICK_CREATE_EVENT, onOpen);
  }, [mode, kinds, flow]);

  const onMenuKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=menuitem]"));
    const at = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (at + 1) % items.length : (at - 1 + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <>
      {mode !== "hidden" && (
        <div ref={wrapRef} className="relative">
          <button
            type="button"
            onClick={() => (mode === "direct" ? pick(menu.kinds[0]) : setMenuOpen((v) => !v))}
            title={mode === "direct" ? tr("tao", { value: tlQuickCreateKind(menu.kinds[0]) }) : tr("taoNhanhKhachDealHoac")}
            aria-haspopup={mode === "direct" ? "dialog" : "menu"}
            aria-expanded={mode === "menu" ? menuOpen : undefined}
            aria-controls={mode === "menu" && menuOpen ? menuId : undefined}
            aria-label={tr("taoNhanh")}
            // OGS-353: nút Chat điện thoại đứng trên nút này; không có nút (người không tạo được gì) → globals.css hạ nút Chat xuống góc.
            data-quick-create-fab=""
            className={cn(BUTTON_CLASS, onChat && "max-md:hidden")}
          >
            <Plus className="size-6 md:size-4" aria-hidden />
            <span className="hidden md:inline">{tr("taoNhanh")}</span>
            {mode === "menu" && <ChevronDown className="hidden size-3.5 opacity-80 md:block" aria-hidden />}
          </button>
          {mode === "menu" && menuOpen && (
            <div
              id={menuId}
              role="menu"
              aria-label={tr("taoNhanh")}
              onKeyDown={onMenuKey}
              className={cn(
                "z-50 w-60 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-[0_12px_40px_-8px_rgba(0,0,0,0.18)]",
                // Điện thoại: bật lên phía trên nút tròn nổi; máy tính: rơi xuống dưới nút trên thanh trên.
                "fixed right-4 bottom-[calc(var(--os-tabbar-h)+env(safe-area-inset-bottom)+80px)] md:absolute md:bottom-auto md:right-0 md:top-[calc(100%+6px)] md:w-56",
              )}
            >
              {menu.kinds.map((kind, i) => {
                const Icon = KIND_ICON[kind];
                return (
                  <button
                    key={kind}
                    type="button"
                    role="menuitem"
                    autoFocus={i === 0}
                    onClick={() => pick(kind)}
                    className="flex min-h-11 w-full items-center gap-2.5 px-3 py-2 text-left hover:bg-slate-50 focus-visible:bg-slate-100 focus-visible:outline-none md:min-h-0"
                  >
                    <Icon size={16} strokeWidth={1.75} className="shrink-0 text-os-accent" aria-hidden />
                    <span className="min-w-0">
                      <span className="block text-[14px] font-semibold text-slate-900 md:text-[13px]">{tlQuickCreateKind(kind)}</span>
                      <span className="block truncate text-[12px] text-slate-600 md:text-[11px]">{KIND_HINT(tr)[kind]}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}
      {flow === "customer" && (
        <QuickCreateCustomerFlow spaces={menu.customerSpaces} studio={menu.customerStudio} onClose={close} />
      )}
      {flow === "deal" && <QuickCreateDealFlow customer={menu.customer} onClose={close} />}
      {flow === "task" &&
        (menu.customer?.canTask ? (
          // OGS-171: hồ sơ khách → cùng form Tạo việc, điền sẵn Clients + khách.
          <QuickCreateDialog
            source="quickCreate"
            onClose={close}
            onCreated={onCreated}
            prefill={{ area: "CLIENTS", spaceId: menu.customer.spaceId, customerId: menu.customer.id }}
          />
        ) : (
          <QuickCreateDialog source="quickCreate" onClose={close} onCreated={onCreated} project={menu.project} />
        ))}
      {/* OGS-413: Cuộc họp → drawer Create Studio (Tạo nhanh / Đầy đủ), Không gian chọn sẵn theo space đang mở. */}
      {flow === "meeting" && <MeetingCreateStudio currentSpaceId={ctx.spaceId} onClose={close} />}
      {editPanel}
    </>
  );
}

type SetupState = { status: "loading" } | { status: "error"; message: string } | { status: "ready"; areas: TaskCreateArea[] };
type OptionsState = { spaceId: string; status: "loading" | "ready" | "error" } & QuickCreateSpaceOptions;
const NO_OPTIONS: QuickCreateSpaceOptions = { members: [], sprints: [] };

/** Khoá chống trùng của 1 lần mở hộp (OGS-171): bấm Lưu nhiều lần / gửi lại sau lỗi mạng vẫn chỉ ra 1 việc. */
function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `qc-${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

type QuickCreateDialogProps = {
  onClose: () => void;
  onCreated: (created: QuickCreateResult) => void;
  /**
   * OGS-332: tạo nhiều việc 1 lần (nhiều nhãn) — hộp đã tự báo "Đã tạo N việc"; nơi gọi chỉ làm mới dữ liệu. Gọi cả khi vài nhãn lỗi (hộp
   * vẫn mở) — đừng đóng hộp ở đây.
   */
  onCreatedBatch?: (created: QuickCreateResult[]) => void;
  project?: QuickCreateMenu["project"];
  /** OGS-247 / OGS-304: `sourceOfGrowth` — mở từ tab Vận hành thương mại: gắn ngầm Nguồn tăng trưởng của tab (form không hiện ô nguồn). */
  prefill?: { area: WorkAreaValue; spaceId?: string; customerId?: string; brandId?: string; projectId?: string; sourceOfGrowth?: GrowthSource } | null;
  initial?: { title?: string; description?: string; assigneeId?: string | null } | null;
};

/**
 * OGS-369 — "Tạo việc" của mọi nơi đang dùng hộp này (+ Tạo nhanh, Client Studio, Project, Lịch, Chat, cảnh báo CEO): cờ createStudio.task
 * bật (mặc định) → form chung Create Studio (TaskCreateStudio — cùng ô, cùng thứ tự, chỉ khác phần tự điền); tắt → hộp cũ bên dưới.
 * `source` = nơi mở (crumb của form). `notify` = form tự báo "Đã tạo …" (nơi gọi chưa tự báo trong onCreated).
 */
export function QuickCreateDialog({
  source = "quickCreate",
  notify = false,
  ...props
}: QuickCreateDialogProps & { source?: TaskStudioSource; notify?: boolean }) {
  const { prefill, project, initial, onClose, onCreated } = props;
  // "+ Tạo nhanh" trên thanh trên: tự điền theo trang đang mở (Tài chính, Nhân sự, space đang xem…) khi nơi gọi không điền sẵn.
  const pathname = usePathname();
  const page = source === "quickCreate" ? studioContextOfPath(pathname) : null;
  return (
    <TaskCreateStudio
      context={{
        source: page?.source ?? source,
        area: prefill?.area ?? page?.area ?? null,
        spaceId: prefill?.spaceId ?? page?.spaceId ?? null,
        customerId: prefill?.customerId ?? null,
        brandId: prefill?.brandId ?? null,
        projectId: prefill?.projectId ?? null,
        title: initial?.title ?? null,
        description: initial?.description ?? null,
        assigneeId: initial?.assigneeId ?? null,
      }}
      // Trang Project (menu "+ Tạo nhanh"): máy chủ điền theo dự án (khách / nhãn / dịch vụ hoặc OS).
      projectId={prefill?.projectId ? null : (project?.id ?? null)}
      sourceOfGrowth={prefill?.sourceOfGrowth ?? null}
      notify={notify}
      onClose={onClose}
      onCreated={(created) => onCreated({ id: created.id, spaceId: created.spaceId, code: created.code })}
      legacy={() => <LegacyQuickCreateDialog {...props} />}
    />
  );
}

/**
 * Hộp Tạo việc — OGS-171: ô Không gian đặt đầu tiên (chỉ Không gian vai trò được phép — getTaskCreateSetup). OGS-243: đúng 4 Không gian
 * Khách hàng · Tài chính · Nhân sự · OS. Khách hàng: Khách → Nhãn → Dự án / Dịch vụ; Tài chính: space HR & FIN; Nhân sự: space People;
 * OS: space OGS OS. Không gian chỉ có 1 space → không hiện bước "Nơi lưu", chọn xong là ô Người làm mở ngay; ô Người làm còn khoá → dòng
 * nhắc chọn Không gian / Nơi lưu trước. Đổi Không gian → xoá các ô phía dưới; đổi khách → xoá Nhãn, Dự án, Dịch vụ. Lưu gửi kèm khoá chống
 * trùng; nút Lưu khoá trong lúc gửi. Ô Ngày làm hiện dd/mm/yyyy.
 * OGS-327: nút Tạo bấm được cả khi form chưa đủ → báo đỏ dưới từng ô sai, cuộn tới ô sai đầu tiên; ô Nhãn còn tên gõ dở chưa Lưu → tự
 * lưu nhãn rồi tạo việc; lỗi máy chủ → thông báo đỏ và cuộn tới cho thấy.
 * `project` (OGS-62, đang ở trang dự án) → điền sẵn dự án (việc vào Epic chung — OGS-163). `prefill` (hồ sơ khách) → Clients + khách.
 * `initial` (OGS-192, Tạo việc từ cảnh báo CEO) → điền sẵn Tên + Mô tả (HTML) + Người làm gợi ý (OGS-243 — chỉ khi người đó có trong danh
 * sách người làm của space). Chỉ tạo việc khi bấm Lưu.
 * OGS-332: Clients — ô Nhãn tick nhiều nhãn; bấm Tạo → mỗi nhãn 1 việc (cùng hàm tạo, các ô khác sao y, khoá chống trùng riêng từng nhãn).
 * Tạo xong 1 việc → `onCreated` như cũ; từ 2 việc → hộp tự báo "Đã tạo N việc: <mã>…" rồi gọi `onCreatedBatch`. Có nhãn lỗi → hộp không
 * đóng, nêu tên nhãn lỗi, tự bỏ tick các nhãn đã tạo xong.
 */
function LegacyQuickCreateDialog({
  onClose,
  onCreated,
  onCreatedBatch,
  project = null,
  prefill = null,
  initial = null,
}: QuickCreateDialogProps) {
  const tr = useTranslations("components.quickCreate.quickCreateButton");
  const tWaiting = useTranslations("components.workWaiting");
  const tlArea = useTranslations("common.workArea");
  const router = useRouter();
  const pathname = usePathname();
  const titleId = useId();
  const nameId = useId();
  const areaLabelId = useId();
  const spaceLabelId = useId();
  const typeLabelId = useId();
  const assigneeLabelId = useId();
  const startDateId = useId();
  const assigneeHintId = useId();
  const assigneeSuggestion = initial?.assigneeId ?? null;
  const projectLabelId = useId();
  const panelRef = useFocusTrap<HTMLDivElement>({ active: true });

  const [setup, setSetup] = useState<SetupState>({ status: "loading" });
  const [target, setTarget] = useState<TaskTargetDraft>(EMPTY_TASK_TARGET);
  // OGS-332: các nhãn đã tick, theo khách đang chọn (đổi khách → bỏ hết tick). Chưa tick lần nào → nhãn điền sẵn (target.brandId).
  const [brandPick, setBrandPick] = useState<{ customerId: string; ids: string[] } | null>(null);
  const [typeId, setTypeId] = useState("");
  const [title, setTitle] = useState(initial?.title ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [assigneeId, setAssigneeId] = useState("");
  // OGS-175: việc Riêng tư — mặc định tắt; bật thì người làm phải là chính mình hoặc trống.
  const [isPrivate, setIsPrivate] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [showExtra, setShowExtra] = useState(false);
  // OGS-311: khối "Đang chờ" (đang chờ ai / chờ gì / ngày follow-up) — tuỳ chọn, thu gọn mặc định.
  const [showWaiting, setShowWaiting] = useState(false);
  const [waiting, setWaiting] = useState<WaitingFormValue>(EMPTY_WAITING_FORM);
  const [extra, setExtra] = useState<QuickCreateExtra>(EMPTY_QUICK_CREATE_EXTRA);
  // OGS-215: khối "Lặp lại & nhắc việc".
  const [recurrence, setRecurrence] = useState<RecurrenceDraft>(EMPTY_RECURRENCE);
  const [optionsState, setOptionsState] = useState<OptionsState | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [projectId, setProjectId] = useState(project?.id ?? NO_PROJECT);
  const [idempotencyKey] = useState(newIdempotencyKey);
  // OGS-327: đã bấm Tạo mà chưa tạo được → báo đỏ dưới mọi ô đang sai (tự hết khi sửa xong ô đó).
  const [submitted, setSubmitted] = useState(false);
  // Ô cần cuộn tới sau khi vẽ xong câu lỗi (seq đổi mỗi lần bấm → bấm lại vẫn cuộn).
  const [reveal, setReveal] = useState<{ target: QuickCreateField | "error"; seq: number } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const brandRef = useRef<BrandPickerHandle>(null);
  // Khoá đồng bộ chống bấm Tạo nhiều lần (state `saving` chỉ khoá nút sau lần vẽ kế tiếp).
  const submittingRef = useRef(false);
  // OGS-304: bỏ ô Nguồn tăng trưởng khỏi form (trùng Dịch vụ). Mở từ tab nguồn của Vận hành thương mại → vẫn gắn ngầm nguồn
  // của tab đó (tab con + số đếm + lịch Livestream chia việc theo nguồn); mở từ chỗ khác → không gắn nguồn.
  const sourceOfGrowth = prefill?.sourceOfGrowth ?? null;
  const spaceId = target.spaceId;

  const areas = useMemo(() => (setup.status === "ready" ? setup.areas : []), [setup]);
  const areaSpaces = useMemo(() => areas.find((a) => a.area === target.area)?.spaces ?? [], [areas, target.area]);
  const space = areaSpaces.find((s) => s.id === spaceId) ?? null;
  const clients = target.area === "CLIENTS";
  // Dự án điền sẵn (trang dự án) chỉ dùng ở Nội bộ; dự án ở Clients chọn theo khách ở ô riêng (QuickCreateCustomerFields).
  const projectInternal = !!project && !!areas.find((a) => a.area === "INTERNAL")?.spaces.some((s) => s.id === project.spaceId);
  const inProject = projectInternal && target.area === "INTERNAL" && projectId === project?.id;

  const brandIds = useMemo(
    () => (brandPick && brandPick.customerId === target.customerId ? brandPick.ids : target.brandId ? [target.brandId] : []),
    [brandPick, target.customerId, target.brandId],
  );
  const customerValue: QuickCreateCustomerValue = useMemo(
    () => ({ customerId: target.customerId, brandIds, projectId: target.projectId, serviceId: target.serviceId }),
    [target.customerId, brandIds, target.projectId, target.serviceId],
  );
  const onCustomerChange = useCallback(
    (next: SetStateAction<QuickCreateCustomerValue>) => {
      const v = typeof next === "function" ? next(customerValue) : next;
      setBrandPick({ customerId: v.customerId, ids: v.brandIds });
      setTarget((t) =>
        // Đổi khách luôn xoá Nhãn, Dự án, Dịch vụ (AC2).
        v.customerId !== t.customerId ? withCustomer(t, v.customerId) : { ...t, projectId: v.projectId, serviceId: v.serviceId },
      );
    },
    [customerValue],
  );

  useEffect(() => {
    let alive = true;
    getTaskCreateSetup()
      .then(({ areas: list }) => {
        if (!alive) return;
        setSetup({ status: "ready", areas: list });
        const hint = prefill ?? (project && list.some((a) => a.area === "INTERNAL" && a.spaces.some((s) => s.id === project.spaceId))
          ? { area: "INTERNAL" as const, spaceId: project.spaceId }
          : { spaceId: spaceIdFromPath(pathname) ?? undefined });
        const initial = initialTaskTarget(list, hint);
        setTarget(initial);
        setTypeId(initialQuickCreateTypeId(list.find((a) => a.area === initial.area)?.spaces.find((s) => s.id === initial.spaceId)));
      })
      .catch((err: unknown) => {
        if (alive) setSetup({ status: "error", message: actionErrorMessage(err, tr("khongTaiDuocDanhSach")) });
      });
    return () => {
      alive = false;
    };
    // Chỉ nạp 1 lần khi mở hộp; chuyển trang trong lúc mở không đổi lựa chọn.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Đổi space → nạp lại người làm của space đó (lựa chọn cũ đã bị xoá ở resetBelowSpace).
  useEffect(() => {
    if (!spaceId) return;
    let alive = true;
    setOptionsState({ spaceId, status: "loading", ...NO_OPTIONS });
    listQuickCreateSpaceOptions(spaceId)
      .then((options) => {
        if (!alive) return;
        setOptionsState({ spaceId, status: "ready", ...options });
        // OGS-235: Người làm mặc định = người tạo (có trong danh sách chọn của space) — người dùng vẫn đổi / bỏ giao được.
        // OGS-243: mở từ cảnh báo → gợi ý người của cảnh báo (nếu là người làm được của space).
        setAssigneeId((current) => current || defaultQuickAssignee(options.viewerId, options.assignees ?? options.members, assigneeSuggestion));
      })
      .catch(() => alive && setOptionsState({ spaceId, status: "error", ...NO_OPTIONS }));
    return () => {
      alive = false;
    };
    // assigneeSuggestion cố định trong 1 lần mở hộp.
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  /** Space đổi → bỏ người làm / người phối hợp của space cũ. */
  const resetBelowSpace = (nextSpace: QuickCreateSpace | null) => {
    setTypeId(initialQuickCreateTypeId(nextSpace));
    setAssigneeId("");
    setExtra((x) => ({ ...x, collaboratorIds: [], reviewerId: "", remindUserIds: [] }));
    setError(null);
    // Các ô phía dưới vừa bị xoá → chưa báo đỏ lại cho tới lần bấm Tạo kế tiếp.
    setSubmitted(false);
  };

  const onAreaChange = (next: WorkAreaValue) => {
    if (next === target.area) return;
    const spaces = areas.find((a) => a.area === next)?.spaces ?? [];
    const nextSpaceId = autoSpaceId(spaces);
    // Đổi Không gian → xoá mọi ô phía dưới.
    setTarget({ ...withArea(target, next), spaceId: nextSpaceId });
    resetBelowSpace(spaces.find((s) => s.id === nextSpaceId) ?? null);
  };

  const onSpaceChange = (next: string) => {
    if (next === spaceId) return;
    setTarget(withSpace(target, next));
    resetBelowSpace(areaSpaces.find((s) => s.id === next) ?? null);
  };

  const onProjectChange = (next: string) => {
    setProjectId(next);
    setError(null);
    // Gắn lại dự án → space về đúng space của dự án.
    if (project && next === project.id && spaceId !== project.spaceId) onSpaceChange(project.spaceId);
  };

  const options = optionsState?.spaceId === spaceId ? optionsState : null;
  const optionsReady = options?.status === "ready";
  // OGS-375: ô Người làm — CEO / Quản lý thấy người cả công ty (assignees); ô phối hợp / duyệt / nhắc vẫn là thành viên space (members).
  const assigneeList = options?.assignees ?? options?.members;
  // OGS-132: Task của staff (space CRM / người làm là người thật) → form gọn: ẩn Giờ công dự kiến (không gửi lên).
  // Admin hệ thống bấm "Hiện trường nâng cao" để hiện lại (không lưu). OGS-228: ô Sprint bỏ hẳn khỏi form.
  const typeKind = space?.types.find((t) => t.id === typeId)?.kind;
  const compactRule = isCompactWorkItem(
    { typeName: typeKind === "task" || !space?.types.length ? "Task" : (typeKind ?? null) },
    { type: space?.type, key: space?.key },
    compactAssignee(assigneeId, assigneeList ?? []),
  );
  const [showAdvanced, setShowAdvanced] = useState(false);
  const compact = compactFormActive(compactRule, showAdvanced);
  const toggleKind = compactToggleKind(compactRule, { isSystemAdmin: !!options?.viewerIsAdmin, canEdit: true });
  const assigneeOptions = useMemo(
    () => [{ value: "", label: tr("chuaGiao"), leading: <EmptyOptionAvatar /> }, ...personOptions(assigneeList ?? [])],
    [assigneeList, tr],
  );
  const pendingPlaceholder = (ready: string) => (!spaceId ? tr("chonSpaceTruoc") : options?.status === "loading" ? tr("dangTai") : ready);
  // OGS-243: ô Người làm còn khoá vì chưa có nơi lưu → dòng nhắc (không để mờ mà không lời giải thích).
  const assigneeLockedHint = !spaceId ? (!target.area ? tr("chonSpaceTruoc") : areaSpaces.length > 1 ? tr("chonNoiLuuTruoc") : null) : null;
  const privateBlocked = privateAssigneeBlocked({ isPrivate, assigneeId, ownerId: options?.viewerId });
  // OGS-327: nút Tạo chỉ khoá lúc đang gửi. Form chưa đủ → bấm Tạo báo đỏ dưới từng ô sai và cuộn tới ô sai đầu tiên.
  const needsType = (space?.types.length ?? 0) > 1;
  const problems = quickCreateProblems({
    target,
    needsType,
    typeId,
    title,
    privateBlocked,
    recurrenceBlocked: recurrenceDraftBlocked(recurrence),
    extraBlocked: quickCreateExtraBlocked(extra),
    waitingInvalid: waitingFormInvalid(waiting),
  });
  const invalid = (field: QuickCreateField) => submitted && problems.includes(field);
  const FIELD_MESSAGE: Partial<Record<QuickCreateField, string>> = {
    area: tr("chonKhongGian"),
    space: tr("chonNoiLuu"),
    type: tr("chonLoaiViec"),
    customer: tr("chonKhachHang"),
    title: tr("nhapTenViec"),
    recurrence: tr("suaLapLai"),
    extra: tr("nhapLyDoBiChan"),
  };
  const fieldError = (field: QuickCreateField) => (invalid(field) ? (FIELD_MESSAGE[field] ?? null) : null);

  useEffect(() => {
    if (reveal) revealField(formRef.current, REVEAL_SELECTOR(reveal.target), reveal.target !== "error");
  }, [reveal]);
  const revealAt = (target: QuickCreateField | "error") => setReveal((r) => ({ target, seq: (r?.seq ?? 0) + 1 }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setSubmitted(true);
    const pendingBrand = clients ? (brandRef.current?.pendingName() ?? "") : "";
    const blocking = quickCreateBlockingField(problems, pendingBrand);
    if (blocking) {
      // Khối đang thu gọn → mở ra để thấy ô sai.
      if (blocking === "extra") setShowExtra(true);
      if (blocking === "waiting") setShowWaiting(true);
      // Không gian không có nơi lưu nào → câu báo nằm dưới ô Không gian.
      revealAt(blocking === "space" && areaSpaces.length <= 1 ? "area" : blocking);
      return;
    }
    submittingRef.current = true;
    setSaving(true);
    setError(null);
    let pickedBrandIds = brandIds;
    // Ô Nhãn còn tên gõ dở chưa Lưu → tự lưu nhãn (tick luôn) rồi tạo việc cho cả nhóm (1 lần bấm). Lưu lỗi (vd trùng tên) → dừng, lỗi đỏ
    // dưới ô Nhãn.
    if (shouldAutoSaveBrand(target, pendingBrand)) {
      const saved = (await brandRef.current?.savePending()) ?? null;
      if (!saved) {
        submittingRef.current = false;
        setSaving(false);
        revealAt("brand");
        return;
      }
      pickedBrandIds = withBrandId(pickedBrandIds, saved);
    }
    const payload = (brandId: BrandRun) => ({
      area: target.area || undefined,
      spaceId,
      typeId: typeId || undefined,
      title: title.trim(),
      description: quickCreateDescription(description),
      assigneeId: assigneeId || undefined,
      startDate: startDate || undefined,
      // OGS-354: Khách / Nhãn / Dịch vụ / Dự án của khách — ô trống (Nhãn không bắt buộc) không gửi, tránh chuỗi rỗng bị schema chặn.
      ...quickCreateClientsInput(target, brandId ?? ""),
      ...(inProject ? { projectId: project?.id } : {}),
      sourceOfGrowth: clients && sourceOfGrowth ? GROWTH_SOURCE_LABEL[sourceOfGrowth] : undefined,
      status: extra.status,
      priority: extra.priority,
      // OGS-354: ô Giờ cạnh ô Hạn — có giờ → giờ hạn (deadlineAt, GMT+7); để trống → chỉ ngày như cũ.
      ...quickCreateDeadlineInput(extra.deadline, extra.deadlineTime),
      estimate: !compact && extra.estimate.trim() ? Number(extra.estimate) : undefined,
      collaboratorIds: extra.collaboratorIds.length ? extra.collaboratorIds : undefined,
      freelancerIds: extra.freelancerIds.length ? extra.freelancerIds : undefined,
      reviewerId: extra.reviewerId || undefined,
      inputLinks: extra.inputLinks.length ? extra.inputLinks : undefined,
      resultLinks: extra.resultLinks.length ? extra.resultLinks : undefined,
      blockedReason: extra.status === "BLOCKED" ? extra.blockedReason.trim() : undefined,
      remindUserIds: extra.remindUserIds.length ? extra.remindUserIds : undefined,
      remindAt: extra.remindAt ? fromVnLocalInput(extra.remindAt) : undefined,
      // OGS-332: khoá chống trùng riêng từng nhãn (không nhãn → khoá của hộp như cũ).
      idempotencyKey: brandIdempotencyKey(idempotencyKey, brandId),
      isPrivate: isPrivate || undefined,
      // OGS-332: Lặp lại / Đang chờ sao y cho mỗi việc (mỗi việc có quy tắc lặp + mục Đang chờ riêng).
      recurrence: recurrenceInputOf(recurrence),
      remindBefore: recurrence.remindBefore !== "none" ? recurrence.remindBefore : undefined,
      waiting: waitingFormFilled(waiting) ? waitingPayload(waiting) : undefined,
    });
    // OGS-332: mỗi nhãn tick ra 1 việc riêng (không tick nhãn nào → 1 việc không gắn nhãn); nhãn lỗi không chặn nhãn khác.
    const runs = clients ? brandRuns(pickedBrandIds) : [null];
    const outcomes = await createPerBrand(runs, (brandId) => quickCreateWorkItem(payload(brandId)));
    const { created, failed, remainingBrandIds } = summarizeBrandOutcomes(outcomes);
    const nameOf = (brandId: BrandRun) => (brandId ? brandRef.current?.nameOf(brandId) || "" : "");
    const list = created.map((c) => c.value);
    // Đang xem chính space đó (vd Backlog, hồ sơ khách) → làm mới để thấy việc vừa tạo.
    if (list.length && spaceIdFromPath(pathname) === list[0].spaceId) router.refresh();
    if (runs.length === 1 && list.length === 1) {
      // 1 việc (1 nhãn / không nhãn / ngoài Clients) — y như trước.
      onCreated(list[0]);
      onClose();
      return;
    }
    if (list.length) {
      const codes = created.map((c) => (nameOf(c.brandId) ? `${c.value.code} (${nameOf(c.brandId)})` : c.value.code)).join(", ");
      toast.success(tr("daTaoNhieuViec", { count: list.length, codes }), { duration: 10_000 });
      onCreatedBatch?.(list);
    }
    if (failed.length === 0) {
      onClose();
      return;
    }
    // Giữ nguyên dữ liệu đã nhập để sửa rồi bấm lại. Nhiều nhãn → nêu tên từng nhãn lỗi, bỏ tick nhãn đã tạo xong (bấm Tạo lại chỉ tạo cho
    // nhãn lỗi; khoá chống trùng từng nhãn chặn thêm lần nữa). Cuộn tới thông báo đỏ để luôn thấy lý do.
    if (runs.length === 1) {
      setError(actionErrorMessage(failed[0].error, tr("chuaTaoDuocViecThu")));
    } else {
      setBrandPick({ customerId: target.customerId, ids: remainingBrandIds });
      const lines = failed.map((f) => `• ${nameOf(f.brandId) || tr("khongTenNhan")}: ${actionErrorMessage(f.error, tr("chuaTaoDuocViecThu"))}`);
      setError([tr("chuaTaoDuocChoNhan", { count: failed.length }), ...lines].join("\n"));
    }
    setSaving(false);
    submittingRef.current = false;
    revealAt("error");
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/30 px-3 py-4 sm:px-4 sm:py-6">
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={setup.status === "loading" || saving}
        className="flex max-h-full w-full max-w-2xl flex-col rounded-xl border border-slate-200 bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <h2 id={titleId} className="text-[16px] font-semibold text-slate-900">
            {tr("taoViec")}
          </h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label={tr("dong")}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
          >
            <X size={16} aria-hidden />
          </button>
        </div>

        {setup.status === "loading" ? (
          <p className="flex items-center gap-2 px-5 py-8 text-[13px] text-slate-500">
            <LoaderCircle size={14} className="animate-spin" aria-hidden /> {tr("dangTaiDanhSachSpace")}
          </p>
        ) : setup.status === "error" ? (
          <p role="alert" className="px-5 py-8 text-[13px] text-red-700">
            {setup.message}
          </p>
        ) : areas.length === 0 ? (
          <p className="px-5 py-8 text-[13px] text-slate-600">{EMPTY_SPACES(tr)}</p>
        ) : (
          <form
            ref={formRef}
            id={`${titleId}-form`}
            onSubmit={submit}
            noValidate
            className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4"
          >
            {/* OGS-171: Không gian đặt đầu tiên — chỉ Không gian vai trò được phép. */}
            <div data-quick-create-area data-quick-create-field="area">
              <span id={areaLabelId} className={LABEL}>
                {tr("khongGian")} <span className="text-red-600">*</span>
              </span>
              <div role="radiogroup" aria-labelledby={areaLabelId} className={cn("flex flex-wrap gap-2", invalid("area") && INVALID_RING)}>
                {areas.map((a) => (
                  <button
                    key={a.area}
                    type="button"
                    role="radio"
                    aria-checked={target.area === a.area}
                    onClick={() => onAreaChange(a.area)}
                    disabled={saving}
                    data-area={a.area}
                    className={cn(
                      "h-9 min-w-[96px] flex-1 rounded-lg border px-3 text-[13px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 disabled:opacity-60 sm:flex-none",
                      target.area === a.area ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 text-slate-600 hover:border-slate-300",
                    )}
                  >
                    {tlArea(a.area)}
                  </button>
                ))}
              </div>
              {fieldError("area") && (
                <p role="alert" className={FIELD_ERROR}>
                  {fieldError("area")}
                </p>
              )}
              {target.area && areaSpaces.length === 0 && (
                <p role="alert" className="mt-1 text-[12px] text-red-700">
                  {tr("khongCoNoiLuu")}
                </p>
              )}
            </div>

            {project && projectInternal && target.area === "INTERNAL" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="min-w-0">
                  <span id={projectLabelId} className={LABEL}>
                    {tr("duAn")}
                  </span>
                  <CustomSelect
                    value={projectId}
                    onChange={onProjectChange}
                    options={[
                      { value: project.id, label: project.name },
                      { value: NO_PROJECT, label: tr("khongGanDuAn") },
                    ]}
                    aria-labelledby={projectLabelId}
                    disabled={saving}
                  />
                </div>
              </div>
            )}

            {/* OGS-243: Không gian chỉ có 1 space → bỏ bước "Nơi lưu" (space tự chọn); chỉ hiện ô chọn khi có nhiều space. */}
            {target.area && (areaSpaces.length > 1 || needsType) && (
              <div className="grid gap-4 sm:grid-cols-2">
                {areaSpaces.length > 1 && (
                  <div className="min-w-0" data-quick-create-space data-quick-create-field="space">
                    <span id={spaceLabelId} className={LABEL}>
                      {tr("noiLuu")} <span className="text-red-600">*</span>
                    </span>
                    <div className={cn("rounded-lg", invalid("space") && "ring-2 ring-red-400")}>
                      <CustomSelect
                        value={spaceId}
                        onChange={onSpaceChange}
                        options={areaSpaces.map((s) => ({ value: s.id, label: s.name }))}
                        placeholder={tr("chonNoiLuu")}
                        aria-labelledby={spaceLabelId}
                        emptyText={tr("khongCoSpaceNaoKhop")}
                        // Đang gắn dự án → space theo dự án (bỏ gắn để chọn space khác).
                        disabled={saving || inProject}
                      />
                    </div>
                    {fieldError("space") && (
                      <p role="alert" className={FIELD_ERROR}>
                        {fieldError("space")}
                      </p>
                    )}
                  </div>
                )}
                {needsType && (
                  <div className="min-w-0" data-quick-create-field="type">
                    <span id={typeLabelId} className={LABEL}>
                      {tr("loai")} <span className="text-red-600">*</span>
                    </span>
                    <div role="radiogroup" aria-labelledby={typeLabelId} className={cn("flex h-10 gap-2", invalid("type") && INVALID_RING)}>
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
                    </div>
                    {fieldError("type") && (
                      <p role="alert" className={FIELD_ERROR}>
                        {fieldError("type")}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {clients && spaceId && (
              <QuickCreateCustomerFields
                key={spaceId}
                spaceId={spaceId}
                value={customerValue}
                onChange={onCustomerChange}
                disabled={saving}
                customerError={fieldError("customer")}
                brandError={fieldError("brand")}
                brandRef={brandRef}
              />
            )}

            <div data-quick-create-field="title">
              <label htmlFor={nameId} className={LABEL}>
                {tr("ten")} <span className="text-red-600">*</span>
              </label>
              <input
                id={nameId}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={WORK_ITEM_TITLE_MAX}
                required
                autoFocus
                placeholder={tr("tenViecCanLam")}
                className={cn(INPUT, invalid("title") && "border-red-400 focus:border-red-500 focus:ring-red-100")}
                autoComplete="off"
                aria-invalid={invalid("title") || undefined}
              />
              {fieldError("title") && (
                <p role="alert" className={FIELD_ERROR}>
                  {fieldError("title")}
                </p>
              )}
            </div>

            <div>
              <span className={LABEL}>{tr("moTa")}</span>
              {/* Việc chưa có nên chưa dán / tải ảnh được — editor tự nhắc tạo việc trước (upload = null). */}
              <RichTextEditor value={description} onChange={setDescription} placeholder={tr("moTaViecCanLam")} upload={null} compact />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <span id={assigneeLabelId} className={LABEL}>
                  {tr("nguoiLam")}
                </span>
                <CustomSelect
                  value={assigneeId}
                  onChange={setAssigneeId}
                  options={assigneeOptions}
                  placeholder={pendingPlaceholder(tr("chuaGiao"))}
                  aria-labelledby={assigneeLockedHint ? `${assigneeLabelId} ${assigneeHintId}` : assigneeLabelId}
                  alwaysSearchable
                  emptyText={tr("khongCoAiKhop")}
                  disabled={!spaceId || saving || !optionsReady}
                />
                {assigneeLockedHint && (
                  <p id={assigneeHintId} className="mt-1 text-[12px] text-slate-600" data-assignee-locked-hint>
                    {assigneeLockedHint}
                  </p>
                )}
              </div>
              <div className="min-w-0">
                <label htmlFor={startDateId} className={LABEL}>
                  {tr("ngayLam")}
                </label>
                {/* OGS-243: luôn hiện dd/mm/yyyy (ô ngày gốc theo locale máy có thể ra mm/dd/yyyy). */}
                <DmyDatePicker
                  id={startDateId}
                  value={startDate}
                  onChange={setStartDate}
                  disabled={saving}
                  placeholder={tr("dinhDangNgay")}
                  clearLabel={tr("boNgayLam")}
                />
                {/* OGS-300: nút nhanh Hôm nay / Mai / Thứ Hai tới (giờ Việt Nam). */}
                <div role="group" aria-label={tr("chonNhanhNgayLam")} className="mt-1.5 flex flex-wrap gap-1.5" data-quick-start-dates>
                  {QUICK_START_DATE_KEYS.map((key) => {
                    const ymd = quickStartDate(key);
                    const active = startDate === ymd;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setStartDate(quickStartDate(key))}
                        disabled={saving}
                        aria-pressed={active}
                        className={cn(
                          "min-h-8 rounded-full border px-3 text-[12px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:opacity-60",
                          active ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                        )}
                      >
                        {tr(QUICK_START_DATE_LABEL[key])}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            {options?.status === "error" && (
              <p className="-mt-2 text-[12px] text-red-700">
                {tr("khongTaiDuocDanhSach2")}
              </p>
            )}
            {/* OGS-118: space phát triển + người làm là nhân viên → cảnh báo (vẫn tạo được). */}
            <DevSpaceStaffWarning guard={options?.devGuard} assigneeId={assigneeId} className="-mt-2" />

            {/* OGS-175: ô "Riêng tư" — chỉ người tạo thấy việc; agent / AI không đọc được. */}
            <div data-quick-create-field="private">
              <PrivateWorkToggle checked={isPrivate} onChange={setIsPrivate} disabled={saving} assigneeBlocked={privateBlocked} />
            </div>

            {/* OGS-215 (W04): Lặp lại & nhắc việc — mỗi kỳ sinh 1 việc mới cùng nội dung, không trùng kỳ. */}
            <div data-quick-create-field="recurrence">
              <QuickCreateRecurrenceFields value={recurrence} onChange={setRecurrence} disabled={saving} />
              {fieldError("recurrence") && (
                <p role="alert" className={FIELD_ERROR}>
                  {fieldError("recurrence")}
                </p>
              )}
            </div>

            <div className={cn("rounded-lg border", invalid("extra") ? "border-red-400" : "border-slate-200")} data-quick-create-field="extra">
              <button
                type="button"
                onClick={() => setShowExtra((v) => !v)}
                aria-expanded={showExtra}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <span>{tr("themThongTinTrangThai")}</span>
                <span aria-hidden className="text-slate-400">{showExtra ? "−" : "+"}</span>
              </button>
              {showExtra && (
                <div className="border-t border-slate-100 px-3 py-3">
                  <QuickCreateExtraFields
                    value={extra}
                    onChange={setExtra}
                    members={options?.members ?? []}
                    disabled={saving || !spaceId}
                    hideEstimate={compact}
                    withDeadlineTime
                  />
                </div>
              )}
              {fieldError("extra") && (
                <p role="alert" className="border-t border-red-100 px-3 py-1.5 text-[12px] font-medium text-red-700">
                  {fieldError("extra")}
                </p>
              )}
            </div>
            {/* OGS-311: Đang chờ ai / chờ gì / ngày follow-up (tuỳ chọn). */}
            <div
              className={cn("rounded-lg border", invalid("waiting") ? "border-red-400" : "border-slate-200")}
              data-quick-create-waiting
              data-quick-create-field="waiting"
            >
              <button
                type="button"
                onClick={() => setShowWaiting((v) => !v || waitingFormInvalid(waiting))}
                aria-expanded={showWaiting}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
              >
                <span>{tWaiting("tieuDe")}</span>
                <span aria-hidden className="text-slate-400">{showWaiting ? "−" : "+"}</span>
              </button>
              {showWaiting && (
                <div className="border-t border-slate-100 px-3 py-3">
                  <WaitingFields value={waiting} onChange={setWaiting} disabled={saving} />
                </div>
              )}
            </div>
            {/* OGS-132 / OGS-152: mở lại ô đã ẩn của form gọn (không lưu) — Admin: "Hiện trường nâng cao"; người tạo: "Thêm trường". */}
            {toggleKind && (
              <button type="button" onClick={() => setShowAdvanced((v) => !v)} aria-pressed={showAdvanced} data-compact-toggle={toggleKind}
                className="text-[12px] font-medium text-blue-600 hover:text-blue-700 hover:underline">
                {toggleKind === "admin"
                  ? (showAdvanced ? tr("anTruongNangCao") : tr("hienTruongNangCao"))
                  : (showAdvanced ? tr("anBotTruong") : tr("themTruong"))}
              </button>
            )}

            {error && (
              <p
                role="alert"
                data-quick-create-field="error"
                className="whitespace-pre-line rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-700"
              >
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
            {tr("huy")}
          </button>
          {areas.length > 0 && (
            <button
              type="submit"
              form={`${titleId}-form`}
              disabled={saving}
              className="inline-flex h-9 min-w-[88px] items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-4 text-[14px] font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving && <LoaderCircle size={14} className="animate-spin" aria-hidden />}
              {saving ? tr("dangTao") : tr("tao2")}
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
