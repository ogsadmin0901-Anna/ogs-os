"use client";

import { useEffect, useId, useState } from "react";
import { toast } from "sonner";
import {
  getHandoverOptions,
  handoverDeal,
  searchHandoverProjects,
  type HandoverOptions,
  type HandoverProjectOption,
} from "@/actions/crm-deals";
import { BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { formatYmd } from "@/components/sales/customer/customer-format";
import { formatDealMoney } from "@/components/crm/deals/deal-format";
import { actionErrorMessage } from "@/lib/action-error";
import { handoverOverwrites } from "@/lib/crm/deal-model";

// Tên trường handoverOverwrites trả (tiếng Việt, lib có test) → khoá chữ common.crmLabels.handoverField (OGS-130).
const HANDOVER_FIELD_KEY: Record<string, string> = { "NMV target": "nmvTarget", "Ngân sách đã duyệt": "approvedBudget", "Kỳ đo": "measurePeriod" }; // i18n-ignore — khoá tra
import { useTranslations } from "next-intl";
import { useAppLocale } from "@/components/i18n/use-format";

// Hộp thoại bàn giao (OGS-60 bước 2): deal vào nhóm Won lần đầu → chọn dự án có sẵn hoặc tạo dự án mới. "Để sau" → deal vẫn Won,
// nút "Bàn giao dự án" còn trên deal. OGS-131: dự án có sẵn = dự án khách trong space Clients (space CRM của deal) đã gắn đúng khách của
// deal — không bao giờ hiện dự án OGS AI OS; khách chưa có dự án → chỉ hiện "Tạo dự án mới". Tạo mới: trong Clients, gắn khách của deal,
// mã PRJ kế tiếp, tên gợi ý "[Khách] · [Dịch vụ]".
// Tạo mới trùng tên dự án trong space đích → báo trùng, gợi ý chọn dự án đó. Dự án có sẵn đã có NMV / ngân sách / kỳ đo →
// báo trước sẽ ghi đè.

type Mode = "existing" | "new";

const SEARCH_DEBOUNCE_MS = 250;

export function DealHandoverDialog({ dealId, dealTitle, onClose, onDone }: { dealId: string; dealTitle: string; onClose: () => void; onDone: () => void }) {
  const locale = useAppLocale();
  const tr = useTranslations("components.crm.deals.dealHandoverDialog");
  const tlCrm = useTranslations("common.crmLabels");
  const uid = useId();
  const [options, setOptions] = useState<HandoverOptions | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("existing");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<HandoverProjectOption[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [picked, setPicked] = useState<HandoverProjectOption | null>(null);
  const [name, setName] = useState(dealTitle);
  const [duplicate, setDuplicate] = useState<{ name: string; project: HandoverProjectOption | null } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let alive = true;
    getHandoverOptions(dealId)
      .then((o) => {
        if (!alive) return;
        setOptions(o);
        setName(o.suggestedName || dealTitle);
        // Khách chưa có dự án trong Clients → chỉ còn "Tạo dự án mới".
        setMode(o.hasProjects ? "existing" : "new");
      })
      .catch((err: unknown) => alive && setLoadError(actionErrorMessage(err, tr("khongMoDuocBuocBan"))));
    return () => { alive = false; };
  }, [dealId, dealTitle, tr]);

  useEffect(() => {
    if (!options || mode !== "existing") return;
    let alive = true;
    const t = setTimeout(() => {
      setSearching(true);
      searchHandoverProjects(dealId, query)
        .then((rows) => alive && setResults(rows))
        .catch((err: unknown) => alive && toast.error(actionErrorMessage(err, tr("khongTimDuocDuAn"))))
        .finally(() => alive && setSearching(false));
    }, SEARCH_DEBOUNCE_MS);
    return () => { alive = false; clearTimeout(t); };
  }, [dealId, options, mode, query, tr]);

  const overwrites = picked && options ? handoverOverwrites(picked, options.deal) : [];
  const canSubmit = !!options && !saving && (mode === "existing" ? !!picked : !!options.space && name.trim().length > 0);

  async function submit() {
    if (!options || !canSubmit) return;
    setSaving(true);
    setDuplicate(null);
    try {
      const res = mode === "existing" && picked
        ? await handoverDeal({ dealId, mode: "existing", projectId: picked.id })
        : await handoverDeal({ dealId, mode: "new", name: name.trim() });
      if (res.status === "duplicate") {
        setDuplicate({ name: res.name, project: res.project });
        return;
      }
      toast.success(tr("daBanGiaoDealCho", { name: res.project.name }));
      onDone();
    } catch (err) {
      toast.error(actionErrorMessage(err, tr("khongBanGiaoDuoc")));
    } finally {
      setSaving(false);
    }
  }

  function pickDuplicate(project: HandoverProjectOption) {
    setMode("existing");
    setPicked(project);
    setQuery(project.name);
    setDuplicate(null);
  }

  const deal = options?.deal;
  const radio = (value: Mode, label: string, disabled = false) => (
    <label className={`flex flex-1 cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[13px] font-medium ${mode === value ? "border-blue-500 bg-blue-50 text-blue-800" : "border-slate-200 text-slate-700"} ${disabled ? "cursor-not-allowed opacity-50" : ""}`}>
      <input type="radio" name={`${uid}-mode`} value={value} checked={mode === value} disabled={disabled} onChange={() => { setMode(value); setDuplicate(null); }} />
      {label}
    </label>
  );

  return (
    <GoalModal
      open
      width="max-w-xl"
      title={tr("banGiaoDealSangDu")}
      subtitle={dealTitle}
      onClose={onClose}
      footer={
        <>
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose} disabled={saving}>{tr("deSau")}</button>
          <button type="button" className={BTN_PRIMARY} onClick={submit} disabled={!canSubmit}>{saving ? tr("dangBanGiao") : tr("banGiao")}</button>
        </>
      }
    >
      {loadError ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700">{loadError}</p>
      ) : !options || !deal ? (
        <div className="space-y-3" aria-busy="true" aria-label={tr("dangTai")}>
          <div className="h-9 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
        </div>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-3 gap-2 rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-[12px]">
            <div><dt className="text-slate-500">{tr("nMVTarget")}</dt><dd className="font-medium tabular-nums text-slate-800">{formatDealMoney(deal.nmvTarget, deal.currency, locale)}</dd></div>
            <div><dt className="text-slate-500">{tr("nganSachDaDuyet")}</dt><dd className="font-medium tabular-nums text-slate-800">{formatDealMoney(deal.approvedBudget, deal.currency, locale)}</dd></div>
            <div><dt className="text-slate-500">{tr("kyDo")}</dt><dd className="font-medium tabular-nums text-slate-800">{deal.measureFrom || deal.measureTo ? `${formatYmd(deal.measureFrom)} – ${formatYmd(deal.measureTo)}` : "—"}</dd></div>
          </dl>
          <p className="-mt-2 text-[12px] text-slate-500">{tr("cacSoNayDuocChep")}</p>

          {options.customer && (
            <p className="-mt-1 text-[13px] text-slate-700">
              {tr("khachCuaDeal")} <span className="font-semibold text-slate-900">{options.customer.name}</span>
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row" role="radiogroup" aria-label={tr("cachBanGiao")}>
            {options.hasProjects && radio("existing", tr("chonDuAnCoSan"))}
            {radio("new", tr("taoDuAnMoi"), !options.space)}
          </div>
          {!options.hasProjects && (
            <p data-handover-no-projects className="-mt-2 text-[12px] text-slate-500">
              {options.customer ? tr("khachChuaCoDuAn", { name: options.customer.name }) : tr("dealChuaGanKhach")}
            </p>
          )}
          {!options.space && (
            <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
              {tr("khongCoQuyenTaoDuAn")}
            </p>
          )}

          {mode === "existing" ? (
            <div className="space-y-2">
              <ModalField label={tr("timDuAnTheoTen")} htmlFor={`${uid}-q`}>
                <input id={`${uid}-q`} value={query} onChange={(e) => setQuery(e.target.value)} className={MODAL_INPUT} placeholder={tr("goTenDuAn")} autoFocus />
              </ModalField>
              <div className="max-h-56 overflow-y-auto rounded-lg border border-slate-200" aria-busy={searching}>
                {results === null ? (
                  <p className="px-3 py-4 text-center text-[13px] text-slate-500">{tr("dangTim")}</p>
                ) : results.length === 0 ? (
                  <p className="px-3 py-4 text-center text-[13px] text-slate-500">{tr("khongCoDuAnPhu")}</p>
                ) : (
                  <ul className="divide-y divide-slate-100" role="listbox" aria-label={tr("duAn")}>
                    {results.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          role="option"
                          aria-selected={picked?.id === p.id}
                          onClick={() => setPicked(p)}
                          className={`flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] ${picked?.id === p.id ? "bg-blue-50 text-blue-800" : "hover:bg-slate-50"}`}
                        >
                          {p.code && <span className="shrink-0 font-mono text-[12px] text-slate-500">{p.code}</span>}
                          <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                          <span className="shrink-0 text-[12px] text-slate-500">{p.spaceName}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {overwrites.length > 0 && (
                <p role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                  {tr("duAnDaCoSe", { name: picked?.name ?? "", value: overwrites.map((f) => tlCrm(`handoverField.${HANDOVER_FIELD_KEY[f] ?? "other"}`)).join(", ") })}
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {options.space && (
                <p className="text-[12px] text-slate-600">
                  {tr("duAnMoiNamO", { space: options.space.name })}
                  {options.customer ? ` ${tr("ganKhach", { name: options.customer.name })}` : ""} {tr("maPrjTuCap")}
                </p>
              )}
              <ModalField label={tr("tenDuAn")} htmlFor={`${uid}-name`} required>
                <input id={`${uid}-name`} value={name} maxLength={160} onChange={(e) => { setName(e.target.value); setDuplicate(null); }} className={MODAL_INPUT} />
              </ModalField>
              {duplicate && (
                <div role="alert" className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  <p>{tr("spaceNayDaCoDu", { name: duplicate.name })}</p>
                  {duplicate.project ? (
                    <button type="button" onClick={() => pickDuplicate(duplicate.project!)} className="font-semibold text-blue-700 hover:underline">
                      {tr("chonDuAn", { name: duplicate.project.name })}
                    </button>
                  ) : (
                    <p>{tr("datTenKhacHoacNho")}</p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </GoalModal>
  );
}
