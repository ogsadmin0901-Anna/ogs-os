import { test } from "node:test";
import assert from "node:assert/strict";
import { directAssignBlockReason, isDeliveryStarted, isPlanStarted, planHoldReason, stuckFromOf, type DirectAssignFacts, type PlanHold } from "./direct-assign";
import { AI_STATE_LIST, AI_STATES, RESUME_STATES, type AiState } from "./pipeline";
import type { PlanItemState } from "@/lib/projects/plan-item";

/** Việc tự mang plan_state (Epic cha người tạo). */
const own = (planState: PlanItemState | null): PlanHold => ({ planState, parentPlanState: null });
/** Việc PO đề xuất đã duyệt, nằm trong Epic có plan_state. */
const under = (parentPlanState: PlanItemState | null): PlanHold => ({ planState: "da-duyet", parentPlanState });
/** Việc NGƯỜI TẠO trong Epic có plan_state — không bao giờ bị giữ (owner 2026-11-17). */
const humanUnder = (parentPlanState: PlanItemState | null): PlanHold => ({ planState: null, parentPlanState });
const FREE = own(null);
const APPROVED = own("da-duyet");
const HELD_STATES = ["de-xuat", "can-sua", "da-bo"] as const;
const HELD: PlanHold[] = [...HELD_STATES.map(own), ...HELD_STATES.map(under)];

// US ngoài dự án, người thật giao cho bot đang gọi → nhận thẳng được.
const ok: DirectAssignFacts = { isAssignee: true, isEpic: false, plan: FREE, assigner: "human" };

test("người giao thẳng US ngoài dự án cho bot → nhận code ngay", () => {
  assert.equal(directAssignBlockReason(ok), null);
});

test("ai giao cũng nhận (bot Trợ lý giao, không rõ người giao) — Dev luôn tiếp nhận qua PO trước khi code", () => {
  assert.equal(directAssignBlockReason({ ...ok, assigner: "bot" }), null);
  assert.equal(directAssignBlockReason({ ...ok, assigner: "missing" }), null);
});

test("việc PO đề xuất chưa duyệt / cần sửa / đã bỏ (chính nó hoặc Epic cha) → chặn", () => {
  for (const plan of HELD) {
    assert.match(directAssignBlockReason({ ...ok, plan }) ?? "", /duyệt|bỏ/, JSON.stringify(plan));
  }
});

test("việc NGƯỜI TẠO không bao giờ bị giữ, kể cả trong Epic PO chờ duyệt / cần sửa / đã bỏ", () => {
  for (const p of [null, "de-xuat", "can-sua", "da-duyet", "da-bo"] as const) {
    assert.equal(directAssignBlockReason({ ...ok, plan: humanUnder(p) }), null, String(p));
    assert.equal(planHoldReason(humanUnder(p), null, AI_STATES.SPEC_READY), null, String(p));
  }
});

test("việc người tạo / đã duyệt / Epic cha đã duyệt → được (không xét trạng thái plan cả dự án)", () => {
  assert.equal(directAssignBlockReason({ ...ok, plan: APPROVED }), null);
  assert.equal(directAssignBlockReason({ ...ok, plan: under("da-duyet") }), null);
  assert.equal(directAssignBlockReason({ ...ok, plan: { planState: "da-duyet", parentPlanState: "da-duyet" } }), null);
  assert.equal(directAssignBlockReason({ ...ok, plan: FREE }), null);
});

test("bot không phải người làm của US → chặn, kể cả người giao là người thật", () => {
  assert.match(directAssignBlockReason({ ...ok, isAssignee: false }) ?? "", /người làm/);
});

test("Epic không nhận thẳng", () => {
  assert.match(directAssignBlockReason({ ...ok, isEpic: true }) ?? "", /Epic/);
});

test("việc đã duyệt, bot giao → nhận; việc chờ duyệt → vẫn chờ", () => {
  assert.equal(directAssignBlockReason({ ...ok, plan: APPROVED, assigner: "bot" }), null);
  assert.notEqual(directAssignBlockReason({ ...ok, plan: own("de-xuat"), assigner: "bot" }), null);
});

test("planHoldReason: việc CHƯA vào làm bị giữ không đi tiếp dây chuyền (trừ báo kẹt); việc người tạo / đã duyệt thì không giữ", () => {
  for (const status of HELD) {
    for (const from of [null, AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.NEEDS_CLARIFICATION, AI_STATES.SPEC_REVIEW]) {
      for (const to of [AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.SPEC_READY, AI_STATES.CODING]) {
        if (from === to) continue;
        assert.match(planHoldReason(status, from, to) ?? "", /duyệt|bỏ/, `${JSON.stringify(status)}: ${from} → ${to}`);
      }
      assert.equal(planHoldReason(status, from, AI_STATES.NEEDS_HUMAN), null);
    }
  }
  assert.equal(planHoldReason(APPROVED, null, AI_STATES.CODING), null);
  assert.equal(planHoldReason(under("da-duyet"), null, AI_STATES.CODING), null);
  assert.equal(planHoldReason(FREE, null, AI_STATES.NEW), null);
});

test("planHoldReason: US đã vào làm (từ ai:spec-san-sang trở đi) đi tiếp được dù dự án lên plan lại — giữ US đang làm / đã xong (spec §6)", () => {
  const moves: [AiState, AiState][] = [
    [AI_STATES.SPEC_READY, AI_STATES.CODING],
    [AI_STATES.CODING, AI_STATES.REVIEW],
    [AI_STATES.REVIEW, AI_STATES.QA],
    [AI_STATES.QA, AI_STATES.CODE_REVIEW],
    [AI_STATES.QA, AI_STATES.CODING],
    [AI_STATES.MERGING, AI_STATES.DONE],
    [AI_STATES.MERGING, AI_STATES.CODING],
    [AI_STATES.MERGING, AI_STATES.CODE_REVIEW],
  ];
  for (const status of HELD) {
    for (const [from, to] of moves) assert.equal(planHoldReason(status, from, to), null, `${JSON.stringify(status)}: ${from} → ${to}`);
  }
});

test("hồi quy: việc đã duyệt → PIC duyệt code (ai:dang-gop) → người Bỏ / Góp ý Epic cha → bộ chạy gộp xong → ai:xong vẫn được", () => {
  assert.equal(planHoldReason(APPROVED, AI_STATES.CODE_REVIEW, AI_STATES.MERGING), null);
  assert.equal(planHoldReason(under("can-sua"), AI_STATES.MERGING, AI_STATES.DONE), null);
  assert.equal(planHoldReason(under("da-bo"), AI_STATES.MERGING, AI_STATES.DONE), null);
});

test("isDeliveryStarted: chỉ các nhãn trước ai:spec-san-sang (và chưa có nhãn) là chưa vào làm", () => {
  assert.deepEqual(
    AI_STATE_LIST.filter((s) => !isDeliveryStarted(s)).sort(),
    [AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.NEEDS_CLARIFICATION, AI_STATES.SPEC_REVIEW].sort(),
  );
  assert.equal(isDeliveryStarted(null), false);
});

test("planHoldReason: \"Cần người\" khi việc bị giữ — kẹt TRƯỚC khi vào làm (hoặc không rõ) → giữ mọi bước làm tiếp", () => {
  for (const stuckFrom of [undefined, null, AI_STATES.NEW, AI_STATES.ANALYZING, AI_STATES.NEEDS_CLARIFICATION, AI_STATES.SPEC_REVIEW]) {
    for (const to of RESUME_STATES) {
      assert.match(planHoldReason(own("de-xuat"), AI_STATES.NEEDS_HUMAN, to, stuckFrom) ?? "", /duyệt/, `${stuckFrom} → ${to}`);
    }
  }
  // Ca bảo mật: kẹt lúc đang phân tích khi việc chờ duyệt → không nhảy thẳng vào code.
  assert.notEqual(planHoldReason(own("de-xuat"), AI_STATES.NEEDS_HUMAN, AI_STATES.CODING, AI_STATES.ANALYZING), null);
});

test("planHoldReason: \"Cần người\" kẹt SAU khi vào làm → quay lại tối đa bước đã kẹt (hoặc phân tích lại); vượt quá → giữ", () => {
  // Kẹt lúc đang gộp, Epic cha bị góp ý → về chờ duyệt code / code lại được.
  assert.equal(planHoldReason(under("can-sua"), AI_STATES.NEEDS_HUMAN, AI_STATES.CODE_REVIEW, AI_STATES.MERGING), null);
  assert.equal(planHoldReason(under("can-sua"), AI_STATES.NEEDS_HUMAN, AI_STATES.CODING, AI_STATES.MERGING), null);
  assert.equal(planHoldReason(under("can-sua"), AI_STATES.NEEDS_HUMAN, AI_STATES.ANALYZING, AI_STATES.CODING), null);
  assert.equal(planHoldReason(under("can-sua"), AI_STATES.NEEDS_HUMAN, AI_STATES.SPEC_READY, AI_STATES.SPEC_READY), null);
  // Vượt bước đã kẹt → giữ (vd kẹt lúc code → nhảy sang chờ duyệt code / chờ test).
  assert.notEqual(planHoldReason(under("can-sua"), AI_STATES.NEEDS_HUMAN, AI_STATES.CODE_REVIEW, AI_STATES.CODING), null);
  assert.notEqual(planHoldReason(under("can-sua"), AI_STATES.NEEDS_HUMAN, AI_STATES.TESTING, AI_STATES.SPEC_READY), null);
  assert.notEqual(planHoldReason(own("can-sua"), AI_STATES.NEEDS_HUMAN, AI_STATES.CODE_REVIEW, AI_STATES.TESTING), null);
  // Việc đã duyệt / người tạo → luật này không giữ.
  assert.equal(planHoldReason(APPROVED, AI_STATES.NEEDS_HUMAN, AI_STATES.CODE_REVIEW, undefined), null);
  assert.equal(planHoldReason(FREE, AI_STATES.NEEDS_HUMAN, AI_STATES.CODING, AI_STATES.ANALYZING), null);
});

test("planHoldReason adopt (mục Discovery người quyết Làm ngay): qua được việc / Epic chờ duyệt, nhưng KHÔNG qua khi việc hoặc Epic cha đã bỏ", () => {
  const adopt = { adopt: true };
  for (const plan of [own("de-xuat"), own("can-sua"), under("de-xuat"), under("can-sua"), FREE]) {
    assert.equal(planHoldReason(plan, null, AI_STATES.SPEC_READY, undefined, adopt), null, JSON.stringify(plan));
  }
  for (const plan of [own("da-bo"), under("da-bo"), humanUnder("da-bo")]) {
    assert.match(planHoldReason(plan, null, AI_STATES.SPEC_READY, undefined, adopt) ?? "", /bỏ/, JSON.stringify(plan));
  }
});

// ---------- "Đã vào làm" cho luật plan (duyệt / góp ý / bỏ, phạm vi PO sửa) ----------

test("isPlanStarted: như isDeliveryStarted với mọi nhãn khác Cần người", () => {
  for (const planState of [null, "de-xuat", "can-sua", "da-duyet", "da-bo"] as const) {
    for (const aiState of [null, ...AI_STATE_LIST.filter((s) => s !== AI_STATES.NEEDS_HUMAN)]) {
      assert.equal(isPlanStarted({ aiState, planState, stuckFrom: undefined }), isDeliveryStarted(aiState), `${planState} ${aiState}`);
    }
  }
});

test("isPlanStarted: việc PO đề xuất chờ duyệt / cần sửa mà PO gắn Cần người lúc lên plan (chưa từng vào làm) → CHƯA vào làm", () => {
  for (const planState of ["de-xuat", "can-sua"] as const) {
    // Kẹt từ lúc chưa có nhãn / còn phân tích / không rõ (kẹt trước khi server ghi lịch sử).
    assert.equal(isPlanStarted({ aiState: AI_STATES.NEEDS_HUMAN, planState, stuckFrom: null }), false, planState);
    assert.equal(isPlanStarted({ aiState: AI_STATES.NEEDS_HUMAN, planState, stuckFrom: AI_STATES.ANALYZING }), false);
    assert.equal(isPlanStarted({ aiState: AI_STATES.NEEDS_HUMAN, planState, stuckFrom: undefined }), false);
    // Đã vào làm rồi mới kẹt (vd đang code) → vẫn là đã vào làm.
    assert.equal(isPlanStarted({ aiState: AI_STATES.NEEDS_HUMAN, planState, stuckFrom: AI_STATES.CODING }), true);
    assert.equal(isPlanStarted({ aiState: AI_STATES.NEEDS_HUMAN, planState, stuckFrom: AI_STATES.SPEC_READY }), true);
  }
});

test("isPlanStarted: Cần người ở việc không phải đề xuất đang chờ (người tạo / đã duyệt / đã bỏ) → giữ như cũ (đã vào làm)", () => {
  for (const planState of [null, "da-duyet", "da-bo"] as const) {
    assert.equal(isPlanStarted({ aiState: AI_STATES.NEEDS_HUMAN, planState, stuckFrom: null }), true, String(planState));
  }
});

test("stuckFromOf: nhãn ngay trước lần kẹt gần nhất từ lịch sử; không có dòng / giá trị lạ → không rõ", () => {
  assert.equal(stuckFromOf([]), undefined);
  assert.equal(stuckFromOf([{ oldValue: null }]), null);
  assert.equal(stuckFromOf([{ oldValue: "ai:dang-code" }, { oldValue: null }]), AI_STATES.CODING);
  assert.equal(stuckFromOf([{ oldValue: "la" }]), undefined);
});
