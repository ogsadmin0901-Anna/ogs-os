import { test } from "node:test";
import assert from "node:assert/strict";
import { extractTaskCodes, redactOwner } from "./redact";

const owner = { username: "thangdang" };

test("redactOwner: bỏ việc, dòng tải việc / KPI, bình luận, deal của chủ (theo username) — bớt count tương ứng", () => {
  const data = {
    overdue: {
      count: 5,
      items: [
        { code: "EXC-1", assignee: "Đặng Trần Thắng", assigneeUsername: "thangdang" },
        { code: "EXC-2", assignee: "Bình", assigneeUsername: "binh" },
      ],
    },
    workload: { people: [{ name: "Thắng (tên mới)", username: "thangdang", open: 3 }, { name: "Bình", username: "binh", open: 1 }], idle: [] },
    comments: [{ author: "Tên gì cũng được", authorUsername: "thangdang", text: "đang đi gặp khách" }, { author: "Bình", authorUsername: "binh", text: "ok" }],
    kpiPeople: [{ name: "Thắng", username: "thangdang", gp: 1 }, { name: "Lan", username: "lan", gp: 2 }],
    staleDeals: [{ code: "CRM-1", owner: "Thắng", ownerUsername: "thangdang" }, { code: "CRM-2", owner: "Lan", ownerUsername: "lan" }],
  };
  assert.deepEqual(redactOwner(data, owner), {
    overdue: { count: 4, items: [{ code: "EXC-2", assignee: "Bình", assigneeUsername: "binh" }] },
    workload: { people: [{ name: "Bình", username: "binh", open: 1 }], idle: [] },
    comments: [{ author: "Bình", authorUsername: "binh", text: "ok" }],
    kpiPeople: [{ name: "Lan", username: "lan", gp: 2 }],
    staleDeals: [{ code: "CRM-2", owner: "Lan", ownerUsername: "lan" }],
  });
});

test("redactOwner: việc chủ được giao (chi tiết 1 việc) chỉ còn mã; người tạo là chủ thì ẩn tên", () => {
  assert.deepEqual(redactOwner({ code: "EXC-9", title: "Gặp nhà đầu tư", assigneeUsername: "thangdang", description: "…" }, owner), {
    code: "EXC-9",
    private: "Việc riêng của anh Thắng",
  });
  assert.deepEqual(redactOwner({ code: "EXC-3", reporter: "Đặng Trần Thắng", reporterUsername: "thangdang", assigneeUsername: "binh" }, owner), {
    code: "EXC-3",
    reporter: null,
    reporterUsername: null,
    assigneeUsername: "binh",
  });
});

test("redactOwner: câu trả lời chủ bấm chọn trên câu hỏi của AI bị bỏ, câu hỏi giữ lại", () => {
  const comment = {
    author: "PM-AI",
    authorUsername: "ai-quyen",
    text: "Em hỏi 2 câu",
    question: { id: "q1", items: [{ title: "Chọn A hay B?" }], answers: { q1: "A" }, answeredBy: "Thắng", answeredByUsername: "thangdang", answeredAt: "2026-11-05" },
  };
  assert.deepEqual(redactOwner({ comments: [comment] }, owner), {
    comments: [{ ...comment, question: { id: "q1", items: [{ title: "Chọn A hay B?" }], answers: null, answeredBy: null, answeredByUsername: null, answeredAt: null } }],
  });
});

test("redactOwner: bỏ chuỗi là username / tên chủ trong mảng (vd chủ / quản lý space)", () => {
  const data = { spaceOwners: ["Đặng Trần Thắng", "Bình"], spaceOwnerUsernames: ["thangdang", "binh"] };
  assert.deepEqual(redactOwner(data, owner, "Đặng Trần Thắng"), { spaceOwners: ["Bình"], spaceOwnerUsernames: ["binh"] });
});

test("redactOwner: không đụng giá trị thường, không sửa object gốc", () => {
  const data = { n: 1, s: "x", list: [1, "a", null], nested: { ok: true } };
  const copy = structuredClone(data);
  assert.deepEqual(redactOwner(data, owner), data);
  assert.deepEqual(data, copy);
});

test("extractTaskCodes: mã việc trong câu hỏi, không trùng, tối đa 3", () => {
  assert.deepEqual(extractTaskCodes("EXC-12 với qmsdev-4 sao rồi? EXC-12 nữa"), ["EXC-12", "QMSDEV-4"]);
  assert.deepEqual(extractTaskCodes("A1-1 B-2 C-3 D-4"), ["A1-1", "B-2", "C-3"]);
  assert.deepEqual(extractTaskCodes("doanh thu tháng 11-2026 thế nào"), []);
});
