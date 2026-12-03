import { test } from "node:test";
import assert from "node:assert/strict";
import {
  edgeDragLabel,
  edgeDragRange,
  edgeHandleLayout,
  edgeSaveErrorMessage,
  gridDayAt,
  passedDragThreshold,
  ymdToDmy,
} from "./timeline-edge-drag-model";

// Lưới 31 ngày, mỗi ngày 10px.
const grid = { totalDays: 31, areaWidth: 310 };

test("passedDragThreshold: di < 4px chưa tính là kéo, ≥ 4px là kéo", () => {
  assert.equal(passedDragThreshold(0, 0), false);
  assert.equal(passedDragThreshold(3, 0), false);
  assert.equal(passedDragThreshold(2, 2), false);
  assert.equal(passedDragThreshold(-4, 0), true);
  assert.equal(passedDragThreshold(3, 3), true);
});

test("gridDayAt: ngày thứ idx của lưới, qua được ranh giới tháng", () => {
  const start = new Date(2026, 11, 1);
  assert.equal(gridDayAt(start, 0).getTime(), start.getTime());
  assert.equal(gridDayAt(start, 9).getDate(), 10);
  const next = gridDayAt(start, 31);
  assert.equal(next.getMonth(), 0);
  assert.equal(next.getFullYear(), 2027);
});

test("edgeDragRange mép trái: 10/12–20/12 kéo tới 05/12 → chỉ đổi ngày bắt đầu", () => {
  // idx 9 = 10/12, idx 19 = 20/12, idx 4 = 05/12.
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x: 40 }), { startIdx: 4, endIdx: 19 });
  // Con trỏ trong ô 05/12 (x 40–49) → vẫn là 05/12.
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x: 44 }), { startIdx: 4, endIdx: 19 });
});

test("edgeDragRange mép trái: kéo qua ngày kết thúc → dừng ở ngày kết thúc (updateEpic cho bằng nhau)", () => {
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x: 280 }), { startIdx: 19, endIdx: 19 });
});

test("edgeDragRange mép trái: ra ngoài lưới bên trái → ngày đầu tiên đang hiển thị", () => {
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x: -500 }), { startIdx: 0, endIdx: 19 });
});

test("edgeDragRange mép trái: thanh bị cắt (bắt đầu tháng trước) → đúng ngày dưới con trỏ, không cộng độ lệch", () => {
  // Bắt đầu 40 ngày trước lưới; kéo từ mép lưới tới đầu ô ngày 08 (idx 7).
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: -40, endIdx: 25, ...grid, x: 70 }), { startIdx: 7, endIdx: 25 });
});

test("edgeDragRange mép trái: epic chỉ có ngày kết thúc (thanh 1 ngày) → kéo riêng ngày bắt đầu", () => {
  // Kết thúc 20/12 (idx 19), start = end; kéo tới 12/12 (idx 11).
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 19, endIdx: 19, ...grid, x: 110 }), { startIdx: 11, endIdx: 19 });
});

test("edgeDragRange mép phải: chỉ đổi ngày kết thúc, không trước ngày bắt đầu, không quá lưới", () => {
  assert.deepEqual(edgeDragRange({ edge: "right", startIdx: 9, endIdx: 19, ...grid, x: 245 }), { startIdx: 9, endIdx: 24 });
  assert.deepEqual(edgeDragRange({ edge: "right", startIdx: 9, endIdx: 19, ...grid, x: 20 }), { startIdx: 9, endIdx: 9 });
  assert.deepEqual(edgeDragRange({ edge: "right", startIdx: 9, endIdx: 19, ...grid, x: 9999 }), { startIdx: 9, endIdx: 30 });
  assert.deepEqual(edgeDragRange({ edge: "right", startIdx: -10, endIdx: 19, ...grid, x: -50 }), { startIdx: -10, endIdx: 0 });
});

test("edgeDragRange: con trỏ ở đầu / giữa / cuối ô ngày → đúng ngày của ô đó (cả hai mép)", () => {
  // Ô 08/12 = idx 7 = [70, 80).
  for (const x of [70, 70.5, 75, 76, 79, 79.9]) {
    assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x }), { startIdx: 7, endIdx: 19 });
  }
  // Ô 25/12 = idx 24 = [240, 250).
  for (const x of [240, 241, 245, 249.9]) {
    assert.deepEqual(edgeDragRange({ edge: "right", startIdx: 9, endIdx: 19, ...grid, x }), { startIdx: 9, endIdx: 24 });
  }
  // Lệch số thực ngay dưới ranh giới ô (70 tính ra 69.99999999) vẫn thuộc ô 08.
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x: 69.99999999 }), { startIdx: 7, endIdx: 19 });
});

test("edgeDragRange: không trừ khoảng lệch lúc nhấn — ngày theo đúng vị trí con trỏ", () => {
  // Nhấn ở nửa ngoài tay kéo trái (con trỏ 4px bên trái mép 10/12 = ô 09/12) → sau ngưỡng là ô dưới con trỏ: 09/12.
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x: 86 }), { startIdx: 8, endIdx: 19 });
  // Con trỏ trở lại trong ô 10/12 / ô 20/12 → giữ ngày cũ.
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 9, endIdx: 19, ...grid, x: 93 }), { startIdx: 9, endIdx: 19 });
  assert.deepEqual(edgeDragRange({ edge: "right", startIdx: 9, endIdx: 19, ...grid, x: 195 }), { startIdx: 9, endIdx: 19 });
});

test("edgeDragRange xem Quý (ô hẹp ~3px): con trỏ ở đâu trong ô cũng ra đúng ô đó", () => {
  // 92 ngày trên 276px → mỗi ngày 3px. Ô idx 37 = [111, 114).
  const quarter = { totalDays: 92, areaWidth: 276 };
  for (const x of [111, 112, 113, 113.9]) {
    assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 50, endIdx: 70, ...quarter, x }), { startIdx: 37, endIdx: 70 });
    assert.deepEqual(edgeDragRange({ edge: "right", startIdx: 10, endIdx: 20, ...quarter, x }), { startIdx: 10, endIdx: 37 });
  }
  // Ô không chẵn px (92 ngày trên 300px ≈ 3.26px/ngày): ô idx 37 ≈ [120.65, 123.91).
  const uneven = { totalDays: 92, areaWidth: 300 };
  for (const x of [120.7, 122, 123.9]) {
    assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 50, endIdx: 70, ...uneven, x }), { startIdx: 37, endIdx: 70 });
  }
});

test("edgeDragRange: đầu thanh khuất dưới cột Work / bị cắt → kéo từ mép lưới ra đúng ô dưới con trỏ", () => {
  // Bắt đầu idx 2 (khuất dưới cột tên khi cuộn); kéo tới ô 08 (idx 7, [70, 80)).
  for (const x of [70, 72, 79]) {
    assert.deepEqual(edgeDragRange({ edge: "left", startIdx: 2, endIdx: 25, ...grid, x }), { startIdx: 7, endIdx: 25 });
  }
  // Thanh bị cắt ở mép lưới (bắt đầu tháng trước), con trỏ ở cuối ô 08 vẫn là 08.
  assert.deepEqual(edgeDragRange({ edge: "left", startIdx: -40, endIdx: 25, ...grid, x: 79.5 }), { startIdx: 7, endIdx: 25 });
});

test("nhãn ngày + thông báo lỗi", () => {
  assert.equal(ymdToDmy("2026-12-05"), "05/12/2026");
  assert.equal(edgeDragLabel("left", "2026-12-05"), "Bắt đầu: 05/12/2026");
  assert.equal(edgeDragLabel("right", "2026-12-20"), "Kết thúc: 20/12/2026");
  assert.equal(edgeSaveErrorMessage("left", "Mất mạng"), "Không lưu được ngày bắt đầu: Mất mạng");
  assert.equal(edgeSaveErrorMessage("right", "Không có quyền"), "Không lưu được ngày kết thúc: Không có quyền");
});

const layoutBase = { areaWidth: 1000, visibleLeftPx: 0, clippedLeft: false, clippedRight: false };

test("edgeHandleLayout: thanh thường → tay kéo nằm giữa mép, vạch đúng mép", () => {
  const l = edgeHandleLayout({ ...layoutBase, barLeftPx: 200, barWidthPx: 100 });
  assert.equal(l.narrow, false);
  assert.equal(l.leftOffset, -6);
  assert.equal(l.rightOffset, -6);
  assert.equal(l.leftLineX, 6);
  assert.equal(l.rightLineX, 6);
});

test("edgeHandleLayout: thanh hẹp (epic chỉ có ngày kết thúc) → hai tay kéo ra ngoài, không chồng nhau", () => {
  const l = edgeHandleLayout({ ...layoutBase, barLeftPx: 200, barWidthPx: 24 });
  assert.equal(l.narrow, true);
  assert.equal(l.leftOffset, -12);
  assert.equal(l.rightOffset, -12);
  // Tay trái [-12, 0], tay phải [24, 36] so với mép trái thanh → không chồng.
  assert.ok(l.leftOffset + 12 <= 24 - l.rightOffset - 12);
});

test("edgeHandleLayout: thanh bị cắt bên trái → tay kéo trái ở mép lưới, vạch trong lưới", () => {
  const l = edgeHandleLayout({ ...layoutBase, barLeftPx: 0, barWidthPx: 100, clippedLeft: true });
  assert.equal(l.leftOffset, 0);
  assert.equal(l.leftLineX, 1);
});

test("edgeHandleLayout: thanh hẹp sát ngày đầu lưới → tay kéo trái không lấn sang cột tên", () => {
  const atStart = edgeHandleLayout({ ...layoutBase, barLeftPx: 0, barWidthPx: 24 });
  assert.equal(atStart.leftOffset, 0);
  assert.equal(atStart.leftLineX, 1);
  const near = edgeHandleLayout({ ...layoutBase, barLeftPx: 5, barWidthPx: 24 });
  assert.equal(near.leftOffset, -5);
  assert.equal(near.leftLineX, 5);
});

test("edgeHandleLayout: cuộn ngang, mép trái nằm dưới cột tên → tay kéo trái ở mép lưới đang thấy", () => {
  const l = edgeHandleLayout({ ...layoutBase, barLeftPx: 200, barWidthPx: 300, visibleLeftPx: 260 });
  assert.equal(l.leftOffset, 60);
  assert.equal(l.leftLineX, 1);
  // Thanh gần như khuất hết → tay kéo không vượt đầu phải của thanh.
  const hidden = edgeHandleLayout({ ...layoutBase, barLeftPx: 200, barWidthPx: 100, visibleLeftPx: 400 });
  assert.equal(hidden.leftOffset, 88);
});

test("edgeHandleLayout: thanh sát mép phải lưới → tay kéo phải không vượt vùng thời gian", () => {
  const l = edgeHandleLayout({ ...layoutBase, barLeftPx: 973, barWidthPx: 24 });
  assert.equal(l.rightOffset, -3);
  assert.equal(l.rightLineX, 9);
  const clipped = edgeHandleLayout({ ...layoutBase, barLeftPx: 900, barWidthPx: 100, clippedRight: true });
  assert.equal(clipped.rightOffset, 0);
  assert.equal(clipped.rightLineX, 11);
});
