"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useBranding } from "@/components/branding/branding-provider";
import { getBreadcrumbLabel, getCustomerContextTrail, type BreadcrumbKind, type CustomerContextTrail } from "@/actions/breadcrumb";
import {
  EMPTY_TRAIL,
  backAction,
  fromContextTarget,
  originList,
  parseFromParam,
  parseUrl,
  rememberedList,
  visitUrl,
  type NavTrail,
} from "@/lib/nav-trail-model";
import { useLocale, useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { cn } from "@/lib/utils";
import { getNavTrail, setContextParents, setNavTrail } from "@/lib/nav-trail-store";
import { BackButton } from "@/components/back-button";
import { SYSTEM_SPACES_HREF } from "@/lib/spaces/space-config-model";
import { hasRouteLabel, pathLabels, routeLabels, unknownSegmentText } from "@/components/breadcrumb-labels";
import { CEO_PATH, ceoCrumbSteps } from "@/lib/ceo/ceo-overview-model";
import { bizMessages, toBizLocale, type BizLocale } from "@/lib/ceo/goal-business-i18n";
import { MY_WORK_ITEM_BASE } from "@/lib/my-work-item/my-work-item-model";
import { isClientsScreenPath } from "@/lib/crm/clients-screen-model";
import { MY_WORK_HREF, isWorkItemDetailPath, spaceOfPath, type ShellSpace } from "@/lib/app-shell/app-nav-model";
import { FINANCE_TASKS_HREF, spaceFrameOf } from "@/lib/spaces/space-frame-model";

// OGS-63: breadcrumb theo ĐƯỜNG ĐI THẬT trong phiên (src/lib/nav-trail-model.ts):
//  - Cấp danh sách (Khách hàng, Projects) trỏ về đúng URL đã lọc lần cuối + nhãn ngắn ("Khách hàng · Có deal mở").
//  - Mở bản ghi từ 1 danh sách không phải cấp cha theo URL (vd Việc của tôi → task) → "Việc của tôi · … › Task".
//  - ?from=<mã khách> trên trang dự án / task → "Khách › Dự án › Task" (máy chủ kiểm quyền từng cấp — getCustomerContextTrail).
//  - Cấp không có quyền / không tồn tại → BỎ khỏi breadcrumb (không hiện "Chi tiết" thay tên).
//  - Nút "Quay lại" (OGS-241: thành phần dùng chung src/components/back-button.tsx) — đầu hàng breadcrumb, ở MỌI trang (cả trang gốc
//    menu, mọi tab; màn việc gọn /my-work/<id> ẩn chuỗi breadcrumb nhưng vẫn có nút); có trang trước trong ứng dụng → quay lại; chưa có →
//    trang con về trang cha theo breadcrumb được vào, trang gốc / tab về Trang chủ.
//  - Back về danh sách → cố gắng trả vị trí cuộn cũ (khung <main>).

/** Segment lạ dạng id (không có loại thực thể) — nhãn trung tính thay vì viết hoa chuỗi id. */
const FALLBACK_LABEL = (t: Translate) => (t("chiTiet"));
/** Server chỉ nhận id 1–40 ký tự (src/actions/breadcrumb.ts). */
const MAX_ID_LENGTH = 40;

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
}

const SPACE_SCOPE: Scope = {
  parents: new Map<string, BreadcrumbKind>([
    ["customers", "customer"],
    ["campaigns", "campaign"],
    ["work-items", "workItem"],
    ["sheets", "sheet"],
    ["releases", "release"],
    ["projects", "project"],
    // OGS-216: trang Nhãn hàng — cấp "brands" không có trang riêng (danh sách Nhãn ở Tổng quan hồ sơ khách).
    ["customers/*/brands", "brand"],
  ]),
  noPage: new Set(["work-items", "customers/*/brands"]),
};

const GLOBAL_SCOPE: Scope = {
  parents: new Map<string, BreadcrumbKind>([
    ["goals", "goal"],
    ["bugs", "bug"],
    ["test-cases", "testCase"],
    ["test-cases/files", "testCase"],
  ]),
  // Company Hub (OGS-99): /company-hub/<tab>/<id> — cấp <tab> không có trang riêng (danh sách là /company-hub?tab=…); tên tab lấy từ
  // PATH_LABEL_KEYS (breadcrumb-labels.ts), dịch theo ngôn ngữ (OGS-234).
  noPage: new Set(["test-cases/files", "agents", "company-hub/info", "company-hub/templates", "company-hub/training", "company-hub/market"]),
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
  setNavTrail(EMPTY_TRAIL);
  setContextParents("", []);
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
  const before = getNavTrail();
  const result = visitUrl(before, url);
  currentUrl = url;
  if (result.trail === before) return;
  setNavTrail(result.trail);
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
  return getNavTrail();
}

/** Trong phiên đã có trang trước trong ứng dụng (nút Quay lại riêng của trang — vd màn việc gọn OGS-242 — quay lại thay vì về trang mặc định). */
export function hasPreviousPage(): boolean {
  return backAction(getNavTrail(), "").kind === "back";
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
// OGS-381: space FIN (`finance` = true) nằm trong khung Báo cáo & Tài chính: Báo cáo & Tài chính › Công việc › TASK-xxxx (› trang con).
// Người xem không mở được Báo cáo & Tài chính (`financeLinks` = false — vd Staff được giao việc FIN) → 2 cấp đó là chữ, không link (trang 403).
function buildCrumbs(t: Translate, pathname: string, finance = false, financeLinks = true): Crumb[] {
  const segments = pathname.split("/").filter(Boolean);
  // /spaces/new là trang tạo space, không phải space id.
  const spaceId = segments[0] === "spaces" && segments[1] && !hasRouteLabel(segments[1]) ? segments[1] : null;
  if (!spaceId) return scopeCrumbs(t, segments, "", GLOBAL_SCOPE);
  const base = `/spaces/${spaceId}`;
  if (finance && segments[2] !== "settings") {
    return [
      { path: "/finance", href: financeLinks ? "/finance" : null, text: t("baoCaoTaiChinh") },
      { path: "__finance:tasks", href: financeLinks ? FINANCE_TASKS_HREF : null, text: t("congViecTaiChinh") },
      // Cấp "work-items" không có trang riêng — bỏ (tab Công việc ở trên đã là danh sách việc).
      ...scopeCrumbs(t, segments.slice(2), base, SPACE_SCOPE, spaceId).filter((c) => c.path !== `${base}/work-items`),
    ];
  }
  // OGS-238: cài đặt space mở từ Hệ thống → Không gian: Hệ thống › Không gian › <tên space> › <mục cài đặt>.
  if (segments[2] === "settings") {
    const settingsBase = `${base}/settings`;
    return [
      { path: "/data-hub", href: "/data-hub", text: t("heThong") },
      { path: "__system-spaces", href: SYSTEM_SPACES_HREF, text: t("spaces") },
      { path: settingsBase, href: settingsBase, ref: { kind: "spaceSettings", id: spaceId } },
      ...scopeCrumbs(t, segments.slice(3), settingsBase, SPACE_SCOPE, spaceId),
    ];
  }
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
    const href = scope.noPage.has(rel) || scope.noPage.has(wild(rel)) ? null : path;
    const kind = scope.parents.get(parent) ?? scope.parents.get(wild(parent));
    if (kind && isEntityId(seg)) return { path, href, ref: { kind, id: seg, spaceId } };
    // Khớp đúng đường dẫn trước (vd "marketing/fetch" — "fetch" không phải id), rồi mới khớp mẫu có `*`.
    const byPath = base ? undefined : pathLabels(t).get(rel);
    return { path, href, text: byPath ?? segmentText(t, seg) };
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
  return seg.length <= MAX_ID_LENGTH && !hasRouteLabel(seg);
}

function segmentText(t: Translate, seg: string): string {
  return routeLabels(t).get(seg) ?? unknownSegmentText(seg, FALLBACK_LABEL(t));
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
  return !!last && "ref" in last && last.ref.kind !== "space" && last.ref.kind !== "spaceSettings";
}

/**
 * /ceo (OGS-231): Tổng quan CEO › <tab> (› <thẻ> của tab Điều hành). Đường dẫn cấp là khoá riêng ("__ceo…") để breadcrumb không thay
 * bằng danh sách đã nhớ (danh sách thẻ của tab Điều hành vẫn nhớ cho trang hợp đồng / hóa đơn mở từ đó).
 */
function ceoCrumbs(t: Translate, tOps: Translate, locale: BizLocale, search: string): Crumb[] {
  const biz = bizMessages(locale);
  const steps = ceoCrumbSteps(Object.fromEntries(new URLSearchParams(search)));
  return [
    { path: "__ceo", href: CEO_PATH, text: t("tongQuanCeo") },
    ...steps.map((step): Crumb =>
      step.kind === "tab"
        ? { path: `__ceo:tab:${step.tab}`, href: step.href, text: biz.tabs[step.tab] }
        : { path: `__ceo:card:${step.card}`, href: null, text: tOps(`cards.${step.card}`) },
    ),
  ];
}

/** Nhãn cấp danh sách theo ngôn ngữ (tên danh sách dịch theo mã; phần bộ lọc giữ như model trả). */
function listLabel(t: Translate, list: { routeId: string; filter: string | null }): string {
  const name = t(`danhSach.${list.routeId}`);
  return list.filter ? `${name} · ${list.filter}` : name;
}

/** Cấp danh sách theo URL (Khách hàng, Dự án) → URL đã lọc lần cuối trong phiên + nhãn ngắn. */
function withRememberedLists(t: Translate, crumbs: readonly Crumb[], current: NavTrail, url: string): Crumb[] {
  return crumbs.map((c) => {
    if (!("text" in c) || !c.href) return c;
    const list = rememberedList(current, c.path, url);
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
  url: string,
  current: NavTrail,
  context: CustomerContextTrail | null | undefined,
  fixed = false,
): Crumb[] {
  const pathname = parseUrl(url).pathname;
  const last = base[base.length - 1];
  if (!last) return [];
  // OGS-381: chi tiết việc FIN luôn ghi đúng khung Báo cáo & Tài chính (không thay bằng danh sách đã mở trước đó).
  if (fixed) return [...base];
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
  return withRememberedLists(t, base, current, url);
}

export function Breadcrumb({ spaces = [], canOpenFinance = false }: { spaces?: readonly ShellSpace[]; canOpenFinance?: boolean }) {
  const t = useTranslations("components.breadcrumb");
  const pathname = usePathname();
  // OGS-381: trang của space FIN (theo mã — space-frame-model.ts) dùng khung Báo cáo & Tài chính.
  const finance = spaceFrameOf(spaceOfPath(pathname, spaces)) === "finance";
  const searchParams = useSearchParams();
  const { appName } = useBranding();
  const search = searchParams?.toString() ?? "";
  const current = useNavTrail(pathname, search);
  // Trang chủ + khu vực chat tự có header riêng → không hiển thị breadcrumb
  // (chat từng kéo nội dung đè lên breadcrumb gây chữ chồng lệch).
  // OGS-231: /ceo dùng breadcrumb của khung (trước tự vẽ giữa tiêu đề và mô tả) — cấp tab / thẻ đọc từ URL (ceoCrumbSteps).
  // OGS-241: trang con của Tổng quan CEO (/ceo/process-templates) có breadcrumb + nút Quay lại như mọi trang con.
  const hidden = pathname === "/" || pathname.startsWith("/chat");
  // OGS-242: màn việc gọn của người làm (/my-work/<id>) không có chuỗi breadcrumb; nút Quay lại vẫn ở cùng chỗ như mọi trang (OGS-241).
  // OGS-247: màn Khách hàng V6.3 (6 tab, Tạo khách hàng, Tạo Nhãn hàng, Áp mẫu việc) không có chuỗi breadcrumb — chỉ còn nút "← Quay lại"
  // dùng chung của OGS-241 (1 nút duy nhất cho mọi trang).
  const crumbsHidden = hidden || pathname.startsWith(`${MY_WORK_ITEM_BASE}/`) || isClientsScreenPath(pathname);
  const tCeoOps = useTranslations("components.ceo.ops");
  const bizLocale = toBizLocale(useLocale());
  const base = useMemo(() => {
    if (crumbsHidden) return [];
    if (pathname === CEO_PATH) return ceoCrumbs(t, tCeoOps, bizLocale, search);
    return buildCrumbs(t, pathname, finance, canOpenFinance);
  }, [crumbsHidden, pathname, t, tCeoOps, bizLocale, search, finance, canOpenFinance]);

  const from = parseFromParam(searchParams?.get("from"));
  const target = from ? fromContextTarget(pathname) : null;
  const contextKey = from && target ? `${from}|${target.kind}|${target.spaceId}|${target.id}` : null;
  useEffect(() => {
    if (!contextKey) return;
    const [f, kind, spaceId, id] = contextKey.split("|");
    requestContext(contextKey, f, { kind: kind as "project" | "workItem", spaceId, id });
  }, [contextKey]);
  const context = contextKey ? (contexts.has(contextKey) ? (contexts.get(contextKey) ?? null) : undefined) : null;

  const url = search ? `${pathname}?${search}` : pathname;
  // OGS-241: cấp cha theo bối cảnh khách (Dự án, Khách — gần nhất trước) → nút Quay lại về đúng cấp breadcrumb khi mở thẳng link.
  // OGS-381: chi tiết việc FIN mở thẳng link → Báo cáo & Tài chính › Công việc; người không vào được (máy chủ lọc — pickBackTarget) →
  // Công việc của mình.
  const finWorkItem = finance && isWorkItemDetailPath(pathname);
  const contextHrefs = finWorkItem
    ? [FINANCE_TASKS_HREF, MY_WORK_HREF].join("\n")
    : context?.customer ? [context.project?.href, context.customer.href].filter((h): h is string => !!h).join("\n") : "";
  useEffect(() => {
    setContextParents(url, contextHrefs ? contextHrefs.split("\n") : []);
  }, [url, contextHrefs]);
  const crumbs = useMemo(() => trailCrumbs(t, base, url, current, context, finance), [t, base, url, current, context, finance]);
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

  if (hidden) return null;

  // Điện thoại (OGS-100): không hiện chuỗi breadcrumb (thanh trên đã có tên trang + tên space) — chỉ giữ nút Quay lại (mọi trang — OGS-241).
  return (
    <nav aria-label={t("breadcrumb")} className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--os-muted)]">
      <BackButton />
      <ol className={cn("hidden min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1", shown.length > 0 && "md:flex")}>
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
      <span title={label} className="block max-w-[180px] truncate text-os-muted sm:max-w-[280px]">
        {content}
      </span>
    );
  }
  return (
    <Link
      href={href}
      title={label}
      className="block max-w-[180px] truncate rounded-sm text-os-muted transition-colors hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600/40 sm:max-w-[280px]"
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
    <svg aria-hidden="true" width="11" height="11" viewBox="0 0 16 16" fill="none" className="shrink-0 text-os-muted/60">
      <path d="M6 4L10 8L6 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
