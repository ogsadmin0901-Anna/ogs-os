"use client";

import { useCallback, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, Upload } from "lucide-react";
import { toast } from "sonner";
import { approveTraining, archiveTraining } from "@/actions/agent-training";
import { actionErrorMessage } from "@/lib/action-error";
import { HUB_PATH, hubQuery, type HubAgentView, type HubOverview } from "@/lib/agent-training/hub";
import type { TrainingFilters, TrainingList, TrainingListItem, TrainingSpace } from "@/lib/agent-training/types";
import { cn } from "@/lib/utils";
import { TrainingFilterBar } from "@/components/agent-training/training-filter-bar";
import { TrainingImportDialog } from "@/components/agent-training/training-import-dialog";
import { TrainingList as TrainingRows } from "@/components/agent-training/training-list";
import { TrainingPanel, type PanelTarget } from "@/components/agent-training/training-panel";
import { SearchBox } from "@/components/agent-training/training-search";
import { PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/agent-training/training-ui";
import { HubAgentNav } from "./hub-agent-nav";
import { HubAgentStrip } from "./hub-agent-strip";
import { HubBulkBar, HubEmptyState } from "./hub-list-parts";
import { RoleProfilePanel } from "./role-profile-panel";

// Trang Kiến thức (Users → Agent AI): cột "Xem theo" + (dòng hồ sơ agent đang xem) + tìm / Thêm kiến thức / Tải file + bộ lọc 1 hàng +
// danh sách (Duyệt / Bỏ trên dòng, duyệt hàng loạt khi lọc Chờ duyệt) + panel chi tiết / hồ sơ vai / hộp nhập file. Lựa chọn nằm trên URL
// (trang server đọc lại và tải danh sách); ghi xong → router.refresh().

interface HubBoardProps {
  overview: HubOverview;
  agent: HubAgentView | null;
  filters: TrainingFilters;
  list: TrainingList;
  spaces: TrainingSpace[];
  /** Admin hệ thống — hiện "Xoá vĩnh viễn" (mọi người khác dạy / duyệt / lưu trữ được, không xoá hẳn). */
  isAdmin: boolean;
}

export function HubBoard({ overview, agent, filters, list, spaces, isAdmin }: HubBoardProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [panel, setPanel] = useState<PanelTarget | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [approving, setApproving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const agentId = agent?.id ?? null;
  const selectable = filters.status === "DRAFT";
  const chosen = selectable ? list.items.filter((i) => selected.has(i.id)).map((i) => i.id) : [];

  const go = useCallback(
    (next: TrainingFilters, nextAgent: string | null) => {
      setSelected(new Set());
      startTransition(() => router.replace(`${HUB_PATH}${hubQuery(next, nextAgent)}`, { scroll: false }));
    },
    [router],
  );
  const navigate = useCallback((next: TrainingFilters) => go(next, agentId), [go, agentId]);
  // Đổi agent: vai suy ra từ agent (trang server), các bộ lọc khác giữ nguyên.
  const selectAgent = useCallback((id: string | null) => go({ ...filters, role: null }, id), [go, filters]);
  const refresh = useCallback(() => startTransition(() => router.refresh()), [router]);
  const closePanel = useCallback(() => setPanel(null), []);
  const closeProfile = useCallback(() => setProfileOpen(false), []);
  const openItem = useCallback((id: string) => setPanel({ kind: "edit", id }), []);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(chosen.length === list.items.length ? new Set() : new Set(list.items.map((i) => i.id)));

  async function approve(ids: string[], done: (n: number) => string) {
    const { approved } = await approveTraining(ids);
    toast.success(done(approved));
    setSelected(new Set());
    refresh();
  }

  async function approveChosen() {
    setApproving(true);
    try {
      await approve(chosen, (n) => `Đã duyệt ${n} mục — agent bắt đầu dùng`);
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không duyệt được, thử lại"));
    } finally {
      setApproving(false);
    }
  }

  async function rowAction(item: TrainingListItem, action: "approve" | "discard") {
    setBusyId(item.id);
    try {
      if (action === "approve") await approve([item.id], () => `Đã duyệt “${item.title}” — agent bắt đầu dùng`);
      else {
        await archiveTraining(item.id);
        toast.success(`Đã bỏ “${item.title}” — xem lại ở Đã lưu trữ`);
        refresh();
      }
    } catch (err) {
      toast.error(actionErrorMessage(err, action === "approve" ? "Không duyệt được, thử lại" : "Không bỏ được, thử lại"));
    } finally {
      setBusyId(null);
    }
  }

  // Thêm mới / nhập file mang sẵn vai của agent đang xem (sửa được, chọn "Dùng chung" được) + space đang lọc.
  const roles = filters.role ? [filters.role] : [];
  const spaceId = filters.scope && filters.scope !== "shared" ? filters.scope : null;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[220px_minmax(0,1fr)] lg:items-start">
      <div className="lg:sticky lg:top-4">
        <HubAgentNav agents={overview.agents} selectedId={agentId} onSelect={selectAgent} />
      </div>

      <section aria-label="Kiến thức" className="min-w-0 space-y-3">
        {agent && <HubAgentStrip agent={agent} onShowProfile={() => setProfileOpen(true)} />}

        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 basis-full sm:flex-1 sm:basis-auto">
            <SearchBox value={filters.q ?? ""} onSearch={(q) => navigate({ ...filters, q: q || null })} />
          </div>
          <button type="button" className={PRIMARY_BUTTON} onClick={() => setPanel({ kind: "new", defaults: { roles, spaceId: spaceId ?? "", ...(filters.kind && { kind: filters.kind }) } })}>
            <Plus aria-hidden className="size-3.5" strokeWidth={2.6} />
            Thêm kiến thức
          </button>
          <button type="button" className={SECONDARY_BUTTON} onClick={() => setImportOpen(true)}>
            <Upload aria-hidden className="size-3.5" strokeWidth={2.4} />
            Tải file
          </button>
        </div>

        <TrainingFilterBar filters={filters} counts={list.counts} spaces={spaces} onChange={navigate} />

        {selectable && chosen.length > 0 && (
          <HubBulkBar count={chosen.length} approving={approving} onApprove={approveChosen} onClear={() => setSelected(new Set())} />
        )}

        <div className={cn("transition-opacity", pending && "opacity-60")} aria-busy={pending}>
          {list.items.length === 0 ? (
            <HubEmptyState filters={filters} agent={agent} onImport={() => setImportOpen(true)} />
          ) : (
            <TrainingRows
              items={list.items}
              selectable={selectable}
              selected={selected}
              busyId={busyId}
              onToggle={toggle}
              onToggleAll={toggleAll}
              onOpen={openItem}
              onApprove={(item) => rowAction(item, "approve")}
              onDiscard={(item) => rowAction(item, "discard")}
            />
          )}
        </div>
      </section>

      <RoleProfilePanel role={profileOpen && agent ? agent.role : null} onClose={closeProfile} onOpenItem={openItem} />
      <TrainingPanel target={panel} spaces={spaces} onClose={closePanel} onChanged={refresh} onOpen={openItem} canDelete={isAdmin} />

      {importOpen && (
        <TrainingImportDialog
          spaces={spaces}
          initialDefaults={{ roles, kind: "NOTE", spaceId }}
          onClose={() => setImportOpen(false)}
          onSaved={(count) => {
            setImportOpen(false);
            toast.success(`Đã lưu ${count} mục vào Chờ duyệt`);
            navigate({ ...filters, status: "DRAFT" });
          }}
        />
      )}
    </div>
  );
}
