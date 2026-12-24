// OGS-215 — mẫu checklist "E-commerce · Vận hành" + bảng bật tắt sàn × nhóm theo nhãn (THUẦN — dùng chung server / client / test).
// Mẫu = 1 phiên bản ProcessTemplate có bước cha (việc cha) và bước con (parentStepKey — mục checklist = việc con). Mỗi bước có chu kỳ
// (once | daily | weekly | monthly | campaign | event), mã hạn (D | FRI | M5 | D-n | D+n), giờ hạn (mặc định 17:00), sàn (shopee | tiktok |
// all = mỗi sàn 1 việc | none = cả nhãn), nhóm (OPS | CAM | ADS | LIVE | AFF_VID | REP).
// Hàm sinh (src/lib/ecom-ops/ecom-ops-server.ts) chỉ tự sinh bước cha chu kỳ ngày / tuần / tháng; checklist phiên live, campaign, sự kiện
// chỉ tạo qua Áp mẫu (OS chưa có lịch campaign / live). Mỗi việc có khoá "Nhãn|Sàn|ECOM_OPS.<bước>|Kỳ" — sinh lại không ra trùng.

import { addDays, type Ymd } from "@/lib/calendar-time";
import { dedupeKey } from "@/lib/recurrence/recurrence-model";
import {
  DEFAULT_DUE_TIME,
  dueDateForCode,
  isoWeekKey,
  isoWeekStart,
  isWorkingDay,
  nextWorkingDay,
  type HolidaySet,
} from "@/lib/recurrence/work-calendar-model";

export const ECOM_OPS_TEMPLATE_CODE = "ECOM_OPS";
export const ECOM_OPS_TEMPLATE_NAME = "E-commerce · Vận hành";

export const OPS_PLATFORMS = ["shopee", "tiktok"] as const;
export type OpsPlatform = (typeof OPS_PLATFORMS)[number];
export const OPS_GROUPS = ["OPS", "CAM", "ADS", "LIVE", "AFF_VID", "REP"] as const;
export type OpsGroup = (typeof OPS_GROUPS)[number];
export const STEP_CYCLES = ["once", "daily", "weekly", "monthly", "campaign", "event"] as const;
export type StepCycle = (typeof STEP_CYCLES)[number];
/** Chu kỳ tự sinh theo lịch (còn lại chỉ qua Áp mẫu). */
export const AUTO_CYCLES: readonly StepCycle[] = ["daily", "weekly", "monthly"];
export const STEP_PLATFORMS = ["shopee", "tiktok", "all", "none"] as const;
export type StepPlatform = (typeof STEP_PLATFORMS)[number];

/** Vai trò PIC "Phụ trách nhãn": người phụ trách nhãn → người phụ trách khách → để trống. */
export const PIC_ROLE_BRAND_OWNER = "BRAND_OWNER";

/** Nhóm màn Áp mẫu (W08). */
export const GROUP_PLAN = "Plan";
export const GROUP_EXECUTION = "Execution";

export function isOpsPlatform(v: unknown): v is OpsPlatform {
  return typeof v === "string" && (OPS_PLATFORMS as readonly string[]).includes(v);
}
export function isOpsGroup(v: unknown): v is OpsGroup {
  return typeof v === "string" && (OPS_GROUPS as readonly string[]).includes(v);
}

export const ECOM_OPS_MSG = {
  toggleDenied: "Chỉ Manager hoặc Admin bật tắt được vận hành sàn của nhãn",
  generateDenied: "Chỉ Manager hoặc Admin bấm được Sinh kỳ này",
  viewDenied: "Chỉ CEO hoặc Admin xem được mẫu vận hành",
  brandNotFound: "Nhãn không tồn tại hoặc bạn không xem được",
  projectInvalid: "Dự án không thuộc khách của nhãn này hoặc đã đóng — chọn PRJ đang chạy",
  templateMissing: "Chưa nạp mẫu E-commerce · Vận hành — tải lại sau ít phút",
  missingProjectTitle: "Nhãn chưa có PRJ cho việc vận hành sàn",
} as const;

// ---------- Bước mẫu ----------

export interface OpsStepDef {
  stepKey: string;
  title: string;
  /** Plan / Execution (nhóm ở màn Áp mẫu). */
  groupName: string;
  cycle: StepCycle;
  dueCode: "D" | "FRI" | "M5" | "D-n" | "D+n";
  dueOffset: number;
  dueTime: string;
  platform: StepPlatform;
  opsGroup: OpsGroup;
  parentStepKey: string | null;
  description: string | null;
}

type Row = readonly [
  stepKey: string,
  title: string,
  opsGroup: OpsGroup,
  opts?: { due?: OpsStepDef["dueCode"]; offset?: number; time?: string; platform?: StepPlatform },
];

function checklist(
  parent: { stepKey: string; title: string; groupName: string; cycle: StepCycle; due: OpsStepDef["dueCode"]; platform: StepPlatform; opsGroup: OpsGroup; time?: string; description?: string },
  items: readonly Row[],
): OpsStepDef[] {
  const head: OpsStepDef = {
    stepKey: parent.stepKey,
    title: parent.title,
    groupName: parent.groupName,
    cycle: parent.cycle,
    dueCode: parent.due,
    dueOffset: 0,
    dueTime: parent.time ?? DEFAULT_DUE_TIME,
    platform: parent.platform,
    opsGroup: parent.opsGroup,
    parentStepKey: null,
    description: parent.description ?? null,
  };
  return [
    head,
    ...items.map(([stepKey, title, opsGroup, o]) => ({
      stepKey,
      title,
      groupName: parent.groupName,
      cycle: parent.cycle,
      dueCode: o?.due ?? parent.due,
      dueOffset: o?.offset ?? 0,
      dueTime: o?.time ?? head.dueTime,
      platform: o?.platform ?? parent.platform,
      opsGroup,
      parentStepKey: parent.stepKey,
      description: null,
    })),
  ];
}

/**
 * Nội dung mẫu "E-commerce · Vận hành" v1 (gộp "Vận hành tuần & sale v1" + bộ SOP 6.2 — spec mục 3 yêu cầu gốc). Đổi nội dung → thêm
 * PHIÊN BẢN MỚI (src/lib/process-templates/seed-data.ts), không sửa phiên bản đã nạp.
 */
export const ECOM_OPS_STEPS_V1: readonly OpsStepDef[] = [
  // Hằng ngày, mỗi nhãn mỗi sàn.
  ...checklist({ stepKey: "daily", title: "Checklist Daily", groupName: GROUP_EXECUTION, cycle: "daily", due: "D", platform: "all", opsGroup: "OPS" }, [
    ["daily-raw", "Raw số liệu Seller Center, Ads, Affiliate", "REP", { time: "10:00" }],
    ["daily-cs", "Trực CS, log issue", "OPS"],
    ["daily-orders", "Đơn chờ, hoàn hủy, tồn quà", "OPS"],
    ["daily-ads", "Kiểm spend, pacing, CIR", "ADS"],
  ]),
  // Hằng ngày, cả nhãn.
  ...checklist({ stepKey: "daily-report", title: "Daily report", groupName: GROUP_EXECUTION, cycle: "daily", due: "D", platform: "none", opsGroup: "REP" }, []),
  // Hằng ngày khi có live — chỉ qua Áp mẫu (ngày bắt đầu = ngày live).
  ...checklist({ stepKey: "live", title: "Checklist phiên live", groupName: GROUP_EXECUTION, cycle: "event", due: "D", platform: "all", opsGroup: "LIVE" }, [
    ["live-host", "Chốt host, kịch bản, SKU hero, voucher", "LIVE", { due: "D-n", offset: 1 }],
    ["live-sample", "Kiểm sample, cài deal trước sóng", "LIVE"],
    ["live-review", "Đối soát hiệu quả phiên", "LIVE", { due: "D+n", offset: 1 }],
  ]),
  // Thứ Sáu.
  ...checklist({ stepKey: "weekly-fri", title: "Checklist thứ Sáu", groupName: GROUP_EXECUTION, cycle: "weekly", due: "FRI", platform: "all", opsGroup: "OPS" }, [
    ["fri-shop", "Kiểm quyền CS, listing lỗi, tồn hero SKU, shop health", "OPS"],
    ["fri-ads", "Số dư ads, top-up", "ADS"],
    ["fri-aff", "Commission, creator", "AFF_VID"],
    ["fri-video", "Lịch và đăng video shop", "AFF_VID"],
    ["fri-calendar", "Cập nhật calendar campaign tuần", "CAM"],
    ["fri-voucher", "Kiểm voucher, khuyến mãi đang chạy", "CAM"],
  ]),
  ...checklist({ stepKey: "weekly-report", title: "Weekly report theo sàn và SOG", groupName: GROUP_EXECUTION, cycle: "weekly", due: "FRI", platform: "all", opsGroup: "REP" }, []),
  // Ngày 5 hằng tháng.
  ...checklist({ stepKey: "monthly-m5", title: "Checklist ngày 5 hằng tháng", groupName: GROUP_PLAN, cycle: "monthly", due: "M5", platform: "all", opsGroup: "CAM" }, [
    ["m5-calendar", "Calendar campaign tháng", "CAM"],
    ["m5-ads-plan", "Plan ads tháng", "ADS"],
    ["m5-packages", "Đối chiếu gói Seller Booster, AMS, VCX", "OPS"],
    ["m5-summary", "Tổng kết tháng", "REP"],
    ["m5-evidence", "Evidence ad spend và deliverable cho nghiệm thu", "REP"],
  ]),
  // Theo campaign — chỉ qua Áp mẫu (ngày bắt đầu = ngày campaign).
  ...checklist({ stepKey: "campaign", title: "Checklist campaign", groupName: GROUP_PLAN, cycle: "campaign", due: "D", platform: "all", opsGroup: "CAM" }, [
    ["cp-gate", "Đọc điều kiện cổng, gap deal", "CAM", { due: "D-n", offset: 3 }],
    ["cp-sku", "Chốt SKU, giá sale", "CAM", { due: "D-n", offset: 3 }],
    ["cp-voucher", "Duyệt voucher với khách", "CAM", { due: "D-n", offset: 2 }],
    ["cp-stock", "Kiểm tồn đủ cho sale", "OPS", { due: "D-n", offset: 2 }],
    ["cp-setup", "Cài Flash Sale, voucher, deal", "CAM", { due: "D-n", offset: 1 }],
    ["cp-open", "Kiểm khi mở", "OPS"],
    ["cp-reconcile", "Đối soát đơn, hoàn, hủy", "OPS", { due: "D+n", offset: 2 }],
    ["cp-report", "Báo cáo kết quả sale", "REP", { due: "D+n", offset: 3 }],
  ]),
  // Theo sự kiện — tạo khi cần qua Áp mẫu.
  ...checklist({ stepKey: "event", title: "Checklist theo sự kiện", groupName: GROUP_EXECUTION, cycle: "event", due: "D", platform: "all", opsGroup: "OPS" }, [
    ["ev-sync", "Sync SKU, giá, tồn", "OPS"],
    ["ev-qc-asset", "QC asset", "AFF_VID"],
    ["ev-qc-ads", "QC campaign ads", "ADS"],
    ["ev-aff-asset", "Asset hợp tác affiliate", "AFF_VID"],
    ["ev-brief", "Brief KV, thumbnail, SiS", "AFF_VID"],
  ]),
];

// ---------- Bảng bật tắt ----------

export interface ToggleCell {
  platform: OpsPlatform;
  group: OpsGroup;
  enabled: boolean;
}

/** Lưới đủ 2 sàn × 6 nhóm (ô chưa lưu = tắt). */
export function fullGrid(rows: readonly { platform: string; group: string; enabled: boolean }[]): ToggleCell[] {
  const on = new Set(rows.filter((r) => r.enabled).map((r) => `${r.platform}:${r.group}`));
  return OPS_PLATFORMS.flatMap((platform) => OPS_GROUPS.map((group) => ({ platform, group, enabled: on.has(`${platform}:${group}`) })));
}

function cellOn(cells: readonly ToggleCell[], platform: OpsPlatform | null, group: OpsGroup): boolean {
  return cells.some((c) => c.enabled && c.group === group && (platform === null || c.platform === platform));
}

/** Nhãn có bật ô nào không (bật mẫu). */
export function anyEnabled(cells: readonly ToggleCell[]): boolean {
  return cells.some((c) => c.enabled);
}

// ---------- Kỳ + kế hoạch sinh ----------

export interface CycleOccurrence {
  /** Phần Kỳ của khoá. */
  period: string;
  /** Ngày gốc để tính hạn theo mã. */
  base: Ymd;
}

/**
 * Hôm nay có sinh chu kỳ này không (chỉ kỳ hiện tại). Mọi chu kỳ chỉ sinh vào ngày làm việc (ngày sale đôi vẫn làm):
 *  - daily: kỳ = hôm nay;
 *  - weekly: kỳ = tuần ISO; ngày làm việc nào trong tuần cũng sinh được (lần quét đầu tuần);
 *  - monthly: từ ngày làm việc đầu tiên của tháng (ngày 1 nghỉ → dời), kỳ = tháng đó.
 */
export function cycleOccurrence(cycle: StepCycle, today: Ymd, holidays: HolidaySet): CycleOccurrence | null {
  if (!isWorkingDay(today, holidays)) return null;
  switch (cycle) {
    case "daily":
      return { period: today, base: today };
    case "weekly":
      return { period: isoWeekKey(today), base: isoWeekStart(today) };
    case "monthly": {
      const first = nextWorkingDay(`${today.slice(0, 8)}01`, holidays);
      return today >= first ? { period: today.slice(0, 7), base: `${today.slice(0, 8)}01` } : null;
    }
    default:
      return null;
  }
}

/** Kỳ của 1 bước khi Áp mẫu với ngày bắt đầu `start` (khoá chống trùng của việc tạo qua Áp mẫu). */
export function applyPeriodKey(cycle: string | null | undefined, start: Ymd): string {
  if (cycle === "weekly") return isoWeekKey(start);
  if (cycle === "monthly") return start.slice(0, 7);
  return start;
}

/** Mã mẫu của 1 bước cha trong khoá. */
export function stepCode(templateCode: string, stepKey: string): string {
  return `${templateCode}.${stepKey}`;
}

/** Sàn của 1 bước cha: all → 2 sàn đang có; shopee / tiktok → đúng sàn đó; none → cả nhãn (null). */
export function stepPlatforms(platform: string | null | undefined, available: readonly OpsPlatform[] = OPS_PLATFORMS): (OpsPlatform | null)[] {
  if (platform === "all") return [...available];
  if (isOpsPlatform(platform)) return [platform];
  return [null];
}

export interface PlanStep {
  id?: string;
  stepKey: string;
  title: string;
  cycle: string | null;
  dueCode: string | null;
  dueOffset: number;
  dueTime: string;
  platform: string | null;
  opsGroup: string | null;
  parentStepKey: string | null;
  order: number;
  description?: string | null;
}

export interface PlannedItem<S extends PlanStep = PlanStep> {
  parent: S;
  platform: OpsPlatform | null;
  period: string;
  dueDay: Ymd;
  dedupeKey: string;
  /** Mục checklist đang bật (theo nhóm của từng mục) kèm ngày hạn. */
  children: { step: S; dueDay: Ymd }[];
}

/**
 * Kế hoạch sinh hôm nay cho 1 nhãn: mỗi bước cha chu kỳ ngày / tuần / tháng × sàn. Bước có mục con → chỉ giữ mục con có nhóm đang tick
 * ở sàn đó (bước cả nhãn: nhóm tick ở bất kỳ sàn nào); không còn mục nào → không sinh. Bước không có mục con → theo nhóm của chính bước.
 */
export function planBrandOps<S extends PlanStep>(input: {
  brandId: string;
  steps: readonly S[];
  cells: readonly ToggleCell[];
  today: Ymd;
  holidays: HolidaySet;
  templateCode?: string;
}): PlannedItem<S>[] {
  const code = input.templateCode ?? ECOM_OPS_TEMPLATE_CODE;
  const out: PlannedItem<S>[] = [];
  const parents = input.steps.filter((s) => !s.parentStepKey).sort((a, b) => a.order - b.order);
  for (const parent of parents) {
    if (!parent.cycle || !(AUTO_CYCLES as readonly string[]).includes(parent.cycle)) continue;
    const occ = cycleOccurrence(parent.cycle as StepCycle, input.today, input.holidays);
    if (!occ) continue;
    const kids = input.steps.filter((s) => s.parentStepKey === parent.stepKey).sort((a, b) => a.order - b.order);
    for (const platform of stepPlatforms(parent.platform)) {
      const children = kids
        .filter((k) => isOpsGroup(k.opsGroup) && cellOn(input.cells, platform, k.opsGroup))
        .map((step) => ({ step, dueDay: dueDateForCode(step.dueCode, step.dueOffset, occ.base, input.holidays) }));
      if (kids.length > 0 ? children.length === 0 : !(isOpsGroup(parent.opsGroup) && cellOn(input.cells, platform, parent.opsGroup))) continue;
      out.push({
        parent,
        platform,
        period: occ.period,
        dueDay: dueDateForCode(parent.dueCode, parent.dueOffset, occ.base, input.holidays),
        dedupeKey: dedupeKey({ brandId: input.brandId, platform, code: stepCode(code, parent.stepKey), period: occ.period }),
        children,
      });
    }
  }
  return out;
}

/** Tên việc sinh ra: "<tên bước> · <Sàn>" (bước cả nhãn giữ nguyên tên). */
export function plannedTitle(title: string, platform: OpsPlatform | null, platformLabel: (p: OpsPlatform) => string): string {
  return platform ? `${title} · ${platformLabel(platform)}` : title;
}

/** Nhãn sàn trong tên việc (dữ liệu, không dịch). */
export const PLATFORM_TITLE: Readonly<Record<OpsPlatform, string>> = { shopee: "Shopee", tiktok: "TikTok Shop" };

// ---------- PRJ ----------

// OGS-240: "Đang nghiệm thu" chưa đóng (cùng nhóm "Đang thực hiện") — cố ý KHÔNG có ở đây.
const CLOSED_CONTRACT = new Set(["Đã kết thúc", "Đã thanh lý", "Hủy", "Hoàn thành"]);
const CLOSED_STATUS = new Set(["DONE", "CANCELLED"]);

/** PRJ đã đóng (Status HĐ kết thúc / thanh lý / hủy / hoàn thành, hoặc trạng thái Hoàn thành / Đã huỷ) → không sinh việc vào. */
export function isProjectClosed(p: { status?: string | null; contractStatus?: string | null }): boolean {
  return CLOSED_STATUS.has(p.status ?? "") || CLOSED_CONTRACT.has(p.contractStatus ?? "");
}

/** Gợi ý PRJ: dự án đang chạy mới nhất (theo ngày tạo). */
export function suggestProjectId(projects: readonly { id: string; createdAt: Date | string; status?: string | null; contractStatus?: string | null }[]): string | null {
  const open = projects.filter((p) => !isProjectClosed(p));
  open.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return open[0]?.id ?? null;
}

// ---------- Ai được làm gì ----------

export interface OpsActor {
  isAdmin: boolean;
  isManager: boolean;
  isCeo: boolean;
}

/** Tick bật tắt / chọn PRJ / bấm Sinh kỳ này: Manager của space Clients, Admin (spec mục 8). */
export function canManageOps(a: OpsActor): boolean {
  return a.isAdmin || a.isManager;
}

/** Xem mẫu + lịch sử phiên bản: CEO, Admin. */
export function canViewOpsTemplate(a: OpsActor): boolean {
  return a.isAdmin || a.isCeo;
}

/** Hạn của mục con khi Áp mẫu (D±n theo ngày bắt đầu). */
export function applyDueDay(step: { dueCode: string | null; dueOffset: number; offsetDays?: number }, start: Ymd, holidays: HolidaySet): Ymd {
  if (!step.dueCode) return addDays(start, Math.max(0, Math.trunc(step.offsetDays ?? 0)));
  return dueDateForCode(step.dueCode, step.dueOffset, start, holidays);
}

/** Mã hạn để hiện (màn xem mẫu của CEO): D-n / D+n ghép số ngày → "D-3", "D+2"; không có mã → "—". */
export function dueCodeLabel(code: string | null, offset: number): string {
  if (!code) return "—";
  const n = Math.abs(Math.trunc(offset));
  if (code === "D-n") return n ? `D-${n}` : "D";
  if (code === "D+n") return n ? `D+${n}` : "D";
  if (code === "D" && n) return `D${offset > 0 ? "+" : "-"}${n}`;
  return code;
}
