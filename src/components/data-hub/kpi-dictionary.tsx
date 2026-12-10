"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { BookOpen, Plus, Trash2 } from "lucide-react";
import { FormGrid, OsTable, OS_ACTION_CLASS, SectionCard, StatusChip, type OsColumn } from "@/components/os/os-ui";
import { ScreenEmpty } from "@/components/screen-state";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FinModal, InfoGrid, SelectField, TextAreaField, TextField, useFinanceAction } from "@/components/finance/finance-ui";
import { useDataHubT } from "@/components/data-hub/data-hub-locale";
import { BTN_GHOST, DhModalFooter, FormulaText, Hint, MultilineText } from "@/components/data-hub/data-hub-ui";
import { addKpiUsage, createKpi, createKpiVersion, lockKpiSnapshot, removeKpiUsage, updateKpi } from "@/actions/data-hub-kpi";
import { formatDateTime, formatDay, formatKpiValue } from "@/lib/data-hub/data-hub-i18n";
import { DEFAULT_KPI_TIMEZONE, isPeriod, KPI_GRAINS, versionForPeriod, versionLabel, type KpiGrain } from "@/lib/data-hub/kpi-model";
import type { ComputedFieldView, KpiDetailView, KpiListRow, KpiUsageView } from "@/lib/data-hub/data-hub-types";

// Tab Từ điển KPI & Công thức của Data Hub (OGS-83 · 07.4): danh sách KPI (?tab=kpi) + chi tiết (?tab=kpi&kpi=<id>): phiên bản (không
// sửa — tạo bản mới), số đã chốt theo kỳ (cột Phiên bản), nơi dùng; mục "Trường tự tính có sẵn" (10 dòng, trỏ file / hàm). Công thức
// nội bộ: máy chủ không gửi khi thiếu quyền → "Ẩn theo quyền". Nút sửa chỉ khi có quyền (actions/data-hub-kpi.ts kiểm lại).

const kpiHref = (id: string) => `/data-hub?tab=kpi&kpi=${encodeURIComponent(id)}`;

/** Tháng hiện tại theo giờ VN: "YYYY-MM". */
function currentMonth(): string {
  return new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 7);
}

// ---------- Danh sách ----------

export function KpiListPanel({ rows, canManage }: { rows: readonly KpiListRow[]; canManage: boolean }) {
  const { t } = useDataHubT();
  const [adding, setAdding] = useState(false);
  const columns: OsColumn<KpiListRow>[] = [
    { key: "code", header: t("kpi.col.code"), cell: (r) => <span className="font-mono font-semibold text-[#1A2B20]">{r.code}</span> },
    { key: "name", header: t("kpi.col.name"), mobile: "title", cell: (r) => r.name },
    { key: "grain", header: t("kpi.col.grain"), cell: (r) => t(`kpi.grain.${r.grain}`) },
    { key: "tz", header: t("kpi.col.timezone"), cell: (r) => r.timezone },
    {
      key: "current",
      header: t("kpi.col.current"),
      mobile: "status",
      cell: (r) =>
        r.currentVersionNo ? <StatusChip label={versionLabel(r.currentVersionNo)} tone="green" /> : <StatusChip label={t("kpi.noVersion")} tone="gray" />,
    },
    { key: "snap", header: t("kpi.col.snapshots"), cell: (r) => r.snapshotCount },
    { key: "use", header: t("kpi.col.usages"), cell: (r) => r.usageCount },
  ];
  const addButton = canManage ? (
    <button type="button" onClick={() => setAdding(true)} className={OS_ACTION_CLASS} data-kpi-add>
      <Plus size={12} aria-hidden /> {t("kpi.add")}
    </button>
  ) : undefined;
  return (
    <SectionCard title={t("kpi.listTitle")} subtitle={t("kpi.listSubtitle")} action={rows.length > 0 ? addButton : undefined}>
      <OsTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        openHref={(r) => kpiHref(r.id)}
        openLabel={`${t("common.open")} →`}
        mobileOpenLabel={`${t("common.open")} →`}
        empty={
          <ScreenEmpty
            icon={<BookOpen size={22} />}
            title={t("kpi.emptyTitle")}
            hint={canManage ? t("kpi.emptyHintManage") : t("kpi.emptyHintView")}
            action={addButton}
          />
        }
      />
      {adding && <KpiFormDialog initial={null} onClose={() => setAdding(false)} />}
    </SectionCard>
  );
}

export function KpiNotFound() {
  const { t } = useDataHubT();
  return (
    <ScreenEmpty
      icon={<BookOpen size={22} />}
      title={t("kpi.notFoundTitle")}
      hint={t("kpi.notFoundHint")}
      action={
        <Link href="/data-hub?tab=kpi" className={BTN_GHOST}>
          {t("kpi.back")}
        </Link>
      }
    />
  );
}

// ---------- Trường tự tính có sẵn ----------

export function ComputedFieldsCard({ fields, formulaHidden }: { fields: readonly ComputedFieldView[]; formulaHidden: boolean }) {
  const { t } = useDataHubT();
  return (
    <SectionCard title={t("kpi.fieldsTitle")} subtitle={t("kpi.fieldsSubtitle")} id="computed-fields">
      <OsTable
        columns={[
          { key: "name", header: t("kpi.cf.name"), mobile: "title", cell: (f) => <span className="font-semibold text-[#1A2B20]">{f.name}</span> },
          {
            key: "file",
            header: t("kpi.cf.file"),
            cell: (f) => (f.file ? <code className="break-all text-[11px] text-slate-700">{f.file}</code> : <StatusChip label={t("kpi.cf.unknown")} tone="yellow" />),
          },
          { key: "fn", header: t("kpi.cf.fn"), cell: (f) => (f.fn ? <code className="text-[11px] text-slate-700">{f.fn}()</code> : <span className="text-slate-400">—</span>) },
          {
            key: "formula",
            header: t("kpi.cf.formula"),
            cell: (f) => (f.file ? <FormulaText formula={f.formula} hidden={formulaHidden} /> : <span className="text-slate-400">—</span>),
          },
          { key: "note", header: t("kpi.cf.note"), cell: (f) => <span className="text-slate-600">{f.note}</span> },
        ]}
        rows={fields}
        rowKey={(f) => f.key}
      />
    </SectionCard>
  );
}

// ---------- Chi tiết ----------

export function KpiDetailPanel({ detail, canManage }: { detail: KpiDetailView; canManage: boolean }) {
  const { t, locale } = useDataHubT();
  const [dialog, setDialog] = useState<"edit" | "version" | "snapshot" | "usage" | null>(null);
  const [removing, setRemoving] = useState<KpiUsageView | null>(null);
  const { run, busy } = useFinanceAction();
  const current = detail.versions[0] ?? null;
  const close = () => setDialog(null);

  return (
    <div className="min-w-0" data-kpi-detail={detail.code}>
      <Link href="/data-hub?tab=kpi" className="mb-3 inline-flex text-[12px] font-medium text-[#377301] hover:underline">
        {t("kpi.back")}
      </Link>
      {!canManage && <Hint className="mb-3">{t("common.viewOnly")}</Hint>}

      <SectionCard
        num={detail.code}
        title={detail.name}
        subtitle={current ? `${t("kpi.col.current")}: ${versionLabel(current.versionNo)}` : `${t("kpi.col.current")}: ${t("kpi.noVersion")}`}
        action={
          canManage ? (
            <button type="button" onClick={() => setDialog("edit")} className={BTN_GHOST}>
              {t("kpi.edit")}
            </button>
          ) : undefined
        }
      >
        <InfoGrid
          items={[
            { label: t("kpi.f.definition"), value: <MultilineText text={detail.definition} /> },
            { label: t("kpi.f.source"), value: detail.source },
            { label: t("kpi.col.grain"), value: t(`kpi.grain.${detail.grain}`) },
            { label: t("kpi.col.timezone"), value: detail.timezone },
          ]}
        />
      </SectionCard>

      <SectionCard
        title={t("kpi.versionsTitle")}
        subtitle={t("kpi.versionsSubtitle")}
        action={
          canManage ? (
            <button type="button" onClick={() => setDialog("version")} className={OS_ACTION_CLASS} data-kpi-version-add>
              <Plus size={12} aria-hidden /> {t("kpi.versionAdd")}
            </button>
          ) : undefined
        }
      >
        <OsTable
          columns={[
            {
              key: "no",
              header: t("kpi.v.no"),
              mobile: "title",
              cell: (v) => (
                <span className="inline-flex items-center gap-1.5">
                  <span className="font-semibold text-[#1A2B20]">{versionLabel(v.versionNo)}</span>
                  {current?.id === v.id && <StatusChip label={t("kpi.v.current")} tone="green" />}
                </span>
              ),
            },
            { key: "def", header: t("kpi.v.definition"), cell: (v) => <MultilineText text={v.definition} /> },
            { key: "formula", header: t("kpi.v.formula"), cell: (v) => <FormulaText formula={v.formula} hidden={detail.formulaHidden} /> },
            { key: "from", header: t("kpi.v.from"), cell: (v) => formatDay(v.effectiveFrom, locale) },
            { key: "by", header: t("kpi.v.by"), cell: (v) => v.createdBy ?? "—" },
            { key: "at", header: t("kpi.v.at"), cell: (v) => formatDateTime(v.createdAt, locale) },
          ]}
          rows={detail.versions}
          rowKey={(v) => v.id}
          empty={<Hint className="py-3">{t("kpi.v.empty")}</Hint>}
        />
      </SectionCard>

      <SectionCard
        title={t("kpi.snapTitle")}
        subtitle={t("kpi.snapSubtitle")}
        action={
          canManage ? (
            <button type="button" onClick={() => setDialog("snapshot")} className={OS_ACTION_CLASS} disabled={detail.versions.length === 0} data-kpi-snapshot-add>
              {t("kpi.snapAdd")}
            </button>
          ) : undefined
        }
      >
        <OsTable
          columns={[
            { key: "period", header: t("kpi.s.period"), mobile: "title", cell: (s) => <span className="font-semibold">{s.period}</span> },
            { key: "value", header: t("kpi.s.value"), cell: (s) => <span className="tabular-nums">{formatKpiValue(s.value, locale)}</span> },
            { key: "version", header: t("kpi.s.version"), mobile: "status", cell: (s) => <StatusChip label={versionLabel(s.versionNo)} tone="blue" /> },
            { key: "by", header: t("kpi.s.by"), cell: (s) => s.lockedBy ?? "—" },
            { key: "at", header: t("kpi.s.at"), cell: (s) => formatDateTime(s.lockedAt, locale) },
            { key: "note", header: t("kpi.s.note"), cell: (s) => <MultilineText text={s.note} /> },
          ]}
          rows={detail.snapshots}
          rowKey={(s) => s.id}
          empty={<Hint className="py-3">{t("kpi.s.empty")}</Hint>}
        />
      </SectionCard>

      <SectionCard
        title={t("kpi.useTitle")}
        subtitle={t("kpi.useSubtitle")}
        action={
          canManage ? (
            <button type="button" onClick={() => setDialog("usage")} className={OS_ACTION_CLASS} data-kpi-usage-add>
              <Plus size={12} aria-hidden /> {t("kpi.useAdd")}
            </button>
          ) : undefined
        }
      >
        <OsTable
          columns={[
            { key: "name", header: t("kpi.u.name"), mobile: "title", cell: (u) => u.name },
            {
              key: "path",
              header: t("kpi.u.path"),
              cell: (u) =>
                u.path.startsWith("/") ? (
                  <Link href={u.path} className="break-all text-[#377301] hover:underline">
                    {u.path}
                  </Link>
                ) : (
                  <a href={u.path} target="_blank" rel="noopener noreferrer" className="break-all text-[#377301] hover:underline">
                    {u.path}
                  </a>
                ),
            },
            ...(canManage
              ? [
                  {
                    key: "remove",
                    header: "",
                    mobile: "meta" as const,
                    className: "w-16 text-right",
                    cell: (u: KpiUsageView) => (
                      <button type="button" onClick={() => setRemoving(u)} className="inline-flex items-center gap-1 text-[11px] text-red-600 hover:underline">
                        <Trash2 size={12} aria-hidden /> {t("kpi.u.remove")}
                      </button>
                    ),
                  },
                ]
              : []),
          ]}
          rows={detail.usages}
          rowKey={(u) => u.id}
          empty={<Hint className="py-3">{t("kpi.u.empty")}</Hint>}
        />
      </SectionCard>

      {dialog === "edit" && <KpiFormDialog initial={detail} onClose={close} />}
      {dialog === "version" && <VersionDialog detail={detail} onClose={close} />}
      {dialog === "snapshot" && <SnapshotDialog detail={detail} onClose={close} />}
      {dialog === "usage" && <UsageDialog detail={detail} onClose={close} />}
      <ConfirmDialog
        open={removing !== null}
        title={removing ? t("kpi.u.removeConfirm", { name: removing.name }) : ""}
        confirmLabel={t("kpi.u.remove")}
        cancelLabel={t("common.cancel")}
        variant="danger"
        busy={busy}
        onCancel={() => setRemoving(null)}
        onConfirm={async () => {
          if (!removing) return;
          const ok = await run(() => removeKpiUsage(removing.id), t("kpi.u.removed"));
          if (ok !== null) setRemoving(null);
        }}
      />
    </div>
  );
}

// ---------- Hộp thoại ----------

function KpiFormDialog({ initial, onClose }: { initial: KpiDetailView | null; onClose: () => void }) {
  const { t } = useDataHubT();
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({
    code: initial?.code ?? "",
    name: initial?.name ?? "",
    definition: initial?.definition ?? "",
    source: initial?.source ?? "",
    grain: (initial?.grain ?? "SHOP") as KpiGrain,
    timezone: initial?.timezone ?? DEFAULT_KPI_TIMEZONE,
  });
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((p) => ({ ...p, [k]: v }));
  async function save() {
    const ok = initial
      ? await run(() => updateKpi(initial.id, f), t("kpi.doneSaved"))
      : await run(() => createKpi(f), (r) => t("kpi.doneCreated", { code: r.code }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={initial ? t("kpi.editTitle", { code: initial.code }) : t("kpi.addTitle")}
      onClose={onClose}
      busy={busy}
      width={720}
      footer={<DhModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      <FormGrid className="lg:grid-cols-2">
        <TextField label={t("kpi.f.code")} value={f.code} onChange={(v) => set("code", v.toUpperCase())} placeholder="NMV" />
        <TextField label={t("kpi.f.name")} value={f.name} onChange={(v) => set("name", v)} />
        <TextAreaField label={t("kpi.f.definition")} value={f.definition} onChange={(v) => set("definition", v)} className="lg:col-span-2" />
        <TextField label={t("kpi.f.source")} value={f.source} onChange={(v) => set("source", v)} className="lg:col-span-2" />
        <SelectField
          label={t("kpi.f.grain")}
          value={f.grain}
          onChange={(v) => set("grain", v as KpiGrain)}
          options={KPI_GRAINS.map((g) => ({ value: g, label: t(`kpi.grain.${g}`) }))}
        />
        <TextField label={t("kpi.f.timezone")} value={f.timezone} onChange={(v) => set("timezone", v)} placeholder={DEFAULT_KPI_TIMEZONE} />
      </FormGrid>
    </FinModal>
  );
}

function VersionDialog({ detail, onClose }: { detail: KpiDetailView; onClose: () => void }) {
  const { t, locale } = useDataHubT();
  const { run, busy } = useFinanceAction();
  const nextNo = (detail.versions[0]?.versionNo ?? 0) + 1;
  const [f, setF] = useState({ definition: detail.versions[0]?.definition ?? detail.definition ?? "", formula: "", effectiveFrom: detail.suggestedEffectiveFrom });
  async function save() {
    const ok = await run(() => createKpiVersion(detail.id, f), (r) => t("kpi.v.done", { v: versionLabel(r.versionNo) }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={t("kpi.versionAddTitle", { v: versionLabel(nextNo), code: detail.code })}
      onClose={onClose}
      busy={busy}
      width={720}
      footer={<DhModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      <Hint className="mb-3">{t("kpi.v.immutable")}</Hint>
      <FormGrid className="lg:grid-cols-2">
        <TextAreaField label={t("kpi.v.f.definition")} value={f.definition} onChange={(v) => setF((p) => ({ ...p, definition: v }))} className="lg:col-span-2" />
        {!detail.formulaHidden && (
          <div className="lg:col-span-2">
            <TextAreaField label={t("kpi.v.f.formula")} value={f.formula} onChange={(v) => setF((p) => ({ ...p, formula: v }))} />
            <Hint className="mt-1">{t("kpi.v.f.formulaPh")}</Hint>
          </div>
        )}
        <div>
          <TextField label={t("kpi.v.f.from")} type="date" value={f.effectiveFrom} onChange={(v) => setF((p) => ({ ...p, effectiveFrom: v }))} />
          {detail.earliestEffectiveFrom && <Hint className="mt-1">{t("kpi.v.earliest", { date: formatDay(detail.earliestEffectiveFrom, locale) })}</Hint>}
        </div>
      </FormGrid>
    </FinModal>
  );
}

function SnapshotDialog({ detail, onClose }: { detail: KpiDetailView; onClose: () => void }) {
  const { t } = useDataHubT();
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({ period: currentMonth(), value: "", note: "" });
  const willUse = useMemo(() => {
    if (!isPeriod(f.period)) return null;
    const facts = detail.versionFacts.map((v) => ({ ...v, effectiveFrom: new Date(`${v.effectiveFrom}T00:00:00Z`) }));
    return versionForPeriod(facts, f.period);
  }, [detail.versionFacts, f.period]);
  async function save() {
    const ok = await run(() => lockKpiSnapshot(detail.id, f), (r) => t("kpi.s.done", { period: r.period, v: r.version }));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={t("kpi.snapAddTitle", { code: detail.code })}
      onClose={onClose}
      busy={busy}
      width={560}
      footer={<DhModalFooter busy={busy} onClose={onClose} onSave={save} saveLabel={t("kpi.snapAdd")} disabled={!willUse} />}
    >
      <Hint className="mb-3">{t("kpi.s.immutable")}</Hint>
      <FormGrid className="lg:grid-cols-2">
        <div>
          <label className="mb-1 block text-[11px] font-medium text-slate-500" htmlFor="kpi-snap-period">
            {t("kpi.s.f.period")}
          </label>
          <input
            id="kpi-snap-period"
            type="month"
            value={f.period}
            onChange={(e) => setF((p) => ({ ...p, period: e.target.value }))}
            className="h-8 w-full rounded-md border border-[#E5EAE6] bg-[#F3F6F4] px-2.5 text-[12px] text-slate-800 focus:border-[#377301] focus:outline-none focus:ring-2 focus:ring-[#377301]/20"
          />
        </div>
        <TextField label={t("kpi.s.f.value")} value={f.value} onChange={(v) => setF((p) => ({ ...p, value: v.replace(/[^0-9.,-]/g, "") }))} />
        <TextAreaField label={t("kpi.s.f.note")} value={f.note} onChange={(v) => setF((p) => ({ ...p, note: v }))} className="lg:col-span-2" />
      </FormGrid>
      <p className="mt-3 text-[12px]" data-snapshot-version>
        {willUse ? (
          <span className="text-[#1E3A2B]">{t("kpi.s.willUse", { v: versionLabel(willUse.versionNo) })}</span>
        ) : (
          <span className="text-red-600">{t("kpi.s.noVersion")}</span>
        )}
      </p>
    </FinModal>
  );
}

function UsageDialog({ detail, onClose }: { detail: KpiDetailView; onClose: () => void }) {
  const { t } = useDataHubT();
  const { run, busy } = useFinanceAction();
  const [f, setF] = useState({ name: "", path: "" });
  async function save() {
    const ok = await run(() => addKpiUsage(detail.id, f), t("kpi.u.done"));
    if (ok !== null) onClose();
  }
  return (
    <FinModal
      open
      title={t("kpi.useAddTitle", { code: detail.code })}
      onClose={onClose}
      busy={busy}
      width={560}
      footer={<DhModalFooter busy={busy} onClose={onClose} onSave={save} />}
    >
      <FormGrid className="lg:grid-cols-1">
        <TextField label={t("kpi.u.f.name")} value={f.name} onChange={(v) => setF((p) => ({ ...p, name: v }))} />
        <TextField label={t("kpi.u.f.path")} value={f.path} onChange={(v) => setF((p) => ({ ...p, path: v }))} placeholder={t("kpi.u.f.pathPh")} />
      </FormGrid>
    </FinModal>
  );
}
