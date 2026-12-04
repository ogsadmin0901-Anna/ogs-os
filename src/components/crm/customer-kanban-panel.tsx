"use client";

// Panel khách trên Kanban khách hàng (EXC-2048 mục 7, EXC-2176): xem thông tin cơ bản, sửa PIC / Product line đã dùng / Nhóm
// khách rồi bấm "Lưu" (lưu qua updateCustomer — cùng luật quyền + lịch sử với trang khách), đổi Stage (góp ý binh.lt — lưu qua
// moveCustomerStage, cùng luật quyền + lịch sử với kéo thẻ), đọc / viết bình luận (cùng bình luận với tab Bình luận của trang
// khách). Người không có quyền thấy các ô ở dạng xem.
// EXC-2195: Link Facebook / Link Google Maps — nút mở link ở tab mới (mọi người xem) + nút sửa (người sửa được khách), lưu
// riêng từng link qua updateCustomerCells (cùng luật quyền + lịch sử + kiểm link với Sheet).
// Mục "Hồ sơ khách": Tỉnh thành sửa tại chỗ (ô gõ tự do có gợi ý tỉnh — như Sheet, lưu qua updateCustomerCells); Điểm mạnh /
// Điểm yếu chỉ xem (sửa ở trang khách hoặc Sheet).
// EXC-2219: Vị trí (ghim bản đồ) — nút "Đặt vị trí" / "Sửa" mở đúng hộp chọn vị trí của trang khách, lưu qua
// updateCustomerProfile (cùng luật quyền + lịch sử với thẻ "Vị trí (Maps)"). Panel dùng chung cho kiểu xem Bản đồ.
// EXC-2291: mục "Insight KH" (chỉ xem, mới nhất lên đầu) — CustomerInsightsSection.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ExternalLink, Pencil, X } from "lucide-react";
import { updateCustomer } from "@/actions/crm";
import { getCustomerProfile, updateCustomerProfile, type CustomerProfile } from "@/actions/crm-customer-profile";
import { updateCustomerCells } from "@/actions/crm-customer-sheet";
import { getCustomerKanbanPeek, moveCustomerStage, type CustomerKanbanPeek } from "@/actions/crm-customer-stages";
import { CommentsSection, type CommentsSectionTexts } from "@/components/comments-section";
import { CustomerInsightsSection } from "@/components/crm/customer-insights-section";
import { CustomSelect } from "@/components/custom-select";
import { LocationDialog } from "@/components/crm/location-dialog";
import { MultiSelectMenu } from "@/components/filters/multi-select-menu";
import { FieldRow, PanelSection } from "@/components/panel/panel-kit";
import { SidePanel } from "@/components/side-panel";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { actionErrorMessage, isNetworkError } from "@/lib/action-error";
import { VN_PROVINCES, formatLatLng, googleMapsUrl, type LatLng } from "@/lib/crm/customer-profile";
import { NO_GROUP_LABEL, groupSelectOptions, sortNamesVi, type GroupRef } from "@/lib/crm/customer-group-model";
import { LOCATION_EMPTY, customerPoint, locationCellText } from "@/lib/crm/customer-map-model";
import { CUSTOMER_LINK_FIELDS, CUSTOMER_LINK_LABEL, normalizeCustomerLink, openableLink, type CustomerLinkField } from "@/lib/crm/customer-links";
import {
  formatInteractionDate,
  kanbanPanelSavePlan,
  type KanbanCard,
  type KanbanPanelDraft,
  type StageRef,
} from "@/lib/crm/customer-stage-model";
import type { CrmPerson } from "@/components/crm/crm-page-utils";

const COMMENT_TEXTS: CommentsSectionTexts = {
  heading: "Bình luận",
  placeholder: "Viết bình luận…",
  submit: "Gửi",
  submitting: "Đang gửi…",
  cancel: "Huỷ",
  empty: "Chưa có bình luận nào",
  remove: "Xoá",
  loadFailed: "Không tải được bình luận — thử lại sau",
  actionFailed: "Không lưu được bình luận — thử lại sau",
};

const SAVE_FAILED = "Không lưu được — thử lại sau ít phút, nếu vẫn lỗi hãy báo quản trị";
const SAVE_OFFLINE = "Mất kết nối, chưa lưu được — kiểm tra mạng rồi bấm Lưu lại";
const STAGE_FAILED = "Đã lưu người phụ trách, Product line, nhóm nhưng chưa đổi được stage";
const DASH = <span className="text-slate-400">—</span>;
const textOrDash = (v: string | null | undefined) => (v?.trim() ? v : DASH);

type PeekState = { status: "loading" } | { status: "error" } | { status: "ready"; peek: CustomerKanbanPeek; profile: CustomerProfile };

type Draft = KanbanPanelDraft;

const draftOf = (p: CustomerKanbanPeek): Draft => ({
  ownerId: p.ownerId ?? "",
  groupId: p.customerGroupId ?? "",
  lineIds: p.productLineIds,
  stageId: p.stageId ?? "",
});

const saveErrorText = (err: unknown) => (isNetworkError(err) ? SAVE_OFFLINE : actionErrorMessage(err, SAVE_FAILED));

interface Props {
  spaceId: string;
  card: KanbanCard | null;
  /** Sale của space (người thật — không có bot / tài khoản admin). */
  members: CrmPerson[];
  groups: GroupRef[];
  productLines: { id: string; name: string }[];
  /** Stage của space theo thứ tự cột trên Kanban. */
  stages: StageRef[];
  /** Đổi stage xong → Kanban chuyển thẻ sang cột mới ngay (không chờ tải lại trang). */
  onStageMoved: (customerId: string, stageId: string) => void;
  onClose: () => void;
}

export function CustomerKanbanPanel({ spaceId, card, members, groups, productLines, stages, onStageMoved, onClose }: Props) {
  const router = useRouter();
  const customerId = card?.id ?? null;
  const [state, setState] = useState<PeekState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  // Khách đang mở hộp chọn vị trí (null = đóng).
  const [locatingId, setLocatingId] = useState<string | null>(null);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (!customerId) return;
    // Bấm sang khách khác nhanh → bỏ kết quả của khách trước.
    let stale = false;
    setState({ status: "loading" });
    Promise.all([getCustomerKanbanPeek({ spaceId, customerId }), getCustomerProfile(spaceId, customerId)])
      .then(([peek, profile]) => {
        if (stale) return;
        if (!profile) {
          setState({ status: "error" });
          return;
        }
        setState({ status: "ready", peek, profile });
        setDraft(draftOf(peek));
      })
      .catch(() => { if (!stale) setState({ status: "error" }); });
    return () => { stale = true; };
  }, [spaceId, customerId, attempt]);

  const peek = state.status === "ready" && state.peek.id === customerId ? state.peek : null;
  const profile = state.status === "ready" && state.peek.id === customerId ? state.profile : null;
  const base = peek ? draftOf(peek) : null;
  const plan = peek && draft && base ? kanbanPanelSavePlan(draft, base, peek.canReassign) : null;
  const dirty = Boolean(plan && (plan.patch || plan.stageId));
  const stageOptions = useMemo(() => stages.map((s) => ({ value: s.id, label: s.name })), [stages]);

  /** Lưu link xong → panel hiện link mới ngay (AC2), không nạp lại cả panel (giữ các ô đang sửa dở). */
  const onLinkSaved = useCallback((id: string, field: CustomerLinkField, value: string | null) => {
    setState((s) => (s.status === "ready" && s.peek.id === id ? { ...s, peek: { ...s.peek, [field]: value } } : s));
  }, []);

  /** Lưu Tỉnh thành xong → panel hiện giá trị mới ngay; tải lại trang để thẻ + ô lọc Kanban đúng theo. */
  const onProvinceSaved = useCallback((id: string, province: string | null) => {
    setState((s) => (s.status === "ready" && s.peek.id === id ? { ...s, peek: { ...s.peek, province } } : s));
    router.refresh();
  }, [router]);
  /**
   * Lưu vị trí từ hộp chọn. Lỗi → báo và ném lại để hộp chọn vẫn mở, panel giữ vị trí cũ (spec mục 7). Xong → panel hiện
   * vị trí mới ngay, làm mới trang để Sheet / Bản đồ / trang khách cùng thấy.
   */
  async function saveLocation(id: string, value: LatLng | null) {
    try {
      await updateCustomerProfile(id, { location: value });
    } catch (err) {
      toast.error(saveErrorText(err));
      throw err;
    }
    setState((s) =>
      s.status === "ready" && s.peek.id === id
        ? { ...s, peek: { ...s.peek, latitude: value?.lat ?? null, longitude: value?.lng ?? null } }
        : s,
    );
    toast.success(value ? "Đã lưu vị trí" : "Đã xoá vị trí");
    router.refresh();
  }

  async function save() {
    if (!peek || !plan || saving) return;
    setSaving(true);
    let infoSaved = false;
    try {
      if (plan.patch) {
        await updateCustomer(peek.id, plan.patch);
        infoSaved = true;
      }
      if (plan.stageId) {
        await moveCustomerStage({ spaceId, customerId: peek.id, stageId: plan.stageId });
        onStageMoved(peek.id, plan.stageId);
      }
      toast.success("Đã lưu");
      router.refresh();
      retry();
    } catch (err) {
      if (infoSaved) {
        // Thông tin khách đã lưu, chỉ stage lỗi → tải lại để thẻ đúng phần đã lưu; thẻ vẫn ở cột cũ.
        toast.error(`${STAGE_FAILED} — ${saveErrorText(err)}`);
        router.refresh();
        retry();
      } else {
        // Lỗi: giữ lựa chọn đang sửa để bấm Lưu lại; thẻ trên Kanban chưa đổi gì (chỉ làm mới sau khi lưu được).
        toast.error(saveErrorText(err));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <SidePanel
      open={!!card}
      // Esc khi đang mở hộp chọn vị trí chỉ đóng hộp đó, không đóng cả panel.
      onClose={() => { if (!locatingId) onClose(); }}
      title={peek?.name ?? card?.name ?? "Khách hàng"}
      headerExtra={card ? (
        <Link href={`/spaces/${spaceId}/customers/${card.id}`} className="whitespace-nowrap text-[12px] font-medium text-blue-600 hover:underline">
          Mở trang khách
        </Link>
      ) : undefined}
    >
      {card && (
        <div className="bg-white p-4">
          {state.status === "error" ? (
            <p role="alert" className="rounded-md border border-slate-200 px-3 py-3 text-[13px] text-slate-700">
              Không tải được thông tin khách —{" "}
              <button type="button" onClick={retry} className="font-medium text-blue-600 hover:underline">thử lại</button>
            </p>
          ) : !peek || !profile || !draft ? (
            <div className="space-y-2" aria-busy="true" aria-label="Đang tải thông tin khách">
              <div className="h-6 w-2/3 animate-pulse rounded bg-slate-100" />
              {Array.from({ length: 6 }, (_, i) => <div key={i} className="h-5 animate-pulse rounded bg-slate-100" />)}
            </div>
          ) : (
            <>
              <div className="px-1 pb-3 break-words text-[18px] font-bold text-slate-900">{peek.name}</div>
              <PanelSection>
                <FieldRow label="Mã KH">{peek.code?.trim() ? <span className="font-mono text-[13px] text-slate-800">{peek.code}</span> : DASH}</FieldRow>
                <FieldRow label="Số điện thoại">
                  {peek.phone?.trim() ? (
                    <a href={`tel:${peek.phone.replace(/[^\d+]/g, "")}`} title="Gọi điện" className="text-[13px] font-medium text-blue-700 hover:underline">{peek.phone}</a>
                  ) : DASH}
                </FieldRow>
                <FieldRow label="Stage">
                  {peek.canEdit && stageOptions.length > 0 ? (
                    <CustomSelect size="sm" aria-label="Stage" value={draft.stageId} disabled={saving} options={stageOptions}
                      onChange={(stageId) => setDraft({ ...draft, stageId })} />
                  ) : (
                    <span className="text-[13px] text-slate-800">{textOrDash(peek.stageName)}</span>
                  )}
                </FieldRow>
                <FieldRow label="Người phụ trách">
                  <OwnerField peek={peek} members={members} value={draft.ownerId} disabled={saving}
                    onChange={(ownerId) => setDraft({ ...draft, ownerId })} />
                </FieldRow>
                <FieldRow label="Product line đã dùng">
                  <ProductLineField options={productLines} value={draft.lineIds} canEdit={peek.canEdit} disabled={saving}
                    onChange={(lineIds) => setDraft({ ...draft, lineIds })} />
                </FieldRow>
                <FieldRow label="Nhóm khách">
                  {peek.canEdit ? (
                    <CustomSelect size="sm" aria-label="Nhóm khách" value={draft.groupId} disabled={saving}
                      options={groupSelectOptions(groups, peek.customerGroupId)} onChange={(groupId) => setDraft({ ...draft, groupId })} />
                  ) : (
                    <span className="text-[13px] text-slate-800">{groups.find((g) => g.id === peek.customerGroupId)?.name ?? NO_GROUP_LABEL}</span>
                  )}
                </FieldRow>
                {peek.canEdit && (
                  <div className="flex items-center justify-end gap-2 px-1 pt-2">
                    <button type="button" disabled={!dirty || saving} onClick={() => setDraft(base)}
                      className="rounded-md border border-slate-200 px-3 py-1.5 text-[12px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                      Huỷ
                    </button>
                    <button type="button" disabled={!dirty || saving} onClick={() => void save()}
                      className="rounded-md bg-blue-600 px-4 py-1.5 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
                      {saving ? "Đang lưu…" : "Lưu"}
                    </button>
                  </div>
                )}
              </PanelSection>
              <PanelSection>
                {CUSTOMER_LINK_FIELDS.map((field) => (
                  <FieldRow key={`${peek.id}:${field}`} label={CUSTOMER_LINK_LABEL[field]}>
                    <LinkField spaceId={spaceId} customerId={peek.id} field={field} value={peek[field]} canEdit={peek.canEdit}
                      onSaved={(value) => onLinkSaved(peek.id, field, value)} />
                  </FieldRow>
                ))}
              </PanelSection>
              <PanelSection>
                <FieldRow label="Vị trí">
                  <LocationField peek={peek} onEdit={() => setLocatingId(peek.id)} />
                </FieldRow>
              </PanelSection>
              {locatingId === peek.id && (
                <LocationDialog
                  title={peek.name}
                  initial={customerPoint(peek)}
                  defaultAddress={peek.address}
                  onClose={() => setLocatingId(null)}
                  onSave={(value) => saveLocation(peek.id, value)}
                />
              )}
              <PanelSection title="Hồ sơ khách">
                <FieldRow label="Tỉnh thành">
                  <ProvinceField key={peek.id} spaceId={spaceId} customerId={peek.id} value={peek.province} canEdit={peek.canEdit}
                    onSaved={(value) => onProvinceSaved(peek.id, value)} />
                </FieldRow>
                <FieldRow label="Điểm mạnh"><span className="whitespace-pre-line break-words text-[13px] text-slate-800">{textOrDash(profile.strengths)}</span></FieldRow>
                <FieldRow label="Điểm yếu"><span className="whitespace-pre-line break-words text-[13px] text-slate-800">{textOrDash(profile.weaknesses)}</span></FieldRow>
              </PanelSection>
              <PanelSection>
                <FieldRow label="Nguồn khách"><span className="text-[13px] text-slate-800">{textOrDash(peek.sourceName)}</span></FieldRow>
                <FieldRow label="Deal đang mở"><span className="text-[13px] font-semibold text-slate-800">{card.openDeals}</span></FieldRow>
                <FieldRow label="Tương tác gần nhất"><span className="text-[13px] text-slate-800">{formatInteractionDate(card.lastInteractionAt)}</span></FieldRow>
              </PanelSection>
            </>
          )}
          {/* EXC-2291: Insight KH nạp riêng như bình luận — chỉ xem; thêm từ nút Gửi phản hồi góc phải. */}
          <CustomerInsightsSection key={card.id} customerId={card.id} />
          <div className="mt-2 border-t border-slate-200/70 px-1 pt-3">
            {/* Bình luận nạp riêng: lỗi thông tin khách vẫn đọc / viết được bình luận. Gửi xong làm mới trang → thẻ cập nhật. */}
            <CommentsSection key={card.id} customerId={card.id} texts={COMMENT_TEXTS} />
          </div>
        </div>
      )}
    </SidePanel>
  );
}

const PROVINCE_MAX = 100;

/**
 * Ô Tỉnh thành (EXC-2220, spec G4): gõ tự do như Sheet, có gợi ý 34 tỉnh; Enter / Lưu để lưu, Esc thôi sửa. Lưu qua
 * updateCustomerCells (cùng luật quyền + độ dài + lịch sử với Sheet). Không có quyền → chỉ xem.
 */
function ProvinceField({ spaceId, customerId, value, canEdit, onSaved }: {
  spaceId: string;
  customerId: string;
  value: string | null;
  canEdit: boolean;
  onSaved: (value: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const listId = `province-options-${customerId}`;

  const cancel = () => {
    setEditing(false);
    setError(null);
  };

  async function save() {
    if (saving) return;
    const next = text.trim() || null;
    if (next && next.length > PROVINCE_MAX) {
      setError(`Tỉnh thành tối đa ${PROVINCE_MAX} ký tự`);
      return;
    }
    if (next === (value?.trim() || null)) {
      cancel();
      return;
    }
    setSaving(true);
    try {
      const { results } = await updateCustomerCells(spaceId, [{ customerId, column: "province", value: next }]);
      const r = results[0];
      if (!r?.ok) {
        setError(r?.error ?? SAVE_FAILED);
        return;
      }
      onSaved(next);
      setEditing(false);
      setError(null);
      toast.success(next ? "Đã lưu Tỉnh thành" : "Đã xoá Tỉnh thành");
    } catch (err) {
      setError(saveErrorText(err));
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="space-y-1.5">
        <input
          type="text"
          autoFocus
          list={listId}
          value={text}
          disabled={saving}
          maxLength={PROVINCE_MAX}
          aria-label="Tỉnh thành"
          aria-invalid={error ? true : undefined}
          placeholder="Gõ hoặc chọn tỉnh, vd Đà Nẵng"
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            } else if (e.key === "Escape") {
              // Esc chỉ thôi sửa, không đóng panel (SidePanel bỏ qua phím đã preventDefault).
              e.preventDefault();
              cancel();
            }
          }}
          className={`h-8 w-full rounded-md border bg-white px-2 text-[13px] text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 ${error ? "border-red-400" : "border-slate-200"}`}
        />
        <datalist id={listId}>
          {VN_PROVINCES.map((p) => <option key={p} value={p} />)}
        </datalist>
        {error && <p role="alert" className="text-[12px] text-red-600">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button type="button" disabled={saving} onClick={cancel}
            className="rounded-md border border-slate-200 px-3 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            Huỷ
          </button>
          <button type="button" disabled={saving} onClick={() => void save()}
            className="rounded-md bg-blue-600 px-3 py-1 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800" title={value ?? undefined}>{textOrDash(value)}</span>
      {canEdit && (
        <button type="button" title="Sửa Tỉnh thành" aria-label="Sửa Tỉnh thành"
          onClick={() => {
            setText(value ?? "");
            setError(null);
            setEditing(true);
          }}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          <Pencil size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}

/** Ô PIC: người có quyền "Sửa khách hàng của người khác" chọn được; còn lại chỉ xem (giữ luật đổi PIC hiện có — spec G5). */
function OwnerField({ peek, members, value, disabled, onChange }: {
  peek: CustomerKanbanPeek;
  members: CrmPerson[];
  value: string;
  disabled: boolean;
  onChange: (ownerId: string) => void;
}) {
  const options = useMemo(() => {
    // PIC hiện tại không còn trong danh sách sale (đã rời space…) → vẫn hiện để không mất giá trị đang có.
    const list = peek.ownerId && !members.some((m) => m.id === peek.ownerId)
      ? [{ id: peek.ownerId, name: peek.ownerName ?? "Người dùng khác" }, ...members]
      : members;
    return [{ value: "", label: "Chưa có người phụ trách", leading: <EmptyOptionAvatar /> }, ...list.map((m) => personOption(m))];
  }, [members, peek.ownerId, peek.ownerName]);

  if (!peek.canReassign) {
    return (
      <span className="text-[13px] text-slate-800" title="Đổi người phụ trách cần quyền “Sửa khách hàng của người khác”">
        {textOrDash(peek.ownerName)}
      </span>
    );
  }
  return <CustomSelect size="sm" aria-label="Người phụ trách" value={value} options={options} disabled={disabled} onChange={onChange} />;
}

/** Ô chọn nhiều Product line (có tìm kiếm) — danh mục chung ở trang Sản phẩm. Không có quyền → chỉ hiện chip. */
function ProductLineField({ options, value, canEdit, disabled, onChange }: {
  options: { id: string; name: string }[];
  value: string[];
  canEdit: boolean;
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLButtonElement>(null);
  const names = useMemo(() => {
    const byId = new Map(options.map((o) => [o.id, o.name]));
    return sortNamesVi(value.map((id) => byId.get(id)).filter((n): n is string => !!n));
  }, [options, value]);
  const menuOptions = useMemo(() => options.map((o) => ({ value: o.id, label: o.name })), [options]);
  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) anchorRef.current?.focus();
  }, []);

  const chips = names.length === 0
    ? <span className="text-slate-400">{canEdit ? "Chọn Product line" : "—"}</span>
    : names.map((n) => (
        <span key={n} className="max-w-full truncate rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[12px] text-slate-700">{n}</span>
      ));

  if (!canEdit) return <div className="flex flex-wrap gap-1 text-[13px]">{chips}</div>;
  return (
    <>
      <button
        ref={anchorRef}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Product line đã dùng: ${names.length > 0 ? names.join(", ") : "chưa chọn"}`}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-8 w-full flex-wrap items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-left text-[13px] hover:border-slate-300 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60"
      >
        {chips}
      </button>
      <MultiSelectMenu
        open={open}
        anchorRef={anchorRef}
        options={menuOptions}
        selected={value}
        label="Product line"
        searchPlaceholder="Tìm Product line…"
        emptyText="Chưa có Product line nào — thêm ở trang Sản phẩm"
        onToggle={(id) => onChange(value.includes(id) ? value.filter((x) => x !== id) : [...value, id])}
        onClear={() => onChange([])}
        onClose={close}
      />
    </>
  );
}

/**
 * Vị trí (ghim bản đồ) trong panel: địa chỉ rút gọn (không có địa chỉ thì toạ độ) + nút mở Google Maps; người sửa được khách
 * thấy nút "Đặt vị trí" (chưa có) / "Sửa" (đã có). Chưa có → "Chưa có".
 */
function LocationField({ peek, onEdit }: { peek: CustomerKanbanPeek; onEdit: () => void }) {
  const point = customerPoint(peek);
  return (
    <div className="flex min-w-0 items-center gap-1">
      {point ? (
        <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800"
          title={peek.address?.trim() ? `${peek.address.trim()} · ${formatLatLng(point)}` : formatLatLng(point)}>
          {locationCellText(peek)}
        </span>
      ) : (
        <span className="min-w-0 flex-1 text-[13px] text-slate-500">{LOCATION_EMPTY}</span>
      )}
      {point && (
        <a href={googleMapsUrl(point)} target="_blank" rel="noopener noreferrer" title="Mở Google Maps" aria-label="Mở vị trí trên Google Maps ở tab mới"
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-blue-600 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          <ExternalLink size={15} aria-hidden />
        </a>
      )}
      {peek.canEdit && (
        <button type="button" onClick={onEdit}
          className="h-7 shrink-0 rounded-md px-2 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          {point ? "Sửa" : "Đặt vị trí"}
        </button>
      )}
    </div>
  );
}

/**
 * 1 dòng link trong panel: chữ link + nút mở (tab mới) + nút sửa. Không có link → "Chưa có", không có nút mở. Link sai /
 * quá dài → báo lỗi ngay dưới ô, giữ link cũ (AC4).
 */
function LinkField({ spaceId, customerId, field, value, canEdit, onSaved }: {
  spaceId: string;
  customerId: string;
  field: CustomerLinkField;
  value: string | null;
  canEdit: boolean;
  onSaved: (value: string | null) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const label = CUSTOMER_LINK_LABEL[field];
  const link = openableLink(value);

  const startEdit = () => {
    setText(value ?? "");
    setError(null);
    setEditing(true);
  };
  const cancel = () => {
    setEditing(false);
    setError(null);
  };

  async function save() {
    if (saving) return;
    const parsed = normalizeCustomerLink(text);
    if (!parsed.ok) {
      setError(parsed.error);
      return;
    }
    if ((parsed.value ?? null) === (value ?? null)) {
      cancel();
      return;
    }
    setSaving(true);
    try {
      const { results } = await updateCustomerCells(spaceId, [{ customerId, column: field, value: parsed.value }]);
      const r = results[0];
      if (!r?.ok) {
        setError(r?.error ?? SAVE_FAILED);
        return;
      }
      onSaved(parsed.value);
      setEditing(false);
      setError(null);
      toast.success(parsed.value ? `Đã lưu link ${label}` : `Đã xoá link ${label}`);
    } catch (err) {
      setError(saveErrorText(err));
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <div className="space-y-1.5">
        <input
          type="text"
          inputMode="url"
          autoFocus
          value={text}
          disabled={saving}
          aria-label={`Link ${label}`}
          aria-invalid={error ? true : undefined}
          placeholder={field === "facebookUrl" ? "Dán link Facebook, vd facebook.com/…" : "Dán link Google Maps, vd maps.app.goo.gl/…"}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void save();
            } else if (e.key === "Escape") {
              // Esc chỉ thôi sửa, không đóng panel (SidePanel bỏ qua phím đã preventDefault).
              e.preventDefault();
              cancel();
            }
          }}
          className={`h-8 w-full rounded-md border bg-white px-2 text-[13px] text-slate-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-60 ${error ? "border-red-400" : "border-slate-200"}`}
        />
        {error && <p role="alert" className="text-[12px] text-red-600">{error}</p>}
        <div className="flex items-center justify-end gap-2">
          <button type="button" disabled={saving} onClick={cancel}
            className="rounded-md border border-slate-200 px-3 py-1 text-[12px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            Huỷ
          </button>
          <button type="button" disabled={saving} onClick={() => void save()}
            className="rounded-md bg-blue-600 px-3 py-1 text-[12px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            {saving ? "Đang lưu…" : "Lưu"}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 items-center gap-1">
      {link ? (
        <span className="min-w-0 flex-1 truncate text-[13px] text-slate-800" title={link}>{link}</span>
      ) : (
        <span className="min-w-0 flex-1 text-[13px] text-slate-400">Chưa có</span>
      )}
      {link && (
        <a href={link} target="_blank" rel="noopener noreferrer" title={`Mở ${label}`} aria-label={`Mở link ${label} ở tab mới`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-blue-600 hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          <ExternalLink size={15} aria-hidden />
        </a>
      )}
      {canEdit && (
        <button type="button" onClick={startEdit} title={`Sửa link ${label}`} aria-label={`Sửa link ${label}`}
          className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500">
          <Pencil size={14} aria-hidden />
        </button>
      )}
    </div>
  );
}
