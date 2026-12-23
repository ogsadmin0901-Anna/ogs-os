"use client";

import { useEffect, useRef, useState, type ComponentProps } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ScrollTabsNav } from "@/components/os/scroll-tabs-nav";
import { deleteGoal } from "@/actions/goals";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import dynamic from "next/dynamic";
import type { MeetingsSection } from "@/components/goals/meetings-section";
import type { ActionItems } from "@/components/goals/action-items";
import type { GoalAttachments } from "@/components/goals/goal-attachments";
import { GoalDescription } from "@/components/goals/goal-description";
import { GoalDetailSidebar } from "@/components/goals/goal-detail-sidebar";
import { ChildGoalsTab, KeyResultsTab } from "@/components/goals/goal-detail-sections";
import { GoalUpdatesPanel } from "@/components/goals/goal-updates-panel";
import { GoalBusinessPanel } from "@/components/goals/goal-business-panel";
import type { GoalBizPanelData } from "@/lib/ceo/goal-business-types";

import { GoalIcon, GoalScoreDots, GoalStatusLozenge, PersonAvatar } from "@/components/goals/goal-ui";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { useGoalSave } from "@/components/goals/use-goal-save";
import { fmtDateVN } from "@/lib/date-range";
import type { GoalNoteKind } from "@prisma/client";
import type {
  GoalDetailData,
  GoalEpicItem,
  GoalKrItem,
  GoalNoteItem,
  GoalPickerOption,
  GoalUpdateItem,
} from "@/lib/goal-types";
import { actionErrorMessage } from "@/lib/action-error";

interface Option {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

// Tab phụ + popup tải khi cần (tab mặc định "Cập nhật" tải ngay) → giảm JS tải lần đầu của trang goal.
const TabLoading = () => <div className="m-4 h-24 animate-pulse rounded-lg bg-slate-50" />;
const GoalEpicsTab = dynamic(() => import("@/components/goals/goal-epics-tab").then((m) => m.GoalEpicsTab), { loading: TabLoading });
const GoalNotesTab = dynamic(() => import("@/components/goals/goal-notes-tab").then((m) => m.GoalNotesTab), { loading: TabLoading });
const MeetingsSectionLazy = dynamic(() => import("@/components/goals/meetings-section").then((m) => m.MeetingsSection), { loading: TabLoading });
const ActionItemsLazy = dynamic(() => import("@/components/goals/action-items").then((m) => m.ActionItems), { loading: TabLoading });
const GoalAttachmentsLazy = dynamic(() => import("@/components/goals/goal-attachments").then((m) => m.GoalAttachments), { loading: TabLoading });
const CommentsSection = dynamic(() => import("@/components/comments-section").then((m) => m.CommentsSection), { loading: TabLoading });
const KrDialog = dynamic(() => import("@/components/goals/kr-dialog").then((m) => m.KrDialog));
const GoalCreateDialog = dynamic(() => import("@/components/goals/goal-create-dialog").then((m) => m.GoalCreateDialog));

/** Quyền của người xem (server tính theo src/lib/goal-rules.ts — server action kiểm lại cùng luật). */
export interface GoalPermissions {
  userId: string;
  /** goals.edit (ADMIN luôn có): sửa goal của người khác — kiểm duyệt (sửa / xoá) update của người khác. */
  canEditOthers: boolean;
  /** Sửa goal này (goals.edit, hoặc goals.edit_own khi là PIC / người tạo): tên, mô tả, chi tiết, KR, update, họp, file. */
  canEdit: boolean;
  /** Quyền goals.create: tạo goal con. */
  canCreate: boolean;
  /** Xoá goal này (goals.delete, hoặc goals.delete_own khi là PIC / người tạo). */
  canDelete: boolean;
  /** Sửa được goal, hoặc PIC của KR trong goal: ghi Learnings / Risks / Decisions. */
  canWriteNotes: boolean;
}

export interface GoalDetailViewProps {
  goal: GoalDetailData;
  meetings: ComponentProps<typeof MeetingsSection>["meetings"];
  actionItems: ComponentProps<typeof ActionItems>["items"];
  attachments: ComponentProps<typeof GoalAttachments>["attachments"];
  updates: GoalUpdateItem[];
  epics: GoalEpicItem[];
  notes: GoalNoteItem[];
  users: Option[];
  products: Option[];
  goalOptions: GoalPickerOption[];
  permissions: GoalPermissions;
  initialTab?: string;
  /** OGS-78: phần "Mục tiêu kinh doanh" (số theo quyền, dự án liên kết, quyền sửa). */
  business?: GoalBizPanelData | null;
}

const TAB_KEYS = ["updates", "krs", "epics", "learnings", "risks", "decisions", "meetings", "discussion"] as const;
type TabKey = (typeof TAB_KEYS)[number];
const isTabKey = (v: string | undefined): v is TabKey => !!v && (TAB_KEYS as readonly string[]).includes(v);
const NOTE_TABS: { key: TabKey; kind: GoalNoteKind; label: string }[] = [
  { key: "learnings", kind: "LEARNING", label: "Learnings" },
  { key: "risks", kind: "RISK", label: "Risks" },
  { key: "decisions", kind: "DECISION", label: "Decisions" },
];

export function GoalDetailView({
  goal,
  meetings,
  actionItems,
  attachments,
  updates,
  epics,
  notes,
  users,
  products,
  goalOptions,
  permissions,
  initialTab,
  business,
}: GoalDetailViewProps) {
  const [tab, setTab] = useState<TabKey>(isTabKey(initialTab) ? initialTab : "updates");
  // Lưu id (không lưu bản sao KR) → popup luôn đọc KR mới nhất sau router.refresh().
  const [krDialog, setKrDialog] = useState<{ krId: string | null } | null>(null);
  const dialogKr: GoalKrItem | null = krDialog?.krId ? goal.keyResults.find((k) => k.id === krDialog.krId) ?? null : null;
  const [createChild, setCreateChild] = useState(false);
  const { canEdit, canCreate, userId } = permissions;

  // Giữ tab trên URL (?tab=) để chia sẻ link / F5 không mất tab — không gọi lại server.
  function selectTab(key: TabKey) {
    setTab(key);
    const url = new URL(window.location.href);
    if (key === "updates") url.searchParams.delete("tab");
    else url.searchParams.set("tab", key);
    window.history.replaceState(null, "", url);
  }

  const noteCount = (kind: GoalNoteKind) => notes.filter((n) => n.kind === kind).length;
  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: "updates", label: "Cập nhật", count: updates.length },
    { key: "krs", label: "Key Results", count: goal.keyResults.length },
    { key: "epics", label: "Epic", count: epics.length },
    ...NOTE_TABS.map((t) => ({ key: t.key, label: t.label, count: noteCount(t.kind) })),
    { key: "meetings", label: "Họp", count: meetings.length + actionItems.length },
    { key: "discussion", label: "Thảo luận", count: attachments.length || undefined },
  ];
  const noteTab = NOTE_TABS.find((t) => t.key === tab);

  return (
    <div className="space-y-5 animate-fade-in">
      <GoalHeader goal={goal} permissions={permissions} />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 space-y-5">
          <section aria-label="Mô tả">
            <h2 className="mb-1.5 text-[13px] font-semibold text-slate-800">Mô tả</h2>
            <GoalDescription goalId={goal.id} value={goal.description} canEdit={canEdit} />
          </section>

          <section className="rounded-xl border border-slate-200/70 bg-white shadow-none">
            <ScrollTabsNav as="div" role="tablist" ariaLabel="Nội dung goal" activeKey={tab} className="flex gap-1 border-b border-slate-100 px-2">
              {tabs.map((t) => {
                const active = tab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    role="tab"
                    id={`goal-tab-${t.key}`}
                    aria-selected={active}
                    aria-controls={`goal-panel-${t.key}`}
                    onClick={() => selectTab(t.key)}
                    className={`relative shrink-0 px-3 py-2.5 text-[13px] font-medium transition-colors ${active ? "text-blue-600" : "text-slate-600 hover:text-slate-900"}`}
                  >
                    {t.label}
                    {t.count != null && t.count > 0 && (
                      <span className={`ml-1.5 rounded-full px-1.5 py-px text-[11px] font-semibold tabular-nums ${active ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-600"}`}>
                        {t.count}
                      </span>
                    )}
                    {active && <span className="absolute inset-x-2 -bottom-px h-0.5 rounded-full bg-blue-600" />}
                  </button>
                );
              })}
            </ScrollTabsNav>

            <div role="tabpanel" id={`goal-panel-${tab}`} aria-labelledby={`goal-tab-${tab}`}>
              {tab === "updates" && (
                <GoalUpdatesPanel
                  target={{ goalId: goal.id }}
                  canPost={canEdit}
                  currentUserId={userId}
                  canEditOthers={permissions.canEditOthers}
                  status={goal.status}
                  score={goal.score}
                  targetDate={goal.endDate}
                  startDate={goal.startDate}
                  initialUpdates={updates}
                />
              )}
              {tab === "krs" && (
                <KeyResultsTab
                  keyResults={goal.keyResults}
                  canAdd={canEdit}
                  onAdd={() => setKrDialog({ krId: null })}
                  onOpen={(kr) => setKrDialog({ krId: kr.id })}
                />
              )}
              {tab === "epics" && <GoalEpicsTab goalId={goal.id} goalTitle={goal.title} epics={epics} />}
              {noteTab && (
                <GoalNotesTab
                  key={noteTab.kind}
                  goalId={goal.id}
                  kind={noteTab.kind}
                  notes={notes.filter((n) => n.kind === noteTab.kind)}
                  canWrite={permissions.canWriteNotes}
                  canModerate={canEdit}
                  currentUserId={userId}
                  people={users}
                />
              )}
              {tab === "meetings" && (
                <div className="space-y-4 p-4">
                  <MeetingsSectionLazy goalId={goal.id} goalTitle={goal.title} meetings={meetings} users={users} canManage={canEdit} />
                  <ActionItemsLazy
                    goalId={goal.id}
                    items={actionItems}
                    users={users}
                    meetings={meetings.map((m) => ({ id: m.id, title: m.title }))}
                    canManage={canEdit}
                  />
                </div>
              )}
              {tab === "discussion" && (
                <div className="space-y-5 p-4">
                  <GoalAttachmentsLazy goalId={goal.id} attachments={attachments} canManage={canEdit} />
                  <CommentsSection goalId={goal.id} currentUserId={userId} />
                </div>
              )}
            </div>
          </section>
        </div>

        <div className="min-w-0 space-y-4 xl:sticky xl:top-4">
          {business && <GoalBusinessPanel goalId={goal.id} data={business} />}
          <GoalDetailSidebar goal={goal} users={users} products={products} goalOptions={goalOptions} canEdit={canEdit} currentUserId={userId} canEditOthers={permissions.canEditOthers} />
          <section className="rounded-xl border border-slate-200/70 bg-white shadow-none" aria-label="Goal con">
            <h2 className="flex items-center gap-1.5 px-4 pb-1 pt-3 text-[13px] font-semibold text-slate-800">
              Goal con
              {goal.children.length > 0 && <span className="text-[12px] font-normal text-slate-500">({goal.children.length})</span>}
            </h2>
            <ChildGoalsTab goals={goal.children} canAdd={canCreate} onAdd={() => setCreateChild(true)} compact />
          </section>
        </div>
      </div>

      {krDialog && (krDialog.krId == null || dialogKr) && (
        <KrDialog
          key={krDialog.krId ?? "new"}
          goalId={goal.id}
          goalTitle={goal.title}
          kr={dialogKr}
          users={users}
          // KR đã có: cờ của chính KR (sửa được goal, hoặc PIC của KR); KR mới / xoá KR = sửa goal.
          canEdit={dialogKr ? dialogKr.canEdit : canEdit}
          canDelete={canEdit}
          currentUserId={userId}
          canEditOthers={permissions.canEditOthers}
          onClose={() => setKrDialog(null)}
        />
      )}
      {createChild && (
        <GoalCreateDialog
          onClose={() => setCreateChild(false)}
          users={users}
          products={products}
          goalOptions={goalOptions}
          currentUserId={userId}
          defaultParentId={goal.id}
          biz={business ?? undefined}
        />
      )}
    </div>
  );
}

function GoalHeader({ goal, permissions }: { goal: GoalDetailData; permissions: GoalPermissions }) {
  const router = useRouter();
  const { save, saving } = useGoalSave(goal.id);
  const [editingTitle, setEditingTitle] = useState(false);
  const [title, setTitle] = useState(goal.title);
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const due = fmtDateVN(goal.endDate);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [menuOpen]);

  async function commitTitle() {
    const next = title.trim();
    if (!next || next === goal.title) {
      setTitle(goal.title);
      setEditingTitle(false);
      return;
    }
    if (await save({ title: next })) {
      setEditingTitle(false);
      // Breadcrumb (layout) tự lấy tên goal 1 lần → báo để cập nhật ngay.
      window.dispatchEvent(new CustomEvent("goal-title-changed", { detail: { id: goal.id, title: next } }));
    }
  }

  async function copyLink() {
    setMenuOpen(false);
    try {
      await navigator.clipboard.writeText(window.location.href.split("?")[0]);
      toast.success("Đã sao chép liên kết goal");
    } catch {
      toast.error("Không sao chép được liên kết");
    }
  }

  async function handleDelete() {
    setConfirmDelete(false);
    try {
      await deleteGoal(goal.id);
      toast.success("Đã xoá goal");
      router.push("/goals");
    } catch (err) {
      toast.error(actionErrorMessage(err, "Không xoá được goal"));
    }
  }

  return (
    <header className="flex items-start gap-3">
      <span className="mt-1.5">
        <GoalIcon isParent={goal.children.length > 0} size={22} />
      </span>
      <div className="min-w-0 flex-1">
        {editingTitle ? (
          <input
            autoFocus
            aria-label="Tên goal"
            value={title}
            maxLength={200}
            disabled={saving}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={commitTitle}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
              if (e.key === "Escape") { setTitle(goal.title); setEditingTitle(false); }
            }}
            className="w-full rounded-md border border-blue-500 bg-white px-2 py-0.5 text-[22px] font-bold leading-tight text-slate-900 outline-none ring-2 ring-blue-500/15"
          />
        ) : permissions.canEdit ? (
          <h1>
            <button
              type="button"
              onClick={() => { setTitle(goal.title); setEditingTitle(true); }}
              title="Bấm để sửa tên"
              className="-mx-2 rounded-md px-2 py-0.5 text-left text-[22px] font-bold leading-tight text-slate-900 transition-colors hover:bg-slate-100"
            >
              {goal.title}
            </button>
          </h1>
        ) : (
          <h1 className="text-[22px] font-bold leading-tight text-slate-900">{goal.title}</h1>
        )}

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-slate-600">
          <GoalStatusLozenge status={goal.status} score={goal.score} />
          <GoalScoreDots status={goal.status} score={goal.score} />
          <span className="text-slate-300" aria-hidden>·</span>
          <span>Mục tiêu: <span className="font-medium text-slate-700">{due ?? "chưa đặt"}</span></span>
          <span className="text-slate-300" aria-hidden>·</span>
          <UserCardTrigger userId={goal.owner?.id} name={goal.owner?.name} className="inline-flex items-center gap-1.5">
            <PersonAvatar person={goal.owner} size={20} />
            <span className={`font-medium text-slate-700${goal.owner ? " hover:underline" : ""}`}>{goal.owner?.name ?? "Chưa gán"}</span>
          </UserCardTrigger>
          {goal.parent && (
            <>
              <span className="text-slate-300" aria-hidden>·</span>
              <span className="min-w-0 truncate">
                Thuộc goal{" "}
                <Link href={`/goals/${goal.parent.id}`} className="font-medium text-blue-600 hover:underline">{goal.parent.title}</Link>
              </span>
            </>
          )}
        </div>
      </div>

      <div className="relative shrink-0" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((o) => !o)}
          aria-label="Thao tác khác"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          className="flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
        </button>
        {menuOpen && (
          <div role="menu" className="absolute right-0 top-9 z-20 w-48 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
            <button type="button" role="menuitem" onClick={copyLink} className="block w-full px-3 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50">
              Sao chép liên kết
            </button>
            {permissions.canDelete && (
              <button
                type="button"
                role="menuitem"
                onClick={() => { setMenuOpen(false); setConfirmDelete(true); }}
                className="block w-full px-3 py-2 text-left text-[13px] font-medium text-red-600 hover:bg-red-50"
              >
                Xoá goal
              </button>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={confirmDelete}
        title="Xoá goal này?"
        description="Xoá vĩnh viễn goal cùng Key Result, toàn bộ lịch sử cập nhật, Learnings / Risks / Decisions, meeting, action plan, file và bình luận. Goal con chuyển thành goal gốc; epic đang gắn chỉ được gỡ (không xoá epic)."
        confirmLabel="Xoá goal"
        cancelLabel="Huỷ"
        variant="danger"
        onConfirm={handleDelete}
        onCancel={() => setConfirmDelete(false)}
      />
    </header>
  );
}
