import { test } from "node:test";
import assert from "node:assert/strict";
import { buildClientListStats } from "./clients-list-stats-model";

test("OGS-299: Ngành (không trùng, theo tên), Số nhãn, Số dự án đang chạy (cùng luật tab Tổng quan)", () => {
  const stats = buildClientListStats({
    brands: [
      { customerId: "c1", industry: "FMCG" },
      { customerId: "c1", industry: "Bán lẻ" },
      { customerId: "c1", industry: "FMCG" },
      { customerId: "c1", industry: null },
      { customerId: "c2", industry: "  " },
    ],
    links: [
      { customerId: "c1", projectId: "p1", contractStatus: null },
      { customerId: "c1", projectId: "p2", contractStatus: "Đã kết thúc" },
      { customerId: "c1", projectId: "p3", contractStatus: null },
      { customerId: "c2", projectId: "p1", contractStatus: null },
      { customerId: "c3", projectId: "p4", contractStatus: "Đang thực hiện" },
    ],
    // p3: HĐ chính mới nhất là Hủy → không đang chạy; p1 không có HĐ → Status trống → đang chạy.
    contracts: [
      { id: "k1", projectId: "p3", kind: "CONTRACT", status: "Đang thực hiện", signedDate: "2026-01-01", createdAt: "2026-01-01T00:00:00Z" },
      { id: "k2", projectId: "p3", kind: "CONTRACT", status: "Hủy", signedDate: "2026-06-01", createdAt: "2026-06-01T00:00:00Z" },
    ],
  });
  assert.deepEqual(stats.get("c1"), { industries: ["Bán lẻ", "FMCG"], brandNames: [], brandCount: 4, runningProjectCount: 1 });
  assert.deepEqual(stats.get("c2"), { industries: [], brandNames: [], brandCount: 1, runningProjectCount: 1 });
  assert.deepEqual(stats.get("c3"), { industries: [], brandNames: [], brandCount: 0, runningProjectCount: 1 });
  assert.equal(stats.get("c4"), undefined);
});

test("OGS-357: Tên nhãn đang dùng — không trùng, bỏ tên trống, xếp theo tên (cột Nhãn + ô Tìm)", () => {
  const stats = buildClientListStats({
    brands: [
      { customerId: "c1", industry: null, name: "Collagen" },
      { customerId: "c1", industry: null, name: "Ánh Dương" },
      { customerId: "c1", industry: null, name: " Collagen " },
      { customerId: "c1", industry: null, name: "  " },
    ],
    links: [],
    contracts: [],
  });
  assert.deepEqual(stats.get("c1")?.brandNames, ["Ánh Dương", "Collagen"]);
  assert.equal(stats.get("c1")?.brandCount, 4);
});
