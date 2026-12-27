import { test } from "node:test";
import assert from "node:assert/strict";
import { radarSettingsInputSchema, settingsFromRow, settingsInputOf, type RadarSettingsInput } from "@/lib/ceo/radar-model";
import {
  nextEffectiveFrom,
  normalizeRadarSettings,
  radarSettingsDirty,
  rangeChange,
  textWidthEm,
  withInsurance,
  withMapping,
  withPatch,
  withTarget,
} from "@/components/ceo/radar/radar-settings-model";

// Màn nhận cài đặt qua máy chủ (RSC / GET JSON) → mô phỏng bằng vòng JSON.
const roundTrip = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Mở màn: bản đã lưu = settingsInputOf(view.settings), bản nháp khởi tạo bằng chính nó (radar-settings.tsx). */
function openScreen(settings: ReturnType<typeof settingsFromRow>) {
  const initial = settingsInputOf(roundTrip(settings));
  return { initial, draft: initial };
}

test("lần đầu mở (chưa lưu lần nào, Base tự tạo bằng số mặc định), chưa chạm gì → không 'chưa lưu'", () => {
  const { initial, draft } = openScreen(settingsFromRow(null));
  assert.equal(radarSettingsDirty(initial, draft), false);
  // Bản nháp là bản sao sâu (không cùng object) vẫn không "chưa lưu".
  assert.equal(radarSettingsDirty(initial, structuredClone(draft)), false);
});

test("hai bên khác dạng nhưng cùng giá trị → không 'chưa lưu' (số / chuỗi, ngày có giờ, target 0, '' = null, trường thiếu = mặc định)", () => {
  const saved = settingsInputOf(settingsFromRow(null));
  const loose = {
    ...structuredClone(saved),
    targets: { "2027": "17000000000", "2026": 0 },
    profitMarginTarget: "30",
    insurance: { ...saved.insurance, effectiveFrom: "2026-01-01T00:00:00.000Z", bhxhBhytTnld: 20.500000000001, source: `${saved.insurance.source}  ` },
    roleMapping: { ...saved.roleMapping, ceo: { levelId: "", jobTitleId: "" } },
    version: 9,
    updatedAt: "2026-12-27T00:00:00.000Z",
    updatedByName: "Ai đó",
  };
  assert.equal(radarSettingsDirty(saved, loose), false);
  const { month13: _drop, ...insMissing } = saved.insurance;
  void _drop;
  assert.equal(radarSettingsDirty(saved, { ...saved, insurance: insMissing }), false);
});

test("kéo / sửa 1 thông số → 'chưa lưu'; Huỷ thay đổi → hết", () => {
  const { initial } = openScreen(settingsFromRow(null));
  let draft: RadarSettingsInput = withPatch(initial, { profitMarginTarget: 30.5 });
  assert.equal(radarSettingsDirty(initial, draft), true);
  draft = initial; // Huỷ thay đổi: setDraft(initial)
  assert.equal(radarSettingsDirty(initial, draft), false);

  assert.equal(radarSettingsDirty(initial, withTarget(initial, 2026, 5_000_000_000)), true);
  assert.equal(radarSettingsDirty(initial, withInsurance(initial, { capBhtn: 100_000_000 })), true);
  assert.equal(radarSettingsDirty(initial, withInsurance(initial, { effectiveFrom: "2027-01-01" })), true);
  assert.equal(radarSettingsDirty(initial, withMapping(initial, "ceo", "levelId", "lvl1")), true);
});

test("Lưu thành công → hết 'chưa lưu'; mở lại màn sau khi Lưu → không 'chưa lưu'", () => {
  const { initial } = openScreen(settingsFromRow(null));
  const draft = withInsurance(withPatch(initial, { headcountBudgetPct: 28 }), { source: "  Nguồn mới  " });
  assert.equal(radarSettingsDirty(initial, draft), true);

  // Lưu xong: bản đã lưu = bản vừa gửi (justSaved) → hết cờ ngay.
  assert.equal(radarSettingsDirty(draft, draft), false);

  // Máy chủ kiểm (zod trim…) rồi ghi; mở lại màn đọc dòng DB → không "chưa lưu", và bằng bản đã gửi.
  const parsed = radarSettingsInputSchema.parse(roundTrip(draft));
  const row = { ...parsed, version: 1, updatedAt: new Date("2026-12-27T01:00:00Z") };
  const reopened = openScreen(settingsFromRow(row));
  assert.equal(radarSettingsDirty(reopened.initial, reopened.draft), false);
  assert.equal(radarSettingsDirty(draft, reopened.initial), false);
});

test("đổi bản nháp mà giá trị không đổi → trả đúng bản cũ (không tạo bản 'khác')", () => {
  const d = settingsInputOf(settingsFromRow(null));
  assert.equal(withPatch(d, { profitMarginTarget: d.profitMarginTarget }), d);
  assert.equal(withPatch(d, { tierThresholds: { ...d.tierThresholds } }), d);
  assert.equal(withInsurance(d, { effectiveFrom: d.insurance.effectiveFrom, bhtn: d.insurance.bhtn }), d);
  assert.equal(withTarget(d, 2026, null), d);
  assert.equal(withTarget(d, 2026, 0), d);
  assert.equal(withTarget(d, 2027, 17_000_000_000), d);
  assert.equal(withMapping(d, "ceo", "levelId", ""), d);
});

test("ô ngày: bấm X / giá trị lạ giữ ngày cũ", () => {
  assert.equal(nextEffectiveFrom("2026-01-01", ""), "2026-01-01");
  assert.equal(nextEffectiveFrom("2026-01-01", "01/02/2026"), "2026-01-01");
  assert.equal(nextEffectiveFrom("2026-01-01", "2026-02-01"), "2026-02-01");
});

test("thanh kéo: sự kiện báo đúng số đang hiện → bỏ qua; số lưu lớn hơn đầu thanh kéo không bị kéo về đầu thanh", () => {
  assert.equal(rangeChange("20.5", 20.5, 0, 40), null);
  assert.equal(rangeChange("50000000000", 60_000_000_000, 0, 50_000_000_000), null);
  assert.equal(rangeChange("0", null, 0, 50_000_000_000), null);
  assert.equal(rangeChange("20.6", 20.5, 0, 40), 20.6);
  assert.equal(rangeChange("abc", 1, 0, 3), null);
});

test("chuẩn hoá chỉ giữ thông số sửa được", () => {
  const n = normalizeRadarSettings({ ...settingsInputOf(settingsFromRow(null)), version: 3, updatedAt: "x", id: "y" });
  assert.deepEqual(Object.keys(n).sort(), ["headcountBudgetPct", "insurance", "profitMarginTarget", "roleMapping", "targets", "tierThresholds"]);
});

test("số 12 chữ số ở cỡ tối đa 20px vừa ô tóm tắt màn 390px (~290px)", () => {
  const w = textWidthEm("-100.000.000.000 ₫");
  assert.ok(w * 20 <= 290, `cần ${w * 20}px`);
  assert.ok(textWidthEm("100.000.000.000 ₫") > textWidthEm("1.000 ₫"));
});
