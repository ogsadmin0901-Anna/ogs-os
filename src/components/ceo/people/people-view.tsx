"use client";

import "@/components/ceo/ceo-people-tab6.css";
import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { useFormat } from "@/components/i18n/use-format";
import { formatOtHours } from "@/components/attendance/ot-shared";
import { useRadarFx } from "@/components/ceo/radar/radar-header";
import { RADAR_FX_OFF, RADAR_FX_ON } from "@/components/ceo/radar/radar-fx-model";
import { barWidth, type PeopleRoleRow, type PeopleView } from "@/lib/ceo/people-model";
import { KeepTogether } from "@/components/os/keep-together";
import { useKpiFitFixed } from "@/components/os/use-kpi-fit";
import { cn } from "@/lib/utils";

// Tab 6 «Nhân sự & Năng lực» của CEO Command Center (OGS-343, dựng theo HTML mockup Tab 6 của Anna, bỏ sidebar / header mockup). Màn CHỈ
// XEM: không có ô nhập / nút sửa dữ liệu nhân sự, không có số tiền / lương nào. Số do máy chủ nạp theo kỳ của bộ chọn chung (people-server.ts).
// Tên lớp đúng mockup (.banner, .kpi, .barrow, .track, .pill.orange, .table…) — CSS ở ceo-people-tab6.css (nạp ở đây — OGS-380), khoá
// trong khung `.ceo-people`.
// Thứ tự khối (đúng mockup): banner → 4 thẻ số → [Workload theo role | Attendance & OT] → bảng «Capacity theo vai trò» (+ «Nguồn dữ liệu»)
// → (ceo-people-tab.tsx) khối «Báo cáo OT». Chưa có nguồn → «Chưa có dữ liệu» (Capacity, FTE, Workload, Nghỉ phép — không có số giả).

const GREEN = "#3b795e";

function useText() {
  const t = useTranslations("components.ceo.people");
  const f = useFormat();
  return {
    t,
    noData: t("noData"),
    num: (v: number) => f.number(v, 0),
    pct: (v: number) => f.percent(v, 1),
    hours: (v: number) => formatOtHours(v, f.locale),
    role: (r: PeopleRoleRow) => t(`roles.${r.group}`),
  };
}

/** Khung chờ (Suspense) nền sáng, đúng bố cục: banner → 4 thẻ số → 2 thẻ → bảng. Chỉ lớp Tailwind (lớp `grid` nằm trong thẻ bọc nên
 *  không dính `.ceo-people > .grid` của mockup). */
export function PeopleBodySkeleton({ label }: { label: string }) {
  const box = "animate-pulse bg-[#e7ede4] motion-reduce:animate-none";
  return (
    <div role="status" aria-busy="true" aria-label={label} className="space-y-[14px]">
      <span className="sr-only">{label}</span>
      <div className={cn(box, "h-[140px] rounded-[18px]")} />
      <div className="grid grid-cols-1 gap-3 min-[561px]:grid-cols-2 min-[1101px]:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn(box, "h-[118px] rounded-[14px]")} />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-[14px] min-[1101px]:grid-cols-[minmax(0,1.7fr)_minmax(280px,1fr)]">
        <div className={cn(box, "h-[290px] rounded-[16px]")} />
        <div className={cn(box, "h-[290px] rounded-[16px]")} />
      </div>
      <div className={cn(box, "h-[260px] rounded-[16px]")} />
    </div>
  );
}

// ---------- Banner ----------

function PeopleBanner({ data, userId }: { data: PeopleView; userId: string }) {
  const { t, num } = useText();
  const [fxOn] = useRadarFx(userId);
  const actual = num(data.headcount.actual);
  return (
    <div className="banner" data-screen="ceo-people" data-people-banner>
      <div className="min-w-0">
        <div className="eyebrow">{t("banner.eyebrow")}</div>
        <h2>
          {data.shortage === null ? t("banner.noBudget", { actual }) : t("banner.withShortage", { actual, shortage: num(data.shortage) })}
        </h2>
        <p>{t("banner.desc")}</p>
      </div>
      <div className="signal" aria-hidden data-radar-fx={fxOn ? RADAR_FX_ON : RADAR_FX_OFF}>
        <div className="sweep" />
        <i />
        <i />
        <strong>OGS</strong>
      </div>
    </div>
  );
}

// ---------- 4 thẻ số ----------

function Kpi({ id, label, value, sub, progress, empty }: { id: string; label: string; value: ReactNode; sub: ReactNode; progress?: number | null; empty?: boolean }) {
  return (
    <div className="kpi" data-people-kpi={id}>
      <div className="label">{label}</div>
      {/* OGS-442: số 1 dòng (data-kpi-fit), khung .kpis co chữ cả nhóm khi số không vừa; «Chưa có dữ liệu» không đo, vẫn xuống dòng. */}
      <div className={cn("value", empty && "no-data")} data-kpi-fit={empty ? undefined : ""}>
        {value}
      </div>
      <small>
        <KeepTogether>{sub}</KeepTogether>
      </small>
      {progress !== undefined && progress !== null && (
        <div className="progress">
          <b style={{ width: `${barWidth(progress)}%` }} />
        </div>
      )}
    </div>
  );
}

function PeopleKpis({ data }: { data: PeopleView }) {
  const { t, noData, num, pct, hours } = useText();
  const hc = data.headcount;
  const fit = useKpiFitFixed<HTMLElement>();
  return (
    <section ref={fit.ref} style={fit.style} className="kpis" aria-label={t("kpi.aria")} data-people-kpis>
      <Kpi
        id="headcount"
        label={t("kpi.headcount")}
        value={hc.budget === null ? t("kpi.headcountNoBudgetValue") : t("kpi.headcountValue", { actual: num(hc.actual), budget: num(hc.budget) })}
        sub={hc.budget === null ? t("kpi.headcountNoBudget") : t("kpi.headcountSub")}
        progress={hc.pct}
      />
      <Kpi id="capacity" label={t("kpi.capacity")} value={noData} empty sub={t("kpi.capacitySub")} />
      <Kpi id="ot" label={t("kpi.ot")} value={t("kpi.hoursValue", { hours: hours(data.ot.approvedHours) })} sub={t("kpi.otSub", { hours: hours(data.ot.pendingHours) })} />
      <Kpi
        id="attendance"
        label={t("kpi.attendance")}
        value={data.attendancePct === null ? noData : pct(data.attendancePct)}
        empty={data.attendancePct === null}
        sub={t("kpi.attendanceSub")}
      />
    </section>
  );
}

// ---------- 2 thẻ ----------

function BarRow({ label, value, width, color, empty }: { label: string; value: string; width: number; color: string; empty?: boolean }) {
  return (
    <div className="barrow">
      <div className="barhead">
        <span>{label}</span>
        <b className={cn(empty && "no-data")}>{value}</b>
      </div>
      <div className="track">
        <i style={{ width: `${width}%`, ["--color" as string]: color }} />
      </div>
    </div>
  );
}

function WorkloadCard({ data }: { data: PeopleView }) {
  const { t, noData, role } = useText();
  return (
    <section className="card" data-people-workload>
      <h3>{t("workload.title")}</h3>
      <p className="sub">{t("workload.sub")}</p>
      {data.roles.length === 0 ? (
        <p className="source" data-screen-state="empty">
          {t("noRoles")}
        </p>
      ) : (
        data.roles.map((r) => <BarRow key={r.group} label={role(r)} value={noData} width={0} color={GREEN} empty />)
      )}
    </section>
  );
}

function AttendanceCard({ data }: { data: PeopleView }) {
  const { t, noData, pct } = useText();
  const present = data.attendancePct;
  return (
    <section className="card" data-people-attendance>
      <h3>{t("attendance.title")}</h3>
      <p className="sub">{t("attendance.sub")}</p>
      <BarRow label={t("attendance.present")} value={present === null ? noData : pct(present)} width={barWidth(present)} color={GREEN} empty={present === null} />
      <BarRow label={t("attendance.leave")} value={noData} width={0} color="#a5bc91" empty />
      <BarRow label={t("attendance.late")} value={noData} width={0} color="#c88c40" empty />
      <p className="source">{t("attendance.note")}</p>
    </section>
  );
}

// ---------- Bảng Capacity theo vai trò ----------

function StatusPill({ row }: { row: PeopleRoleRow }) {
  const { t, num } = useText();
  const s = row.status;
  if (s.kind === "short") return <span className="pill orange">{t("table.short", { n: num(s.missing) })}</span>;
  if (s.kind === "ok") return <span className="pill">{t("table.ok")}</span>;
  return <span className="pill muted">{t("table.noData")}</span>;
}

function SourcesNote({ id, data }: { id: string; data: PeopleView }) {
  const { t, num } = useText();
  const b = (chunks: ReactNode) => <b>{chunks}</b>;
  return (
    <div id={id} className="sources" data-people-sources>
      <ul>
        <li>{t.rich("sources.role", { b })}</li>
        <li>{t.rich("sources.actual", { b })}</li>
        <li>{data.hasBudget ? t.rich("sources.budget", { b, year: data.budgetYear }) : t.rich("sources.budgetMissing", { b, year: data.budgetYear })}</li>
        <li>{t.rich("sources.missing", { b })}</li>
        <li>{t.rich("sources.ot", { b, months: num(data.ot.months), count: num(data.ot.pendingCount) })}</li>
        <li>{t.rich("sources.attendance", { b })}</li>
        {data.unassigned > 0 && <li>{t("sources.unassigned", { count: num(data.unassigned) })}</li>}
        {data.roles.length > 0 && data.unmappedGroups.length > 0 && (
          <li>{t("sources.unmapped", { roles: data.unmappedGroups.map((g) => t(`roles.${g}`)).join(", ") })}</li>
        )}
      </ul>
    </div>
  );
}

function CapacityTable({ data }: { data: PeopleView }) {
  const { t, noData, num, role } = useText();
  const [open, setOpen] = useState(false);
  const sourcesId = useId();
  return (
    <section className="card" data-people-capacity>
      <div className="card-head">
        <div className="min-w-0">
          <h3>{t("table.title")}</h3>
          <p className="sub" style={{ margin: "2px 0" }}>
            {t("table.sub")}
          </p>
        </div>
        <button type="button" className="btn" aria-expanded={open} aria-controls={sourcesId} onClick={() => setOpen((v) => !v)} data-people-sources-toggle>
          {t("table.sources")}
        </button>
      </div>
      {open && <SourcesNote id={sourcesId} data={data} />}
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t("table.role")}</th>
              <th scope="col">{t("table.actual")}</th>
              <th scope="col">{t("table.budget")}</th>
              <th scope="col">{t("table.fte")}</th>
              <th scope="col">{t("table.workload")}</th>
              <th scope="col">{t("table.status")}</th>
            </tr>
          </thead>
          <tbody>
            {data.roles.length === 0 ? (
              <tr>
                <td colSpan={6} className="empty-row" data-screen-state="empty">
                  {t("noRoles")}
                </td>
              </tr>
            ) : (
              data.roles.map((r) => (
                <tr key={r.group} data-people-role={r.group}>
                  <td>{role(r)}</td>
                  <td>{num(r.actual)}</td>
                  <td className={r.budget === null ? "no-data" : undefined}>{r.budget === null ? noData : num(r.budget)}</td>
                  <td className="no-data">{noData}</td>
                  <td className="no-data">{noData}</td>
                  <td>
                    <StatusPill row={r} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Các khối là con TRỰC TIẾP của khung `.ceo-people` (không bọc thêm thẻ): CSS khoá hàng 2 thẻ bằng `.ceo-people > .grid`. */
export function PeopleScreen({ data, userId }: { data: PeopleView; userId: string }) {
  return (
    <>
      <PeopleBanner data={data} userId={userId} />
      <PeopleKpis data={data} />
      <div className="grid">
        <WorkloadCard data={data} />
        <AttendanceCard data={data} />
      </div>
      <CapacityTable data={data} />
    </>
  );
}
