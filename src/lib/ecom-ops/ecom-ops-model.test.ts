import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ECOM_OPS_STEPS_V1,
  OPS_GROUPS,
  applyDueDay,
  applyPeriodKey,
  canManageOps,
  canViewOpsTemplate,
  cycleOccurrence,
  fullGrid,
  isProjectClosed,
  planBrandOps,
  suggestProjectId,
  type PlanStep,
  dueCodeLabel,
} from "./ecom-ops-model";

const NO_HOL = new Set<string>();
const steps: PlanStep[] = ECOM_OPS_STEPS_V1.map((s, i) => ({ ...s, order: i + 1 }));
const allOn = fullGrid(["shopee", "tiktok"].flatMap((platform) => OPS_GROUPS.map((group) => ({ platform, group, enabled: true }))));

const plan = (today: string, cells = allOn, holidays: ReadonlySet<string> = NO_HOL) =>
  planBrandOps({ brandId: "b1", steps, cells, today, holidays });

test("mẫu v1: khoá bước không trùng, mục con trỏ đúng bước cha, mọi bước có nhóm", () => {
  const keys = ECOM_OPS_STEPS_V1.map((s) => s.stepKey);
  assert.equal(new Set(keys).size, keys.length);
  const parents = new Set(ECOM_OPS_STEPS_V1.filter((s) => !s.parentStepKey).map((s) => s.stepKey));
  for (const s of ECOM_OPS_STEPS_V1) if (s.parentStepKey) assert.ok(parents.has(s.parentStepKey), s.stepKey);
  for (const s of ECOM_OPS_STEPS_V1) assert.ok((OPS_GROUPS as readonly string[]).includes(s.opsGroup));
});

test("AC1: nhãn 2 sàn, ngày làm việc thường → đúng 2 checklist Daily (có việc con) + 1 Daily report", () => {
  const items = plan("2027-03-03"); // T4
  const daily = items.filter((i) => i.parent.stepKey === "daily");
  assert.deepEqual(daily.map((i) => i.platform), ["shopee", "tiktok"]);
  assert.ok(daily.every((i) => i.children.length === 4));
  const report = items.filter((i) => i.parent.stepKey === "daily-report");
  assert.equal(report.length, 1);
  assert.equal(report[0].platform, null);
  assert.equal(report[0].dedupeKey, "b1|-|ECOM_OPS.daily-report|2027-03-03");
  assert.equal(daily[0].dedupeKey, "b1|shopee|ECOM_OPS.daily|2027-03-03");
  // Không tự sinh live / campaign / sự kiện.
  assert.ok(!items.some((i) => ["live", "campaign", "event"].includes(i.parent.stepKey)));
});

test("AC2: T7 / CN / lễ không sinh; 11/11 rơi vào T7 vẫn sinh", () => {
  assert.equal(plan("2027-03-06").length, 0);
  assert.equal(plan("2027-03-07").length, 0);
  assert.equal(plan("2027-09-02", allOn, new Set(["2027-09-02"])).length, 0);
  assert.ok(plan("2028-11-11").some((i) => i.parent.stepKey === "daily"));
});

test("AC4: bỏ tick 1 sàn / 1 nhóm → không sinh việc đó (mục con theo nhóm)", () => {
  const noTiktok = allOn.map((c) => (c.platform === "tiktok" ? { ...c, enabled: false } : c));
  assert.deepEqual(plan("2027-03-03", noTiktok).filter((i) => i.parent.stepKey === "daily").map((i) => i.platform), ["shopee"]);
  const noAds = allOn.map((c) => (c.group === "ADS" ? { ...c, enabled: false } : c));
  const daily = plan("2027-03-03", noAds).find((i) => i.parent.stepKey === "daily");
  assert.ok(daily && !daily.children.some((c) => c.step.opsGroup === "ADS"));
  const noRep = allOn.map((c) => (c.group === "REP" ? { ...c, enabled: false } : c));
  assert.ok(!plan("2027-03-03", noRep).some((i) => i.parent.stepKey === "daily-report"));
  assert.equal(plan("2027-03-03", fullGrid([])).length, 0);
});

test("AC5: việc tháng — ngày 1 nghỉ → sinh ngày làm việc kế tiếp, kỳ vẫn tháng đó; hạn M5 dời", () => {
  // 1/5/2027 T7, 2/5 CN, 3/5 nghỉ bù (lễ) → 4/5.
  const hol = new Set(["2027-05-01", "2027-05-03"]);
  assert.equal(cycleOccurrence("monthly", "2027-05-01", hol), null);
  assert.equal(cycleOccurrence("monthly", "2027-05-03", hol), null);
  const m = plan("2027-05-04", allOn, hol).find((i) => i.parent.stepKey === "monthly-m5");
  assert.ok(m);
  assert.equal(m.period, "2027-05");
  assert.equal(m.dueDay, "2027-05-05");
  assert.equal(m.dedupeKey, "b1|shopee|ECOM_OPS.monthly-m5|2027-05");
  // 5/12/2027 là CN → hạn M5 T2 6/12.
  assert.equal(plan("2027-12-01").find((i) => i.parent.stepKey === "monthly-m5")?.dueDay, "2027-12-06");
});

test("việc tuần: kỳ tuần ISO, hạn thứ Sáu cùng tuần (AC9)", () => {
  const w = plan("2027-03-03").find((i) => i.parent.stepKey === "weekly-fri");
  assert.ok(w);
  assert.equal(w.period, "2027-W09");
  assert.equal(w.dueDay, "2027-03-05");
});

test("Áp mẫu: kỳ theo chu kỳ + hạn D±n theo ngày bắt đầu", () => {
  assert.equal(applyPeriodKey("campaign", "2027-11-11"), "2027-11-11");
  assert.equal(applyPeriodKey("weekly", "2027-03-03"), "2027-W09");
  assert.equal(applyPeriodKey("monthly", "2027-03-03"), "2027-03");
  assert.equal(applyDueDay({ dueCode: "D-n", dueOffset: 3 }, "2027-11-11", NO_HOL), "2027-11-08");
  assert.equal(applyDueDay({ dueCode: null, dueOffset: 0, offsetDays: 4 }, "2027-11-11", NO_HOL), "2027-11-15");
});

test("PRJ: đã đóng không dùng; gợi ý PRJ đang chạy mới nhất", () => {
  assert.equal(isProjectClosed({ contractStatus: "Đã kết thúc" }), true);
  assert.equal(isProjectClosed({ status: "ON_TRACK", contractStatus: "Đang thực hiện" }), false);
  // OGS-240: Đang nghiệm thu cùng nhóm Đang thực hiện → chưa đóng.
  assert.equal(isProjectClosed({ status: "ON_TRACK", contractStatus: "Đang nghiệm thu" }), false);
  assert.equal(
    suggestProjectId([
      { id: "a", createdAt: "2027-01-01", contractStatus: "Đang thực hiện" },
      { id: "b", createdAt: "2027-02-01", contractStatus: "Đã kết thúc" },
      { id: "c", createdAt: "2027-01-15", status: "PENDING" },
    ]),
    "c",
  );
  assert.equal(suggestProjectId([]), null);
});

test("quyền: bật tắt = Manager / Admin; xem mẫu = CEO / Admin", () => {
  assert.equal(canManageOps({ isAdmin: false, isManager: true, isCeo: false }), true);
  assert.equal(canManageOps({ isAdmin: false, isManager: false, isCeo: true }), false);
  assert.equal(canViewOpsTemplate({ isAdmin: false, isManager: true, isCeo: false }), false);
  assert.equal(canViewOpsTemplate({ isAdmin: false, isManager: false, isCeo: true }), true);
});

test("mã hạn hiện ở màn xem mẫu: D-n / D+n ghép số ngày", () => {
  assert.equal(dueCodeLabel("D-n", 3), "D-3");
  assert.equal(dueCodeLabel("D+n", 2), "D+2");
  assert.equal(dueCodeLabel("D-n", -1), "D-1");
  assert.equal(dueCodeLabel("D", 0), "D");
  assert.equal(dueCodeLabel("FRI", 0), "FRI");
  assert.equal(dueCodeLabel(null, 0), "—");
});
