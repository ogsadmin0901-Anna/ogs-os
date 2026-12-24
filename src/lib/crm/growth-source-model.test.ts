import { test } from "node:test";
import assert from "node:assert/strict";
import { GROWTH_SOURCES, GROWTH_SOURCE_LABEL, defaultGrowthSource, growthSourceOf, parseGrowthSourceParam, templateGrowthSource } from "./growth-source-model";

// OGS-247 — 7 Nguồn tăng trưởng: đọc chữ đã lưu ở việc (source_of_growth), ?source=, mẫu việc theo nguồn.

test("đúng 7 nguồn, đúng thứ tự Mockup", () => {
  assert.deepEqual(
    GROWTH_SOURCES.map((s) => GROWTH_SOURCE_LABEL[s]),
    ["E-commerce", "Social Commerce / DTC", "Media Ads", "Livestream", "Affiliate / KOL / UGC", "Video Booking", "Cross-border"],
  );
});

test("chữ đã lưu → nguồn: tên hiển thị, khác hoa thường / dấu nối / khoảng trắng, vài cách viết quen; lạ / trống → null", () => {
  for (const s of GROWTH_SOURCES) assert.equal(growthSourceOf(GROWTH_SOURCE_LABEL[s]), s);
  assert.equal(growthSourceOf("ecommerce"), "ecommerce");
  assert.equal(growthSourceOf(" E-Commerce "), "ecommerce");
  assert.equal(growthSourceOf("Social Commerce/DTC"), "social");
  assert.equal(growthSourceOf("KOL"), "affiliate");
  assert.equal(growthSourceOf("cross border"), "crossborder");
  assert.equal(growthSourceOf("Thương mại điện tử"), "ecommerce");
  assert.equal(growthSourceOf("SEO"), null);
  assert.equal(growthSourceOf(""), null);
  assert.equal(growthSourceOf(null), null);
});

test("?source= lạ → Tất cả; Tất cả → chọn sẵn E-commerce ở Tạo việc / Áp mẫu", () => {
  assert.equal(parseGrowthSourceParam("livestream"), "livestream");
  assert.equal(parseGrowthSourceParam(["video"]), "video");
  assert.equal(parseGrowthSourceParam("Livestream"), null);
  assert.equal(parseGrowthSourceParam(undefined), null);
  assert.equal(defaultGrowthSource(null), "ecommerce");
  assert.equal(defaultGrowthSource("media"), "media");
});

test("mẫu việc → nguồn theo phần tên trước dấu ·; UGC Booking thuộc Affiliate / KOL / UGC", () => {
  assert.equal(templateGrowthSource("E-commerce · Vận hành tuần & sale"), "ecommerce");
  assert.equal(templateGrowthSource("E-commerce · Vận hành"), "ecommerce");
  assert.equal(templateGrowthSource("Social Commerce / DTC · Tracking & đối soát"), "social");
  assert.equal(templateGrowthSource("Cross-border · Go/No-go"), "crossborder");
  assert.equal(templateGrowthSource("UGC Booking"), "affiliate");
  assert.equal(templateGrowthSource("Mẫu nội bộ"), null);
});
