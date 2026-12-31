// OGS-427 — nội dung "E-commerce · Vận hành" v2 + mẫu "E-commerce · Khởi động, ra mắt, bàn giao" v1 (bộ chuẩn 24 việc của Anna).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ECOM_ACCEPTANCE,
  ECOM_LAUNCH_STEPS_V1,
  ECOM_LAUNCH_TEMPLATE_NAME,
  ECOM_OPS_STEPS_V1,
  ECOM_OPS_STEPS_V2,
  ECOM_OPS_TEMPLATE_NAME,
  OPS_GROUPS,
  AUTO_CYCLES,
  applyDueDay,
  fullGrid,
  planBrandOps,
  type OpsStepDef,
  type PlanStep,
} from "./ecom-ops-model";
import { isDueCode } from "@/lib/recurrence/work-calendar-model";
import { linesToParagraphs } from "@/lib/plain-html";
import { templateGrowthSource } from "@/lib/crm/growth-source-model";
import { ECOM_LAUNCH_TEMPLATE_V1, ECOM_OPS_TEMPLATE_V1, ECOM_OPS_TEMPLATE_V2, PROCESS_TEMPLATE_SEEDS } from "@/lib/process-templates/seed-data";

const NO_HOL = new Set<string>();
const parents = (steps: readonly OpsStepDef[]) => steps.filter((s) => !s.parentStepKey);
const kids = (steps: readonly OpsStepDef[]) => steps.filter((s) => s.parentStepKey);
const kidsOf = (steps: readonly OpsStepDef[], key: string) => steps.filter((s) => s.parentStepKey === key);

function assertWellFormed(steps: readonly OpsStepDef[]) {
  const keys = steps.map((s) => s.stepKey);
  assert.equal(new Set(keys).size, keys.length, "khoá bước trùng");
  const heads = new Set(parents(steps).map((s) => s.stepKey));
  for (const s of steps) {
    if (s.parentStepKey) assert.ok(heads.has(s.parentStepKey), s.stepKey);
    assert.ok((OPS_GROUPS as readonly string[]).includes(s.opsGroup), s.stepKey);
    assert.ok(isDueCode(s.dueCode), `${s.stepKey}: ${s.dueCode}`);
    assert.ok(s.stepKey.length <= 60 && s.title.length <= 200, s.stepKey);
    assert.match(s.dueTime, /^([01]\d|2[0-3]):[0-5]\d$/);
  }
}

test("v2: 10 việc cha, 52 mục con, đúng thứ tự và chu kỳ / sàn / hạn của việc cha", () => {
  assertWellFormed(ECOM_OPS_STEPS_V2);
  assert.equal(parents(ECOM_OPS_STEPS_V2).length, 10);
  assert.equal(kids(ECOM_OPS_STEPS_V2).length, 52);
  assert.deepEqual(
    parents(ECOM_OPS_STEPS_V2).map((s) => [s.stepKey, s.title, s.cycle, s.platform, s.dueCode]),
    [
      ["daily", "Checklist Daily", "daily", "all", "D"],
      ["daily-report", "Daily report", "daily", "none", "D"],
      ["weekly-fri", "Checklist thứ Sáu", "weekly", "all", "FRI"],
      ["weekly-report", "Weekly report theo sàn và SOG", "weekly", "all", "FRI"],
      ["monthly-plan", "Kế hoạch tháng sau", "monthly", "all", "M25"],
      ["monthly-m5", "Checklist ngày 5 hằng tháng", "monthly", "all", "M5"],
      ["campaign", "Checklist campaign", "campaign", "all", "D"],
      ["live", "Checklist phiên live", "event", "all", "D"],
      ["event", "Checklist theo sự kiện", "event", "all", "D"],
      ["am-issue", "Lỗi sàn cần AM xử lý", "event", "all", "D+n"],
    ],
  );
  const count = (key: string) => kidsOf(ECOM_OPS_STEPS_V2, key).length;
  assert.deepEqual(
    ["daily", "daily-report", "weekly-fri", "weekly-report", "monthly-plan", "monthly-m5", "campaign", "live", "event", "am-issue"].map(count),
    [6, 0, 9, 0, 9, 6, 10, 4, 5, 3],
  );
  // Nhóm + loại của việc cha mới (spec G3).
  const head = (key: string) => ECOM_OPS_STEPS_V2.find((s) => s.stepKey === key)!;
  assert.deepEqual([head("monthly-plan").opsGroup, head("monthly-plan").groupName], ["CAM", "Plan"]);
  assert.deepEqual([head("am-issue").opsGroup, head("am-issue").groupName], ["OPS", "Execution"]);
});

test("v2: đủ 31 mục con của v1 theo khoá; m5-calendar, m5-ads-plan nằm ở Kế hoạch tháng sau", () => {
  const v1Kids = kids(ECOM_OPS_STEPS_V1);
  assert.equal(v1Kids.length, 31);
  const v2 = new Map(ECOM_OPS_STEPS_V2.map((s) => [s.stepKey, s]));
  for (const k of v1Kids) assert.ok(v2.get(k.stepKey)?.parentStepKey, `thiếu khoá ${k.stepKey}`);
  // Khoá việc cha v1 giữ nguyên (khoá chống trùng của kỳ đang chạy không đổi).
  for (const p of parents(ECOM_OPS_STEPS_V1)) assert.equal(v2.get(p.stepKey)?.parentStepKey, null, p.stepKey);
  assert.equal(v2.get("m5-calendar")!.parentStepKey, "monthly-plan");
  assert.equal(v2.get("m5-ads-plan")!.parentStepKey, "monthly-plan");
  assert.equal(v2.get("m5-calendar")!.dueCode, "M25");
  // 29 mục giữ việc cha cũ, 2 mục chuyển, 21 mục mới.
  const moved = v1Kids.filter((k) => v2.get(k.stepKey)!.parentStepKey !== k.parentStepKey).map((k) => k.stepKey);
  assert.deepEqual(moved, ["m5-calendar", "m5-ads-plan"]);
  const v1Keys = new Set(v1Kids.map((k) => k.stepKey));
  assert.equal(kids(ECOM_OPS_STEPS_V2).filter((k) => !v1Keys.has(k.stepKey)).length, 21);
});

test("v2: hạn mục con theo spec (daily-raw 10:00, campaign D-14 … D+3, live, lỗi sàn D+2)", () => {
  const s = (key: string) => ECOM_OPS_STEPS_V2.find((x) => x.stepKey === key)!;
  assert.equal(s("daily-raw").dueTime, "10:00");
  assert.equal(s("daily-cs").dueTime, "17:00");
  const start = "2027-03-17";
  const due = (key: string) => applyDueDay(s(key), start, NO_HOL);
  assert.equal(due("cp-koc"), "2027-03-03");
  assert.equal(due("cp-banner"), "2027-03-10");
  assert.equal(due("cp-open"), start);
  assert.equal(due("cp-report"), "2027-03-20");
  assert.equal(due("live-host-verify"), "2027-03-16");
  assert.equal(due("am-log"), start);
  assert.equal(due("am-follow"), "2027-03-19");
  assert.equal(due("am-issue"), "2027-03-19");
  // Anna chốt 31/12: tách 2 mốc ở 5.1 — mục theo dõi AM đổi tên, nhóm OPS, hạn D+2 giữ nguyên.
  const follow = ECOM_OPS_STEPS_V2.find((x) => x.stepKey === "am-follow")!;
  assert.deepEqual([follow.title, follow.opsGroup, follow.parentStepKey], ["Theo dõi giờ AM trả lời, quá 48 giờ thì báo client", "OPS", "am-issue"]);
});

test("v2: mô tả việc cha = đúng các dòng nghiệm thu, mỗi dòng 1 đoạn; mục con không có mô tả", () => {
  const desc = (key: string) => ECOM_OPS_STEPS_V2.find((x) => x.stepKey === key)!.description!.split("\n");
  const codes = (...c: string[]) => c.map((x) => ECOM_ACCEPTANCE[x]);
  assert.deepEqual(desc("daily"), codes("1.4", "1.5", "1.7"));
  assert.deepEqual(desc("daily-report"), codes("1.4"));
  assert.deepEqual(desc("weekly-fri"), codes("1.5", "1.6", "2.2", "2.3", "4.2"));
  assert.deepEqual(desc("weekly-report"), codes("7.2"));
  assert.deepEqual(desc("monthly-plan"), codes("1.1", "1.3", "2.1", "2.4", "3.1", "3.2", "3.3", "4.1", "4.4", "5.2"));
  assert.deepEqual(desc("monthly-m5"), codes("7.1", "7.2", "7.3"));
  assert.deepEqual(desc("campaign"), codes("1.3", "1.5", "3.1", "4.3"));
  assert.deepEqual(desc("live"), codes("1.6", "3.3"));
  assert.deepEqual(desc("event"), codes("4.4"));
  assert.deepEqual(desc("am-issue"), codes("5.1"));
  for (const k of kids(ECOM_OPS_STEPS_V2)) assert.equal(k.description, null, k.stepKey);
  // Chữ gốc (mẫu vài dòng) — không đổi chữ, không đổi ngưỡng.
  assert.equal(ECOM_ACCEPTANCE["2.2"], "2.2: ROI thực tế sau hoàn/hủy duy trì trên ngưỡng hòa vốn của từng SKU; tỷ trọng GMV tự nhiên duy trì tối thiểu 35–40%.");
  assert.equal(ECOM_ACCEPTANCE["5.1"], "5.1: Chuyển trực tiếp các lỗi duyệt sản phẩm, giới hạn ngành hàng hoặc sự cố kỹ thuật tới AM. Nghiệm thu team theo giờ chuyển lỗi cho AM (số giờ: chưa xác nhận). Giờ AM trả lời chỉ để theo dõi, quá 48 giờ thì báo client.");
  // Anna chốt 31/12: 1.4 đo theo việc xử lý vi phạm, chỉ đổi cụm giữa.
  assert.equal(ECOM_ACCEPTANCE["1.4"], "1.4: Cập nhật báo cáo chỉ số mỗi sáng; mọi vi phạm mới có người nhận xử lý và kháng nghị đúng hạn của sàn; 100% khiếu nại sàn được phản hồi đúng hạn.");
  assert.equal(ECOM_ACCEPTANCE["7.4"], "7.4 (đề xuất thêm): Client nhận đủ dữ liệu và tài sản, OGS không còn quyền truy cập nào.");
  assert.equal(Object.keys(ECOM_ACCEPTANCE).length, 30);
  assert.equal(
    linesToParagraphs(ECOM_OPS_STEPS_V2.find((x) => x.stepKey === "live")!.description),
    `<p>${ECOM_ACCEPTANCE["1.6"]}</p><p>${ECOM_ACCEPTANCE["3.3"].replace("&", "&amp;")}</p>`,
  );
});

test("mẫu Khởi động, ra mắt, bàn giao: 4 việc cha, 16 mục con, không tự sinh, nguồn E-commerce", () => {
  assertWellFormed(ECOM_LAUNCH_STEPS_V1);
  assert.equal(parents(ECOM_LAUNCH_STEPS_V1).length, 4);
  assert.equal(kids(ECOM_LAUNCH_STEPS_V1).length, 16);
  assert.deepEqual(
    parents(ECOM_LAUNCH_STEPS_V1).map((s) => [s.title, s.cycle, s.platform, s.opsGroup, s.groupName, kidsOf(ECOM_LAUNCH_STEPS_V1, s.stepKey).length]),
    [
      ["Khởi động dự án", "once", "none", "OPS", "Plan", 4],
      ["Dựng nền gian hàng", "once", "all", "OPS", "Execution", 3],
      ["Ra mắt sản phẩm mới", "event", "none", "CAM", "Plan", 5],
      ["Bàn giao khi kết thúc hợp đồng", "once", "none", "OPS", "Execution", 4],
    ],
  );
  for (const s of ECOM_LAUNCH_STEPS_V1) assert.ok(!(AUTO_CYCLES as readonly string[]).includes(s.cycle), s.stepKey);
  const start = "2027-03-01";
  assert.deepEqual(
    kids(ECOM_LAUNCH_STEPS_V1).map((s) => applyDueDay(s, start, NO_HOL).slice(8)),
    ["02", "04", "06", "08", "08", "11", "11", "06", "08", "15", "22", "23", "04", "04", "06", "06"],
  );
  const desc = (key: string) => ECOM_LAUNCH_STEPS_V1.find((x) => x.stepKey === key)!.description!.split("\n");
  assert.deepEqual(desc("kickoff"), ["0.1", "0.2", "0.3"].map((c) => ECOM_ACCEPTANCE[c]));
  assert.deepEqual(desc("shop-setup"), ["0.4", "1.2", "2.1"].map((c) => ECOM_ACCEPTANCE[c]));
  assert.deepEqual(desc("product-launch"), ["6.1", "6.2"].map((c) => ECOM_ACCEPTANCE[c]));
  assert.deepEqual(desc("handover"), ["7.4"].map((c) => ECOM_ACCEPTANCE[c]));
  assert.equal(templateGrowthSource(ECOM_LAUNCH_TEMPLATE_NAME), "ecommerce");
});

test("danh sách nạp: v1 giữ nguyên, v2 cùng tên số 2 nạp sau v1, mẫu mới v1; không còn chữ 'đơn seeding mồi'", () => {
  assert.equal(ECOM_OPS_TEMPLATE_V1.version, 1);
  assert.equal(ECOM_OPS_TEMPLATE_V1.steps.length, ECOM_OPS_STEPS_V1.length);
  assert.equal(ECOM_OPS_TEMPLATE_V2.name, ECOM_OPS_TEMPLATE_NAME);
  assert.equal(ECOM_OPS_TEMPLATE_V2.version, 2);
  assert.equal(ECOM_OPS_TEMPLATE_V2.steps.length, 62);
  assert.equal(ECOM_LAUNCH_TEMPLATE_V1.steps.length, 20);
  const order = PROCESS_TEMPLATE_SEEDS.map((t) => `${t.name}#${t.version}`);
  assert.ok(order.indexOf(`${ECOM_OPS_TEMPLATE_NAME}#1`) < order.indexOf(`${ECOM_OPS_TEMPLATE_NAME}#2`));
  assert.ok(order.includes(`${ECOM_LAUNCH_TEMPLATE_NAME}#1`));
  for (const t of PROCESS_TEMPLATE_SEEDS) {
    const text = [t.name, t.description, t.note ?? "", ...t.steps.flatMap((s) => [s.title, s.description ?? ""])].join("\n").toLowerCase();
    assert.ok(!text.includes("seeding mồi"), t.name);
  }
});

test("v2 sinh theo kỳ: Kế hoạch tháng sau sinh từ đầu tháng, hạn ngày 25 (dời nếu nghỉ); nhóm tắt thì mục con của nhóm đó không sinh", () => {
  const steps: PlanStep[] = ECOM_OPS_STEPS_V2.map((s, i) => ({ ...s, order: i + 1 }));
  const allOn = fullGrid(["shopee", "tiktok"].flatMap((platform) => OPS_GROUPS.map((group) => ({ platform, group, enabled: true }))));
  const items = planBrandOps({ brandId: "b1", steps, cells: allOn, today: "2027-09-01", holidays: NO_HOL });
  const planItems = items.filter((i) => i.parent.stepKey === "monthly-plan");
  assert.deepEqual(planItems.map((i) => i.platform), ["shopee", "tiktok"]);
  assert.ok(planItems.every((i) => i.dueDay === "2027-09-27" && i.period === "2027-09" && i.children.length === 9)); // 25/9/2027 là T7
  assert.ok(planItems.every((i) => i.children.every((c) => c.dueDay === "2027-09-27")));
  assert.equal(planItems[0].dedupeKey.includes("ECOM_OPS.monthly-plan"), true);
  // Không sinh việc chỉ qua Áp mẫu.
  assert.ok(!items.some((i) => ["campaign", "live", "event", "am-issue"].includes(i.parent.stepKey)));
  // Chỉ bật CAM ở Shopee → Kế hoạch tháng sau Shopee chỉ còn 4 mục CAM; TikTok không sinh.
  const camOnly = fullGrid([{ platform: "shopee", group: "CAM", enabled: true }]);
  const partial = planBrandOps({ brandId: "b1", steps, cells: camOnly, today: "2027-09-01", holidays: NO_HOL }).filter((i) => i.parent.stepKey === "monthly-plan");
  assert.equal(partial.length, 1);
  assert.equal(partial[0].platform, "shopee");
  assert.ok(partial[0].children.every((c) => c.step.opsGroup === "CAM"));
  assert.equal(partial[0].children.length, 4);
});
