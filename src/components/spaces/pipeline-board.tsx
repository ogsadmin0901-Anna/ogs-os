"use client";

import { useState, useRef, useCallback, useEffect, useId, lazy, Suspense } from "react";
import { createPortal } from "react-dom";
import { useRouter, useSearchParams } from "next/navigation";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import type { MultiSelectOption } from "@/components/filters/multi-select-menu";
import { M_BTN_PRIMARY, M_BTN_SECONDARY, MobileSheet } from "@/components/mobile/mobile-ui";
import { ChevronDown, SlidersHorizontal } from "lucide-react";
import { activeFilterCount, pickMobileStage } from "@/lib/crm/pipeline-mobile-model";
import { cn } from "@/lib/utils";
import { matchesServiceCategory, serviceCategoryFilterOptions, type ServiceCategoryLike } from "@/lib/crm/service-category-filter-model";
import { toast } from "sonner";
import { createPipelineStage } from "@/actions/crm";
import { moveWorkItemToStage, createWorkItem, getWorkItem } from "@/actions/work-items";
import { getWorkItemTypes } from "@/actions/spaces";
import { SidePanel } from "@/components/side-panel";
import { ItemPanelBreadcrumb } from "@/components/spaces/item-panel-breadcrumb";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/ui/user-avatar";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";
import { isSubmitEnter } from "@/lib/submit-enter";
import { dealOutcome } from "@/lib/crm/deal-outcome";
import { DealLossDialog } from "@/components/crm/deals/deal-loss-dialog";
import { useDealWonFollowUp, WonProjectDialog, type WonProjectValues } from "@/components/crm/deals/deal-won";
import { vnToday } from "@/lib/calendar-time";
import { StatusDot } from "@/components/crm/status-chip";
import { useTranslations } from "next-intl";
import { useProfileStatusText } from "@/components/crm/use-profile-status-text";
import { useFormat } from "@/components/i18n/use-format";

// Lazy: panel kéo @tiptap — chỉ tải khi mở 1 deal.
const WorkItemDetailPanel = lazy(() => import("@/components/spaces/work-item-detail-panel").then((m) => ({ default: m.WorkItemDetailPanel })));

interface Deal {
  id: string; title: string; dealNumber: number | null; value: number; currency: string;
  /** Mã DEAL001 (OGS-60) — trống với deal cũ chưa chạy file SQL. */
  dealCode?: string | null;
  category: string | null; priority: string; probability: number;
  status: string; dueDate: Date | null; closeDate: Date | null; createdAt: Date;
  customer: { id: string; name: string; company: string | null } | null;
  /** Người phụ trách khách của deal — PIC mặc định của dự án tự tạo khi kéo sang Thắng (OGS-142). */
  customerOwnerId?: string | null;
  owner: { id: string; name: string; avatarUrl?: string | null } | null;
  _count: { comments: number };
  /**
   * Người xem kéo được thẻ này sang stage khác (= sửa deal): "issue.edit", hoặc "issue.edit_own" với deal mình tạo /
   * được giao / phụ trách. Không → bấm thẻ chỉ mở panel. Server (moveWorkItemToStage) kiểm lại.
   */
  canMove: boolean;
  /** Dữ liệu cho bộ lọc (QMSDEV-67). Bộ lọc Product line đã bỏ (OGS-130 — gộp vào Dịch vụ), trường productId của deal giữ nguyên. */
  picId: string | null; leadById: string | null; leadSourceId: string | null;
  /** Service Category của deal (OGS-98) — chỉ để lọc, không hiện trên thẻ. */
  serviceCategoryId: string | null;
}
interface Stage { id: string; name: string; color: string; order: number; phase: string; deals: Deal[] }
interface Member { id: string; name: string; avatarUrl?: string | null }

export function PipelineBoard({ stages, members, epics = [], workItemTypes = [], stageList = [], customers = [], customersCount = 0, leadSources = [], serviceCategories = [], spaceId, spaceKey, canManageStages, canCreateDeal }: {
  stages: Stage[]; members: Member[];
  epics?: { id: string; title: string }[];
  workItemTypes?: { id: string; name: string; icon: string; color: string }[];
  stageList?: { id: string; name: string; color?: string }[];
  customers?: { id: string; name: string; company: string | null }[];
  customersCount?: number;
  leadSources?: { id: string; name: string }[];
  /** Danh mục Service Category của space (OGS-98) — kể cả mục ngừng dùng (bộ lọc chỉ giữ mục còn deal gắn). */
  serviceCategories?: ServiceCategoryLike[];
  spaceId: string; spaceKey?: string;
  /** Quản lý pipeline stage = quyền "manage" của space (OWNER / ADMIN) — thành viên thường không thấy nút thêm stage. */
  canManageStages: boolean;
  /** Tạo deal nhanh trong cột = "issue.create" (server kiểm lại). Kéo thẻ: theo `deal.canMove` của từng thẻ. */
  canCreateDeal: boolean;
}) {
  const t = useTranslations("components.spaces.pipelineBoard");
  // OGS-288: tên nhóm trạng thái chuẩn chưa đổi (Pitching…) hiện tiếng Việt; tên đã đổi giữ nguyên. Chỉ đổi chữ hiển thị.
  const statusText = useProfileStatusText();
  const fmt = useFormat();
  const router = useRouter();
  const [search, setSearch] = useState("");
  // Bộ lọc (QMSDEV-67) lưu trên URL: ?lb=&pic=&src=&sc= (id cách nhau dấu phẩy; sc = Service Category, OGS-98). Bộ lọc Product line
  // (?pl=) đã bỏ (OGS-130): link cũ còn ?pl= thì bỏ qua và xoá khỏi URL, không báo lỗi.
  const searchParams = useSearchParams();
  const readParam = (k: string) => (searchParams.get(k) ?? "").split(",").filter(Boolean);
  const [fLead, setFLead] = useState<string[]>(() => readParam("lb"));
  const [fPic, setFPic] = useState<string[]>(() => readParam("pic"));
  const [fSrc, setFSrc] = useState<string[]>(() => readParam("src"));
  const [fCat, setFCat] = useState<string[]>(() => readParam("sc"));
  useEffect(() => {
    const url = new URL(window.location.href);
    for (const [k, v] of [["lb", fLead], ["pic", fPic], ["src", fSrc], ["sc", fCat]] as const) {
      if (v.length) url.searchParams.set(k, v.join(",")); else url.searchParams.delete(k);
    }
    url.searchParams.delete("pl");
    window.history.replaceState(window.history.state, "", url.toString());
  }, [fLead, fPic, fSrc, fCat]);
  const filtering = fLead.length + fPic.length + fSrc.length + fCat.length > 0;
  const clearFilters = () => { setFLead([]); setFPic([]); setFSrc([]); setFCat([]); };
  // Điện thoại (OGS-256): nút "Lọc · n" (n = số bộ lọc đang bật) mở tấm trượt từ đáy chứa 4 bộ lọc; lọc áp dụng ngay khi chọn.
  const filterCount = activeFilterCount([fLead, fPic, fSrc, fCat]);
  const [filterSheet, setFilterSheet] = useState(false);
  // Điện thoại: chip trạng thái người xem đã bấm (null → chip đầu tiên có thương vụ).
  const [mobilePick, setMobilePick] = useState<string | null>(null);
  const chipRowRef = useRef<HTMLDivElement | null>(null);
  const NONE = "__none";
  const memberOptions = [{ value: NONE, label: t("chuaCo") }, ...members.map((m) => ({ value: m.id, label: m.name }))];
  const sourceOptions = [{ value: NONE, label: t("chuaCo") }, ...leadSources.map((o) => ({ value: o.id, label: o.name }))];
  const categoryOptions = serviceCategoryFilterOptions(serviceCategories, stages.flatMap((s) => s.deals.map((d) => d.serviceCategoryId)), {
    none: t("chuaCo"),
    inactive: (name) => t("dichVuNgungDung", { name }),
  });
  const pick = (sel: string[], v: string | null) => sel.length === 0 || sel.includes(v ?? NONE);
  // Side panel xem nhanh deal (click key → mở; card chỉ kéo-thả).
  const [panelItem, setPanelItem] = useState<Awaited<ReturnType<typeof getWorkItem>> | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelLoading, setPanelLoading] = useState(false);
  const openItemPanel = useCallback(async (id: string) => {
    setPanelLoading(true); setPanelOpen(true);
    try { setPanelItem(await getWorkItem(id)); }
    catch (err) { setPanelOpen(false); toast.error(actionErrorMessage(err, t("khongMoDuocDeal"))); }
    finally { setPanelLoading(false); }
  }, [t]);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStage, setDragOverStage] = useState<string | null>(null);
  const [isDragMoving, setIsDragMoving] = useState(false);
  const [addingStage, setAddingStage] = useState(false);
  const [newStageName, setNewStageName] = useState("");
  const [quickAdd, setQuickAdd] = useState<string | null>(null);
  const [quickTitle, setQuickTitle] = useState("");
  const [creating, setCreating] = useState(false);
  // Kéo deal sang stage nhóm Lost (Cancel) → hỏi lý do mất trước (OGS-60); Huỷ = deal giữ stage cũ.
  const [lossFor, setLossFor] = useState<{ dealId: string; title: string; stageId: string; stageName: string } | null>(null);
  const [lossSaving, setLossSaving] = useState(false);
  // OGS-142: kéo deal đang mở / thua sang stage nhóm Won → hỏi PIC dự án + Ngày bắt đầu, lưu = tự tạo Dự án PRJ (server), rồi hỏi
  // chuyển khách sang trạng thái đang phục vụ. Huỷ = deal giữ stage cũ.
  const [wonFor, setWonFor] = useState<{ dealId: string; title: string; stageId: string; stageName: string; customerOwnerId: string | null } | null>(null);
  const [wonSaving, setWonSaving] = useState(false);
  const followUp = useDealWonFollowUp();

  const dragSourceStage = useRef<string | null>(null);
  const colRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const didDrag = useRef(false);
  const dragOverRef = useRef<string | null>(null);
  const draggingIdRef = useRef<string | null>(null);
  const cachedRects = useRef<Record<string, DOMRect>>({});
  const rafId = useRef(0);
  const lastPointer = useRef({ x: 0, y: 0 });
  const handleDropRef = useRef<(stageId: string) => void>(() => {});

  useEffect(() => {
    if (!draggingId) return;
    draggingIdRef.current = draggingId;
    cachedRects.current = {};
    for (const [sid, el] of Object.entries(colRefs.current)) { if (el) cachedRects.current[sid] = el.getBoundingClientRect(); }

    handleDropRef.current = async (stageId: string) => {
      if (stageId === dragSourceStage.current) return;
      const dealId = draggingIdRef.current!;
      const target = stages.find((s) => s.id === stageId);
      const deal = stages.flatMap((s) => s.deals).find((d) => d.id === dealId);
      if (target && dealOutcome("TODO", target.name, target.phase) === "LOST") {
        setLossFor({ dealId, title: deal?.title ?? "", stageId, stageName: target.name });
        return;
      }
      const source = stages.find((s) => s.id === dragSourceStage.current);
      const fromWon = !!source && dealOutcome("TODO", source.name, source.phase) === "WON";
      if (target && !fromWon && dealOutcome("TODO", target.name, target.phase) === "WON") {
        setWonFor({ dealId, title: deal?.title ?? "", stageId, stageName: target.name, customerOwnerId: deal?.customerOwnerId ?? null });
        return;
      }
      try { await moveWorkItemToStage(dealId, stageId); router.refresh(); }
      catch (err) { toast.error(actionErrorMessage(err, t("khongChuyenDuocDeal"))); }
    };

    const onMove = (e: PointerEvent) => {
      lastPointer.current = { x: e.clientX, y: e.clientY };
      if (!didDrag.current) { didDrag.current = true; setIsDragMoving(true); }
      cancelAnimationFrame(rafId.current);
      rafId.current = requestAnimationFrame(() => {
        if (overlayRef.current) overlayRef.current.style.transform = `translate(${lastPointer.current.x - 130}px, ${lastPointer.current.y - 30}px)`;
        let found: string | null = null;
        for (const [sid, rect] of Object.entries(cachedRects.current)) {
          if (lastPointer.current.x >= rect.left && lastPointer.current.x <= rect.right) { found = sid; break; }
        }
        if (found !== dragOverRef.current) { dragOverRef.current = found; setDragOverStage(found); }
      });
    };

    const onUp = () => {
      if (dragOverRef.current && didDrag.current) handleDropRef.current(dragOverRef.current);
      // Bấm card mà KHÔNG kéo → mở side-panel deal (không chỉ bấm mã).
      else if (!didDrag.current && draggingIdRef.current) openItemPanel(draggingIdRef.current);
      setDraggingId(null); setDragOverStage(null); setIsDragMoving(false);
      draggingIdRef.current = null; dragOverRef.current = null; didDrag.current = false;
    };

    document.addEventListener("pointermove", onMove); document.addEventListener("pointerup", onUp);
    return () => { document.removeEventListener("pointermove", onMove); document.removeEventListener("pointerup", onUp); cancelAnimationFrame(rafId.current); };
  }, [draggingId, router, openItemPanel, stages, t]);

  async function confirmWon(values: WonProjectValues) {
    if (!wonFor) return;
    setWonSaving(true);
    try {
      await moveWorkItemToStage(wonFor.dealId, wonFor.stageId, undefined, values);
      const dealId = wonFor.dealId;
      setWonFor(null);
      router.refresh();
      void followUp.afterWon(dealId);
    } catch (err) { toast.error(actionErrorMessage(err, t("khongChuyenDuocDeal"))); }
    finally { setWonSaving(false); }
  }

  async function confirmLoss(reason: string) {
    if (!lossFor) return;
    setLossSaving(true);
    try { await moveWorkItemToStage(lossFor.dealId, lossFor.stageId, reason); setLossFor(null); router.refresh(); }
    catch (err) { toast.error(actionErrorMessage(err, t("khongChuyenDuocDeal"))); }
    finally { setLossSaving(false); }
  }

  function handlePointerDown(e: React.PointerEvent, deal: Deal, stageId: string) {
    const dealId = deal.id;
    if (!deal.canMove) { e.preventDefault(); openItemPanel(dealId); return; }
    e.preventDefault(); didDrag.current = false; dragSourceStage.current = stageId;
    lastPointer.current = { x: e.clientX, y: e.clientY };
    setDraggingId(dealId);
  }

  async function handleQuickAdd(stageId: string) {
    if (!quickTitle.trim()) return;
    setCreating(true);
    try {
      // Find Deal work type in this space
      const types = await getWorkItemTypes(spaceId);
      const dealType = types.find((t) => t.name.toLowerCase() === "deal");
      await createWorkItem({
        title: quickTitle.trim(),
        typeId: dealType?.id,
        spaceId,
        stageId,
      });
      toast.success(t("daTaoDeal")); setQuickAdd(null); setQuickTitle(""); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t("khongTaoDuocDeal"))); }
    finally { setCreating(false); }
  }

  async function handleAddStage() {
    if (!newStageName.trim()) return;
    try {
      await createPipelineStage({ name: newStageName.trim(), spaceId });
      toast.success(t("daTaoStage")); setAddingStage(false); setNewStageName(""); router.refresh();
    } catch (err) { toast.error(actionErrorMessage(err, t("khongTaoDuocStage"))); }
  }

  // Filter deals by search
  const q = search.toLowerCase();
  const matches = (d: Deal) =>
    (!search || d.title.toLowerCase().includes(q) || !!d.customer?.name.toLowerCase().includes(q)) &&
    pick(fLead, d.leadById) && pick(fPic, d.picId) && pick(fSrc, d.leadSourceId) && matchesServiceCategory(fCat, d.serviceCategoryId);
  const filteredStages = stages.map((s) => ({ ...s, deals: s.deals.filter(matches) }));

  // Thanh số liệu theo deal đang lọc; ô Khách hàng giữ tổng khách của space.
  const shown = filteredStages.flatMap((s) => s.deals.map((d) => ({ d, phase: s.phase })));
  const wonShown = shown.filter((x) => x.phase === "WON");
  const stats = {
    open: shown.filter((x) => x.phase === "LEAD" || x.phase === "QUALIFIED").length,
    won: wonShown.length,
    lost: shown.filter((x) => x.phase === "LOST").length,
    total: shown.reduce((n, x) => n + x.d.value, 0),
    wonValue: wonShown.reduce((n, x) => n + x.d.value, 0),
  };

  const mobileStats: { key: string; label: string; value: string; tone: string; wide?: boolean }[] = [
    { key: "customers", label: t("khachHang"), value: fmt.number(customersCount, 0), tone: "text-slate-800" },
    { key: "open", label: t("dangMo"), value: fmt.number(stats.open, 0), tone: "text-blue-600" },
    { key: "won", label: t("thang"), value: fmt.number(stats.won, 0), tone: "text-green-600" },
    { key: "lost", label: t("thua"), value: fmt.number(stats.lost, 0), tone: "text-red-500" },
    { key: "total", label: t("giaTriDuKien"), value: fmt.money(stats.total), tone: "text-slate-800", wide: true },
    { key: "wonValue", label: t("giaTriDuKienThang"), value: fmt.money(stats.wonValue), tone: "text-green-600", wide: true },
  ];
  const mobileStageId = pickMobileStage(filteredStages, mobilePick);
  const mobileStage = filteredStages.find((s) => s.id === mobileStageId) ?? null;
  // Chip đang chọn nằm ngoài khung (vd chip mặc định ở cuối hàng) → cuộn NGANG hàng chip tới chip đó, không cuộn trang.
  useEffect(() => {
    const row = chipRowRef.current;
    const chip = row?.querySelector<HTMLElement>(`[aria-pressed="true"]`);
    if (!row || !chip) return;
    const left = chip.offsetLeft;
    if (left < row.scrollLeft || left + chip.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = Math.max(0, left - 16);
  }, [mobileStageId]);

  const allDeals = stages.flatMap((s) => s.deals);
  const draggingDeal = draggingId ? allDeals.find((d) => d.id === draggingId) : null;
  const draggingStageColor = draggingId ? stages.find((s) => s.deals.some((d) => d.id === draggingId))?.color ?? "#3b82f6" : "#3b82f6";
  const keyPrefix = spaceKey || "CRM";

  return (
    <>
      {/* Điện thoại (OGS-256): lưới 2 cột, nhãn 1 dòng bên trái, số căn phải; 2 ô tiền chiếm cả hàng, đủ chữ số kèm ₫ (dài quá thì số
          xuống dòng, không cắt). */}
      <dl className="mb-3 grid grid-cols-2 gap-2 md:hidden">
        {mobileStats.map((s) => (
          <div key={s.key} className={cn("flex min-w-0 flex-wrap items-baseline gap-x-2 rounded-lg border border-slate-200/60 bg-white px-3 py-2", s.wide && "col-span-2")}>
            <dt className="whitespace-nowrap text-[13px] text-slate-500">{s.label}</dt>
            <dd className={cn("ml-auto min-w-0 text-right text-[16px] font-bold tabular-nums [overflow-wrap:anywhere]", s.tone)}>{s.value}</dd>
          </div>
        ))}
      </dl>

      {/* Stats bar — máy tính / tablet (≥ 768px) giữ nguyên */}
      <div className="mb-3 hidden items-center gap-4 overflow-x-auto md:flex rounded-lg border border-slate-200/60 bg-white px-4 py-3">
        <div><span className="text-[11px] text-slate-400">{t("khachHang")}</span><p className="text-[16px] font-bold text-slate-800">{customersCount}</p></div>
        <div className="h-8 w-px bg-slate-200" />
        <div><span className="text-[11px] text-slate-400">{t("dangMo")}</span><p className="text-[16px] font-bold text-blue-600">{stats.open}</p></div>
        <div><span className="text-[11px] text-slate-400">{t("thang")}</span><p className="text-[16px] font-bold text-green-600">{stats.won}</p></div>
        <div><span className="text-[11px] text-slate-400">{t("thua")}</span><p className="text-[16px] font-bold text-red-500">{stats.lost}</p></div>
        <div className="h-8 w-px bg-slate-200" />
        {/* Giá trị dự kiến của deal — KHÔNG phải doanh thu (OGS-60). */}
        <div><span className="text-[11px] text-slate-400">{t("giaTriDuKien")}</span><p className="text-[16px] font-bold text-slate-800">{fmt.number(stats.total, 0)}</p></div>
        <div><span className="text-[11px] text-slate-400">{t("giaTriDuKienThang")}</span><p className="text-[16px] font-bold text-green-600">{fmt.number(stats.wonValue, 0)}</p></div>
      </div>

      {/* Điện thoại (OGS-256): ô Tìm + nút "Lọc · n" chung 1 hàng. */}
      <div className="mb-3 flex items-center gap-2 md:hidden">
        <div className="relative min-w-0 flex-1">
          <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("timTrenBang")} aria-label={t("timTrenBang")}
            className="h-11 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-[16px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:ring-2 focus:ring-blue-500/15" />
        </div>
        <button type="button" onClick={() => setFilterSheet(true)} aria-haspopup="dialog"
          className={cn(
            "inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
            filterCount > 0 ? "border-blue-300 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-700",
          )}>
          <SlidersHorizontal size={16} aria-hidden />
          {filterCount > 0 ? t("locSo", { count: filterCount }) : t("loc")}
        </button>
      </div>
      {filterSheet && (
        <MobileSheet title={t("loc")} onClose={() => setFilterSheet(false)}>
          <div className="divide-y divide-slate-100">
            <SheetFilter label={t("nguoiKhaiThac")} options={memberOptions} selected={fLead} onChange={setFLead} searchPlaceholder={t("timNguoi")} />
            <SheetFilter label="PIC" options={memberOptions} selected={fPic} onChange={setFPic} searchPlaceholder={t("timNguoi")} />
            <SheetFilter label={t("nguonLead")} options={sourceOptions} selected={fSrc} onChange={setFSrc} />
            <SheetFilter label={t("dichVu")} options={categoryOptions} selected={fCat} onChange={setFCat} searchPlaceholder={t("timDichVu")} />
          </div>
          <div className="mt-3 flex gap-2 border-t border-slate-100 pt-3">
            <button type="button" onClick={clearFilters} disabled={!filtering} className={cn(M_BTN_SECONDARY, "flex-1")}>{t("xoaLoc")}</button>
            <button type="button" onClick={() => setFilterSheet(false)} className={cn(M_BTN_PRIMARY, "flex-1")}>{t("xong")}</button>
          </div>
        </MobileSheet>
      )}

      {/* Search + Filter bar — máy tính / tablet */}
      <div className="mb-3 hidden flex-wrap items-center gap-3 md:flex">
        <div className="relative max-w-[220px]">
          <svg className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            <circle cx="11" cy="11" r="8" /><path d="M21 21l-4.35-4.35" />
          </svg>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("timTrenBang")}
            className="w-full rounded-md border border-slate-200 py-1.5 pl-8 pr-3 text-[12px] focus:outline-none focus:ring-1 focus:ring-blue-400" />
        </div>
        {/* Tên bộ lọc theo bảng thuật ngữ (OGS-130): Người khai thác, Nguồn lead, Dịch vụ — không còn Product line. */}
        <MultiSelectFilter label={t("nguoiKhaiThac")} options={memberOptions} selected={fLead} onChange={setFLead} searchPlaceholder={t("timNguoi")} />
        <MultiSelectFilter label="PIC" options={memberOptions} selected={fPic} onChange={setFPic} searchPlaceholder={t("timNguoi")} />
        <MultiSelectFilter label={t("nguonLead")} options={sourceOptions} selected={fSrc} onChange={setFSrc} />
        <MultiSelectFilter label={t("dichVu")} options={categoryOptions} selected={fCat} onChange={setFCat} searchPlaceholder={t("timDichVu")} />
        {filtering && (
          <button type="button" onClick={clearFilters}
            className="rounded-md px-2 py-1.5 text-[12px] text-slate-500 hover:bg-slate-100">{t("xoaLoc")}</button>
        )}
        <div className="flex-1" />
        <span className="text-[12px] text-slate-400">{t("nhomTheoTrangThai")}</span>
      </div>

      {/* Điện thoại (OGS-256): hàng chip trạng thái cuộn ngang (đủ tên + số thương vụ) thay cho cột bị cắt; bấm chip → thẻ của trạng
          thái đó, mỗi thẻ rộng hết màn. Bấm thẻ mở ngăn chi tiết như máy tính — không thêm thao tác đổi trạng thái. */}
      <div className="md:hidden">
        <div ref={chipRowRef} role="group" aria-label={t("trangThaiThuongVu")}
          className="relative mb-3 flex gap-2 overflow-x-auto pb-1 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {filteredStages.map((stage) => {
            const on = stage.id === mobileStageId;
            return (
              <button key={stage.id} type="button" data-stage-chip={stage.id} aria-pressed={on} onClick={() => setMobilePick(stage.id)}
                className={cn(
                  "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 text-[14px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40",
                  on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 bg-white text-slate-700",
                )}>
                <StatusDot color={stage.color} />
                {t("chipTrangThai", { name: statusText(stage.name), count: stage.deals.length })}
              </button>
            );
          })}
        </div>
        {mobileStage && (
          <div className="space-y-2">
            {mobileStage.deals.length === 0 ? (
              <p className="py-4 text-center text-[14px] text-slate-500">{t("chuaCoDeal")}</p>
            ) : mobileStage.deals.map((deal) => {
              const dealKey = deal.dealCode || (deal.dealNumber ? `${keyPrefix}-${deal.dealNumber}` : null);
              return (
                <button key={deal.id} type="button" onClick={() => openItemPanel(deal.id)} title={t("moNganChiTiet")}
                  className="block w-full space-y-1 rounded-lg border border-slate-200/60 bg-white p-3 text-left transition-colors active:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40">
                  <span className="block break-words text-[15px] font-semibold leading-snug text-slate-800">{deal.title}</span>
                  {deal.customer && (
                    <span className="block break-words text-[13px] text-slate-500">{deal.customer.name}{deal.customer.company ? ` - ${deal.customer.company}` : ""}</span>
                  )}
                  {deal.value > 0 && <span className="block text-[13px] tabular-nums text-slate-500">{t("duKienGiaTri", { value: fmt.moneyCompact(deal.value) })}</span>}
                  <span className="flex items-center gap-2 pt-0.5">
                    {dealKey && <span className="rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-blue-600">{dealKey}</span>}
                    {deal.createdAt && <span className="text-[12px] text-slate-400">{fmt.date(deal.createdAt)}</span>}
                    <span className="flex-1" />
                    {deal.owner && (
                      <UserAvatar name={deal.owner.name} avatarUrl={deal.owner.avatarUrl} className="flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ background: mobileStage.color }} title={deal.owner.name} />
                    )}
                  </span>
                </button>
              );
            })}
            {/* Tạo nhanh thương vụ trong trạng thái đang chọn — như nút "Tạo" cuối mỗi cột trên máy tính ("issue.create"). */}
            {canCreateDeal && (quickAdd === mobileStage.id ? (
              <div className="space-y-2 rounded-lg border border-blue-200 bg-blue-50/30 p-3">
                <Input autoFocus placeholder={t("tenDeal")} value={quickTitle} onChange={(e) => setQuickTitle(e.target.value)}
                  onKeyDown={(e) => { if (isSubmitEnter(e)) handleQuickAdd(mobileStage.id); }}
                  className="h-11 border-slate-200 bg-white text-[16px]" />
                <div className="flex gap-2">
                  <button type="button" onClick={() => setQuickAdd(null)} className={cn(M_BTN_SECONDARY, "flex-1")}>{t("huy")}</button>
                  <button type="button" onClick={() => handleQuickAdd(mobileStage.id)} disabled={creating} className={cn(M_BTN_PRIMARY, "flex-1")}>{creating ? "..." : t("tao")}</button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => { setQuickAdd(mobileStage.id); setQuickTitle(""); }}
                className="flex h-11 w-full items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 text-[14px] font-medium text-slate-500 active:bg-slate-50">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M8 3v10M3 8h10" /></svg>
                {t("tao")}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="hidden gap-3 overflow-x-auto pb-4 md:flex scrollbar-hide [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" style={{ minHeight: 400 }}>
        {filteredStages.map((stage) => {
          const isOver = dragOverStage === stage.id && draggingId;

          return (
            <div key={stage.id} ref={(el) => { colRefs.current[stage.id] = el; }}
              className={`flex w-[280px] min-w-[280px] flex-col rounded-xl border transition-colors ${
                isOver ? "border-blue-300 bg-blue-50/40" : "border-slate-200/60 bg-slate-50/60"
              }`}>
              {/* Stage header */}
              <div className="px-3 py-3 border-b border-slate-200/60">
                <div className="flex items-center gap-2">
                  {/* Chấm màu cột = màu stage, cùng màu chip trạng thái (OGS-124). */}
                  <StatusDot color={stage.color} />
                  <span className="text-[13px] font-bold text-slate-800 truncate">{statusText(stage.name)}</span>
                  <span className="ml-auto flex h-5 min-w-[20px] items-center justify-center rounded-full bg-slate-200/70 px-1.5 text-[10px] font-bold text-slate-500">{stage.deals.length}</span>
                </div>
                {/* Tổng tiền cột: Dự kiến = Σ giá trị deal. */}
                {(() => {
                  const planned = stage.deals.reduce((s, d) => s + (d.value || 0), 0);
                  return (
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 pl-[18px] text-[11px] tabular-nums" title={t("duKienTongTien", { value: fmt.money(planned) })}>
                      <span className="text-slate-500">{t.rich("duKienGon", { value: fmt.moneyCompact(planned), b: (chunks) => <span className="font-semibold text-slate-700">{chunks}</span> })}</span>
                    </div>
                  );
                })()}
              </div>

              {/* Cards */}
              <div className="flex-1 space-y-2 px-2 py-2" style={{ minHeight: 80 }}>
                {stage.deals.map((deal) => {
                  const isDrag = draggingId === deal.id;
                  const dateStr = deal.createdAt ? fmt.date(deal.createdAt) : null;
                  const dealKey = deal.dealCode || (deal.dealNumber ? `${keyPrefix}-${deal.dealNumber}` : null);

                  return (
                    <div key={deal.id} onPointerDown={(e) => handlePointerDown(e, deal, stage.id)}
                      className="group touch-none" style={{ opacity: isDrag ? 0.25 : 1, transition: "opacity 0.2s" }}>
                      <div className={`${deal.canMove ? "cursor-grab active:cursor-grabbing" : "cursor-pointer"} rounded-lg bg-white border border-slate-200/60 shadow-none hover:shadow-md transition-all p-2.5 space-y-1.5`}>
                        {/* Title */}
                        <p className="text-[12px] font-semibold text-slate-800 leading-snug">{deal.title}</p>

                        {/* Customer */}
                        {deal.customer && (
                          <p className="text-[11px] text-slate-500 truncate">{deal.customer.name}{deal.customer.company ? ` - ${deal.customer.company}` : ""}</p>
                        )}

                        {/* Giá trị dự kiến của deal (không phải doanh thu) */}
                        {deal.value > 0 && (
                          <p className="text-[11px] tabular-nums text-slate-500">{t("duKienGiaTri", { value: fmt.moneyCompact(deal.value) })}</p>
                        )}

                        {/* Key + Date + Owner row */}
                        <div className="flex items-center gap-1.5">
                          {dealKey && (
                            <button title={t("moNganChiTiet")}
                              onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); openItemPanel(deal.id); }}
                              className="rounded bg-blue-50 border border-blue-200 px-1 py-0.5 text-[9px] font-mono font-semibold text-blue-600 hover:bg-blue-100">{dealKey}</button>
                          )}
                          {dateStr && (
                            <span className="flex items-center gap-0.5 text-[9px] text-slate-400">
                              <svg width="9" height="9" viewBox="0 0 16 16" fill="none" className="text-slate-300">
                                <rect x="2" y="3" width="12" height="11" rx="1.5" stroke="currentColor" strokeWidth="1.3" />
                                <path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
                              </svg>
                              {dateStr}
                            </span>
                          )}
                          <div className="flex-1" />
                          {deal.owner && (
                            // Chặn pointerdown → bấm avatar mở thẻ hồ sơ, không kéo / mở deal (kéo ở chỗ khác của card như cũ).
                            <span className="inline-flex" onPointerDown={(e) => e.stopPropagation()}>
                              <UserCardTrigger userId={deal.owner.id} name={deal.owner.name}>
                                <UserAvatar name={deal.owner.name} avatarUrl={deal.owner.avatarUrl} className="flex h-5 w-5 items-center justify-center rounded-full text-[7px] font-bold text-white" style={{ background: stage.color }} title={deal.owner.name} />
                              </UserCardTrigger>
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {stage.deals.length === 0 && !draggingId && (
                  <div className="flex h-20 items-center justify-center rounded-lg border-2 border-dashed border-slate-200/50 bg-white/40">
                    <span className="text-[11px] text-slate-300 font-medium">{t("chuaCoDeal")}</span>
                  </div>
                )}

                {/* Quick add — "issue.create" */}
                {!canCreateDeal ? null : quickAdd === stage.id ? (
                  <div className="mt-1 space-y-2 rounded-lg border border-blue-200 bg-blue-50/30 p-2.5 shadow-sm">
                    <Input autoFocus placeholder={t("tenDeal")} value={quickTitle} onChange={(e) => setQuickTitle(e.target.value)}
                      onKeyDown={(e) => { if (isSubmitEnter(e)) handleQuickAdd(stage.id); }}
                      className="h-8 text-[12px] border-slate-200 bg-white" />
                    <div className="flex gap-1.5">
                      <button onClick={() => handleQuickAdd(stage.id)} disabled={creating}
                        className="rounded-md bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                        {creating ? "..." : t("tao")}
                      </button>
                      <button onClick={() => setQuickAdd(null)} className="text-[11px] text-slate-500 px-2 hover:text-slate-700">{t("huy")}</button>
                    </div>
                  </div>
                ) : (
                  <button onClick={() => { setQuickAdd(stage.id); setQuickTitle(""); }}
                    className="mt-1 flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-slate-200/60 px-3 py-2 text-[11px] font-medium text-slate-400 hover:border-slate-300 hover:bg-white hover:text-slate-600 transition-all">
                    <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
                    {t("tao")}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* Add stage column — chỉ người quản lý space (createPipelineStage cần "manage") */}
        {!canManageStages ? null : addingStage ? (
          <div className="flex w-[220px] min-w-[220px] flex-col items-center justify-start rounded-xl border-2 border-dashed border-blue-200 bg-blue-50/30 p-4 gap-2">
            <Input autoFocus placeholder={t("tenStage")} value={newStageName} onChange={(e) => setNewStageName(e.target.value)}
              onKeyDown={(e) => { if (isSubmitEnter(e)) handleAddStage(); }}
              className="h-8 text-[12px] border-slate-200 bg-white" />
            <div className="flex gap-1.5 mt-1">
              <button onClick={handleAddStage} className="rounded-md bg-blue-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700">{t("them")}</button>
              <button onClick={() => { setAddingStage(false); setNewStageName(""); }} className="text-[11px] text-slate-500 px-2 hover:text-slate-700">{t("huy")}</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setAddingStage(true)}
            className="group flex w-[200px] min-w-[200px] flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200/70 bg-slate-50/40 text-slate-400 hover:border-blue-300 hover:bg-blue-50/30 hover:text-blue-500 transition-all">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
            <span className="text-[12px] font-medium">{t("themStage")}</span>
          </button>
        )}
      </div>

      {wonFor && (
        <WonProjectDialog
          dealTitle={wonFor.title}
          stageName={statusText(wonFor.stageName)}
          members={members}
          defaultOwnerId={wonFor.customerOwnerId}
          today={vnToday()}
          saving={wonSaving}
          onCancel={() => setWonFor(null)}
          onConfirm={(values) => void confirmWon(values)}
        />
      )}
      {followUp.node}
      {lossFor && (
        <DealLossDialog
          dealTitle={lossFor.title}
          stageName={statusText(lossFor.stageName)}
          saving={lossSaving}
          onCancel={() => setLossFor(null)}
          onConfirm={(reason) => void confirmLoss(reason)}
        />
      )}

      {/* Drag overlay */}
      {draggingId && draggingDeal && isDragMoving && createPortal(
        <div ref={overlayRef} style={{ position: "fixed", left: 0, top: 0, width: 260, zIndex: 9999, pointerEvents: "none", willChange: "transform" }}>
          <div className="rounded-lg bg-white border-2 shadow-2xl p-3 rotate-2" style={{ borderColor: draggingStageColor }}>
            <p className="text-[13px] font-semibold text-slate-800">{draggingDeal.title}</p>
            {draggingDeal.customer && <p className="text-[11px] text-slate-500 mt-1">{draggingDeal.customer.name}</p>}
          </div>
        </div>,
        document.body,
      )}

      <SidePanel open={panelOpen} onClose={() => { setPanelOpen(false); setPanelItem(null); }} width="w-full sm:w-[45vw] sm:min-w-[480px]"
        title={panelItem ? (
          <ItemPanelBreadcrumb
            item={panelItem as unknown as Parameters<typeof ItemPanelBreadcrumb>[0]["item"]}
            epics={epics}
            spaceId={spaceId}
            spaceKey={spaceKey}
            onOpenItem={openItemPanel}
          />
        ) : ""}>
        {panelLoading ? (
          <div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>
        ) : panelItem ? (
          <Suspense fallback={<div className="p-5 space-y-4"><div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" /><div className="h-32 animate-pulse rounded-lg bg-slate-100" /></div>}>
            <WorkItemDetailPanel
              item={panelItem as unknown as Parameters<typeof WorkItemDetailPanel>[0]["item"]}
              members={members}
              epics={epics}
              workItemTypes={workItemTypes}
              stages={stageList.map((st) => ({ ...st, name: statusText(st.name) }))}
              customers={customers}
              spaceId={spaceId}
              spaceKey={spaceKey}
              onOpenItem={openItemPanel}
              onDeleted={() => { setPanelOpen(false); setPanelItem(null); }}
            />
          </Suspense>
        ) : null}
      </SidePanel>
    </>
  );
}

const norm = (v: string) => v.toLocaleLowerCase("vi").normalize("NFC");

/**
 * 1 bộ lọc trong tấm "Lọc" của điện thoại (OGS-256): dòng tên bộ lọc (kèm các giá trị đang chọn + số) bấm để mở / đóng danh sách ô tick
 * ngay trong tấm — không mở menu nổi đè lên tấm. Danh sách dài (> 8) có ô tìm. Tick là lọc ngay (như máy tính).
 */
function SheetFilter({ label, options, selected, onChange, searchPlaceholder }: {
  label: string;
  options: readonly MultiSelectOption[];
  selected: readonly string[];
  onChange: (next: string[]) => void;
  searchPlaceholder?: string;
}) {
  const t = useTranslations("components.spaces.pipelineBoard");
  const tMenu = useTranslations("components.filters.multiSelectMenu");
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const listId = useId();
  const picked = selected.map((v) => options.find((o) => o.value === v)?.label ?? v);
  const q = norm(query.trim());
  const shown = q ? options.filter((o) => norm(o.label).includes(q)) : options;
  const toggle = (v: string) => onChange(selected.includes(v) ? selected.filter((x) => x !== v) : [...selected, v]);
  return (
    <section className="py-1">
      <button type="button" aria-expanded={open} aria-controls={listId} onClick={() => setOpen((o) => !o)}
        className="flex min-h-12 w-full items-center gap-2 rounded-md text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40">
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-medium text-slate-800">{label}</span>
          {picked.length > 0 && <span className="block break-words text-[13px] text-blue-700">{picked.join(", ")}</span>}
        </span>
        {selected.length > 0 && (
          <span className="shrink-0 rounded-full bg-blue-600 px-2 text-[12px] font-bold leading-5 text-white" aria-label={t("dangChon", { count: selected.length })}>{selected.length}</span>
        )}
        <ChevronDown size={18} className={cn("shrink-0 text-slate-400 transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      {open && (
        <div id={listId} className="pb-2">
          {searchPlaceholder && options.length > 8 && (
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={searchPlaceholder} aria-label={searchPlaceholder}
              className="mb-1 h-11 w-full rounded-lg border border-slate-200 bg-slate-50 px-3 text-[16px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-blue-400 focus:bg-white" />
          )}
          {shown.length === 0 ? (
            <p className="px-1 py-3 text-[14px] text-slate-500">{tMenu("khongTimThay")}</p>
          ) : (
            <ul className="max-h-64 overflow-y-auto overscroll-contain">
              {shown.map((o) => (
                <li key={o.value}>
                  <label className="flex min-h-11 cursor-pointer items-center gap-3 px-1 text-[15px] text-slate-700">
                    <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} className="h-5 w-5 shrink-0 accent-blue-600" />
                    <span className="min-w-0 flex-1 break-words">{o.label}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
