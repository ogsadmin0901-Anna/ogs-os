"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { getBreadcrumbLabel, type BreadcrumbKind } from "@/actions/breadcrumb";

// Map (không phải object) → segment kiểu "constructor" / "toString" không trúng thuộc tính prototype.
const ROUTE_LABELS = new Map<string, string>(
  Object.entries({
    bugs: "Bugs",
    "test-cases": "Test Cases",
    quality: "Quality",
    activity: "Activity",
    workflow: "Workflow",
    users: "Users",
    products: "Product line",
    notifications: "Notifications",
    profile: "Profile",
    goals: "Goals",
    workItems: "Stories",
    backlog: "Backlog",
    timeline: "Timeline",
    // Dự án trong space (docs/superpowers/specs/2026-11-05-space-projects-design.md)
    projects: "Projects",
    spaces: "Spaces",
    chat: "Chat",
    tasks: "Tasks",
    "work-items": "Work Items",
    sprints: "Sprints",
    settings: "Settings",
    board: "Board",
    sheets: "Sheets",
    releases: "Releases",
    new: "New",
    send: "Send",
    files: "Files",
    fields: "Fields",
    layout: "Layout",
    "work-types": "Work Types",
    // CRM (khách hàng là trung tâm — docs/crm-sales/DESIGN.md)
    "pipeline-stages": "Pipeline Stages",
    "customer-stages": "Stage khách hàng",
    "customer-kanban": "Kanban khách hàng",
    "customer-fields": "Customer Fields",
    "customer-groups": "Nhóm khách hàng",
    "lead-sources": "Nguồn lead",
    customers: "Khách hàng",
    campaigns: "Chiến dịch",
    "campaign-reasons": "Lý do thất bại",
    pipeline: "Pipeline",
    dashboard: "Dashboard",
    calendar: "Calendar",
    edit: "Sửa",
    feedback: "Discovery",
    // Màn Agent Control (/agents/live) — /agents không có trang riêng (GLOBAL_SCOPE.noPage).
    live: "Agent Control",
  }),
);

/** Nhãn khi không lấy được tên thật (không có quyền / không tồn tại / lỗi mạng) — thay chữ "Detail" cũ. */
const FALLBACK_LABEL = "Chi tiết";
const SPACE_FALLBACK_LABEL = "Space";
/** Server chỉ nhận id 1–40 ký tự (src/actions/breadcrumb.ts). */
const MAX_ID_LENGTH = 40;
/** Segment lạ dài hơn mức này coi là id → nhãn trung tính thay vì viết hoa chuỗi id. */
const ID_LIKE_LENGTH = 20;

interface EntityRef {
  kind: BreadcrumbKind;
  id: string;
  spaceId?: string;
}

/** 1 cấp đường dẫn — chữ cố định hoặc thực thể cần lấy nhãn. `href` null = cấp không có trang riêng (không làm link). */
type Crumb = { path: string; href: string | null } & ({ text: string } | { ref: EntityRef });

/** Phạm vi đường dẫn (từ gốc, hoặc sau /spaces/[spaceId]): segment ngay sau `parents` là id thực thể loại tương ứng. */
interface Scope {
  // Khoá = đường dẫn tương đối; có thể dùng dấu sao thay cho 1 segment id (vd "projects/<sao>/items").
  parents: ReadonlyMap<string, BreadcrumbKind>;
  noPage: ReadonlySet<string>;
  /** Chữ riêng của 1 segment theo đường dẫn (thắng ROUTE_LABELS). */
  texts?: ReadonlyMap<string, string>;
}

const SPACE_SCOPE: Scope = {
  parents: new Map<string, BreadcrumbKind>([
    ["customers", "customer"],
    ["campaigns", "campaign"],
    ["work-items", "workItem"],
    ["sheets", "sheet"],
    ["releases", "release"],
    ["projects", "project"],
  ]),
  noPage: new Set(["work-items"]),
};

const GLOBAL_SCOPE: Scope = {
  parents: new Map<string, BreadcrumbKind>([
    ["goals", "goal"],
    ["bugs", "bug"],
    ["test-cases", "testCase"],
    ["test-cases/files", "testCase"],
  ]),
  noPage: new Set(["test-cases/files", "agents"]),
};

// ── Cache nhãn phía client theo id, sống suốt phiên đăng nhập ─────────────────────────────────────────────
// key → nhãn | null (không có quyền / không tồn tại); chưa có key = chưa nạp. Xoá khi layout dashboard unmount
// (đăng xuất → /login) để người đăng nhập sau trên cùng tab không thấy nhãn của người trước.
const labels = new Map<string, string | null>();
const inflight = new Set<string>();
const failed = new Set<string>(); // lỗi mạng / server: tạm hiện nhãn trung tính, lần hiển thị sau thử lại
const listeners = new Set<() => void>();
let version = 0;
let generation = 0;

function refKey(ref: EntityRef): string {
  return `${ref.kind}:${ref.spaceId ?? ""}:${ref.id}`;
}

function setLabel(key: string, label: string | null): void {
  labels.set(key, label);
  version += 1;
  listeners.forEach((notify) => notify());
}

function settle(gen: number, key: string, label: string | null, ok: boolean): void {
  if (gen !== generation) return; // cache đã bị xoá (đăng xuất) trong lúc chờ → bỏ kết quả cũ
  inflight.delete(key);
  if (ok) failed.delete(key);
  else failed.add(key);
  setLabel(key, label);
}

function requestLabel(ref: EntityRef): void {
  const key = refKey(ref);
  if (inflight.has(key) || (labels.has(key) && !failed.has(key))) return;
  const gen = generation;
  inflight.add(key);
  getBreadcrumbLabel(ref.kind, ref.id, ref.spaceId).then(
    (label) => settle(gen, key, label, true),
    () => settle(gen, key, null, false),
  );
}

function clearLabels(): void {
  generation += 1;
  labels.clear();
  inflight.clear();
  failed.clear();
}

let clearTimer: ReturnType<typeof setTimeout> | null = null;

/** Layout dashboard unmount thật (đăng xuất) → xoá cache. Hoãn 1 tick: StrictMode (dev) unmount rồi mount lại ngay → huỷ. */
function useClearLabelsOnUnmount(): void {
  useEffect(() => {
    if (clearTimer) clearTimeout(clearTimer);
    clearTimer = null;
    return () => {
      clearTimer = setTimeout(clearLabels, 0);
    };
  }, []);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const getVersion = () => version;
const getServerVersion = () => 0;

/** undefined = đang tải; null = không có nhãn. */
function readLabel(ref: EntityRef): string | null | undefined {
  return labels.get(refKey(ref));
}

/** Nạp nhãn còn thiếu cho `refs` và render lại khi có nhãn mới. */
function useEntityLabels(refs: readonly EntityRef[]): typeof readLabel {
  useSyncExternalStore(subscribe, getVersion, getServerVersion);
  useEffect(() => {
    refs.forEach(requestLabel);
  }, [refs]);
  return readLabel;
}

/** Trang goal đổi tên (goal-detail-view phát "goal-title-changed") → breadcrumb cập nhật ngay. */
function useGoalRenameSync(): void {
  useEffect(() => {
    const onRenamed = (e: Event) => {
      const detail = (e as CustomEvent<{ id?: unknown; title?: unknown }>).detail;
      if (typeof detail?.id !== "string" || typeof detail.title !== "string" || !detail.title.trim()) return;
      setLabel(refKey({ kind: "goal", id: detail.id }), detail.title.trim());
    };
    window.addEventListener("goal-title-changed", onRenamed);
    return () => window.removeEventListener("goal-title-changed", onRenamed);
  }, []);
}

// ── Dựng crumb từ pathname ─────────────────────────────────────────────────────────────────────────────────
// Space: Spaces › <tên space> › <trang con…>. Ngoài space: <Trang> › <trang con…>.
function buildCrumbs(pathname: string): Crumb[] {
  const segments = pathname.split("/").filter(Boolean);
  // /spaces/new là trang tạo space, không phải space id.
  const spaceId = segments[0] === "spaces" && segments[1] && !ROUTE_LABELS.has(segments[1]) ? segments[1] : null;
  if (!spaceId) return scopeCrumbs(segments, "", GLOBAL_SCOPE);
  const base = `/spaces/${spaceId}`;
  return [
    { path: "/spaces", href: "/spaces", text: "Spaces" },
    { path: base, href: base, ref: { kind: "space", id: spaceId } },
    ...scopeCrumbs(segments.slice(2), base, SPACE_SCOPE, spaceId),
  ];
}

function scopeCrumbs(segments: string[], base: string, scope: Scope, spaceId?: string): Crumb[] {
  return segments.map((seg, i) => {
    const rel = segments.slice(0, i + 1).join("/");
    const path = `${base}/${rel}`;
    const parent = segments.slice(0, i).join("/");
    const href = scope.noPage.has(rel) || scope.noPage.has(wild(rel)) ? null : path;
    const kind = scope.parents.get(parent) ?? scope.parents.get(wild(parent));
    if (kind && isEntityId(seg)) return { path, href, ref: { kind, id: seg, spaceId } };
    // Khớp đúng đường dẫn trước (vd "marketing/fetch" — "fetch" không phải id), rồi mới khớp mẫu có `*`.
    return { path, href, text: scope.texts?.get(rel) ?? scope.texts?.get(wild(rel)) ?? segmentText(seg) };
  });
}

/** Đường dẫn tương đối với mọi segment id thay bằng `*` (để khớp khoá có `*` của Scope). */
function wild(rel: string): string {
  return rel
    .split("/")
    .map((s) => (s && isEntityId(s) ? "*" : s))
    .join("/");
}

function isEntityId(seg: string): boolean {
  return seg.length <= MAX_ID_LENGTH && !ROUTE_LABELS.has(seg);
}

function segmentText(seg: string): string {
  const known = ROUTE_LABELS.get(seg);
  if (known) return known;
  return seg.length > ID_LIKE_LENGTH ? FALLBACK_LABEL : seg.charAt(0).toUpperCase() + seg.slice(1);
}

/** undefined = đang tải nhãn thực thể. */
function crumbLabel(crumb: Crumb, read: typeof readLabel): string | undefined {
  if (!("ref" in crumb)) return crumb.text;
  const label = read(crumb.ref);
  if (label === undefined) return undefined;
  return label ?? (crumb.ref.kind === "space" ? SPACE_FALLBACK_LABEL : FALLBACK_LABEL);
}

export function Breadcrumb() {
  const pathname = usePathname();
  const crumbs = useMemo(
    // Trang chủ + khu vực chat tự có header riêng → không hiển thị breadcrumb
    // (chat từng kéo nội dung đè lên breadcrumb gây chữ chồng lệch).
    () => (pathname === "/" || pathname.startsWith("/chat") ? [] : buildCrumbs(pathname)),
    [pathname],
  );
  const refs = useMemo(() => crumbs.flatMap((c) => ("ref" in c ? [c.ref] : [])), [crumbs]);
  const read = useEntityLabels(refs);
  useGoalRenameSync();
  useClearLabelsOnUnmount();

  if (crumbs.length === 0) return null;

  return (
    <nav aria-label="Breadcrumb" className="mb-4 text-[12px]">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {crumbs.map((crumb, i) => (
          <li key={crumb.path} className="flex min-w-0 items-center gap-1.5">
            {i > 0 && <Chevron />}
            <CrumbItem href={crumb.href} label={crumbLabel(crumb, read)} current={i === crumbs.length - 1} />
          </li>
        ))}
      </ol>
    </nav>
  );
}

function CrumbItem({ href, label, current }: { href: string | null; label: string | undefined; current: boolean }) {
  const content = label ?? <LabelSkeleton />;
  if (current) {
    return (
      <span aria-current="page" title={label} className="block max-w-[240px] truncate font-medium text-slate-700 sm:max-w-[420px]">
        {content}
      </span>
    );
  }
  if (!href) {
    return (
      <span title={label} className="block max-w-[180px] truncate text-slate-500 sm:max-w-[280px]">
        {content}
      </span>
    );
  }
  return (
    <Link
      href={href}
      title={label}
      className="block max-w-[180px] truncate rounded-sm text-slate-500 transition-colors hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 sm:max-w-[280px]"
    >
      {content}
    </Link>
  );
}

/** Đang tải tên thực thể: thanh xám trung tính (không hiện chữ "Detail"). */
function LabelSkeleton() {
  return (
    <>
      <span aria-hidden="true" className="inline-block h-3 w-16 animate-pulse rounded bg-slate-200 align-middle motion-reduce:animate-none" />
      <span className="sr-only">Đang tải…</span>
    </>
  );
}

function Chevron() {
  return (
    <svg aria-hidden="true" width="12" height="12" viewBox="0 0 16 16" fill="none" className="shrink-0 text-slate-300">
      <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
