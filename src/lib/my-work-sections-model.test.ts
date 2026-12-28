import { test } from "node:test";
import assert from "node:assert/strict";
import {
  aiEntriesOf,
  aiEntryHasStepActions,
  aiEntryTarget,
  availableSections,
  hasAiSection,
  parseMyWorkSection,
  sectionOrDefault,
  workPageTabHref,
  workPageTabs,
  withoutApprovalDuplicates,
  type AiSourceRow,
} from "./my-work-sections-model";
import { codeReviewAiKeyOf } from "@/lib/approvals/approval-model";
import { activeAppNavKey } from "@/lib/app-shell/app-nav-model";
import { activeV63NavKey } from "@/lib/app-shell/v63-nav-model";

test("OGS-294 AC3: trang Công việc có tab Lịch cuối (cạnh Việc của tôi / AI cần tôi xử lý); link mỗi tab đều sáng mục Công việc", () => {
  assert.deepEqual(workPageTabs(false), ["tasks", "calendar"]);
  assert.deepEqual(workPageTabs(true), ["tasks", "ai", "calendar"]);
  assert.equal(workPageTabHref("calendar"), "/calendar");
  assert.equal(workPageTabHref("tasks"), "/calendar?view=tasks");
  assert.equal(workPageTabHref("ai"), "/calendar?view=tasks&section=ai");
  for (const tab of workPageTabs(true)) {
    const [path, search = ""] = workPageTabHref(tab).split("?");
    assert.equal(activeV63NavKey(path, search, []), "tasks", tab);
    assert.equal(activeAppNavKey(path, search, []), "my-work", tab);
  }
  assert.equal(parseMyWorkSection("ai"), "ai");
  assert.equal(parseMyWorkSection(["ai", "tasks"]), "ai");
  assert.equal(parseMyWorkSection("calendar"), "tasks");
  assert.equal(parseMyWorkSection(undefined), "tasks");
});

test("OGS-187 AC4: không còn tab Deal; tab AI chỉ CEO / Admin; vai trò khác chỉ có Việc của tôi", () => {
  assert.deepEqual(availableSections(false), ["tasks"]);
  assert.deepEqual(availableSections(true), ["tasks", "ai"]);
  assert.equal(availableSections(true)[0], "tasks");
  assert.equal(sectionOrDefault("ai", availableSections(false)), "tasks");
  assert.equal(sectionOrDefault("ai", availableSections(true)), "ai");
  assert.ok(!(availableSections(true) as string[]).includes("deals"));
});

test("OGS-187: tab AI theo nhóm CEO của phạm vi xem (ceo / v63_ceo / Admin) — bot và vai trò khác không có", () => {
  assert.equal(hasAiSection({ role: "ADMIN", workScope: { kind: "all" } }), true);
  assert.equal(hasAiSection({ role: "MEMBER", workScope: { kind: "all" } }), true, "role ceo / v63_ceo → phạm vi all");
  assert.equal(hasAiSection({ role: "SYSTEM", workScope: { kind: "all" } }), false);
  assert.equal(hasAiSection({ role: "MEMBER", workScope: { kind: "limited" } }), false);
});

function row(key: string, since: string, patch: Partial<AiSourceRow> = {}): AiSourceRow {
  return { key, code: `OGS-${key}`, title: `Việc ${key}`, spaceName: "OGS", href: `/spaces/s/work-items/${key}`, since: new Date(since), isSubtask: false, ...patch };
}

test("AC4: tab AI lấy đúng 4 nhóm của trang Chờ tôi; PO đề xuất chỉ dự án tôi phụ trách; chờ lâu nhất trước", () => {
  const entries = aiEntriesOf({
    codeReview: [row("1", "2026-12-10T03:00:00Z")],
    humanSteps: [row("2", "2026-12-09T03:00:00Z", { stepTitle: "Kiểm hợp đồng" })],
    needsHuman: [row("3", "2026-12-11T03:00:00Z", { isSubtask: true })],
    proposals: [
      { projectId: "p1", projectName: "Dự án A", spaceName: "OGS", count: 2, since: new Date("2026-12-08T03:00:00Z"), mine: true, href: "/p1" },
      // Admin xem dự án người khác phụ trách → không phải việc cần tôi.
      { projectId: "p2", projectName: "Dự án B", spaceName: "OGS", count: 5, since: new Date("2026-12-01T03:00:00Z"), mine: false, href: "/p2" },
    ],
  });
  assert.deepEqual(
    entries.map((e) => [e.group, e.title]),
    [
      ["planProposal", "Dự án A"],
      ["humanStep", "Việc 2"],
      ["codeReview", "Việc 1"],
      ["needsHuman", "Việc 3"],
    ],
  );
  const proposal = entries[0];
  assert.equal(proposal.count, 2);
  assert.equal(proposal.code, null);
  assert.equal(proposal.href, "/p1");
  assert.equal(entries[1].stepTitle, "Kiểm hợp đồng");
  assert.equal(entries[3].isSubtask, true);
  assert.equal(entries[2].since, "2026-12-10T03:00:00.000Z");
  assert.equal(new Set(entries.map((e) => e.key)).size, entries.length);
});

test("Tab AI trống khi trang Chờ tôi không có việc của tôi", () => {
  assert.deepEqual(aiEntriesOf({ codeReview: [], humanSteps: [], needsHuman: [], proposals: [] }), []);
});

// ---------- OGS-318: thẻ trong Hộp xử lý ----------

test("OGS-318: thẻ Bước chờ bạn (Duyệt kế hoạch, Duyệt DB…) có Duyệt / Trả sửa trên thẻ — biết việc / việc con từ khoá", () => {
  const [step, sub, code, proposal] = aiEntriesOf({
    codeReview: [row("w:c1", "2026-12-10T05:00:00Z")],
    humanSteps: [
      row("w:i1", "2026-12-10T01:00:00Z", { stepTitle: "Duyệt kế hoạch" }),
      row("s:x9", "2026-12-10T02:00:00Z", { stepTitle: "Duyệt DB", isSubtask: true }),
    ],
    needsHuman: [],
    proposals: [{ projectId: "p1", projectName: "Dự án A", spaceName: "Ogs OS", count: 1, since: new Date("2026-12-11T00:00:00Z"), mine: true, href: "/p1" }],
  });
  assert.deepEqual(aiEntryTarget(step), { workItemId: "i1" });
  assert.deepEqual(aiEntryTarget(sub), { subtaskId: "x9" });
  assert.equal(aiEntryHasStepActions(step), true);
  assert.equal(aiEntryHasStepActions(sub), true);
  assert.equal(aiEntryHasStepActions(code), false, "chờ duyệt mã: nút ở thẻ Duyệt mã (phần Chờ duyệt)");
  assert.equal(aiEntryTarget(proposal), null);
  assert.equal(aiEntryHasStepActions(proposal), false);
});

test("OGS-318: Hộp xử lý không đếm 2 lần việc chờ duyệt mã đã có thẻ Duyệt mã", () => {
  const entries = aiEntriesOf({
    codeReview: [row("w:c1", "2026-12-10T01:00:00Z"), row("w:c2", "2026-12-10T02:00:00Z")],
    humanSteps: [row("w:i1", "2026-12-10T03:00:00Z", { stepTitle: "Duyệt DB" })],
    needsHuman: [],
    proposals: [],
  });
  const keys = new Set(["code:w-c1"].map((id) => codeReviewAiKeyOf(id)).filter((k): k is string => k !== null));
  assert.deepEqual(withoutApprovalDuplicates(entries, keys).map((e) => e.key).sort(), ["codeReview:w:c2", "humanStep:w:i1"]);
  assert.equal(withoutApprovalDuplicates(entries, null).length, 3, "chưa tải được danh sách chờ duyệt → giữ nguyên");
});
