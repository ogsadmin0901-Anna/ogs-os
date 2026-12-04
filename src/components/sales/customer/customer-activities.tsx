"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { CustomerActivityType } from "@prisma/client";
import {
  createCustomerActivity,
  deleteCustomerActivity,
  getCustomerActivities,
  updateCustomerActivity,
  type CustomerActivityItem,
  type CustomerFollowUpFilter,
} from "@/actions/crm-customer-activities";
import { CustomSelect } from "@/components/custom-select";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ACTIVITY_TYPES, ActivityForm, ActivityIcon, draftFrom, draftToInput, type ActivityDraft } from "@/components/sales/customer/customer-activity-form";
import { formatVnDate } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { Avatar, BTN_OUTLINE, BTN_SOLID, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { TODO_TITLE, activityMeta, dueState, timeOf } from "@/components/sales/customer/timeline-meta";
import { UserCardTrigger } from "@/components/users/user-card/user-card-trigger";
import { actionErrorMessage } from "@/lib/action-error";

// Tab "Hoạt động" của khách: lọc theo loại (gọi, gặp, email…) + trạng thái việc tiếp theo (còn mở / quá hạn /
// đã xong) — lọc ở server; ghi hoạt động mới; danh sách theo ngày, sửa / xoá (người tạo hoặc Admin), tick việc
// tiếp theo (thêm người được giao).

interface CustomerActivitiesProps {
  customerId: string;
  deals: { id: string; label: string }[];
  members: { id: string; name: string; avatarUrl?: string | null }[];
  meId: string;
  /** "YYYY-MM-DD" hôm nay giờ VN. */
  today: string;
  openNew?: boolean;
  /** Quyền sửa KHÁCH NÀY (của mình / của người khác) — ghi hoạt động mới (sửa / xoá từng dòng theo canEdit / canDelete của dòng). */
  canWrite: boolean;
}

const err = (e: unknown, fallback: string) => actionErrorMessage(e, fallback);

const FOLLOW_UP_OPTIONS: { value: "" | CustomerFollowUpFilter; label: string }[] = [
  { value: "", label: "Mọi trạng thái" },
  { value: "open", label: "Việc tiếp theo còn mở" },
  { value: "overdue", label: "Việc tiếp theo quá hạn" },
  { value: "done", label: "Việc tiếp theo đã xong" },
];

const isTodoOnly = (it: CustomerActivityItem) => it.type === "NOTE" && it.title === TODO_TITLE && !it.note;

export function CustomerActivities({ customerId, deals, members, meId, today, openNew, canWrite }: CustomerActivitiesProps) {
  const router = useRouter();
  const [items, setItems] = useState<CustomerActivityItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [type, setType] = useState<CustomerActivityType | "">("");
  const [followUp, setFollowUp] = useState<"" | CustomerFollowUpFilter>("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(!!openNew && canWrite);
  const [formKey, setFormKey] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<CustomerActivityItem | null>(null);
  const [saving, setSaving] = useState(false);
  const reqRef = useRef(0);
  const filtered = !!type || !!followUp;

  useEffect(() => {
    const req = ++reqRef.current;
    getCustomerActivities({ customerId, page: 1, type: type || null, followUp: followUp || null })
      .then((res) => {
        if (req !== reqRef.current) return;
        setItems(res.items);
        setTotal(res.total);
        setPage(1);
        setLoadError(null);
      })
      .catch((e) => req === reqRef.current && setLoadError(err(e, "Không tải được hoạt động")));
  }, [customerId, type, followUp]);

  async function loadMore() {
    try {
      const res = await getCustomerActivities({ customerId, page: page + 1, type: type || null, followUp: followUp || null });
      setItems((prev) => [...(prev ?? []), ...res.items.filter((i) => !(prev ?? []).some((p) => p.id === i.id))]);
      setTotal(res.total);
      setPage(page + 1);
    } catch (e) {
      toast.error(err(e, "Không tải thêm được"));
    }
  }

  async function create(d: ActivityDraft) {
    setSaving(true);
    try {
      const created = await createCustomerActivity({ customerId, ...draftToInput(d) });
      const matches = (!type || created.type === type) && !followUp;
      if (matches) setItems((prev) => [created, ...(prev ?? [])].sort((a, b) => (a.occurredAt < b.occurredAt ? 1 : -1)));
      if (matches) setTotal((t) => t + 1);
      setFormKey((k) => k + 1);
      setShowForm(false);
      toast.success("Đã ghi hoạt động");
      router.refresh();
    } catch (e) {
      toast.error(err(e, "Không lưu được hoạt động"));
    } finally {
      setSaving(false);
    }
  }

  async function update(id: string, patch: Record<string, unknown>, ok?: string) {
    setSaving(true);
    try {
      const updated = await updateCustomerActivity(id, patch);
      setItems((prev) => (prev ?? []).map((i) => (i.id === id ? updated : i)));
      setEditingId(null);
      if (ok) toast.success(ok);
      router.refresh();
    } catch (e) {
      toast.error(err(e, "Không lưu được"));
    } finally {
      setSaving(false);
    }
  }

  async function remove(item: CustomerActivityItem) {
    setDeleting(null);
    try {
      await deleteCustomerActivity(item.id);
      setItems((prev) => (prev ?? []).filter((i) => i.id !== item.id));
      setTotal((t) => Math.max(0, t - 1));
      toast.success("Đã xoá hoạt động");
      router.refresh();
    } catch (e) {
      toast.error(err(e, "Không xoá được"));
    }
  }

  const dealLabel = new Map(deals.map((d) => [d.id, d.label]));
  const groups: { day: string; items: CustomerActivityItem[] }[] = [];
  for (const it of items ?? []) {
    const day = formatVnDate(it.occurredAt);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.items.push(it);
    else groups.push({ day, items: [it] });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Lọc theo loại hoạt động">
          <FilterChip active={!type} onClick={() => setType("")}>Tất cả</FilterChip>
          {ACTIVITY_TYPES.map((t) => (
            <FilterChip key={t.value} active={type === t.value} onClick={() => setType(type === t.value ? "" : t.value)}>
              <ActivityIcon type={t.value} size={12} />
              {t.label}
            </FilterChip>
          ))}
        </div>
        <div className="w-[210px] [&_button]:h-8 [&_button]:text-[12px]">
          <CustomSelect value={followUp} onChange={(v) => setFollowUp(v as "" | CustomerFollowUpFilter)} options={FOLLOW_UP_OPTIONS} aria-label="Lọc theo việc tiếp theo" />
        </div>
        {!showForm && canWrite && (
          <button type="button" onClick={() => setShowForm(true)} className={`${BTN_SOLID} ml-auto`}>
            <Icon name="plus" size={14} strokeWidth={2.2} /> Ghi hoạt động
          </button>
        )}
      </div>

      {showForm && (
        <section className={`${CARD} p-4`}>
          <h2 className="mb-3 text-[13px] font-semibold text-slate-800">Ghi hoạt động</h2>
          <ActivityForm
            key={formKey}
            initial={draftFrom(null, meId)}
            deals={deals}
            members={members}
            submitLabel="Lưu hoạt động"
            saving={saving}
            onSubmit={create}
            onCancel={() => setShowForm(false)}
            autoFocus
          />
        </section>
      )}

      {loadError ? (
        <p className="text-[13px] text-red-600">{loadError}</p>
      ) : items === null ? (
        <div className={`${CARD} space-y-3 p-4`} aria-busy="true">
          {Array.from({ length: 4 }, (_, i) => <div key={i} className="h-10 animate-pulse rounded-md bg-slate-100" />)}
        </div>
      ) : items.length === 0 ? (
        <div className={`${CARD} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-500"><Icon name="activity" size={18} /></span>
          <p className="text-[13px] text-slate-600">{filtered ? "Không có hoạt động nào khớp bộ lọc." : "Chưa ghi hoạt động nào với khách này."}</p>
          {filtered ? (
            <button type="button" className={BTN_OUTLINE} onClick={() => { setType(""); setFollowUp(""); }}>Xoá bộ lọc</button>
          ) : (
            !showForm && canWrite && <button type="button" className={BTN_OUTLINE} onClick={() => setShowForm(true)}>Ghi hoạt động đầu tiên</button>
          )}
        </div>
      ) : (
        <ol className="space-y-4" aria-label="Hoạt động với khách">
          {groups.map((g) => (
            <li key={g.day}>
              <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-600">{g.day}</h3>
              <ul className={`${CARD} divide-y divide-slate-100`}>
                {g.items.map((it) =>
                  editingId === it.id ? (
                    <li key={it.id} className="p-4">
                      <ActivityForm
                        initial={draftFrom(it, meId)}
                        deals={deals}
                        members={members}
                        submitLabel="Lưu thay đổi"
                        saving={saving}
                        onSubmit={(d) => update(it.id, draftToInput(d), "Đã lưu hoạt động")}
                        onCancel={() => setEditingId(null)}
                      />
                    </li>
                  ) : (
                    <ActivityRow
                      key={it.id}
                      item={it}
                      today={today}
                      meId={meId}
                      dealLabel={it.dealId ? (dealLabel.get(it.dealId) ?? null) : null}
                      onEdit={() => setEditingId(it.id)}
                      onDelete={() => setDeleting(it)}
                      onToggleDone={() => update(it.id, { followUpDone: !it.followUpDone }, it.followUpDone ? "Đã mở lại việc tiếp theo" : "Đã đánh dấu xong")}
                    />
                  ),
                )}
              </ul>
            </li>
          ))}
        </ol>
      )}
      {items && items.length < total && (
        <div className="flex justify-center">
          <button type="button" onClick={loadMore} className={BTN_OUTLINE}>
            Xem thêm ({total - items.length})
          </button>
        </div>
      )}
      <ConfirmDialog
        open={!!deleting}
        variant="danger"
        title="Xoá hoạt động này?"
        description={deleting?.title ?? deleting?.note?.slice(0, 120) ?? undefined}
        confirmLabel="Xoá"
        cancelLabel="Không xoá"
        onConfirm={() => deleting && remove(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-2.5 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
        active ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
      }`}
    >
      {children}
    </button>
  );
}

function ActivityRow({
  item,
  today,
  meId,
  dealLabel,
  onEdit,
  onDelete,
  onToggleDone,
}: {
  item: CustomerActivityItem;
  today: string;
  meId: string;
  dealLabel: string | null;
  onEdit: () => void;
  onDelete: () => void;
  onToggleDone: () => void;
}) {
  const todoOnly = isTodoOnly(item);
  const meta = activityMeta(item.type);
  const typeLabel = todoOnly ? TODO_TITLE : meta.label;
  const due = item.followUpAt && !item.followUpDone ? dueState(item.followUpAt, today) : null;
  const canToggle = item.canEdit || item.followUpBy?.id === meId;
  const dueTone = item.followUpDone
    ? "border-slate-200 bg-slate-50 text-slate-500"
    : due?.tone === "overdue"
      ? "border-red-200 bg-red-50 text-red-700"
      : due?.tone === "today"
        ? "border-amber-200 bg-amber-50 text-amber-800"
        : "border-slate-200 bg-white text-slate-700";
  return (
    <li className="group flex gap-3 p-3 sm:px-4">
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white ${todoOnly ? "bg-blue-600" : meta.dot}`} title={typeLabel}>
        {todoOnly ? <Icon name="todo" size={14} strokeWidth={2} /> : <ActivityIcon type={item.type} size={14} />}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] text-slate-800">
          <span className={`font-semibold ${todoOnly ? "text-blue-700" : meta.text}`}>{typeLabel}</span>
          {item.title && !todoOnly && <span className="font-semibold">: {item.title}</span>}
        </p>
        {item.note && <p className="mt-0.5 whitespace-pre-line break-words text-[13px] text-slate-700">{item.note}</p>}
        <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[12px] text-slate-500">
          <UserCardTrigger userId={item.createdBy.id} name={item.createdBy.name} className="inline-flex min-w-0 items-center gap-1.5">
            <Avatar name={item.createdBy.name} avatarUrl={item.createdBy.avatarUrl} size={16} />
            <span className="hover:underline">{item.createdBy.name}</span>
          </UserCardTrigger>
          · {timeOf(item.occurredAt)}
          {dealLabel && <> · Deal {dealLabel}</>}
        </p>
        {item.followUpAt && (
          <label className={`mt-2 flex items-start gap-2 rounded-md border px-2.5 py-1.5 text-[12px] ${dueTone}`}>
            <input type="checkbox" checked={item.followUpDone} disabled={!canToggle} onChange={onToggleDone} className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300 accent-blue-600" aria-label="Đã làm việc tiếp theo" />
            <span className={item.followUpDone ? "line-through" : ""}>
              <span className="font-semibold">{todoOnly ? "Hạn" : "Việc tiếp theo"} {item.followUpAt.split("-").reverse().join("/")}</span>
              {due?.tone === "overdue" && <span className="font-semibold"> · Quá hạn</span>}
              {due?.tone === "today" && <span className="font-semibold"> · Hôm nay</span>}
              {item.followUpNote && <>: {item.followUpNote}</>}
              {item.followUpBy && <> — {item.followUpBy.name}</>}
            </span>
          </label>
        )}
      </div>
      {(item.canEdit || item.canDelete) && (
        <div className="flex shrink-0 items-start gap-1 opacity-100 sm:opacity-0 sm:transition-opacity sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
          {item.canEdit && <button type="button" onClick={onEdit} className={`rounded-md px-2 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-100 ${FOCUS_RING}`}>Sửa</button>}
          {item.canDelete && <button type="button" onClick={onDelete} className={`rounded-md px-2 py-1 text-[12px] font-medium text-red-600 hover:bg-red-50 ${FOCUS_RING}`}>Xoá</button>}
        </div>
      )}
    </li>
  );
}
