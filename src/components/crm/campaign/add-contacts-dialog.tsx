"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { addCampaignContacts, getPickableCustomers } from "@/actions/crm-campaign";
import type { LeadSourceOption } from "@/actions/crm-leads";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal } from "@/components/goals/goal-modal";
import { EmptyOptionAvatar, personOption } from "@/components/ui/person-option";
import { EMPTY_PICKER_FILTERS, NONE, filterPickable, type PickableCustomer, type PickerFilters } from "@/lib/crm/campaign";
import { CONTACT_TYPES, VN_PROVINCES } from "@/lib/crm/customer-profile";
import { actionErrorMessage } from "@/lib/action-error";
import { useTranslations } from "next-intl";

// "Thêm khách": tìm + lọc khách cũ của space (tỉnh thành, sale phụ trách, nguồn, loại liên hệ, Product line), tick chọn
// hoặc "Chọn tất cả N khách đang lọc". Khách đã có trong chiến dịch bị khoá. (Upload file khách — làm sau.)

type Row = PickableCustomer & { inCampaign: boolean };
const SHOW_MAX = 300;

export function AddContactsDialog({ campaignId, members, sources, products = [], onClose }: {
  campaignId: string;
  members: { id: string; name: string; avatarUrl?: string | null }[];
  sources: LeadSourceOption[];
  /** Product line (lọc khách theo Product line đã dùng). */
  products?: { id: string; name: string }[];
  onClose: () => void;
}) {
  const t = useTranslations("components.crm.campaign.addContactsDialog");
  const tlCrm = useTranslations("common.crmLabels");
  const router = useRouter();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [f, setF] = useState<PickerFilters>(EMPTY_PICKER_FILTERS);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getPickableCustomers(campaignId)
      .then((r) => alive && setRows(r))
      .catch((err) => {
        toast.error(actionErrorMessage(err, t("khongTaiDuocDanhSach")));
        if (alive) setRows([]);
      });
    return () => {
      alive = false;
    };
  }, [campaignId, t]);

  const filtered = useMemo(() => filterPickable(rows ?? [], f), [rows, f]);
  const addable = filtered.filter((r) => !r.inCampaign);
  const set = (p: Partial<PickerFilters>) => setF((x) => ({ ...x, ...p }));
  const allPicked = addable.length > 0 && addable.every((r) => picked.has(r.id));
  const provinces = useMemo(() => {
    const extra = [...new Set((rows ?? []).map((r) => r.province).filter((p): p is string => !!p && !(VN_PROVINCES as readonly string[]).includes(p)))];
    return [...VN_PROVINCES, ...extra.sort()];
  }, [rows]);

  function toggle(id: string) {
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }

  async function add() {
    if (picked.size === 0) return;
    setSaving(true);
    try {
      const r = await addCampaignContacts(campaignId, [...picked]);
      toast.success(t("daThemKhach", { added: r.added, value: r.skipped ? t("boQuaKhachDaCo", { skipped: r.skipped }) : "" }));
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(actionErrorMessage(err, t("khongThemDuocKhach")));
    } finally {
      setSaving(false);
    }
  }

  return (
    <GoalModal
      open
      title={t("themKhachVaoChienDich")}
      subtitle={t("timVaLocTrongDanh")}
      onClose={onClose}
      width="max-w-4xl"
      footer={
        <>
          <span className="min-w-0 flex-1 text-[12px] text-slate-600">{t("daChon")} <b>{picked.size}</b> {t("khach")}</span>
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>{t("huy")}</button>
          <button type="button" className={BTN_PRIMARY} onClick={add} disabled={saving || picked.size === 0}>
            {saving ? t("dangThem") : t("themKhach", { value: picked.size || "" })}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            aria-label={t("timKhach")}
            value={f.q}
            onChange={(e) => set({ q: e.target.value })}
            placeholder={t("timTenMaSDT")}
            className="h-8 w-52 rounded-md border border-slate-200 bg-white px-2.5 text-[13px] outline-none focus:border-blue-500"
          />
          <MultiSelectFilter label={t("tinhThanh")} selected={f.provinces} onChange={(v) => set({ provinces: v })} searchPlaceholder={t("timTinh")}
            options={[...provinces.map((p) => ({ value: p, label: p })), { value: NONE, label: t("chuaCoTinh") }]} />
          <MultiSelectFilter label={t("salePhuTrach")} selected={f.owners} onChange={(v) => set({ owners: v })} searchPlaceholder={t("timNguoi")}
            options={[...members.map((m) => personOption(m)), { value: NONE, label: t("chuaGan"), leading: <EmptyOptionAvatar /> }]} />
          <MultiSelectFilter label={t("nguonKhach")} selected={f.sources} onChange={(v) => set({ sources: v })}
            options={[...sources.map((s) => ({ value: s.id, label: s.name })), { value: NONE, label: t("chuaGan") }]} />
          <MultiSelectFilter label={t("contactType")} selected={f.contactTypes} onChange={(v) => set({ contactTypes: v })}
            options={CONTACT_TYPES.map((c) => ({ value: c.value, label: tlCrm(`contactType.${c.value}`) }))} />
          {products.length > 0 && (
            <MultiSelectFilter label={t("productLine")} selected={f.products} onChange={(v) => set({ products: v })} searchPlaceholder={t("timSanPham")}
              options={[...products.map((p) => ({ value: p.id, label: p.name })), { value: NONE, label: t("chuaDung") }]} />
          )}
          {(f.q || f.provinces.length || f.owners.length || f.sources.length || f.contactTypes.length || f.products.length) ? (
            <button type="button" onClick={() => setF(EMPTY_PICKER_FILTERS)} className="h-8 rounded-md px-2 text-[12px] font-medium text-blue-600 hover:bg-blue-50">{t("xoaLoc")}</button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-600">
          <span>
            {rows === null ? t("dangTai") : t("khachKhopDaCoTrong", { length: filtered.length, value: filtered.length - addable.length })}
          </span>
          {addable.length > 0 && (
            <button
              type="button"
              className="rounded px-2 py-1 font-semibold text-blue-700 hover:bg-blue-50"
              onClick={() =>
                setPicked((s) => {
                  const n = new Set(s);
                  for (const r of addable) {
                    if (allPicked) n.delete(r.id);
                    else n.add(r.id);
                  }
                  return n;
                })
              }
            >
              {allPicked ? t("boChon") : t("chonTatCaKhachDang", { length: addable.length })}
            </button>
          )}
        </div>

        <div className="max-h-[50vh] overflow-y-auto rounded-md border border-slate-200">
          <table className="w-full border-collapse text-[13px]">
            <thead className="sticky top-0 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="w-9 px-2 py-2" />
                <th className="px-2 py-2 text-left font-semibold">{t("khachB")}</th>
                <th className="px-2 py-2 text-left font-semibold">{t("sDT")}</th>
                <th className="px-2 py-2 text-left font-semibold">{t("tinhThanh")}</th>
                <th className="px-2 py-2 text-left font-semibold">{t("sale")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.slice(0, SHOW_MAX).map((r) => (
                <tr key={r.id} className={r.inCampaign ? "opacity-50" : "cursor-pointer hover:bg-slate-50"} onClick={() => !r.inCampaign && toggle(r.id)}>
                  <td className="px-2 py-1.5 text-center">
                    <input
                      type="checkbox"
                      aria-label={t("chon", { name: r.name })}
                      checked={r.inCampaign || picked.has(r.id)}
                      disabled={r.inCampaign}
                      onChange={() => toggle(r.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="h-4 w-4 accent-blue-600"
                    />
                  </td>
                  <td className="px-2 py-1.5">
                    <span className="font-medium text-slate-800">{r.name}</span>
                    {r.code && <span className="ml-1.5 text-[11px] text-slate-500">{r.code}</span>}
                    {r.inCampaign && <span className="ml-1.5 text-[11px] text-slate-500">{t("daCo")}</span>}
                  </td>
                  <td className="px-2 py-1.5 tabular-nums text-slate-600">{r.phone ?? "—"}</td>
                  <td className="px-2 py-1.5 text-slate-600">{r.province ?? "—"}</td>
                  <td className="px-2 py-1.5 text-slate-600">{members.find((m) => m.id === r.ownerId)?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {filtered.length > SHOW_MAX && (
            <p className="border-t border-slate-100 px-3 py-2 text-center text-[12px] text-slate-500">
              {t("dangHienKhachLocThem", { SHOW_MAX, length: filtered.length, length2: addable.length })}
            </p>
          )}
        </div>
      </div>
    </GoalModal>
  );
}
