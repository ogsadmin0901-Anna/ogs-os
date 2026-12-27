import Link from "next/link";
import { ClipboardCheck, GitPullRequestArrow, Hand, UserCheck, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { RiskFlagBadge } from "@/components/spaces/risk-flag-badge";
import { vnParts } from "@/lib/vn-time";
import type { ProposalGroup } from "@/lib/waiting/waiting-model";
import { LIB_FORMAT_NS, ageLabel } from "@/components/i18n/lib-format";
import { planReviewHref } from "@/lib/waiting/waiting-where";
import type { WaitingData, WaitingRow } from "@/lib/waiting/waiting-load";
import { useTranslations } from "next-intl";

// Tab "Chờ tôi" của Calendar (/calendar?view=waiting): 4 nhóm việc đang chờ chính người xem — phẳng như các danh sách khác (khung trắng viền slate, dòng bấm
// được mở việc). Việc chờ lâu nhất ở trên; chờ từ 1 ngày → chữ vàng, từ 3 ngày → chữ đỏ.

const DAY_MS = 24 * 60 * 60 * 1000;
const pad = (n: number) => String(n).padStart(2, "0");

function vnDateTime(d: Date): string {
  const p = vnParts(d);
  return `${pad(p.day)}/${pad(p.month)} ${pad(p.hour)}:${pad(p.minute)}`;
}

function ageTone(since: Date, now: Date): string {
  const ms = now.getTime() - since.getTime();
  if (ms >= 3 * DAY_MS) return "text-red-700";
  if (ms >= DAY_MS) return "text-amber-700";
  return "text-slate-600";
}

function WaitingSince({ since, now }: { since: Date; now: Date }) {
  const t = useTranslations("components.waiting.waitingSections");
  const tLib = useTranslations(LIB_FORMAT_NS);
  return (
    <div className="shrink-0 text-right">
      <p className={cn("text-[12px] font-semibold tabular-nums", ageTone(since, now))}>{t("cho", { value: ageLabel(tLib, since, now) })}</p>
      <p className="text-[12px] tabular-nums text-slate-500">
        {t("tu")} <time dateTime={since.toISOString()}>{vnDateTime(since)}</time>
      </p>
    </div>
  );
}

const ROW_LINK =
  "flex items-start gap-3 px-4 py-2.5 transition-colors hover:bg-slate-50 focus-visible:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500 active:bg-slate-100";

function ItemRow({ row, now }: { row: WaitingRow; now: Date }) {
  const t = useTranslations("components.waiting.waitingSections");
  return (
    <li>
      <Link href={row.href} className={ROW_LINK}>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {row.code && <span className="font-mono text-[11px] font-semibold text-slate-600">{row.code}{row.isSubtask && " ›"}</span>}
            {row.isSubtask && (
              <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-semibold text-slate-600">{t("subtask")}</span>
            )}
            <span className="text-[12px] text-slate-500">{row.spaceName}</span>
          </p>
          <div className="mt-0.5 flex min-w-0 items-start gap-1">
            <p className="line-clamp-2 min-w-0 text-[13px] font-medium text-slate-800">{row.title}</p>
            {!row.isSubtask && <RiskFlagBadge item={{ atRisk: row.atRisk, riskNote: row.riskNote }} typeName={row.typeName} />}
          </div>
          {row.stepTitle && <p className="mt-0.5 text-[12px] text-slate-600">{t("buoc")} <span className="font-medium text-amber-800">{row.stepTitle}</span></p>}
        </div>
        <WaitingSince since={row.since} now={now} />
      </Link>
    </li>
  );
}

function ProposalRow({ group, now }: { group: ProposalGroup; now: Date }) {
  const t = useTranslations("components.waiting.waitingSections");
  return (
    <li>
      <Link href={planReviewHref(group.spaceId, group.projectId)} className={ROW_LINK}>
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="text-[12px] text-slate-500">{group.spaceName}</span>
            {!group.mine && (
              <span className="rounded-full border border-slate-200 bg-slate-50 px-1.5 text-[10px] font-semibold text-slate-600">
                {t("duAnNguoiKhacPhu")}
              </span>
            )}
          </p>
          <p className="mt-0.5 line-clamp-2 text-[13px] font-medium text-slate-800">{group.projectName}</p>
          <p className="mt-0.5 text-[12px] text-slate-600">
            <span className="font-semibold tabular-nums text-amber-800">{group.count}</span> {t("viecChoDuyetMoDanh")}
          </p>
        </div>
        <WaitingSince since={group.since} now={now} />
      </Link>
    </li>
  );
}

interface SectionProps {
  id: string;
  icon: LucideIcon;
  title: string;
  hint: string;
  count: number;
  empty: string;
  children: React.ReactNode;
}

function Section({ id, icon: Icon, title, hint, count, empty, children }: SectionProps) {
  return (
    <section aria-labelledby={id} className="rounded-lg border border-slate-200 bg-white">
      <header className="border-b border-slate-100 px-4 py-3">
        <h2 id={id} className="flex items-center gap-2 text-[13px] font-semibold text-slate-800">
          <Icon size={15} aria-hidden className={count > 0 ? "text-blue-600" : "text-slate-400"} />
          {title}
          <span
            className={cn(
              "rounded-full border px-1.5 text-[10px] font-semibold tabular-nums",
              count > 0 ? "border-blue-200 bg-blue-50 text-blue-700" : "border-slate-200 bg-slate-50 text-slate-500",
            )}
          >
            {count}
          </span>
        </h2>
        <p className="mt-1 text-[12px] text-slate-500">{hint}</p>
      </header>
      {count > 0 ? <ul className="divide-y divide-slate-100">{children}</ul> : <p className="px-4 py-3 text-[13px] text-slate-500">{empty}</p>}
    </section>
  );
}

export function WaitingSections({ data, now }: { data: WaitingData; now: Date }) {
  const t = useTranslations("components.waiting.waitingSections");
  const proposalCount = data.planProposals.reduce((n, g) => n + g.count, 0);
  return (
    <div className="space-y-4">
      <Section
        id="cho-duyet-code"
        icon={GitPullRequestArrow}
        title={t("choDuyetCode")}
        hint={t("agentDaCodeXongCac")}
        count={data.codeReview.length}
        empty={t("khongCoViecNaoCho")}
      >
        {data.codeReview.map((row) => (
          <ItemRow key={row.key} row={row} now={now} />
        ))}
      </Section>
      <Section
        id="buoc-cho-ban"
        icon={UserCheck}
        title={t("buocChoBan")}
        hint={t("quyTrinhCoBuocDo")}
        count={data.humanSteps.length}
        empty={t("khongCoBuocNaoCho")}
      >
        {data.humanSteps.map((row) => (
          <ItemRow key={row.key} row={row} now={now} />
        ))}
      </Section>
      <Section
        id="can-nguoi"
        icon={Hand}
        title={t("canNguoi")}
        hint={t("agentDungLaiViViec")}
        count={data.needsHuman.length}
        empty={t("khongCoViecNaoCan")}
      >
        {data.needsHuman.map((row) => (
          <ItemRow key={row.key} row={row} now={now} />
        ))}
      </Section>
      <Section
        id="po-de-xuat"
        icon={ClipboardCheck}
        title={t("viecPODeXuatCho")}
        hint={t("agentPODeXuatViec")}
        count={proposalCount}
        empty={t("khongCoViecPODe")}
      >
        {data.planProposals.map((group) => (
          <ProposalRow key={group.projectId} group={group} now={now} />
        ))}
      </Section>
    </div>
  );
}
