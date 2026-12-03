"use client";

import { useCallback, useId, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { updateWorkItem } from "@/actions/work-items";
import { toastActionError } from "@/lib/toast-helpers";
import { useBacklogFilters } from "@/hooks/use-backlog-filters";
import { ALL, NO_PRODUCT, collectAssignees, collectProducts } from "@/lib/backlog-filter";
import {
  DISCOVERY_SECTIONS, DISCOVERY_STATE_PARAM, DISCOVERY_STATE_VALUE, RANKED_SECTIONS,
  intakeItemKey, isProposableTypeName, parseDiscoverySection, type DiscoveryLists, type IntakeDecision,
} from "@/lib/intake";
import { DISCOVERY_FILTER_NONE } from "@/lib/validations/intake";
import { isOwnedBy } from "@/lib/space-decision";
import { isDraftId, useWorkItemIntake, type ProposeDraft } from "./use-work-item-intake";
import { useIntakeDragRank } from "./use-intake-drag-rank";
import { countIntakeFilters, matchIntake, sumPoints } from "./intake-filter";
import { DISCOVERY_READ_ONLY_HINT, DISCOVERY_SECTION_HINT } from "./intake-copy";
import { WorkItemIntakeHeader } from "./work-item-intake-header";
import { WorkItemIntakeFilterBar } from "./work-item-intake-filter-bar";
import { WorkItemIntakeBulkBar } from "./work-item-intake-bulk-bar";
import { WorkItemIntakeRow } from "./work-item-intake-row";
import { ProposeUnavailableNote, WorkItemIntakeProposeDialog } from "./work-item-intake-propose-dialog";
import { WorkItemIntakeEmpty } from "./work-item-intake-empty";
import { WorkItemIntakeDeclineDialog } from "./work-item-intake-decline-dialog";
import { WorkItemIntakeAcceptDialog } from "./work-item-intake-accept-dialog";
import { itemPriority } from "./discovery-score-parts";
import { compareDiscoveryRows } from "@/lib/discovery-queue";
import { WorkItemIntakePanel } from "./work-item-intake-panel";
import type { DiscoverySection, IntakeItem, IntakeLists, WorkItemIntakeViewProps } from "./types";

/** Ghi `?state=` (giữ các tham số khác — bộ lọc) mà không gọi lại server. */
function writeSectionToUrl(section: DiscoverySection) {
  const params = new URLSearchParams(window.location.search);
  if (section === "proposed") params.delete(DISCOVERY_STATE_PARAM);
  else params.set(DISCOVERY_STATE_PARAM, DISCOVERY_STATE_VALUE[section]);
  const query = params.toString();
  window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
}

/** 3 mục chờ quyết (Cần quyết định / Tiếp theo / Để sau) xếp theo Ưu tiên PO giảm dần, chưa chấm cuối; hoà → thứ tự xếp hạng. */
function byPriority(lists: IntakeLists): IntakeLists {
  const sort = (items: IntakeItem[]) => items
    .map((item, order) => ({ item, order, priority: itemPriority(item) }))
    .sort(compareDiscoveryRows)
    .map((row) => row.item);
  return { ...lists, proposed: sort(lists.proposed), next: sort(lists.next), later: sort(lists.later) };
}

/**
 * Tab Discovery của space Scrum — anh em của tab Backlog: thanh lọc (y hệt Backlog) rồi MỘT thẻ danh sách. Đầu thẻ là
 * 5 mục (Cần quyết định · Tiếp theo · Để sau · Đã vào Backlog · Không làm) + nút "Đề xuất" (mở hộp đề xuất); dòng cùng
 * lưới với dòng Backlog. 3 mục đầu kéo thả xếp hạng được.
 */
export function WorkItemIntakeView({
  spaceId, spaceKey, spaceType, currentUser, data, members, epics, products, projects, workItemTypes, sprints, releases,
  initialFilters, initialSection,
}: WorkItemIntakeViewProps) {
  const router = useRouter();
  const panelDomId = useId();
  const [panelItemId, setPanelItemId] = useState<string | null>(null);
  const [proposeOpen, setProposeOpen] = useState(false);
  const openProposal = useCallback((id: string) => {
    setProposeOpen(false);
    setPanelItemId(id);
  }, []);
  const { lists: rawLists, busyIds, decide, rank, propose } = useWorkItemIntake({ data, spaceId, currentUser, onOpenItem: openProposal });
  // Danh sách sắp theo Ưu tiên PO (spec 2026-11-10 mục 4.4); kéo thả xếp hạng còn tác dụng giữa các mục cùng Ưu tiên (vd chưa chấm).
  const lists = useMemo(() => byPriority(rawLists), [rawLists]);
  const filterState = useBacklogFilters(initialFilters, currentUser.id);
  const { filters } = filterState;
  const isFiltering = countIntakeFilters(filters) > 0;

  // Mục đang xem: state (bấm đổi ngay) + đồng bộ từ URL khi URL đổi từ bên ngoài (link sâu ?state=declined).
  const searchParams = useSearchParams();
  const urlSection = parseDiscoverySection(searchParams?.get(DISCOVERY_STATE_PARAM) ?? initialSection);
  const [section, setSection] = useState<DiscoverySection>(initialSection);
  const [seenUrlSection, setSeenUrlSection] = useState(urlSection);
  if (urlSection !== seenUrlSection) {
    setSeenUrlSection(urlSection);
    setSection(urlSection);
  }

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [declineTarget, setDeclineTarget] = useState<{ ids: string[]; label: string; bulk: boolean } | null>(null);
  const [acceptTarget, setAcceptTarget] = useState<{ ids: string[]; label: string; bulk: boolean } | null>(null);
  const closeAccept = useCallback(() => setAcceptTarget(null), []);
  const closePanel = useCallback(() => setPanelItemId(null), []);

  const proposableTypes = useMemo(() => workItemTypes.filter((t) => isProposableTypeName(t.name)), [workItemTypes]);
  const allItems = useMemo(() => DISCOVERY_SECTIONS.flatMap((key) => lists[key]), [lists]);
  const productOptions = useMemo(() => collectProducts(allItems), [allItems]);
  const people = useMemo(() => collectAssignees(members, allItems, currentUser.id), [members, allItems, currentUser.id]);
  const visibleBySection = useMemo(() => {
    const pick = (key: DiscoverySection) => (isFiltering
      ? lists[key].filter((item) => matchIntake(item, filters, intakeItemKey(spaceKey, item.taskNumber)))
      : lists[key]);
    return Object.fromEntries(DISCOVERY_SECTIONS.map((key) => [key, pick(key)])) as DiscoveryLists;
  }, [lists, filters, isFiltering, spaceKey]);

  const visible = visibleBySection[section];
  const selectable = section !== "acceptedRecent" && data.canEdit;
  const selectableIds = selectable ? visible.filter((item) => !isDraftId(item.id)).map((item) => item.id) : [];
  const selectedVisible = selectable ? visible.filter((item) => selected.has(item.id)) : [];
  const selectedIds: ReadonlySet<string> = new Set(selectedVisible.map((item) => item.id));
  const allSelected = selectableIds.length > 0 && selectedVisible.length === selectableIds.length;

  const ranked = RANKED_SECTIONS.has(section);
  // Xếp hạng / đổi Epic 1 dòng: "Sửa việc của người khác" (canRank, mọi việc) hoặc "Sửa việc của mình" (canRankOwn) khi
  // là việc của mình — server từ chối kéo việc người khác (chỉ việc của mình đổi chỗ).
  const canRankItem = (item: IntakeItem) =>
    data.canRank || (data.canRankOwn && isOwnedBy(currentUser.id, item.reporterId, item.assigneeId, item.ownerId));
  // Sắp theo Ưu tiên: chỉ dòng PO CHƯA chấm kéo xếp hạng được (dòng đã chấm đứng theo Ưu tiên — kéo cũng bật về chỗ cũ).
  const unscored = (item: IntakeItem) => itemPriority(item) === null;
  const rankableIds = new Set(lists[section].filter((item) => canRankItem(item) && unscored(item)).map((item) => item.id));
  const drag = useIntakeDragRank({
    items: lists[section],
    visible,
    selectedIds,
    canDrag: (id) => rankableIds.has(id),
    // Chỉ có quyền "của mình": dòng của người khác vẫn là chỗ thả, nhưng không kéo được (WorkItemIntakeRow).
    enabled: ranked && (data.canRank || data.canRankOwn),
    onRank: (ids) => void rank(section, ids),
  });

  const keyOf = (item: IntakeItem) => intakeItemKey(spaceKey, item.taskNumber) ?? item.title;
  const filterEpic = filters.epicId !== ALL && filters.epicId !== DISCOVERY_FILTER_NONE
    ? epics.find((e) => e.id === filters.epicId) ?? null : null;
  const filterProductId = filters.products.length === 1 && filters.products[0] !== NO_PRODUCT ? filters.products[0] : null;
  const filterProduct = products.find((p) => p.id === filterProductId) ?? productOptions.find((p) => p.id === filterProductId) ?? null;
  // Hộp đề xuất mở lại = gắn lại theo bộ lọc hiện tại (bấm × trong hộp chỉ bỏ gắn cho lần đó).
  const canPropose = data.canCreate && proposableTypes.length > 0;
  const closePropose = useCallback(() => setProposeOpen(false), []);

  function changeSection(next: DiscoverySection) {
    if (next === section) return;
    setSection(next);
    setSelected(new Set());
    writeSectionToUrl(next);
  }

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  function requestDecision(decision: IntakeDecision, items: IntakeItem[], bulk: boolean) {
    if (items.length === 0) return;
    const target = { ids: items.map((i) => i.id), label: items.length === 1 ? keyOf(items[0]) : `${items.length} mục`, bulk };
    if (decision === "DECLINE") {
      setDeclineTarget(target);
      return;
    }
    // Làm ngay cần dự án: mục chưa gắn dự án → chọn trong hộp (space chưa có dự án nào → Làm ngay như cũ).
    if (decision === "ACCEPT" && projects.length > 0 && items.some((i) => !i.discoveryProjectId)) {
      setAcceptTarget(target);
      return;
    }
    if (bulk) setSelected(new Set());
    void decide(decision, items.map((i) => i.id));
  }

  function confirmDecline(note: string) {
    if (!declineTarget) return;
    const { ids, bulk } = declineTarget;
    setDeclineTarget(null);
    if (bulk) setSelected(new Set());
    void decide("DECLINE", ids, note);
  }

  function confirmAccept(projectId: string) {
    if (!acceptTarget) return;
    const { ids, bulk } = acceptTarget;
    setAcceptTarget(null);
    if (bulk) setSelected(new Set());
    void decide("ACCEPT", ids, null, projectId);
  }

  /** Đề xuất mới nằm ĐẦU "Cần quyết định" → đang xem mục khác thì chuyển về để thấy ngay. */
  function submitProposal(draft: ProposeDraft): Promise<boolean> {
    changeSection("proposed");
    return propose(draft);
  }

  async function changeEpic(item: IntakeItem, epicId: string | null) {
    try {
      await updateWorkItem(item.id, { parentId: epicId });
      router.refresh();
    } catch (err) {
      toastActionError(err, "Không đổi được epic");
    }
  }

  const shown = isFiltering
    ? Object.fromEntries(DISCOVERY_SECTIONS.map((key) => [key, visibleBySection[key].length])) as Record<DiscoverySection, number>
    : null;
  const hint = !data.canEdit ? DISCOVERY_READ_ONLY_HINT : DISCOVERY_SECTION_HINT[section];

  return (
    <div className="space-y-3">
      <WorkItemIntakeFilterBar {...filterState} people={people} currentUserId={currentUser.id} products={productOptions}
        workTypes={proposableTypes} epics={epics}
        points={{ shown: sumPoints(visible), total: sumPoints(lists[section]) }} />

      <section aria-label="Discovery"
        className="rounded-xl border border-slate-200 bg-white shadow-[0_1px_3px_0_rgba(0,0,0,0.06)]">
        <WorkItemIntakeHeader section={section} counts={lists.counts} shown={shown} panelId={panelDomId}
          onChange={changeSection} hint={hint}
          action={canPropose && (
            <button type="button" onClick={() => setProposeOpen(true)} aria-haspopup="dialog" title="Đề xuất User Story mới"
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-md bg-blue-600 pl-2 pr-2.5 text-[12px] font-semibold text-white shadow-[0_1px_2px_rgba(15,23,42,0.12)] transition-colors hover:bg-blue-700 active:bg-blue-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-1">
              <Plus size={14} strokeWidth={2.5} aria-hidden />
              Đề xuất
            </button>
          )}
          selectAll={{
            visible: selectableIds.length > 0,
            checked: allSelected,
            indeterminate: selectedVisible.length > 0 && !allSelected,
            onToggle: () => setSelected(allSelected ? new Set() : new Set(selectableIds)),
          }} />
        <WorkItemIntakeBulkBar section={section} count={selectedVisible.length} canEdit={data.canEdit}
          onDecide={(decision) => requestDecision(decision, selectedVisible, true)} onClear={() => setSelected(new Set())} />

        <div id={panelDomId} role="tabpanel" aria-labelledby={`intake-tab-${section}`}>
          {section === "proposed" && (
            <ProposeUnavailableNote spaceId={spaceId} canCreate={data.canCreate} hasTypes={proposableTypes.length > 0} />
          )}

          {visible.map((item) => (
            <WorkItemIntakeRow key={item.id} item={item} section={section} spaceId={spaceId} spaceKey={spaceKey}
              spaceType={spaceType} epics={epics} canEdit={data.canEdit} canRank={canRankItem(item)} busy={busyIds.has(item.id)} draft={isDraftId(item.id)}
              selected={selectedIds.has(item.id)} onSelect={selectable && !isDraftId(item.id) ? toggleSelect : undefined}
              drag={ranked && !isDraftId(item.id) && unscored(item) ? drag.rowDrag(item.id) : undefined}
              onOpen={(id) => { if (!isDraftId(id)) setPanelItemId(id); }}
              onDecide={(decision, row) => requestDecision(decision, [row], false)}
              onChangeEpic={changeEpic} onDeleted={() => router.refresh()} />
          ))}

          {visible.length === 0 && (
            <WorkItemIntakeEmpty section={section} filteredOut={isFiltering && lists[section].length > 0}
              onClearFilters={filterState.clearFilters} onPropose={canPropose ? () => setProposeOpen(true) : undefined} />
          )}

          {lists[section].length < lists.counts[section] && (
            <p className="border-t border-slate-100 px-4 py-2 text-[12px] text-slate-500">
              Đang hiện {lists[section].length}/{lists.counts[section]} mục — dùng bộ lọc để thu hẹp.
            </p>
          )}
        </div>
      </section>

      <p className="sr-only" aria-live="polite">{drag.liveMessage}</p>

      {proposeOpen && (
        <WorkItemIntakeProposeDialog types={proposableTypes} defaultEpic={filterEpic} defaultProduct={filterProduct}
          onPropose={submitProposal} onClose={closePropose} />
      )}
      <WorkItemIntakeDeclineDialog target={declineTarget?.label ?? null} busy={false}
        onConfirm={confirmDecline} onCancel={() => setDeclineTarget(null)} />
      <WorkItemIntakeAcceptDialog target={acceptTarget?.label ?? null} projects={projects} busy={false}
        onConfirm={confirmAccept} onCancel={closeAccept} />
      <WorkItemIntakePanel itemId={panelItemId} onOpenItem={setPanelItemId} onClose={closePanel}
        spaceId={spaceId} spaceKey={spaceKey} members={members} epics={epics} workItemTypes={workItemTypes}
        sprints={sprints} releases={releases} />
    </div>
  );
}
