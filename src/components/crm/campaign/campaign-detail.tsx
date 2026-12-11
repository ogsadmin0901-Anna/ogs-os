"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { assignCampaignContacts, deleteCampaign, removeCampaignContacts, type CampaignContactRow, type CampaignDetail } from "@/actions/crm-campaign";
import type { LeadSourceOption } from "@/actions/crm-leads";
import { CustomSelect } from "@/components/custom-select";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { Avatar } from "@/components/sales/customer/customer-ui";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { AddContactsDialog } from "@/components/crm/campaign/add-contacts-dialog";
import { CampaignFormDialog } from "@/components/crm/campaign/campaign-form-dialog";
import { CampaignStatusBadge, ContactStatusBadge, ProgressBar, dateRange, formatDateVn } from "@/components/crm/campaign/campaign-ui";
import { ContactDealDialog, type DealContext } from "@/components/crm/campaign/contact-deal-dialog";
import { ContactResultDialog } from "@/components/crm/campaign/contact-result-dialog";
import { CONTACT_STATUSES, formatPercent } from "@/lib/crm/campaign";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// Chi tiết chiến dịch: thông tin + chỉ số (tiến độ, không liên hệ được, chuyển deal, tỉ lệ thành công, lý do thất bại)
// · danh sách khách (lọc theo kết quả / người thực hiện / tìm) · ghi kết quả · chuyển Deal · đổi người thực hiện / bỏ khách hàng loạt.

const TH = "whitespace-nowrap px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2 align-top text-[13px] text-slate-700";
const NONE = "__none";
const ACTION = "rounded px-1.5 py-0.5 text-[12px] font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap";

type Member = { id: string; name: string; avatarUrl?: string | null };

export function CampaignDetailView({ spaceId, campaign, members, sources, products = [], reasons, dealCtx }: {
  spaceId: string;
  campaign: CampaignDetail;
  members: Member[];
  sources: LeadSourceOption[];
  products?: { id: string; name: string }[];
  reasons: { id: string; name: string; active: boolean }[];
  dealCtx: DealContext;
}) {
  const tr = useTranslations("components.crm.campaign.campaignDetail");
  const tlCrm = useTranslations("common.crmLabels");
  const tCampaignUi = useTranslations("components.crm.campaign.campaignUi");
  const router = useRouter();
  const c = campaign;
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [resultFor, setResultFor] = useState<CampaignContactRow | null>(null);
  const [dealFor, setDealFor] = useState<CampaignContactRow | null>(null);
  const [statusFilter, setStatusFilter] = useState<string[]>([]);
  const [assigneeFilter, setAssigneeFilter] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    const t = q.trim().toLowerCase();
    const digits = q.replace(/\D/g, "");
    return c.contacts.filter((x) => {
      if (statusFilter.length && !statusFilter.includes(x.status)) return false;
      if (assigneeFilter.length && !assigneeFilter.includes(x.assignee?.id ?? NONE)) return false;
      if (t) {
        const hay = `${x.customer.name} ${x.customer.code ?? ""} ${x.customer.province ?? ""}`.toLowerCase();
        const phone = digits.length >= 3 && (x.customer.phone ?? "").replace(/\D/g, "").includes(digits);
        if (!hay.includes(t) && !phone) return false;
      }
      return true;
    });
  }, [c.contacts, statusFilter, assigneeFilter, q]);
  const assigneeOptions = useMemo(() => {
    const m = new Map<string, Member>();
    for (const x of c.contacts) if (x.assignee) m.set(x.assignee.id, x.assignee);
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, "vi"));
  }, [c.contacts]);
  const allPicked = rows.length > 0 && rows.every((r) => picked.has(r.id));
  const s = c.stats;

  async function run(fn: () => Promise<unknown>, ok: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(ok);
      setPicked(new Set());
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongLuuDuoc")));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <Link href={`/spaces/${spaceId}/campaigns`} className="text-[12px] font-medium text-slate-500 hover:text-blue-700">{tr("danhSachChienDich")}</Link>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[12px] text-slate-500">{c.code}</span>
              <h1 className="text-[20px] font-bold text-slate-900">{c.name}</h1>
              <CampaignStatusBadge status={c.status} />
            </div>
            <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                {tr("phuTrach")}
                {c.owner ? <><Avatar name={c.owner.name} avatarUrl={c.owner.avatarUrl} size={20} /><b className="font-medium text-slate-800">{c.owner.name}</b></> : <span className="text-slate-400">{tr("chuaGan")}</span>}
              </span>
              {dateRange(tCampaignUi, c.startDate, c.endDate) && <span>· {dateRange(tCampaignUi, c.startDate, c.endDate)}</span>}
              <span className="text-slate-400">{tr("taoBoi", { name: c.createdBy.name })}</span>
            </p>
            {c.description && <p className="mt-2 max-w-3xl whitespace-pre-line text-[13px] text-slate-700">{c.description}</p>}
          </div>
          {c.canManage && (
            <div className="flex shrink-0 items-center gap-2">
              <button type="button" onClick={() => setAdding(true)} className="inline-flex h-9 items-center rounded-md bg-blue-600 px-3.5 text-[13px] font-semibold text-white hover:bg-blue-700">{tr("themKhach")}</button>
              <button type="button" onClick={() => setEditing(true)} className="inline-flex h-9 items-center rounded-md border border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 hover:bg-slate-50">{tr("sua")}</button>
              <button type="button" onClick={() => setConfirmDelete(true)} className="inline-flex h-9 items-center rounded-md px-2.5 text-[13px] font-medium text-red-600 hover:bg-red-50">{tr("xoa")}</button>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Tile label={tr("khachTrongChienDich")} value={String(s.total)} />
        <Tile label={tr("daThucHien")} value={`${s.done}/${s.total}`} sub={formatPercent(s.progress)}>
          <ProgressBar value={s.progress} className="mt-2" />
        </Tile>
        <Tile label={tr("khongLienHeDuoc")} value={String(s.byStatus.UNREACHABLE)} tone="text-amber-700" />
        <Tile label={tr("chuyenDeal")} value={String(s.converted)} tone="text-emerald-700" sub={tr("khachCoNhuCau", { INTERESTED: s.byStatus.INTERESTED })} />
        <Tile label={tr("tiLeThanhCong")} value={formatPercent(s.successRate)} sub={tr("chuyenDealDaThucHien")} />
      </div>
      {s.reasons.length > 0 && (
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <p className="text-[12px] font-semibold text-slate-600">{tr("lyDoThatBaiKhach", { NOT_INTERESTED: s.byStatus.NOT_INTERESTED })}</p>
          <ul className="mt-2 flex flex-wrap gap-2">
            {s.reasons.map((r) => (
              <li key={r.name} className="rounded-full bg-red-50 px-2.5 py-1 text-[12px] text-red-700">{r.name} <b>{r.count}</b></li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {CONTACT_STATUSES.map((st) => {
          const on = statusFilter.includes(st.value);
          return (
            <button
              key={st.value}
              type="button"
              aria-pressed={on}
              onClick={() => setStatusFilter((x) => (on ? x.filter((v) => v !== st.value) : [...x, st.value]))}
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition-colors ${on ? "border-blue-500 bg-blue-50 text-blue-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
            >
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: st.dot }} />
              {tlCrm(`contactStatus.${st.value}`)} <span className="tabular-nums text-slate-500">{s.byStatus[st.value]}</span>
            </button>
          );
        })}
        <MultiSelectFilter label={tr("nguoiThucHien")} selected={assigneeFilter} onChange={setAssigneeFilter}
          options={[...assigneeOptions.map((m) => personOption(m)), { value: NONE, label: tr("chuaGanB"), leading: <EmptyOptionAvatar /> }]} />
        <input
          type="search"
          aria-label={tr("timKhachTrongChienDich")}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tr("timTenMaSDT")}
          className="h-8 w-48 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] outline-none focus:border-blue-500"
        />
      </div>

      {c.canManage && picked.size > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50/60 px-3 py-2 text-[13px]">
          <b>{picked.size}</b> {tr("khachDaChon")}
          <span className="w-56">
            <CustomSelect
              size="sm"
              aria-label={tr("doiNguoiThucHien")}
              value=""
              onChange={(v) => run(() => assignCampaignContacts(c.id, [...picked], v === NONE ? null : v), tr("daDoiNguoiThucHien"))}
              options={[{ value: "", label: tr("doiNguoiThucHienB") }, ...members.map((m) => personOption(m)), { value: NONE, label: tr("boGan"), leading: <EmptyOptionAvatar /> }]}
              disabled={busy}
            />
          </span>
          <button type="button" disabled={busy} onClick={() => setConfirmRemove(true)} className="rounded-md px-2 py-1 font-medium text-red-600 hover:bg-red-50">{tr("boKhoiChienDich")}</button>
          <button type="button" onClick={() => setPicked(new Set())} className="ml-auto rounded-md px-2 py-1 text-slate-600 hover:bg-white">{tr("boChon")}</button>
        </div>
      )}

      {c.contacts.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-300 bg-white px-4 py-10 text-center">
          <p className="text-[13px] text-slate-600">{tr("chienDichChuaCoKhach")}</p>
          {c.canManage && (
            <button type="button" onClick={() => setAdding(true)} className="mt-3 inline-flex h-9 items-center rounded-md bg-blue-600 px-3.5 text-[13px] font-semibold text-white hover:bg-blue-700">{tr("themKhachTuDanhSach")}</button>
          )}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full min-w-[1050px] border-collapse">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr>
                {c.canManage && (
                  <th className="w-9 px-2 py-2">
                    <input
                      type="checkbox"
                      aria-label={tr("chonTatCaKhachDang")}
                      checked={allPicked}
                      onChange={() => setPicked(allPicked ? new Set() : new Set(rows.map((r) => r.id)))}
                      className="h-4 w-4 accent-blue-600"
                    />
                  </th>
                )}
                <th className={`${TH} min-w-[200px]`}>{tr("khachHang")}</th>
                <th className={TH}>{tr("tinhThanh")}</th>
                <th className={TH}>{tr("nguoiThucHien")}</th>
                <th className={`${TH} min-w-[200px]`}>{tr("ketQua")}</th>
                <th className={`${TH} min-w-[180px]`}>{tr("deal")}</th>
                <th className={TH}>{tr("capNhat")}</th>
                <th className={TH}><span className="sr-only">{tr("thaoTac")}</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((x) => (
                <tr key={x.id} className="hover:bg-slate-50/60">
                  {c.canManage && (
                    <td className="px-2 py-2 text-center align-top">
                      <input
                        type="checkbox"
                        aria-label={tr("chon", { name: x.customer.name })}
                        checked={picked.has(x.id)}
                        onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n; })}
                        className="h-4 w-4 accent-blue-600"
                      />
                    </td>
                  )}
                  <td className={TD}>
                    <Link href={`/spaces/${spaceId}/customers/${x.customer.id}`} className="font-semibold text-blue-700 hover:underline">{x.customer.name}</Link>
                    <div className="text-[12px] text-slate-500">{[x.customer.code, x.customer.phone].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className={TD}>{x.customer.province ?? <span className="text-slate-400">—</span>}</td>
                  <td className={TD}>
                    {x.assignee ? (
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Avatar name={x.assignee.name} avatarUrl={x.assignee.avatarUrl} size={20} />{x.assignee.name}</span>
                    ) : <span className="text-slate-400">{tr("chuaGanB")}</span>}
                  </td>
                  <td className={TD}>
                    <ContactStatusBadge status={x.status} />
                    {x.reason && <span className="ml-1.5 text-[12px] text-red-700">· {x.reason.name}</span>}
                    {x.note && <p className="mt-1 line-clamp-2 whitespace-pre-line text-[12px] text-slate-600" title={x.note}>{x.note}</p>}
                  </td>
                  <td className={TD}>
                    {x.deal ? (
                      <Link href={`/spaces/${spaceId}/work-items/${x.deal.id}`} className="block text-[12px] hover:underline">
                        <span className="font-mono text-slate-500">{x.deal.key}</span> <span className="font-medium text-slate-800">{x.deal.title}</span>
                        {x.deal.stage && <span className="block text-[11px] text-slate-500">{x.deal.stage}</span>}
                      </Link>
                    ) : x.canEdit && x.status !== "NOT_INTERESTED" ? (
                      <button type="button" className={ACTION} onClick={() => setDealFor(x)}>{tr("chuyenDeal")}</button>
                    ) : <span className="text-slate-400">—</span>}
                  </td>
                  <td className={`${TD} whitespace-nowrap text-[12px] text-slate-500`}>{x.lastContactAt ? formatDateVn(x.lastContactAt) : "—"}</td>
                  <td className={`${TD} text-right`}>
                    {x.canEdit && <button type="button" className={ACTION} onClick={() => setResultFor(x)}>{tr("ghiKetQua")}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {rows.length === 0 && <p className="px-4 py-6 text-center text-[13px] text-slate-500">{tr("khongCoKhachNaoKhop")}</p>}
        </div>
      )}

      {editing && (
        <CampaignFormDialog
          spaceId={spaceId}
          members={members}
          meId={c.meId}
          initial={{ id: c.id, name: c.name, description: c.description, status: c.status, startDate: c.startDate, endDate: c.endDate, ownerId: c.owner?.id ?? null }}
          onClose={() => setEditing(false)}
        />
      )}
      {adding && <AddContactsDialog campaignId={c.id} members={members} sources={sources} products={products} onClose={() => setAdding(false)} />}
      {resultFor && (
        <ContactResultDialog
          contact={resultFor}
          reasons={reasons}
          onClose={() => setResultFor(null)}
          onWantDeal={() => setDealFor(resultFor)}
        />
      )}
      {dealFor && <ContactDealDialog contact={dealFor} campaignName={c.name} ctx={dealCtx} onClose={() => { setDealFor(null); router.refresh(); }} />}
      <ConfirmDialog
        open={confirmDelete}
        title={tr("xoaChienDich")}
        description={tr("xoaVaDanhSachKhach", { name: c.name, total: c.stats.total })}
        confirmLabel={tr("xoaChienDichB")}
        cancelLabel={tr("huy")}
        variant="danger"
        busy={busy}
        onConfirm={async () => {
          setBusy(true);
          try {
            await deleteCampaign(c.id);
            toast.success(tr("daXoaChienDich"));
            router.push(`/spaces/${spaceId}/campaigns`);
          } catch (err) {
            toast.error(actionErrorMessage(err, tr("khongXoaDuoc")));
            setBusy(false);
          }
        }}
        onCancel={() => setConfirmDelete(false)}
      />
      <ConfirmDialog
        open={confirmRemove}
        title={tr("boKhachKhoiChienDich", { size: picked.size })}
        description={tr("ketQuaDaGhiCua")}
        confirmLabel={tr("boKhoiChienDich")}
        cancelLabel={tr("huy")}
        variant="danger"
        busy={busy}
        onConfirm={() => {
          setConfirmRemove(false);
          void run(() => removeCampaignContacts(c.id, [...picked]), tr("daBoKhachKhoiChien"));
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </div>
  );
}

function Tile({ label, value, sub, tone, children }: { label: string; value: string; sub?: string; tone?: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <p className="text-[12px] font-medium text-slate-500">{label}</p>
      <p className={`mt-0.5 text-[22px] font-bold tabular-nums ${tone ?? "text-slate-900"}`}>{value}</p>
      {sub && <p className="text-[11px] text-slate-500">{sub}</p>}
      {children}
    </div>
  );
}
