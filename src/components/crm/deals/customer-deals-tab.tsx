"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { moveWorkItemToStage } from "@/actions/work-items";
import type { DealTabData, DealTabRow } from "@/actions/crm-deals";
import type { PersonOptionSource } from "@/components/ui/person-option";
import { Avatar, CARD, FOCUS_RING } from "@/components/sales/customer/customer-ui";
import { formatYmd } from "@/components/sales/customer/customer-format";
import { Icon } from "@/components/sales/customer/customer-icons";
import { ActiveFilterChip, TabNoResults } from "@/components/sales/customer/customer-tab-states";
import { MultiSelectFilter } from "@/components/filters/multi-select-filter";
import { DealStatusBadge, formatDealMoney, StageChip } from "@/components/crm/deals/deal-format";
import { DealFormDialog, type DealSaved } from "@/components/crm/deals/deal-form-dialog";
import { DealKanban } from "@/components/crm/deals/deal-kanban";
import { DealLossDialog } from "@/components/crm/deals/deal-loss-dialog";
import { useDealWonFollowUp, WonProjectDialog, type WonProjectValues } from "@/components/crm/deals/deal-won";
import { actionErrorMessage } from "@/lib/action-error";
import { customerProfileHref, type DealStatusFilter } from "@/lib/crm/customer-profile-model";
import { matchesServiceCategory, serviceCategoryFilterOptions } from "@/lib/crm/service-category-filter-model";
import { useTranslations } from "next-intl";
import type { Translate } from "@/i18n/translate";
import { useAppLocale } from "@/components/i18n/use-format";

// Tab "Deal" của hồ sơ khách (OGS-60 · CRM-04): Bảng (mặc định; điện thoại = danh sách thẻ — OGS-142) / Kanban theo Pipeline Stage —
// cùng 1 tập deal. Deal Status chỉ đọc (tự tính theo stage, nhãn Đang mở / Thắng / Thua khớp bộ lọc). Kéo thẻ sang Cancel → hộp thoại
// lý do mất (Huỷ = thẻ về cột cũ). OGS-142: kéo vào nhóm Thắng lần đầu → hộp PIC dự án + Ngày bắt đầu → tự tạo Dự án PRJ, rồi hỏi
// chuyển khách sang trạng thái đang phục vụ. Không còn nút "Bàn giao dự án" / "Thêm deal" (nút tạo duy nhất ở đầu hồ sơ: "Tạo dự án").
// Giá trị dự kiến KHÔNG phải doanh thu.
// Lọc theo Deal Status trên URL (?dealStatus= — OGS-58: thẻ "Deal mở" ở Tổng quan dẫn tới) — áp cho cả Bảng lẫn Kanban.
// Lọc theo Service Category (OGS-98, chọn nhiều, giữ trong trang): cùng danh mục với form deal; số trên nút Deal Status đếm theo
// dịch vụ đang lọc.

type View = "table" | "kanban";
type Stage = DealTabData["stages"][number];
type Status = DealTabRow["status"];

const FILTERS = (t: Translate): { key: DealStatusFilter | null; status: Status | null; label: string }[] => ([
  { key: null, status: null, label: t("tatCa") },
  { key: "open", status: "OPEN", label: t("dangMo") },
  { key: "won", status: "WON", label: t("thang") },
  { key: "lost", status: "LOST", label: t("thua") },
]);

interface Props {
  spaceId: string;
  /** Đường dẫn hồ sơ khách (dựng link bộ lọc). */
  base: string;
  /** Bộ lọc từ URL (?dealStatus=); null = tất cả. */
  dealStatus: DealStatusFilter | null;
  customerId: string;
  customerName: string;
  data: DealTabData;
  members: PersonOptionSource[];
  meId: string;
  /** Hôm nay (YYYY-MM-DD giờ VN). */
  today: string;
  /** Deal mở sẵn (?deal= — OGS-62: kết quả tìm deal, deal vừa tạo từ "+ Tạo nhanh"). Không còn / không xem được → báo "Không tìm thấy". */
  openDealId?: string | null;
}

export function CustomerDealsTab({ spaceId, base, dealStatus, customerId, customerName, data, members, meId, today, openDealId = null }: Props) {
  const t = useTranslations("components.crm.deals.customerDealsTab");
  const router = useRouter();
  const [view, setView] = useState<View>("table");
  const openDeal = openDealId ? (data.deals.find((d) => d.id === openDealId) ?? null) : null;
  const [form, setForm] = useState<{ deal: DealTabRow | null } | null>(() => (openDeal ? { deal: openDeal } : null));
  const [missingDeal, setMissingDeal] = useState(() => !!openDealId && !openDeal);
  const [loss, setLoss] = useState<{ deal: DealTabRow; stage: Stage } | null>(null);
  const [won, setWon] = useState<{ deal: DealTabRow; stage: Stage } | null>(null);
  const followUp = useDealWonFollowUp();
  const [moving, setMoving] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string[]>([]);
  // Stage đang chuyển (hiện ngay ở cột mới) — bỏ khi dữ liệu mới từ máy chủ về / chuyển lỗi.
  const [pending, setPending] = useState<{ src: DealTabData; map: Record<string, string> }>({ src: data, map: {} });
  const overrides = pending.src === data ? pending.map : {};

  const stageById = new Map(data.stages.map((s) => [s.id, s]));
  const allDeals = data.deals.map((d) => {
    const sid = overrides[d.id];
    const s = sid ? stageById.get(sid) : undefined;
    return s ? { ...d, stage: { id: s.id, name: s.name, color: s.color }, status: s.status } : d;
  });
  const active = FILTERS(t).find((f) => f.key === dealStatus) ?? FILTERS(t)[0];
  const categoryOptions = serviceCategoryFilterOptions(data.serviceCategories, data.deals.map((d) => d.serviceCategory?.id), {
    none: t("chuaCoDichVu"),
    inactive: (name) => t("dichVuNgungDung", { name }),
  });
  const inCategory = allDeals.filter((d) => matchesServiceCategory(categoryFilter, d.serviceCategory?.id));
  const counts = new Map<Status | null, number>([[null, inCategory.length]]);
  for (const d of inCategory) counts.set(d.status, (counts.get(d.status) ?? 0) + 1);
  const deals = active.status ? inCategory.filter((d) => d.status === active.status) : inCategory;
  const clearHref = customerProfileHref(base, "deals");
  const clearAll = () => {
    setCategoryFilter([]);
    if (active.key) router.replace(clearHref, { scroll: false });
  };

  function setOverride(dealId: string, stageId: string | null) {
    const map = { ...overrides };
    if (stageId) map[dealId] = stageId; else delete map[dealId];
    setPending({ src: data, map });
  }

  async function move(deal: DealTabRow, stage: Stage, lossReason?: string, wonProject?: WonProjectValues) {
    setMoving(true);
    setOverride(deal.id, stage.id);
    try {
      await moveWorkItemToStage(deal.id, stage.id, lossReason, wonProject);
      toast.success(t("daChuyenSang", { title: deal.title, name: stage.name }));
      setLoss(null);
      setWon(null);
      if (stage.status === "WON" && deal.status !== "WON") void followUp.afterWon(deal.id);
      router.refresh();
    } catch (err) {
      setOverride(deal.id, null);
      toast.error(actionErrorMessage(err, t("khongChuyenDuocStage")));
    } finally {
      setMoving(false);
    }
  }

  function onDrop(deal: DealTabRow, stage: Stage) {
    if (stage.status === "LOST") setLoss({ deal, stage });
    else if (stage.status === "WON" && deal.status !== "WON" && !deal.handover) setWon({ deal, stage });
    else void move(deal, stage);
  }

  function onSaved(saved: DealSaved) {
    setForm(null);
    if (saved.after === "WON" && saved.before !== "WON") void followUp.afterWon(saved.id);
    router.refresh();
  }

  const viewBtn = (key: View, label: string) => (
    <button
      type="button"
      aria-pressed={view === key}
      onClick={() => setView(key)}
      className={`h-8 px-3 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${view === key ? "bg-slate-800 text-white" : "bg-white text-slate-600 hover:bg-slate-50"}`}
    >
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      {missingDeal && (
        <div role="alert" className="flex items-center gap-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[13px] text-amber-800">
          <span className="min-w-0 flex-1">{t("khongTimThayDealDeal")}</span>
          <button type="button" onClick={() => setMissingDeal(false)} className={`shrink-0 text-[12px] font-semibold hover:underline ${FOCUS_RING}`}>
            {t("dong")}
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div role="group" aria-label={t("kieuXemDeal")} className="inline-flex overflow-hidden rounded-md border border-slate-200 divide-x divide-slate-200">
          {viewBtn("table", t("bang"))}
          {viewBtn("kanban", "Kanban")}
        </div>
        <div role="group" aria-label={t("locTheoDealStatus")} className="flex flex-wrap items-center gap-1.5">
          {FILTERS(t).map((f) => {
            const on = f.key === active.key;
            return (
              <Link
                key={f.label}
                href={customerProfileHref(base, "deals", { dealStatus: f.key })}
                scroll={false}
                aria-current={on ? "true" : undefined}
                className={`inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[12px] font-semibold transition-colors ${FOCUS_RING} ${
                  on ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:text-slate-900"
                }`}
              >
                {f.label}
                <span className={`tabular-nums ${on ? "text-white/80" : "text-slate-500"}`}>{counts.get(f.status) ?? 0}</span>
              </Link>
            );
          })}
        </div>
        {allDeals.length > 0 && (
          <MultiSelectFilter label={t("serviceCategory")} options={categoryOptions} selected={categoryFilter} onChange={setCategoryFilter} searchPlaceholder={t("timDichVu")} />
        )}
        {active.key && <ActiveFilterChip label={t("deal", { value: active.label.toLowerCase() })} clearHref={clearHref} />}
        {moving && <span className="text-[12px] text-slate-500" role="status">{t("dangLuu")}</span>}
      </div>

      {allDeals.length === 0 ? (
        <div className={`${CARD} flex flex-col items-center gap-2 px-6 py-10 text-center`}>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-indigo-50 text-indigo-600"><Icon name="deal" size={18} /></span>
          <p className="text-[13px] font-medium text-slate-700">{t("khachChuaCoDeal")}</p>
          <p className="text-[12px] text-slate-500">{t("dealTaoOPipeline")}</p>
        </div>
      ) : deals.length === 0 ? (
        <TabNoResults onClear={clearAll} />
      ) : view === "table" ? (
        <>
          <DealCards deals={deals} today={today} onOpen={(d) => setForm({ deal: d })} />
          <DealTable deals={deals} today={today} onOpen={(d) => setForm({ deal: d })} />
        </>
      ) : (
        <DealKanban stages={data.stages} deals={deals} today={today} onOpen={(d) => setForm({ deal: d })} onDrop={onDrop} />
      )}

      {form && (
        <DealFormDialog
          spaceId={spaceId}
          customerId={customerId}
          customerName={customerName}
          data={data}
          members={members}
          meId={meId}
          deal={form.deal}
          today={today}
          onClose={() => setForm(null)}
          onSaved={onSaved}
        />
      )}
      {loss && (
        <DealLossDialog
          dealTitle={loss.deal.title}
          stageName={loss.stage.name}
          initialReason={loss.deal.lossReason}
          saving={moving}
          onCancel={() => setLoss(null)}
          onConfirm={(reason) => void move(loss.deal, loss.stage, reason)}
        />
      )}
      {won && (
        <WonProjectDialog
          dealTitle={won.deal.title}
          stageName={won.stage.name}
          members={members}
          defaultOwnerId={data.customerOwnerId}
          today={today}
          saving={moving}
          onCancel={() => setWon(null)}
          onConfirm={(values) => void move(won.deal, won.stage, undefined, values)}
        />
      )}
      {followUp.node}
    </div>
  );
}

const TH = "whitespace-nowrap px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-wide text-slate-500";
const TD = "px-3 py-2.5 align-middle text-[13px] text-slate-700";

/** Điện thoại (< md): mỗi deal 1 thẻ — dòng 1 mã + tên, dòng 2 dịch vụ + nhãn Đang mở / Thắng / Thua (chữ xuống dòng, không bị cắt). */
function DealCards({ deals, today, onOpen }: { deals: DealTabRow[]; today: string; onOpen: (d: DealTabRow) => void }) {
  const locale = useAppLocale();
  const t = useTranslations("components.crm.deals.customerDealsTab");
  return (
    <ul className="space-y-2 md:hidden" aria-label={t("dealCuaKhachHang")}>
      {deals.map((d) => {
        const overdue = !!d.followUpDate && d.followUpDate < today && d.status === "OPEN";
        return (
          <li key={d.id}>
            <button
              type="button"
              onClick={() => onOpen(d)}
              className={`${CARD} block w-full px-3.5 py-3 text-left transition-colors hover:bg-slate-50 ${FOCUS_RING}`}
            >
              <span className="flex items-start gap-2">
                <span className="shrink-0 text-[12px] font-semibold tabular-nums leading-5 text-slate-500">{d.code ?? d.key ?? "—"}</span>
                <span className="min-w-0 flex-1 break-words text-[14px] font-semibold leading-5 text-slate-800">{d.title}</span>
              </span>
              <span className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-slate-600">
                <span className="min-w-0 break-words">{d.serviceCategory?.name ?? t("chuaCoDichVuThe")}</span>
                <span aria-hidden className="text-slate-300">•</span>
                <span title={d.stage?.name}><DealStatusBadge status={d.status} /></span>
              </span>
              <span className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-slate-500">
                <span className="tabular-nums">{formatDealMoney(d.value, d.currency, locale)}</span>
                {d.followUpDate && (
                  <span className={`tabular-nums ${overdue ? "font-semibold text-red-600" : ""}`}>
                    {t("followUp")}: {formatYmd(d.followUpDate)}
                    {overdue && <span className="sr-only"> {t("quaHan")}</span>}
                  </span>
                )}
                {d.handover && <span className="min-w-0 break-words">{t("duAn", { value: projectLabel(d, t) })}</span>}
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** "PRJ012 · Tên dự án" (người xem không xem được dự án → "đã có dự án"). */
function projectLabel(d: DealTabRow, t: Translate): string {
  if (!d.handover) return "";
  return d.handover.name ? [d.handover.code, d.handover.name].filter(Boolean).join(" · ") : t("daCoDuAn");
}

function DealTable({ deals, today, onOpen }: { deals: DealTabRow[]; today: string; onOpen: (d: DealTabRow) => void }) {
  const locale = useAppLocale();
  const t = useTranslations("components.crm.deals.customerDealsTab");
  return (
    <div className={`${CARD} hidden overflow-x-auto md:block`}>
      <table className="w-full min-w-[1000px]">
        <caption className="sr-only">{t("dealCuaKhachHang")}</caption>
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50/80">
            <th scope="col" className={TH}>{t("ma")}</th>
            <th scope="col" className={TH}>{t("ten")}</th>
            <th scope="col" className={TH}>{t("serviceCategory")}</th>
            <th scope="col" className={TH}>{t("pipelineStage")}</th>
            <th scope="col" className={TH}>{t("dealStatus")}</th>
            <th scope="col" className={`${TH} text-right`}>{t("giaTriDuKien")}</th>
            <th scope="col" className={TH}>{t("nguoiPhuTrach")}</th>
            <th scope="col" className={TH}>{t("duKienChot")}</th>
            <th scope="col" className={TH}>{t("followUp")}</th>
            <th scope="col" className={`${TH} text-right`}>{t("tuoiDeal")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {deals.map((d) => {
            const overdue = !!d.followUpDate && d.followUpDate < today && d.status === "OPEN";
            return (
              <tr key={d.id} className="hover:bg-slate-50/70">
                <td className={`${TD} whitespace-nowrap font-semibold tabular-nums text-slate-600`}>{d.code ?? d.key ?? "—"}</td>
                <td className={`${TD} max-w-[260px]`}>
                  <button type="button" onClick={() => onOpen(d)} className={`block max-w-full truncate rounded text-left font-semibold text-slate-800 hover:text-blue-700 hover:underline ${FOCUS_RING}`} title={d.title}>
                    {d.title}
                  </button>
                  {d.handover && <span className="mt-0.5 block truncate text-[12px] text-slate-500">{t("duAn", { value: projectLabel(d, t) })}</span>}
                </td>
                <td className={TD}>{d.serviceCategory?.name ?? "—"}</td>
                <td className={TD}><StageChip stage={d.stage} /></td>
                <td className={TD}><DealStatusBadge status={d.status} /></td>
                <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{formatDealMoney(d.value, d.currency, locale)}</td>
                <td className={TD}>
                  {d.owner ? (
                    <span className="inline-flex max-w-[160px] items-center gap-1.5">
                      <Avatar name={d.owner.name} avatarUrl={d.owner.avatarUrl} size={20} />
                      <span className="truncate">{d.owner.name}</span>
                    </span>
                  ) : <span className="text-slate-500">—</span>}
                </td>
                <td className={`${TD} whitespace-nowrap tabular-nums`}>{formatYmd(d.expectedCloseDate)}</td>
                <td className={`${TD} whitespace-nowrap tabular-nums ${overdue ? "font-semibold text-red-600" : ""}`}>
                  {formatYmd(d.followUpDate)}{overdue && <span className="sr-only"> {t("quaHan")}</span>}
                </td>
                <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{t("ngay", { ageDays: d.ageDays })}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
