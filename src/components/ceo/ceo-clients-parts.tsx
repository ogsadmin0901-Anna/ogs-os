"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { MoneyText } from "@/components/os/os-ui";
import { cn } from "@/lib/utils";
import type { BizLocale } from "@/lib/ceo/goal-business-i18n";
import { formatBizValue } from "@/lib/ceo/goal-business-model";
import { formatOneDecimal } from "@/lib/ceo/ceo-goal-cards-model";
import { barRatios, type ContributionSlice, type MoneyState } from "@/lib/ceo/ceo-clients-model";
import { BarRow, MOCK_COLORS } from "@/components/ceo/ceo-clients-bars";

// Phần chạy trên máy của tab «Danh mục khách hàng» (OGS-341, dựng theo mockup Anna 28/12): nút «Làm mới» ở hero và thẻ «Doanh thu theo
// khách» có chuyển Khách / PIC / Tier (mockup chỉ vẽ theo khách; spec cần cả PIC / Tier nên gộp vào 1 thẻ). Thanh ngang dài theo mục lớn nhất.

export function CeoRefreshButton() {
  const t = useTranslations("components.ceo.clientsTab");
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      onClick={() => start(() => router.refresh())}
      disabled={pending}
      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-os-line bg-os-surface px-3 text-[13px] font-semibold text-os-ink hover:bg-os-soft disabled:opacity-60"
    >
      <RefreshCw size={14} aria-hidden className={cn(pending && "animate-spin motion-reduce:animate-none")} />
      {t("hero.lamMoi")}
    </button>
  );
}

type Mode = "client" | "pic" | "tier";

export function CeoContributionCard({
  byClient,
  byPic,
  byTier,
  money,
  locale,
}: {
  byClient: ContributionSlice[];
  byPic: ContributionSlice[];
  byTier: ContributionSlice[];
  money: MoneyState;
  locale: BizLocale;
}) {
  const t = useTranslations("components.ceo.clientsTab");
  const [mode, setMode] = useState<Mode>("client");
  const slices = mode === "client" ? byClient : mode === "pic" ? byPic : byTier;
  const ratios = barRatios(slices.map((s) => s.amount));
  const pct = (r: number | null) => (r === null ? "—" : `${formatOneDecimal(r * 100, locale)}%`);
  const label = (s: ContributionSlice) =>
    s.kind === "other"
      ? t("charts.khac")
      : s.kind === "unassigned"
        ? t("charts.chuaGanKhach")
        : s.kind === "noPic"
          ? t("charts.chuaCoPic")
          : s.kind === "noTier"
            ? t("charts.chuaCoTier")
            : mode === "tier"
              ? t("charts.tier", { tier: s.label ?? "—" })
              : (s.label ?? "—");
  const modes: { key: Mode; label: string }[] = [
    { key: "client", label: t("charts.nutKhach") },
    { key: "pic", label: t("charts.nutPic") },
    { key: "tier", label: t("charts.nutTier") },
  ];

  let body: ReactNode;
  if (money !== "ok") body = <p className="py-6 text-center text-[13px] text-os-muted">{money === "noPermission" ? t("canQuyenTien") : t("chuaCoDuLieu")}</p>;
  else if (slices.length === 0)
    body = (
      <p className="py-6 text-center text-[13px] text-os-muted" data-screen-state="empty">
        {t("charts.trong")}
      </p>
    );
  else
    body = (
      <ul className="space-y-3.5" aria-label={t(`charts.tieuDe_${mode}`)}>
        {slices.map((s, i) => {
          const name = label(s);
          const amount = formatBizValue("VND", s.amount, locale);
          return (
            <BarRow
              key={s.key}
              label={name}
              value={
                <>
                  <MoneyText value={amount} /> · {pct(s.ratio)}
                </>
              }
              ratio={ratios[i]}
              color={s.kind === "item" ? MOCK_COLORS.main : MOCK_COLORS.gray}
              muted={s.kind !== "item"}
              ariaLabel={t("charts.dongAria", { label: name, pct: pct(s.ratio), amount })}
              attrs={{ "data-slice": s.kind }}
            />
          );
        })}
      </ul>
    );

  return (
    <section id="ceo-clients-contribution" className="min-w-0 rounded-xl border border-os-line bg-os-surface p-5" data-ceo-clients-contribution={mode}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-os-ink">{t(`charts.tieuDe_${mode}`)}</h3>
          <p className="mt-0.5 text-[12px] text-os-muted">{mode === "tier" ? t("charts.phuDeTier") : t("charts.phuDeTop")}</p>
        </div>
        <div role="group" aria-label={t("charts.chonNhom")} className="inline-flex shrink-0 rounded-lg border border-os-line p-0.5">
          {modes.map((m) => (
            <button
              key={m.key}
              type="button"
              aria-pressed={mode === m.key}
              onClick={() => setMode(m.key)}
              className={cn(
                "h-7 rounded-md px-2.5 text-[12px] font-semibold",
                mode === m.key ? "bg-[#3b795e] text-white" : "text-os-muted hover:bg-os-soft hover:text-os-ink",
              )}
            >
              {m.label}
            </button>
          ))}
        </div>
      </div>
      {body}
    </section>
  );
}
