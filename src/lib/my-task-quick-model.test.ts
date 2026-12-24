import { test } from "node:test";
import assert from "node:assert/strict";
import {
  defaultQuickSpaceValue,
  postponeDue,
  postponePatch,
  quickNoteHtml,
  quickSpaceOptions,
  tickClickable,
  tickStateOf,
  type QuickSetupArea,
} from "./my-task-quick-model";

test("ô tick: chưa xong → hoàn thành, Hoàn thành → mở lại, Chờ duyệt / Đã hủy khoá với mọi người", () => {
  assert.equal(tickStateOf("IN_PROGRESS", true), "complete");
  assert.equal(tickStateOf("TODO", true), "complete");
  assert.equal(tickStateOf("BLOCKED", true), "complete");
  assert.equal(tickStateOf("DONE", true), "reopen");
  // Chờ duyệt khoá kể cả người được bấm (CEO / Admin chốt ở chi tiết việc).
  assert.equal(tickStateOf("IN_REVIEW", true), "review");
  assert.equal(tickStateOf("IN_REVIEW", undefined), "review");
  assert.equal(tickStateOf("CANCELLED", true), "cancelled");
  assert.equal(tickStateOf("TODO", false), "denied");
  assert.equal(tickStateOf("DONE", undefined), "pending");
  assert.equal(tickClickable("complete"), true);
  assert.equal(tickClickable("reopen"), true);
  for (const s of ["review", "cancelled", "denied", "pending"] as const) assert.equal(tickClickable(s), false);
});

test("Dời sang ngày mai: hạn đã qua → mai của hôm nay; hạn tương lai → +1 ngày (AC3)", () => {
  assert.deepEqual(postponeDue({ deadline: "2026-12-12", time: null }, "2026-12-15"), { deadline: "2026-12-16", time: null });
  assert.deepEqual(postponeDue({ deadline: "2026-12-20", time: null }, "2026-12-15"), { deadline: "2026-12-21", time: null });
  // Hạn đúng hôm nay → mai.
  assert.deepEqual(postponeDue({ deadline: "2026-12-15", time: null }, "2026-12-15"), { deadline: "2026-12-16", time: null });
  // Chưa có hạn → mai.
  assert.deepEqual(postponeDue({ deadline: null, time: null }, "2026-12-15"), { deadline: "2026-12-16", time: null });
  // Qua tháng / năm.
  assert.deepEqual(postponeDue({ deadline: "2026-12-31", time: null }, "2026-12-15"), { deadline: "2027-01-01", time: null });
});

test("Dời sang ngày mai: hạn có giờ giữ giờ (GMT+7)", () => {
  assert.deepEqual(postponeDue({ deadline: "2026-12-12", time: "14:30" }, "2026-12-15"), { deadline: "2026-12-16", time: "14:30" });
  assert.deepEqual(postponePatch({ deadline: "2026-12-12", time: "14:30" }, "2026-12-15"), { deadline: "2026-12-16", deadlineAt: "2026-12-16T14:30:00+07:00" });
  assert.deepEqual(postponePatch({ deadline: "2026-12-20", time: null }, "2026-12-15"), { deadline: "2026-12-21", deadlineAt: null });
});

const SETUP: QuickSetupArea[] = [
  { area: "CLIENTS", spaces: [{ id: "crm", name: "Clients", key: "CRM" }] },
  { area: "INTERNAL", spaces: [{ id: "biz", name: "Kinh doanh", key: "BIZ" }, { id: "ogs", name: "OGS AI OS", key: "OGS" }] },
];

test("ô Không gian: chỉ Không gian được phép, AI OS trước Kinh doanh, Clients cần form đầy đủ", () => {
  const options = quickSpaceOptions(SETUP, [{ id: "c1", name: "Khách A" }]);
  assert.deepEqual(options.map((o) => o.value), ["space:ogs", "space:biz", "client:c1", "client"]);
  assert.deepEqual(options.map((o) => o.spaceKey), ["ai_os", "business", "client:c1", "client"]);
  assert.deepEqual(options.map((o) => o.needsFullForm), [false, false, true, true]);
  // Staff (Clients + Nội bộ) không có Finance / People.
  assert.ok(!options.some((o) => o.area === "FINANCE" || o.area === "PEOPLE"));
});

test("ô Không gian: Không gian được phép nhưng chưa có space → vẫn hiện (máy chủ báo chưa có nơi lưu)", () => {
  const options = quickSpaceOptions([{ area: "INTERNAL", spaces: [] }, { area: "PEOPLE", spaces: [{ id: "hr", name: "HR & FIN", key: "HRF" }] }]);
  assert.deepEqual(options.map((o) => [o.value, o.spaceKey]), [["area:INTERNAL", "ai_os"], ["space:hr", "people"]]);
});

test("ô Không gian: nhiều space Kinh doanh → hiện tên space", () => {
  const options = quickSpaceOptions([{ area: "INTERNAL", spaces: [{ id: "a", name: "A", key: "A" }, { id: "b", name: "B", key: "B" }, { id: "ogs", name: "AI", key: "OGS" }] }]);
  assert.deepEqual(options.map((o) => o.spaceName), [null, "A", "B"]);
});

test("mặc định: Không gian của nhóm → Không gian đang lọc → OS (AC4; OGS-243: Kinh doanh gộp vào OS)", () => {
  const options = quickSpaceOptions(SETUP, [{ id: "c1", name: "Khách A" }]);
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "ai_os" }), "space:ogs");
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "business", spaceId: "biz" }), "space:biz");
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "client:c1" }), "client:c1");
  // Khách không có lựa chọn riêng → Clients chung.
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "client:zz" }), "client");
  // Nhóm không được phép (Staff không có People) → Không gian đang lọc.
  assert.equal(defaultQuickSpaceValue(options, { groupKey: "people", selectedKey: "ai_os" }), "space:ogs");
  assert.equal(defaultQuickSpaceValue(options, {}), "space:ogs");
  // Ô lọc đã lưu "business" (trước OGS-243) = OS.
  assert.equal(defaultQuickSpaceValue(options, { selectedKey: "business" }), "space:ogs");
  assert.equal(defaultQuickSpaceValue([], {}), "");
});

test("ghi chú → HTML an toàn", () => {
  assert.equal(quickNoteHtml("  "), undefined);
  assert.equal(quickNoteHtml(null), undefined);
  assert.equal(quickNoteHtml("a <b>\nc & d"), "<p>a &lt;b&gt;</p><p>c &amp; d</p>");
});
