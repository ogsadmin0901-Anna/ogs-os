import "server-only";
import { db } from "@/lib/db";
import { vnDateOnly } from "@/lib/vn-time";
import { COMPUTED_FIELDS } from "@/lib/data-hub/computed-fields";
import { requireSystemCeo, type DataHubViewer } from "@/lib/data-hub/data-hub-access";
import type { ComputedFieldView, KpiDetailView, KpiListRow } from "@/lib/data-hub/data-hub-types";
import { earliestEffectiveFrom, formulaFor, suggestedEffectiveFrom, ymd, type KpiGrain } from "@/lib/data-hub/kpi-model";

// Nạp dữ liệu tab Từ điển KPI & Công thức (OGS-83 · Data Hub 07.4). Server-only; người gọi đã qua requireDataHubView; mỗi loader tự kiểm lại
// requireSystemCeo (OGS-257 — chỉ CEO V6.3).
// Công thức nội bộ (phiên bản KPI + trường tự tính) chỉ đi ra khi viewer.canViewFormula — người khác nhận null (màn: "Ẩn theo quyền").

const asGrain = (g: string): KpiGrain => (g === "SKU" || g === "ORDER" ? g : "SHOP");

export async function loadKpiList(): Promise<KpiListRow[]> {
  await requireSystemCeo();
  const rows = await db.kpiDefinition.findMany({
    orderBy: { code: "asc" },
    select: {
      id: true,
      code: true,
      name: true,
      grain: true,
      timezone: true,
      versions: { orderBy: { versionNo: "desc" }, take: 1, select: { versionNo: true } },
      _count: { select: { snapshots: true, usages: true } },
    },
  });
  return rows.map((r) => ({
    id: r.id,
    code: r.code,
    name: r.name,
    grain: asGrain(r.grain),
    timezone: r.timezone,
    currentVersionNo: r.versions[0]?.versionNo ?? null,
    snapshotCount: r._count.snapshots,
    usageCount: r._count.usages,
  }));
}

export async function loadKpiDetail(viewer: DataHubViewer, kpiId: string): Promise<KpiDetailView | null> {
  await requireSystemCeo();
  const k = await db.kpiDefinition.findUnique({
    where: { id: kpiId },
    select: {
      id: true,
      code: true,
      name: true,
      definition: true,
      source: true,
      grain: true,
      timezone: true,
      versions: {
        orderBy: { versionNo: "desc" },
        select: { id: true, versionNo: true, definition: true, formula: true, effectiveFrom: true, createdAt: true, createdBy: { select: { name: true } } },
      },
      snapshots: {
        orderBy: { period: "desc" },
        select: { id: true, period: true, value: true, note: true, lockedAt: true, lockedBy: { select: { name: true } }, version: { select: { versionNo: true } } },
      },
      usages: { orderBy: { name: "asc" }, select: { id: true, name: true, path: true } },
    },
  });
  if (!k) return null;
  const facts = k.versions.map((v) => ({ id: v.id, versionNo: v.versionNo, effectiveFrom: v.effectiveFrom }));
  const locked = k.snapshots.map((s) => s.period);
  const earliest = earliestEffectiveFrom(facts, locked);
  return {
    id: k.id,
    code: k.code,
    name: k.name,
    definition: k.definition,
    source: k.source,
    grain: asGrain(k.grain),
    timezone: k.timezone,
    versions: k.versions.map((v) => ({
      id: v.id,
      versionNo: v.versionNo,
      definition: v.definition,
      formula: formulaFor(v.formula, viewer.canViewFormula),
      effectiveFrom: ymd(v.effectiveFrom),
      createdBy: v.createdBy?.name ?? null,
      createdAt: v.createdAt.toISOString(),
    })),
    snapshots: k.snapshots.map((s) => ({
      id: s.id,
      period: s.period,
      value: Number(s.value),
      versionNo: s.version.versionNo,
      lockedBy: s.lockedBy?.name ?? null,
      lockedAt: s.lockedAt.toISOString(),
      note: s.note,
    })),
    usages: k.usages,
    formulaHidden: !viewer.canViewFormula,
    suggestedEffectiveFrom: ymd(suggestedEffectiveFrom(vnDateOnly(), facts, locked)),
    earliestEffectiveFrom: earliest ? ymd(earliest) : null,
    versionFacts: facts.map((f) => ({ id: f.id, versionNo: f.versionNo, effectiveFrom: ymd(f.effectiveFrom) })),
  };
}

/** 10 trường tự tính — công thức theo quyền. */
export function computedFieldsFor(viewer: DataHubViewer): ComputedFieldView[] {
  return COMPUTED_FIELDS.map((f) => ({ ...f, formula: formulaFor(f.formula, viewer.canViewFormula) }));
}
