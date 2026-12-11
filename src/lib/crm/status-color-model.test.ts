import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STANDARD_STATUS_COLORS,
  STATUS_CHIP_MIN_CONTRAST,
  STATUS_COLOR_DEFAULT,
  STATUS_COLOR_PRESETS,
  contrastRatio,
  normalizeStatusColor,
  statusChipColors,
} from "./status-color-model";
import { DEAL_PIPELINE_STAGES } from "./deal-model";
import { DEFAULT_PROFILE_STATUSES, defaultProfileStatusColor } from "./customer-catalog-model";

test("normalizeStatusColor: mã hợp lệ → #rrggbb chữ thường; rỗng / sai → slate", () => {
  assert.equal(normalizeStatusColor("#377301"), "#377301");
  assert.equal(normalizeStatusColor(" #ABCDEF "), "#abcdef");
  assert.equal(normalizeStatusColor("#f00"), "#ff0000");
  assert.equal(normalizeStatusColor("#ff000080"), "#ff0000");
  for (const bad of [null, undefined, "", "red", "#12", "#12345", "377301", "#gggggg"]) {
    assert.equal(normalizeStatusColor(bad), STATUS_COLOR_DEFAULT, String(bad));
  }
});

test("contrastRatio: đen / trắng = 21, cùng màu = 1", () => {
  assert.ok(Math.abs(contrastRatio("#000000", "#ffffff") - 21) < 0.01);
  assert.ok(Math.abs(contrastRatio("#377301", "#377301") - 1) < 0.001);
});

test("statusChipColors: mọi màu chuẩn + màu ô chọn → chữ đạt AA trên nền nhạt, nền nhạt hơn chữ", () => {
  for (const c of [...Object.values(STANDARD_STATUS_COLORS), ...STATUS_COLOR_PRESETS, "#ffffff", "#000000", "#ffff00", "#00ffff"]) {
    const chip = statusChipColors(c);
    assert.ok(contrastRatio(chip.text, chip.background) >= STATUS_CHIP_MIN_CONTRAST, `${c}: ${chip.text} / ${chip.background}`);
    assert.ok(contrastRatio(chip.text, chip.background) >= 4.5);
    assert.equal(chip.dot, normalizeStatusColor(c));
  }
});

test("statusChipColors: 7 trạng thái chuẩn ra 7 nền khác nhau; chưa chọn màu = Pitching (slate)", () => {
  const bgs = new Set(Object.values(STANDARD_STATUS_COLORS).map((c) => statusChipColors(c).background));
  assert.equal(bgs.size, 7);
  assert.deepEqual(statusChipColors(null), statusChipColors(STANDARD_STATUS_COLORS.pitching));
  assert.equal(STATUS_COLOR_DEFAULT, STANDARD_STATUS_COLORS.pitching);
});

test("Pipeline chuẩn + Trạng thái hồ sơ chuẩn cùng màu (chấm cột kanban = chip)", () => {
  assert.equal(DEAL_PIPELINE_STAGES.length, DEFAULT_PROFILE_STATUSES.length);
  for (const s of DEAL_PIPELINE_STAGES) assert.equal(defaultProfileStatusColor(s.name), s.color, s.name);
  assert.equal(DEAL_PIPELINE_STAGES.find((s) => s.name === "Active")?.color, "#377301");
  assert.equal(defaultProfileStatusColor("Inactive / Closed"), STANDARD_STATUS_COLORS.inactiveClosed);
  assert.equal(defaultProfileStatusColor("Trạng thái tự thêm"), null);
});
