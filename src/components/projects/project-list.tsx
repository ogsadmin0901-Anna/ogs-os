"use client";

import { useCallback, useId, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useLinkRowNav } from "@/components/os/use-row-cursor";
import { Briefcase, Building2, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, ClipboardList, FolderKanban, LayoutList, Lock, Plus, RefreshCw } from "lucide-react";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { EMPTY_VALUE, formatAmount, formatCompact, formatCompactAmount, formatPct } from "@/lib/projects/format";
import { compareProjects, nameWithoutCustomer, progressPct, projectReviewCount, targetPct } from "@/lib/projects/model";
import {
  defaultPicId,
  effectiveProjectQuery,
  filterProjects,
  groupProjectsByCustomer,
  groupProjectsByOwner,
  groupProjectsByService,
  hasProjectFilter,
  INTERNAL_KEY,
  NONE_KEY,
  PROJECT_GROUP_BYS,
  projectFilterCount,
  projectListCodec,
  type ProjectGroupBy,
  type ProjectListAllowed,
  type ProjectListQuery,
  type ProjectRefGroup,
} from "@/lib/projects/list-view";
import type { ProjectListData, ProjectPerson, ProjectSummary, ProjectTarget } from "@/lib/projects/types";
import { vnToday, type Ymd } from "@/lib/calendar-time";
import { cn } from "@/lib/utils";
import { ScreenEmpty, ScreenError, ScreenNoResults, StaleDataNotice } from "@/components/screen-state";
import { FilterButton, FilterPanel } from "@/components/os/filter-panel";
import { OverflowMenu, type OverflowMenuItem } from "@/components/os/overflow-menu";
import { listProjects } from "@/actions/projects";
import { useSeededSync } from "@/hooks/use-session-sync";
import { useUrlState } from "@/hooks/use-url-state";
import { ProjectsNotice } from "./projects-notice";
import { CreateProjectButton, CreateProjectDialog } from "./project-create-dialog";
import { ApplyTemplateButton, ApplyTemplateDialog } from "./apply-template-dialog";
import { CARD, FOCUS, PersonAvatar, ProgressBar, projectHref } from "./project-ui";
import { ProjectRowTasks, TasksReloadContext } from "./project-row-tasks";
import { ProjectNextActionText, ProjectStatusDot } from "./project-prj-facts";
import { TaskPanelProvider } from "./tasks/task-panel";
import { TaskEditedContext } from "./plan/task-row";
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Tab Projects của space. Thanh công cụ (EXC-1401; OGS-116 thay Sản phẩm bằng Khách hàng + Dịch vụ): lọc PIC · Tham gia · Khách hàng ·
// Dịch vụ (chọn nhiều, kết hợp VÀ) + "Nhóm theo" Khách hàng (mặc định — A→Z, "Nội bộ", "Chưa gắn khách hàng" cuối) / Dịch vụ /
// Người phụ trách / Không nhóm; lưu trên URL (?pic=&customer=&service=&groupBy= — src/lib/projects/list-view.ts) để F5 / chia sẻ link vẫn giữ. Trong nhóm dự án chưa kết thúc
// trước. Mỗi dòng: tên (bấm → trang dự án), viên trạng thái CHECK-IN + "Check-in dd/MM" (EXC-1401 — đổi quyết định cũ "không có
// trạng thái, có timeline ngày giờ rồi"), ngày, tiến độ việc, mọi chỉ tiêu, người phụ trách; "Xem N việc" mở epic + US / Task
// ngay dưới dòng (owner: "chỗ nào mở ra xem hết task"), "Xem việc tất cả dự án" mở cho mọi dòng. Dự án do Agent PO lên plan có thêm
// viên trạng thái plan ("N việc chờ duyệt" tô nổi để admin thấy cần duyệt) — tách riêng với trạng thái check-in.
// EXC-1758: mỗi dự án là 1 khối kiểu OKR: dòng trên tên · PIC · khoảng ngày, bên dưới mỗi chỉ tiêu 1 dòng "tên · thực tế / mục tiêu
// đơn vị · thanh %" (thay cột chỉ tiêu hẹp cũ). (Nút "Của tôi" / "Tất cả" của EXC-1758 đã bỏ ở EXC-1891 — xem dưới.)
// EXC-1828: mỗi nhóm thành bảng kiểu trang Goals — hàng tiêu đề cột Tên · Trạng thái · Ngày · Người phụ trách · Cập nhật; dòng dự án
// (trạng thái check-in như cũ) rồi các dòng chỉ tiêu lùi vào, luôn hiện (G4), mỗi dòng có nhãn trạng thái riêng. Dự án không có chỉ
// tiêu chỉ còn dòng dự án. Thanh công cụ, "Xem N việc" / "Xem việc tất cả dự án" giữ nguyên.
// EXC-1891: ô "PIC / Tham gia" tách thành 2 ô "PIC" (?pic=) và "Tham gia" (?member=), kết hợp VÀ với các ô khác. Góp ý binh.lt
// 2026-11-28: bỏ nút "Của tôi" / "Tất cả" — ô PIC mặc định chọn chính người xem ("Của tôi" = dự án mình là PIC); bỏ chọn = xem tất cả.
// Mặc định mà trống → "Bạn chưa phụ trách dự án nào." + nút "Xem tất cả dự án".
// OGS-274 (Anna 26/12 — thay EXC-1828 + EXC-1401 cho riêng danh sách này): mỗi dự án là thẻ gọn 2 dòng (xem ProjectRow), bỏ hàng tiêu
// đề cột, mã PRJ, ngày, ngày báo cáo tuần, số nhóm việc, các dòng chỉ tiêu và các dòng "Chưa có…" (vẫn xem trong trang dự án). Trong
// nhóm: dự án có việc trễ → có việc chờ duyệt → còn lại theo ngày (compareProjects). Ô Việc / Chỉ tiêu dưới đây vẫn dùng cho Timeline.

const CELL_LABEL = "text-[12px] font-medium text-slate-600 lg:hidden";
const ROW_X = "px-4 sm:px-5";

export function TasksCell({ p }: { p: ProjectSummary }) {
  const tr = useTranslations("components.projects.projectList");
  const pct = progressPct(p.taskDone, p.taskTotal);
  return (
    <div className="min-w-0">
      <p className={CELL_LABEL}>{tr("congViec")}</p>
      {p.taskTotal === 0 ? (
        <p className="text-[13px] text-slate-600">{tr("chuaCoViec")}</p>
      ) : (
        <>
          <p className="text-[13px] tabular-nums text-slate-800">
            <span className="font-semibold">{p.taskDone}</span>
            <span className="text-slate-600">{tr("viecXong", { taskTotal: p.taskTotal })}</span>
          </p>
          <ProgressBar pct={pct} label={tr("daXongViec", { pct })} className="mt-1.5 max-w-[150px]" />
        </>
      )}
    </div>
  );
}

// Mọi chỉ tiêu, chữ nhỏ (owner 2026-11-05: "show hết ra, nhỏ cũng được để thấy được số"): tên · thực tế / chỉ tiêu · %.
function TargetLine({ t }: { t: ProjectTarget }) {
  const locale = useAppLocale();
  const tr = useTranslations("components.projects.projectList");
  const pct = targetPct(t.actual, t.target);
  const met = pct !== null && pct >= 100;
  return (
    <li data-project-target={t.name} className="min-w-0" title={`${t.name}: ${formatAmount(t.actual, t.unit, locale)} / ${formatAmount(t.target, t.unit, locale)}`}>
      <p className="flex items-baseline gap-2 text-[12px] leading-4">
        <span className="min-w-0 flex-1 truncate text-slate-700">{t.name}</span>
        <span className="shrink-0 tabular-nums text-slate-500">
          <span className="font-semibold text-slate-900">{formatCompact(t.actual, locale)}</span>/{formatCompactAmount(t.target, t.unit, locale)}
        </span>
        <span className={cn("w-12 shrink-0 text-right font-semibold tabular-nums", pct === null ? "text-slate-400" : met ? "text-emerald-700" : "text-slate-800")}>
          {pct === null ? EMPTY_VALUE : formatPct(pct, locale)}
        </span>
      </p>
      <ProgressBar pct={pct} tone="goal" label={pct === null ? tr("chuaNhapSoThucTe", { name: t.name }) : tr("dat", { name: t.name, value: formatPct(pct, locale) })} className="mt-1 h-1" />
    </li>
  );
}

export function TargetsCell({ p }: { p: ProjectSummary }) {
  const tr = useTranslations("components.projects.projectList");
  return (
    <div className="min-w-0">
      <p className={CELL_LABEL}>{tr("chiTieu")}</p>
      {p.targets.length === 0 ? (
        <p className="text-[13px] text-slate-600">{tr("chuaDatChiTieu")}</p>
      ) : (
        <ul className="space-y-2">
          {p.targets.map((t) => (
            <TargetLine key={t.id} t={t} />
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------- Thẻ dự án gọn 2 dòng (OGS-274 — thay bảng kiểu OKRs EXC-1828 + dòng PRJ-01 cho riêng danh sách này) ----------
// Dòng 1: chấm trạng thái báo cáo tuần · tên (bỏ tên khách lặp khi nhóm theo khách, cắt 1 dòng) · nhãn đỏ "Trễ N việc" / cam "Chờ duyệt".
// Dòng 2: việc tiếp theo / mốc gần nhất kèm hạn · thanh tiến độ mảnh · avatar PIC — thiếu phần nào ẩn phần đó; chưa có gì → 1 nút
// "Thêm việc đầu tiên". Mã PRJ, ngày, ngày báo cáo, số nhóm việc, chỉ tiêu chỉ xem trong trang dự án. Bấm thẻ → trang dự án.

const BADGE = "inline-flex h-5 shrink-0 items-center whitespace-nowrap rounded-full px-1.5 text-[11px] font-semibold";

/** Mũi tên nhỏ mở / đóng việc của dự án ngay dưới thẻ (thay nút "Xem N việc"). */
function TasksToggle({ p, open, controls, onToggle }: { p: ProjectSummary; open: boolean; controls: string; onToggle: () => void }) {
  const tr = useTranslations("components.projects.projectList");
  const label = open ? tr("anViec") : p.taskTotal > 0 ? tr("xemViec", { taskTotal: p.taskTotal }) : p.groupCount > 0 ? tr("xemEpic") : tr("themEpic");
  return (
    <button
      type="button"
      data-project-tasks-toggle
      aria-expanded={open}
      aria-controls={controls}
      aria-label={label}
      title={label}
      onClick={onToggle}
      className={cn("relative z-10 -mr-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-200/70 hover:text-slate-800", FOCUS)}
    >
      <ChevronRight size={16} aria-hidden className={cn("transition-transform duration-150 motion-reduce:transition-none", open && "rotate-90")} />
    </button>
  );
}

/** 1 dự án: thẻ 2 dòng; mở mũi tên / "Thêm việc đầu tiên" → nhóm việc + việc ngay dưới thẻ (chưa có nhóm việc → ô tạo nhóm việc rồi thêm việc ngay). */
function ProjectRow({ p, people, openAll, stripCustomer }: { p: ProjectSummary; people: readonly ProjectPerson[]; openAll: boolean; stripCustomer: boolean }) {
  const tlCheckInStatus = useTranslations("common.checkInStatus");
  const tr = useTranslations("components.projects.projectList");
  const [open, setOpen] = useState(openAll && p.groupCount > 0);
  const panelId = useId();
  const statusLabel = tr("trangThaiCheckIn", { statusLabel: tlCheckInStatus(p.status) });
  const shownName = stripCustomer && p.customer ? nameWithoutCustomer(p.name, p.customer.name) : p.name;
  const review = projectReviewCount(p);
  const action = p.nextAction ?? null;
  const empty = p.taskTotal === 0 && !action && !p.nextMilestone;
  const pct = progressPct(p.taskDone, p.taskTotal);
  const canOpen = p.groupCount > 0 || p.canEdit;
  const owner = p.owner && (
    <span title={tr("pic", { name: p.owner.name })} className="relative z-10 ml-auto shrink-0">
      <PersonAvatar person={p.owner} size="sm" />
      <span className="sr-only">{tr("pic", { name: p.owner.name })}</span>
    </span>
  );
  return (
    <li data-project-row={p.id} className="border-b border-slate-100 last:border-b-0">
      <div className={cn("relative flex min-h-[60px] items-center gap-2 py-2 transition-colors hover:bg-slate-50", ROW_X)}>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <ProjectStatusDot status={p.status} label={statusLabel} />
            {p.visibility === "PRIVATE" && (
              <span data-project-private title={tr("riengTuChiNguoiTham")} className="shrink-0 text-slate-500">
                <Lock size={12} aria-hidden />
                <span className="sr-only">{tr("riengTu")}</span>
              </span>
            )}
            <Link
              href={projectHref(p.spaceId, p.id)}
              data-row-link
              title={p.name}
              className={cn(
                "min-w-0 truncate rounded text-[14px] font-semibold leading-5 text-slate-900 after:absolute after:inset-0 after:content-[''] hover:text-blue-700",
                FOCUS,
              )}
            >
              {shownName}
            </Link>
            {p.taskOverdue > 0 && (
              <span data-project-overdue={p.taskOverdue} className={cn(BADGE, "bg-red-50 text-red-700 ring-1 ring-inset ring-red-200")}>
                {tr("treViec", { count: p.taskOverdue })}
              </span>
            )}
            {review > 0 && (
              <span data-project-review={review} title={tr("choDuyetGoiY", { count: review })} className={cn(BADGE, "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200")}>
                {tr("choDuyet")}
              </span>
            )}
          </div>
          <div className="mt-1 flex min-h-5 min-w-0 items-center gap-2 pl-4 text-[12px] leading-[18px] text-slate-600">
            {empty ? (
              p.canEdit ? (
                <button
                  type="button"
                  data-project-add-first-task
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => setOpen((v) => !v)}
                  className={cn("relative z-10 -ml-1 inline-flex h-6 items-center gap-1 rounded-md px-1.5 font-semibold text-blue-700 transition-colors hover:bg-blue-50", FOCUS)}
                >
                  <Plus size={13} aria-hidden />
                  {tr("themViecDauTien")}
                </button>
              ) : (
                owner
              )
            ) : (
              <>
                {action ? <ProjectNextActionText action={action} /> : <span className="flex-1" />}
                {p.taskTotal > 0 && (
                  <span title={tr("daXongViec", { pct })} className="shrink-0">
                    <ProgressBar pct={pct} label={tr("daXongViec", { pct })} className="h-1 w-12 sm:w-16" />
                  </span>
                )}
                {owner}
              </>
            )}
          </div>
        </div>
        {canOpen && !empty && <TasksToggle p={p} open={open} controls={panelId} onToggle={() => setOpen((v) => !v)} />}
      </div>
      {open && (
        <div className={cn("border-t border-slate-100 bg-slate-50/70 py-3", ROW_X)}>
          <ProjectRowTasks id={panelId} projectId={p.id} spaceId={p.spaceId} people={people} />
        </div>
      )}
    </li>
  );
}

/** Thẻ 1 nhóm dự án (theo khách / dịch vụ / người phụ trách / tất cả): đầu nhóm gập được + các thẻ dự án (OGS-274: bỏ hàng tiêu đề cột). */
function ProjectGroupSection({
  groupAttr,
  heading,
  items,
  people,
  openAll,
  stripCustomer = false,
}: {
  /** data-project-group-* để test / e2e tìm nhóm. */
  groupAttr: Record<string, string>;
  heading: ReactNode;
  items: readonly ProjectSummary[];
  people: readonly ProjectPerson[];
  openAll: boolean;
  /** Nhóm theo khách (OGS-274): bỏ tên khách ở đầu tên dự án. */
  stripCustomer?: boolean;
}) {
  const tr = useTranslations("components.projects.projectList");
  const [collapsed, setCollapsed] = useState(false);
  const bodyId = useId();
  const headingId = useId();
  return (
    <section {...groupAttr} aria-labelledby={headingId} className={cn(CARD, "overflow-hidden")}>
      <div className={cn("py-2", ROW_X, !collapsed && "border-b border-slate-200")}>
        <h3 id={headingId} className="min-w-0">
          <button
            type="button"
            aria-expanded={!collapsed}
            aria-controls={bodyId}
            onClick={() => setCollapsed((v) => !v)}
            className="-ml-1.5 inline-flex h-8 max-w-full items-center gap-2 rounded-lg px-1.5 text-[14px] font-semibold text-slate-900 transition-colors hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/60"
          >
            <ChevronDown
              size={16}
              aria-hidden
              className={cn("shrink-0 text-slate-500 transition-transform duration-150 motion-reduce:transition-none", collapsed && "-rotate-90")}
            />
            {heading}
            <span className="shrink-0 font-medium tabular-nums text-slate-500">({items.length})</span>
          </button>
        </h3>
      </div>
      {!collapsed && (
        <div id={bodyId}>
          <ul aria-label={tr("danhSachDuAn")}>
            {items.map((p) => (
              <ProjectRow key={`${p.id}:${openAll}`} p={p} people={people} openAll={openAll} stripCustomer={stripCustomer} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

/** Tiêu đề nhóm Khách hàng / Dịch vụ (OGS-116): tên; "Nội bộ"; "Chưa gắn khách hàng / dịch vụ". */
function RefHeading({ kind, group }: { kind: "customer" | "service"; group: ProjectRefGroup<unknown> }) {
  const tr = useTranslations("components.projects.projectList");
  const Icon = kind === "customer" ? Building2 : Briefcase;
  const label =
    group.ref?.name ??
    (group.key === INTERNAL_KEY ? tr("noiBo") : kind === "customer" ? tr("chuaGanKhachHang") : tr("chuaGanDichVu"));
  return (
    <>
      <Icon size={15} aria-hidden className={cn("shrink-0", group.ref ? "text-slate-600" : "text-slate-400")} />
      <span className={cn("truncate", !group.ref && "text-slate-600")}>{label}</span>
    </>
  );
}

function OwnerHeading({ owner }: { owner: ProjectPerson | null }) {
  const tr = useTranslations("components.projects.projectList");
  return owner ? (
    <>
      <PersonAvatar person={owner} size="sm" />
      <span className="truncate">{owner.name}</span>
    </>
  ) : (
    <>
      <EmptyOptionAvatar className="h-5 w-5" />
      <span className="truncate text-slate-600">{tr("chuaCoNguoiPhuTrach")}</span>
    </>
  );
}

/** Các nhóm theo cách nhóm đang chọn. Không nhóm = 1 danh sách phẳng, giữ thứ tự sắp của server (compareProjects). */
function ProjectGroups({
  projects,
  groupBy,
  people,
  openAll,
  today,
}: {
  projects: readonly ProjectSummary[];
  groupBy: ProjectGroupBy;
  people: readonly ProjectPerson[];
  openAll: boolean;
  today: Ymd;
}) {
  const tr = useTranslations("components.projects.projectList");
  if (groupBy === "pic") {
    return groupProjectsByOwner(projects, today).map((g) => (
      <ProjectGroupSection
        key={g.owner?.id ?? NONE_KEY}
        groupAttr={{ "data-project-group-owner": g.owner?.id ?? NONE_KEY }}
        heading={<OwnerHeading owner={g.owner} />}
        items={g.items}
        people={people}
        openAll={openAll}
      />
    ));
  }
  if (groupBy === "none") {
    return (
      <ProjectGroupSection
        groupAttr={{ "data-project-group-all": "" }}
        heading={
          <>
            <LayoutList size={15} aria-hidden className="shrink-0 text-slate-600" />
            <span className="truncate">{tr("tatCaDuAn")}</span>
          </>
        }
        items={[...projects].sort((a, b) => compareProjects(a, b, today))}
        people={people}
        openAll={openAll}
      />
    );
  }
  const kind = groupBy === "service" ? "service" : "customer";
  const groups = kind === "service" ? groupProjectsByService(projects, today) : groupProjectsByCustomer(projects, today);
  return groups.map((g) => (
    <ProjectGroupSection
      key={g.key}
      groupAttr={{ [`data-project-group-${kind}`]: g.key }}
      heading={<RefHeading kind={kind} group={g} />}
      items={g.items}
      people={people}
      openAll={openAll}
      stripCustomer={kind === "customer" && g.ref !== null}
    />
  ));
}

// Chưa có dữ liệu / Không có kết quả: trạng thái dùng chung (OGS-63 — src/components/screen-state.tsx).
function EmptyState({ data }: { data: ProjectListData }) {
  const tr = useTranslations("components.projects.projectList");
  return (
    <ScreenEmpty
      icon={<FolderKanban size={22} />}
      title={tr("chuaCoDuAnNao")}
      hint={tr("moiDuAnGomVai")}
      action={
        data.canCreate ? (
          <CreateProjectButton spaceId={data.spaceId} currentUserId={data.currentUserId} members={data.members} products={data.products} serviceCategories={data.serviceCategories} primary />
        ) : undefined
      }
    />
  );
}

/**
 * Lựa chọn của các bộ lọc: chỉ người / sản phẩm đang có trong dự án người xem thấy (dự án Riêng tư không được xem đã bị server bỏ nên
 * không lộ người của nó), A→Z, "Chưa có…" cuối. PIC: người phụ trách (đã rời space vẫn lọc được). Tham gia: người tham gia đã lưu — tên lấy
 * từ thành viên space (không có admin), bỏ bot.
 */
function useFilterOptions(projects: readonly ProjectSummary[], members: readonly ProjectPerson[], currentUserId: string) {
  return useMemo(() => {
    const owners = new Map<string, ProjectPerson>();
    const participants = new Map<string, ProjectPerson>();
    const customers = new Map<string, RefOption>();
    const services = new Map<string, RefOption>();
    let hasInternal = false;
    const memberById = new Map(members.map((m) => [m.id, m]));
    for (const p of projects) {
      if (p.owner) owners.set(p.owner.id, p.owner);
      for (const id of p.participantIds) {
        const person = memberById.get(id);
        // G5: ô Tham gia không hiện bot (dự án do bot tạo vẫn có bot trong danh sách người tham gia đã lưu).
        if (person && !person.isAgent) participants.set(id, person);
      }
      if (p.customer) customers.set(p.customer.id, { id: p.customer.id, name: p.customer.name });
      else if (p.isInternal) hasInternal = true;
      if (p.service) services.set(p.service.id, p.service);
    }
    // Ô PIC chọn sẵn người xem → luôn có tên mình trong ô (kể cả khi chưa phụ trách dự án nào) để thấy đang lọc gì và bỏ chọn được.
    const me = memberById.get(currentUserId);
    if (me && !owners.has(me.id)) owners.set(me.id, me);
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "vi");
    return {
      owners: [...owners.values()].sort(byName),
      participants: [...participants.values()].sort(byName),
      customers: [...customers.values()].sort(byName),
      services: [...services.values()].sort(byName),
      hasInternal,
      picIds: new Set(owners.keys()),
      memberIds: new Set(participants.keys()),
      customerIds: new Set([...customers.keys(), ...(hasInternal ? [INTERNAL_KEY] : [])]),
      serviceIds: new Set(services.keys()),
    };
  }, [projects, members, currentUserId]);
}

interface RefOption {
  id: string;
  name: string;
}

interface ProjectListToolbarProps {
  query: ProjectListQuery;
  owners: readonly ProjectPerson[];
  participants: readonly ProjectPerson[];
  customers: readonly RefOption[];
  hasInternal: boolean;
  services: readonly RefOption[];
  onChange: (next: ProjectListQuery) => void;
}

/** Các ô lọc trong ngăn "Bộ lọc" (OGS-100): PIC · Tham gia · Khách hàng · Dịch vụ (OGS-116) · Nhóm theo. "Xóa lọc" ở chân ngăn (FilterPanel). */
function ProjectListFilters({ query, owners, participants, customers, hasInternal, services, onChange }: ProjectListToolbarProps) {
  const tlProjectGroupBy = useTranslations("common.projectGroupBy");
  const tr = useTranslations("components.projects.projectList");
  const groupLabelId = useId();
  return (
    <>
      <MultiSelectFilter
        label="PIC"
        searchPlaceholder={tr("timNguoi")}
        selected={query.pic}
        onChange={(pic) => onChange({ ...query, pic })}
        options={[...owners.map((o) => personOption(o)), { value: NONE_KEY, label: tr("chuaCoNguoiPhuTrach"), leading: <EmptyOptionAvatar /> }]}
      />
      <MultiSelectFilter
        label={tr("thamGia")}
        searchPlaceholder={tr("timNguoi")}
        selected={query.member}
        onChange={(member) => onChange({ ...query, member })}
        options={participants.map((o) => personOption(o))}
      />
      <MultiSelectFilter
        label={tr("khachHang")}
        searchPlaceholder={tr("timKhachHang")}
        selected={query.customer}
        onChange={(customer) => onChange({ ...query, customer })}
        options={[
          ...customers.map((c) => ({ value: c.id, label: c.name })),
          ...(hasInternal ? [{ value: INTERNAL_KEY, label: tr("noiBo") }] : []),
          { value: NONE_KEY, label: tr("chuaGanKhachHang") },
        ]}
      />
      <MultiSelectFilter
        label={tr("dichVu")}
        searchPlaceholder={tr("timDichVu")}
        selected={query.service}
        onChange={(service) => onChange({ ...query, service })}
        options={[...services.map((c) => ({ value: c.id, label: c.name })), { value: NONE_KEY, label: tr("chuaGanDichVu") }]}
      />
      <span className="inline-flex items-center gap-1.5">
        <span id={groupLabelId} className="text-[13px] font-medium text-slate-600">
          {tr("nhomTheo")}
        </span>
        <span className="w-[170px]">
          <CustomSelect
            size="sm"
            aria-labelledby={groupLabelId}
            value={query.groupBy}
            onChange={(v) => onChange({ ...query, groupBy: PROJECT_GROUP_BYS.find((g) => g === v) ?? "customer" })}
            options={PROJECT_GROUP_BYS.map((g) => ({ value: g, label: tlProjectGroupBy(g) }))}
          />
        </span>
      </span>
    </>
  );
}

/**
 * Lọc / nhóm của danh sách trên URL (useUrlState — OGS-63): đọc URL đang có (Back / Forward không lấy lại bộ lọc cũ của trang trong
 * cache), đổi thì thay URL tại chỗ (không tải lại dữ liệu, không thêm bước lịch sử).
 */
function useListQuery(allowed: ProjectListAllowed, defaultPic: string) {
  const { picIds, memberIds, customerIds, serviceIds } = allowed;
  const codec = useMemo(
    () => projectListCodec({ picIds, memberIds, customerIds, serviceIds }, defaultPic),
    [picIds, memberIds, customerIds, serviceIds, defaultPic],
  );
  return useUrlState<ProjectListQuery>(codec);
}

/** Làm mới danh sách ở client + cờ số liệu cũ khi tải lại lỗi (OGS-63). */
interface ListSync {
  /** Lần tải thành công cuối khi lần tải lại gần nhất lỗi; null = số đang hiện là mới. */
  staleAt: number | null;
  refreshing: boolean;
  refresh: () => void;
}

/**
 * Danh sách dựng sẵn ở máy chủ (`data`); nút Làm mới / Thử lại tải lại bằng server action ở client (useSeededSync): mất mạng → giữ số
 * cũ + cờ "Số liệu cũ – cập nhật lúc hh:mm"; máy chủ từ chối → "Không có quyền" (không hiện tên dự án).
 */
export function ProjectList({ data: seed }: { data: ProjectListData }) {
  const tr = useTranslations("components.projects.projectList");
  const sync = useSeededSync(seed, () => listProjects({ spaceId: seed.spaceId }), tr("khongTaiDuocDanhSach"));
  if (sync.forbidden !== null) return <ProjectsNotice title={tr("khongMoDuocDanhSach")} message={sync.forbidden} />;
  if (!sync.data) {
    return <ScreenError title={tr("khongTaiDuocDanhSach")} message={sync.errorMessage ?? undefined} onRetry={sync.refresh} retrying={sync.loading} />;
  }
  const listSync: ListSync = { staleAt: sync.failed ? sync.lastSuccessAt : null, refreshing: sync.loading, refresh: sync.refresh };
  return <ProjectListView data={sync.data} sync={listSync} />;
}

function ProjectListView({ data, sync }: { data: ProjectListData; sync: ListSync }) {
  const tr = useTranslations("components.projects.projectList");
  const [openAll, setOpenAll] = useState(false);
  const [filterOpen, setFilterOpen] = useState(false);
  const [dialog, setDialog] = useState<"create" | "template" | null>(null);
  const filterPanelId = useId();
  const [version, setVersion] = useState(0);
  // Sửa / thêm việc ngay trên danh sách (hạn, trạng thái…) hoặc đóng side panel → nạp lại việc của dòng đang mở VÀ danh sách, để
  // nhãn "Trễ N việc", việc tiếp theo và thứ tự trễ → chờ duyệt → còn lại cập nhật ngay, không phải tải lại trang (OGS-274).
  const refreshList = sync.refresh;
  const reloadTasks = useCallback(() => {
    setVersion((v) => v + 1);
    refreshList();
  }, [refreshList]);
  const options = useFilterOptions(data.projects, data.members, data.currentUserId);
  // OGS-100: CEO / Admin hệ thống mặc định "Tất cả"; người khác mặc định "Của tôi" (ô PIC chọn sẵn chính mình).
  const defaultPic = defaultPicId(data.currentUserId, !!data.picAllByDefault);
  const [query, setQuery] = useListQuery(options, defaultPic);
  // ↑ ↓ chuyển giữa các dự án (máy tính — OGS-74), Enter mở dự án.
  const listRef = useRef<HTMLDivElement>(null);
  useLinkRowNav(listRef);
  const staleNotice = sync.staleAt !== null && <StaleDataNotice updatedAt={sync.staleAt} onRetry={sync.refresh} retrying={sync.refreshing} />;
  const dialogs = (
    <>
      {dialog === "create" && (
        <CreateProjectDialog
          spaceId={data.spaceId}
          currentUserId={data.currentUserId}
          members={data.members}
          products={data.products}
          serviceCategories={data.serviceCategories}
          onClose={() => setDialog(null)}
        />
      )}
      {dialog === "template" && <ApplyTemplateDialog currentSpaceId={data.spaceId} onClose={() => setDialog(null)} />}
    </>
  );
  if (data.projects.length === 0) {
    return (
      <div className="space-y-3">
        {staleNotice}
        <EmptyState data={data} />
      </div>
    );
  }
  const today = vnToday();
  // "Của tôi" mặc định mà rỗng → hiện tất cả kèm dòng nhắc (OGS-100), không còn trang trống.
  const { query: shownQuery, widened } = effectiveProjectQuery(data.projects, query, defaultPic);
  const shown = filterProjects(data.projects, shownQuery);
  const filtered = hasProjectFilter(shownQuery);
  const filterCount = projectFilterCount(shownQuery);
  const OpenAllIcon = openAll ? ChevronsDownUp : ChevronsUpDown;
  const clearFilters = () => {
    setQuery({ ...shownQuery, pic: [], member: [], customer: [], service: [] });
  };
  const moreItems = (): OverflowMenuItem[] => [
    { key: "tasks", label: openAll ? tr("thuGonViec") : tr("xemViecTatCaDu"), icon: <OpenAllIcon size={15} />, onSelect: () => setOpenAll((v) => !v) },
    { key: "refresh", label: sync.refreshing ? tr("dangLamMoi") : tr("lamMoi"), icon: <RefreshCw size={15} />, onSelect: sync.refresh, disabled: sync.refreshing },
  ];
  return (
    <TaskPanelProvider onClose={reloadTasks}>
      <TasksReloadContext.Provider value={version}>
        <TaskEditedContext.Provider value={reloadTasks}>
          <div ref={listRef} data-project-list className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate text-[16px] font-semibold text-[var(--os-ink)]">
                  {tr("projects")}
                  <span className="font-normal tabular-nums text-slate-500">
                    · {filtered ? `${shown.length}/${data.projects.length}` : data.projects.length}
                  </span>
                </h2>
                <p className="mt-0.5 hidden truncate text-[13px] text-slate-600 md:block">{tr("cacSuKienChienDich")}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <FilterButton open={filterOpen} count={filterCount} onToggle={() => setFilterOpen((v) => !v)} controls={filterPanelId} />
                {/* Máy tính: 1 nút chính "Tạo dự án" + "⋯". Điện thoại: 1 nút "+" (Tạo dự án / Áp mẫu quy trình) + "⋯". */}
                {data.canCreate && (
                  <CreateProjectButton
                    spaceId={data.spaceId}
                    currentUserId={data.currentUserId}
                    members={data.members}
                    products={data.products}
                    serviceCategories={data.serviceCategories}
                    primary
                    className="hidden md:inline-flex"
                  />
                )}
                {(data.canCreate || data.canApplyTemplate) && (
                  <span className="md:hidden">
                    <OverflowMenu
                      label={tr("taoMoi")}
                      trigger={<Plus size={20} aria-hidden />}
                      triggerVariant="primary"
                      triggerClassName="!w-11 !px-0"
                      items={[
                        { key: "create", label: tr("taoDuAn"), icon: <Plus size={15} />, onSelect: () => setDialog("create"), hidden: !data.canCreate },
                        { key: "template", label: tr("apMauQuyTrinh"), icon: <ClipboardList size={15} />, onSelect: () => setDialog("template"), hidden: !data.canApplyTemplate },
                      ]}
                    />
                  </span>
                )}
                {/* OGS-131: Clients — "Áp mẫu quy trình" hiện thẳng trên máy tính (nhân viên dễ thấy), không giấu trong "⋯". */}
                {data.canApplyTemplate && (
                  <span className="hidden md:inline-flex">
                    <ApplyTemplateButton />
                  </span>
                )}
                <span className="hidden md:inline-flex">
                  <OverflowMenu items={moreItems()} />
                </span>
                <span className="md:hidden">
                  <OverflowMenu items={moreItems()} />
                </span>
              </div>
            </div>
            <FilterPanel id={filterPanelId} open={filterOpen} count={filterCount} onClose={() => setFilterOpen(false)} onClear={clearFilters}>
              <ProjectListFilters
                query={shownQuery}
                owners={options.owners}
                participants={options.participants}
                customers={options.customers}
                hasInternal={options.hasInternal}
                services={options.services}
                onChange={setQuery}
              />
            </FilterPanel>
            {widened && (
              <p data-project-mine-empty role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
                {tr("chuaPhuTrachDangHienTatCa")}
              </p>
            )}
            {staleNotice}
            {shown.length === 0 ? (
              <ScreenNoResults hint={tr("khongCoDuAnKhop")} onClear={clearFilters} />
            ) : (
              <ProjectGroups projects={shown} groupBy={shownQuery.groupBy} people={data.assignees} openAll={openAll} today={today} />
            )}
          </div>
          {dialogs}
        </TaskEditedContext.Provider>
      </TasksReloadContext.Provider>
    </TaskPanelProvider>
  );
}
