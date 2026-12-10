"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ArrowLeft } from "lucide-react";
import { useBranding } from "@/components/branding/branding-provider";
import { getBreadcrumbLabel, getCustomerContextTrail, type BreadcrumbKind, type CustomerContextTrail } from "@/actions/breadcrumb";
import {
  EMPTY_TRAIL,
  backAction,
  fromContextTarget,
  originList,
  parseFromParam,
  rememberedList,
  visitUrl,
  type NavTrail,
} from "@/lib/nav-trail-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { cn } from "@/lib/utils";

// OGS-63: breadcrumb theo ĐƯỜNG ĐI THẬT trong phiên (src/lib/nav-trail-model.ts):
//  - Cấp danh sách (Khách hàng, Projects) trỏ về đúng URL đã lọc lần cuối + nhãn ngắn ("Khách hàng · Có deal mở").
//  - Mở bản ghi từ 1 danh sách không phải cấp cha theo URL (vd Việc của tôi → task) → "Việc của tôi · … › Task".
//  - ?from=<mã khách> trên trang dự án / task → "Khách › Dự án › Task" (máy chủ kiểm quyền từng cấp — getCustomerContextTrail).
//  - Cấp không có quyền / không tồn tại → BỎ khỏi breadcrumb (không hiện "Chi tiết" thay tên).
//  - Nút "Quay lại" trên trang chi tiết: có trang trước trong ứng dụng → quay lại; mở bằng link trực tiếp → danh sách mặc định của khu.
//  - Back về danh sách → cố gắng trả vị trí cuộn cũ (khung <main>).

// Map (không phải object) → segment kiểu "constructor" / "toString" không trúng thuộc tính prototype.
const ROUTE_LABELS = (t: Translate) => (new Map<string, string>(
  Object.entries({
    bugs: t("loi"),
    "test-cases": t("kichBanKiemThu"),
    quality: t("chatLuong"),
    activity: t("hoatDong"),
    workflow: t("quyTrinh"),
    users: t("nguoiDung"),
    products: t("dongSanPham"),
    notifications: t("thongBao"),
    profile: t("hoSoCaNhan"),
    goals: t("mucTieu"),
    workItems: t("yeuCau"),
    backlog: t("viecChuaXep"),
    timeline: t("dongThoiGian"),
    // Tab / trang con còn thiếu nhãn tiếng Việt (OGS-100 — không còn "Workload", "Search"… viết hoa từ URL).
    workload: t("khoiLuongViec"),
    discovery: t("khamPha"),
    roadmap: t("loTrinh"),
    search: t("timKiem"),
    spec: t("dacTa"),
    "customer-kanban": t("khachHang"),
    "customer-import": t("nhapKhach"),
    "service-categories": t("nhomDichVu"),
    industries: t("nganhHang"),
    partners: t("doiTac"),
    "profile-statuses": t("trangThaiHoSo"),
    roles: t("vaiTro"),
    enterprise: t("doanhNghiep"),
    menu: t("menu"),
    // Dự án trong space (docs/superpowers/specs/2026-11-05-space-projects-design.md)
    projects: t("duAn"),
    spaces: t("spaces"),
    chat: t("chat"),
    tasks: t("viec"),
    "work-items": t("viec"),
    sprints: t("sprint"),
    settings: t("caiDat"),
    board: t("bang"),
    sheets: t("bangTinh"),
    releases: t("banPhatHanh"),
    new: t("moi"),
    send: t("gui"),
    files: t("tep"),
    fields: t("truong"),
    layout: t("boCuc"),
    "work-types": t("loaiViec"),
    // CRM (khách hàng là trung tâm — docs/crm-sales/DESIGN.md)
    "pipeline-stages": t("giaiDoanBanHang"),
    "customer-stages": t("stageKhachHang"),
    "customer-fields": t("truongKhachHang"),
    "customer-groups": t("nhomKhachHang"),
    "lead-sources": t("nguonLead"),
    customers: t("khachHang"),
    campaigns: t("chienDich"),
    "campaign-reasons": t("lyDoThatBai"),
    pipeline: t("pheuBanHang"),
    dashboard: t("bangTongQuan"),
    calendar: t("lich"),
    edit: t("sua"),
    feedback: t("khamPha"),
    // Màn Agent Control (/agents/live) — /agents không có trang riêng (GLOBAL_SCOPE.noPage).
    live: t("dieuPhoiAgent"),
    // Mục sidebar 01–09 (OGS-71) — trang trống / "Sắp có".
    crm: t("khachHangCRM"),
    commerce: "Commerce Operations",
    // Tên tab Commerce (OGS-81), giữ nguyên ở 2 ngôn ngữ như bộ chữ Commerce. i18n-ignore
    ads: "Media Ads",
    finance: t("baoCaoTaiChinh"),
    "data-hub": "Data Hub",
    "company-hub": "Company Hub",
  }),
));

/** Segment lạ dạng id (không có loại thực thể) — nhãn trung tính thay vì viết hoa chuỗi id. */
const FALLBACK_LABEL = (t: Translate) => (t("chiTiet"));
/** Server chỉ nhận id 1–40 ký tự (src/actions/breadcrumb.ts). */
const MAX_ID_LENGTH = 40;
/** Segment lạ dài hơn mức này coi là id → nhãn trung tính thay vì viết hoa chuỗi id. */
const ID_LIKE_LENGTH = 20;

interface EntityRef {
  kind: BreadcrumbKind;
  id: string;
  spaceId?: string;
}

/**
 * 1 cấp đường dẫn — chữ cố định, thực thể cần lấy nhãn, hoặc cấp bối cảnh đang chờ máy chủ (`pending`). `href` null = cấp không có trang
 * riêng (không làm link).
 */
type Crumb = { path: string; href: string | null } & ({ text: string } | { ref: EntityRef } | { pending: true });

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
  // Company Hub (OGS-99): /company-hub/<tab>/<id> — cấp <tab> không có trang riêng (danh sách là /company-hub?tab=…); tên tab giữ như
  // nhãn tab của Hub (cùng chữ ở 2 ngôn ngữ). i18n-ignore
  noPage: new Set(["test-cases/files", "agents", "company-hub/info", "company-hub/templates", "company-hub/training", "company-hub/market"]),
  texts: new Map([
    ["company-hub/info", "Company Info"],
    ["company-hub/templates", "Templates & SOP"],
    ["company-hub/training", "Training & Reference"],
    ["company-hub/market", "Market Update"],
  ]),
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
  contexts.clear();
  contextInflight.clear();
  trail = EMPTY_TRAIL;
  scrollTops.clear();
}

// ── Bối cảnh "từ khách" (?from=) — cache theo khoá, như nhãn ─────────────────────────────────────────────────────────
const contexts = new Map<string, CustomerContextTrail | null>();
const contextInflight = new Set<string>();

function requestContext(key: string, from: string, target: NonNullable<ReturnType<typeof fromContextTarget>>): void {
  if (contexts.has(key) || contextInflight.has(key)) return;
  const gen = generation;
  contextInflight.add(key);
  getCustomerContextTrail(from, target.kind, target.id, target.spaceId).then(
    (ctx) => settleContext(gen, key, ctx),
    () => settleContext(gen, key, null),
  );
}

function settleContext(gen: number, key: string, ctx: CustomerContextTrail | null): void {
  if (gen !== generation) return;
  contextInflight.delete(key);
  contexts.set(key, ctx);
  version += 1;
  listeners.forEach((notify) => notify());
}

// ── Đường đi trong phiên + vị trí cuộn (chỉ bộ nhớ trang, không lưu xuống máy) ────────────────────────────────────────
let trail: NavTrail = EMPTY_TRAIL;
const scrollTops = new Map<string, number>();
let currentUrl = "";

function scrollBox(): HTMLElement | null {
  return document.querySelector("main");
}

/** URL hiện tại của trình duyệt, cùng dạng với URL ghi vào đường đi (search mã hoá như useSearchParams().toString()). */
function locationUrl(): string {
  const search = new URLSearchParams(window.location.search).toString();
  return search ? `${window.location.pathname}?${search}` : window.location.pathname;
}

/** Ghi URL mới vào đường đi; Back về 1 trang đã nhớ vị trí cuộn → cuộn lại (chờ nội dung đủ cao, tối đa ~1,5 giây). */
function recordVisit(url: string): void {
  const result = visitUrl(trail, url);
  currentUrl = url;
  if (result.trail === trail) return;
  trail = result.trail;
  version += 1;
  listeners.forEach((notify) => notify());
  const saved = scrollTops.get(url);
  if (result.move !== "pop" || saved === undefined || saved <= 0) return;
  let frames = 0;
  const restore = () => {
    const box = scrollBox();
    if (!box || currentUrl !== url) return;
    if (box.scrollHeight - box.clientHeight >= saved || frames > 90) {
      box.scrollTop = saved;
      return;
    }
    frames += 1;
    requestAnimationFrame(restore);
  };
  requestAnimationFrame(restore);
}

/** Theo dõi URL (cả đổi lọc bằng replaceState) + vị trí cuộn của khung <main>. */
function useNavTrail(pathname: string, search: string): NavTrail {
  useSyncExternalStore(subscribe, getVersion, getServerVersion);
  const url = search ? `${pathname}?${search}` : pathname;
  useEffect(() => {
    recordVisit(url);
  }, [url]);
  useEffect(() => {
    const box = scrollBox();
    if (!box) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        // Trình duyệt đã sang URL mới mà đường đi chưa ghi (Next cuộn trang mới về đầu) → bỏ, không ghi đè vị trí của trang cũ.
        if (currentUrl && locationUrl() === currentUrl) scrollTops.set(currentUrl, box.scrollTop);
      });
    };
    box.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      box.removeEventListener("scroll", onScroll);
      if (frame) cancelAnimationFrame(frame);
    };
  }, []);
  return trail;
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
function buildCrumbs(t: Translate, pathname: string): Crumb[] {
  const segments = pathname.split("/").filter(Boolean);
  // /spaces/new là trang tạo space, không phải space id.
  const spaceId = segments[0] === "spaces" && segments[1] && !ROUTE_LABELS(t).has(segments[1]) ? segments[1] : null;
  if (!spaceId) return scopeCrumbs(t, segments, "", GLOBAL_SCOPE);
  const base = `/spaces/${spaceId}`;
  return [
    { path: "/spaces", href: "/spaces", text: t("spaces") },
    { path: base, href: base, ref: { kind: "space", id: spaceId } },
    ...scopeCrumbs(t, segments.slice(2), base, SPACE_SCOPE, spaceId),
  ];
}

function scopeCrumbs(t: Translate, segments: string[], base: string, scope: Scope, spaceId?: string): Crumb[] {
  return segments.map((seg, i) => {
    const rel = segments.slice(0, i + 1).join("/");
    const path = `${base}/${rel}`;
    const parent = segments.slice(0, i).join("/");
    const href = scope.noPage.has(rel) || scope.noPage.has(wild(t, rel)) ? null : path;
    const kind = scope.parents.get(parent) ?? scope.parents.get(wild(t, parent));
    if (kind && isEntityId(t, seg)) return { path, href, ref: { kind, id: seg, spaceId } };
    // Khớp đúng đường dẫn trước (vd "marketing/fetch" — "fetch" không phải id), rồi mới khớp mẫu có `*`.
    return { path, href, text: scope.texts?.get(rel) ?? scope.texts?.get(wild(t, rel)) ?? segmentText(t, seg) };
  });
}

/** Đường dẫn tương đối với mọi segment id thay bằng `*` (để khớp khoá có `*` của Scope). */
function wild(t: Translate, rel: string): string {
  return rel
    .split("/")
    .map((s) => (s && isEntityId(t, s) ? "*" : s))
    .join("/");
}

function isEntityId(t: Translate, seg: string): boolean {
  return seg.length <= MAX_ID_LENGTH && !ROUTE_LABELS(t).has(seg);
}

function segmentText(t: Translate, seg: string): string {
  const known = ROUTE_LABELS(t).get(seg);
  if (known) return known;
  return seg.length > ID_LIKE_LENGTH ? FALLBACK_LABEL(t) : seg.charAt(0).toUpperCase() + seg.slice(1);
}

/** undefined = đang tải nhãn; null = không có quyền / không tồn tại / lỗi → BỎ cấp này (OGS-63). */
function crumbLabel(crumb: Crumb, read: typeof readLabel): string | null | undefined {
  if ("pending" in crumb) return undefined;
  if ("text" in crumb) return crumb.text;
  return read(crumb.ref);
}

/** Trang chi tiết 1 bản ghi: cấp cuối theo URL là thực thể (không phải trang space). */
function isRecordPage(crumbs: readonly Crumb[]): boolean {
  const last = crumbs[crumbs.length - 1];
  return !!last && "ref" in last && last.ref.kind !== "space";
}

/** Nút Quay lại khi mở bằng link trực tiếp: cấp có trang gần nhất phía trên theo URL — danh sách MẶC ĐỊNH của khu (không kèm lọc). */
function defaultBackHref(crumbs: readonly Crumb[]): string | null {
  if (!isRecordPage(crumbs)) return null;
  for (let i = crumbs.length - 2; i >= 0; i -= 1) if (crumbs[i].href) return crumbs[i].href;
  return null;
}

/** Nhãn cấp danh sách theo ngôn ngữ (tên danh sách dịch theo mã; phần bộ lọc giữ như model trả). */
function listLabel(t: Translate, list: { routeId: string; filter: string | null }): string {
  const name = t(`danhSach.${list.routeId}`);
  return list.filter ? `${name} · ${list.filter}` : name;
}

/** Cấp danh sách theo URL (Khách hàng, Dự án) → URL đã lọc lần cuối trong phiên + nhãn ngắn. */
function withRememberedLists(t: Translate, crumbs: readonly Crumb[], current: NavTrail): Crumb[] {
  return crumbs.map((c) => {
    if (!("text" in c) || !c.href) return c;
    const list = rememberedList(current, c.path);
    return list ? { path: c.path, href: list.href, text: listLabel(t, list) } : c;
  });
}

/**
 * Chuỗi cấp hiện ra: (1) ?from= khách hợp lệ → Khách › Dự án › trang này; (2) mở bản ghi từ 1 danh sách không phải cấp cha theo URL →
 * Danh sách đã lọc › trang này; (3) còn lại theo URL, cấp danh sách mang URL đã lọc. `context` undefined = đang hỏi máy chủ.
 */
function trailCrumbs(
  t: Translate,
  base: readonly Crumb[],
  pathname: string,
  current: NavTrail,
  context: CustomerContextTrail | null | undefined,
): Crumb[] {
  const last = base[base.length - 1];
  if (!last) return [];
  if (context === undefined) return [{ path: "__context", href: null, pending: true }, last];
  if (context?.customer) {
    const { customer, project } = context;
    const head: Crumb[] = [{ path: `__customer:${customer.href}`, href: customer.href, text: customer.label }];
    if (project) head.push({ path: `__project:${project.href}`, href: project.href, text: project.label });
    return [...head, last];
  }
  const origin = isRecordPage(base) ? originList(current, pathname) : null;
  if (origin && !base.some((c) => c.path === origin.path)) {
    return [{ path: `__origin:${origin.path}`, href: origin.href, text: listLabel(t, origin) }, last];
  }
  return withRememberedLists(t, base, current);
}

export function Breadcrumb() {
  const t = useTranslations("components.breadcrumb");
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const { appName } = useBranding();
  const search = searchParams?.toString() ?? "";
  const current = useNavTrail(pathname, search);
  // Trang chủ + khu vực chat tự có header riêng → không hiển thị breadcrumb
  // (chat từng kéo nội dung đè lên breadcrumb gây chữ chồng lệch). Tổng quan CEO (OGS-36) tự vẽ breadcrumb mang kỳ + bộ lọc.
  const hidden =
    pathname === "/" || pathname.startsWith("/chat") || pathname === "/ceo" || pathname.startsWith("/ceo/");
  const base = useMemo(() => (hidden ? [] : buildCrumbs(t, pathname)), [hidden, pathname, t]);

  const from = parseFromParam(searchParams?.get("from"));
  const target = from ? fromContextTarget(pathname) : null;
  const contextKey = from && target ? `${from}|${target.kind}|${target.spaceId}|${target.id}` : null;
  useEffect(() => {
    if (!contextKey) return;
    const [f, kind, spaceId, id] = contextKey.split("|");
    requestContext(contextKey, f, { kind: kind as "project" | "workItem", spaceId, id });
  }, [contextKey]);
  const context = contextKey ? (contexts.has(contextKey) ? (contexts.get(contextKey) ?? null) : undefined) : null;

  const crumbs = useMemo(() => trailCrumbs(t, base, pathname, current, context), [t, base, pathname, current, context]);
  const refs = useMemo(() => crumbs.flatMap((c) => ("ref" in c ? [c.ref] : [])), [crumbs]);
  const read = useEntityLabels(refs);
  useGoalRenameSync();
  useClearLabelsOnUnmount();

  // Việc của tôi = /calendar?view=tasks (OGS-71): breadcrumb ghi đúng tên trang thay vì "Calendar".
  // "Ca live của tôi" = /calendar?view=live (OGS-64).
  const calendarView = pathname === "/calendar" ? searchParams?.get("view") : null;
  const calendarLabel = calendarView === "tasks" ? t("viecCuaToi") : calendarView === "live" ? t("caLiveCuaToi") : null;
  const shown = crumbs.flatMap((crumb) => {
    const label = calendarLabel && crumb.path === "/calendar" ? calendarLabel : crumbLabel(crumb, read);
    return label === null ? [] : [{ crumb, label }];
  });
  const backHref = defaultBackHref(base);

  if (shown.length === 0) return null;

  const goBack = () => {
    if (!backHref) return;
    const action = backAction(trail, backHref);
    if (action.kind === "back") router.back();
    else router.push(action.href);
  };

  // Điện thoại (OGS-100): không hiện chuỗi breadcrumb (thanh trên đã có tên trang + tên space) — chỉ giữ nút Quay lại ở trang chi tiết.
  return (
    <nav
      aria-label={t("breadcrumb")}
      className={cn("mb-3 flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--os-muted)]", backHref ? "flex" : "hidden md:flex")}
    >
      {backHref && (
        <button
          type="button"
          data-breadcrumb-back
          onClick={goBack}
          className="inline-flex h-11 shrink-0 items-center gap-1 rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-600 md:h-7 md:px-2 md:text-[11px] transition-colors hover:bg-slate-50 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40"
        >
          <ArrowLeft size={13} aria-hidden />
          {t("quayLai")}
        </button>
      )}
      <ol className="hidden min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 md:flex">
        {/* Gốc "OGS OS ›" (Mockup V3 — OGS-71) → Trang chủ (Việc của tôi). */}
        <li className="flex min-w-0 items-center">
          <CrumbItem href="/" label={appName} current={false} />
        </li>
        {shown.map(({ crumb, label }, i) => (
          <li key={crumb.path} className="flex min-w-0 items-center gap-1.5">
            <Chevron />
            <CrumbItem href={crumb.href} label={label} current={i === shown.length - 1} />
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
      <span title={label} className="block max-w-[180px] truncate text-[#6B7A70] sm:max-w-[280px]">
        {content}
      </span>
    );
  }
  return (
    <Link
      href={href}
      title={label}
      className="block max-w-[180px] truncate rounded-sm text-[#6B7A70] transition-colors hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 sm:max-w-[280px]"
    >
      {content}
    </Link>
  );
}

/** Đang tải tên thực thể: thanh xám trung tính (không hiện chữ "Detail"). */
function LabelSkeleton() {
  const t = useTranslations("components.breadcrumb");
  return (
    <>
      <span aria-hidden="true" className="inline-block h-3 w-16 animate-pulse rounded bg-slate-200 align-middle motion-reduce:animate-none" />
      <span className="sr-only">{t("dangTai")}</span>
    </>
  );
}

function Chevron() {
  return (
    <svg aria-hidden="true" width="11" height="11" viewBox="0 0 16 16" fill="none" className="shrink-0 text-[#6B7A70]/60">
      <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
