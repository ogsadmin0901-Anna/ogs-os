import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ECOM_OPS_STEPS_V2, ECOM_LAUNCH_TEMPLATE_NAME, ECOM_OPS_TEMPLATE_NAME, PIC_ROLE_BRAND_OWNER } from "@/lib/ecom-ops/ecom-ops-model";
import {
  TEMPLATE_EDIT_MSG,
  buildVersionSteps,
  canEditOpsTemplate,
  checkNote,
  codeVersionPending,
  currentVersionOf,
  draftFromSteps,
  editableTemplateByKey,
  isEditableTemplateName,
  nextVersionNumber,
  releaseApplyNote,
  releaseNoticeOf,
  sameSteps,
  type DraftParent,
  type TemplateStepData,
} from "./template-edit-model";

// OGS-429 — luật màn sửa mẫu: dựng phiên bản mới từ bản nháp (giữ stepKey, khoá chu kỳ việc cha đã có, bước mới khoá mới), ghi chú bắt buộc,
// đánh số lớn nhất + 1, bản đang dùng / bản "chờ áp".

const base: TemplateStepData[] = ECOM_OPS_STEPS_V2.map((s, i) => ({
  stepKey: s.stepKey,
  title: s.title,
  groupName: s.groupName,
  order: i + 1,
  offsetDays: 0,
  picRole: PIC_ROLE_BRAND_OWNER,
  description: s.description,
  cycle: s.cycle,
  dueCode: s.dueCode,
  dueOffset: s.dueOffset,
  dueTime: s.dueTime,
  platform: s.platform,
  opsGroup: s.opsGroup,
  parentStepKey: s.parentStepKey,
  enabled: true,
}));

let n = 0;
const newKey = () => `s-test${++n}`;
const build = (parents: DraftParent[], usedKeys: Iterable<string> = []) => buildVersionSteps({ parents, base, usedKeys: new Set(usedKeys), newKey });
const ok = (r: ReturnType<typeof build>) => {
  assert.ok(r.ok, r.ok ? "" : r.error);
  return r.steps;
};
const clone = () => structuredClone(draftFromSteps(base));

test("mẫu sửa được: đúng 2 mẫu E-commerce, khoá URL lạ → Vận hành", () => {
  assert.equal(editableTemplateByKey("ops").name, ECOM_OPS_TEMPLATE_NAME);
  assert.equal(editableTemplateByKey("launch").name, ECOM_LAUNCH_TEMPLATE_NAME);
  assert.equal(editableTemplateByKey("ugc").name, ECOM_OPS_TEMPLATE_NAME);
  assert.ok(isEditableTemplateName(ECOM_LAUNCH_TEMPLATE_NAME));
  for (const other of ["UGC Booking", "E-commerce · Vận hành tuần & sale", "Social Commerce / DTC · Tracking & đối soát", "Cross-border · Go/No-go"]) {
    assert.equal(isEditableTemplateName(other), false, other);
  }
});

test("bản nháp mở lên rồi lưu không đổi gì → chặn 'Chưa có thay đổi'; bản nháp giữ đủ việc cha / mục con", () => {
  const draft = clone();
  assert.equal(draft.length, base.filter((s) => !s.parentStepKey).length);
  assert.equal(draft.reduce((k, p) => k + p.children.length, 0), base.filter((s) => s.parentStepKey).length);
  assert.deepEqual(build(draft), { ok: false, error: TEMPLATE_EDIT_MSG.unchanged });
});

test("AC1: đổi tên 1 mục con → chỉ tên mục đó đổi, mọi stepKey / thứ tự / trường khác giữ nguyên", () => {
  const draft = clone();
  draft[0].children[1].title = "  Trực CS, trả lời đánh giá thấp trong 2 giờ  ";
  const steps = ok(build(draft));
  assert.deepEqual(steps.map((s) => s.stepKey), base.map((s) => s.stepKey));
  const changed = steps.filter((s, i) => !sameSteps([s], [base[i]]));
  assert.deepEqual(changed.map((s) => [s.stepKey, s.title]), [["daily-cs", "Trực CS, trả lời đánh giá thấp trong 2 giờ"]]);
});

test("AC2: thêm / bỏ / đổi thứ tự việc cha và mục con → thứ tự mới, bước mới có khoá mới chưa từng dùng", () => {
  const draft = clone();
  // Đổi thứ tự 2 việc cha đầu, đảo 2 mục con đầu của Checklist Daily, bỏ "Daily report", thêm 1 mục con + 1 việc cha mới.
  [draft[0], draft[1]] = [draft[1], draft[0]];
  const daily = draft[1];
  [daily.children[0], daily.children[1]] = [daily.children[1], daily.children[0]];
  draft.splice(0, 1); // bỏ Daily report
  daily.children.push({ ...daily.children[0], stepKey: "new:1", title: "Kiểm giá đối thủ", opsGroup: "CAM" });
  draft.push({ ...draft[0], stepKey: "new:2", title: "Rà shop hằng tuần", cycle: "weekly", groupName: "Plan", children: [{ ...draft[0].children[0], stepKey: "new:3", title: "Rà điểm shop" }] });
  const used = ["s-test-old"];
  const steps = ok(build(draft, used));
  assert.equal(steps.some((s) => s.stepKey === "daily-report"), false);
  assert.deepEqual(steps.slice(0, 3).map((s) => s.stepKey), ["daily", "daily-cs", "daily-raw"]);
  const added = steps.filter((s) => !base.some((b) => b.stepKey === s.stepKey));
  assert.equal(added.length, 3);
  for (const s of added) {
    assert.ok(!s.stepKey.startsWith("new:"), s.stepKey);
    assert.ok(!used.includes(s.stepKey));
    assert.equal(s.picRole, PIC_ROLE_BRAND_OWNER);
  }
  assert.equal(new Set(steps.map((s) => s.stepKey)).size, steps.length);
  const newParent = steps.find((s) => s.title === "Rà shop hằng tuần")!;
  assert.deepEqual([newParent.cycle, newParent.groupName, newParent.parentStepKey], ["weekly", "Plan", null]);
  const newKid = steps.find((s) => s.title === "Rà điểm shop")!;
  assert.deepEqual([newKid.parentStepKey, newKid.cycle, newKid.groupName], [newParent.stepKey, "weekly", "Plan"]);
  const kidOfDaily = steps.find((s) => s.title === "Kiểm giá đối thủ")!;
  assert.deepEqual([kidOfDaily.parentStepKey, kidOfDaily.cycle, kidOfDaily.opsGroup], ["daily", "daily", "CAM"]);
  assert.deepEqual(steps.map((s) => s.order), steps.map((_, i) => i + 1));
});

test("Q2: việc cha đã có giữ chu kỳ cũ dù gửi chu kỳ khác; việc cha mới phải chọn chu kỳ hợp lệ", () => {
  const draft = clone();
  draft[0].cycle = "monthly";
  draft[0].title = "Checklist Daily (sửa)";
  const steps = ok(build(draft));
  assert.equal(steps.find((s) => s.stepKey === "daily")!.cycle, "daily");
  assert.ok(steps.filter((s) => s.parentStepKey === "daily").every((s) => s.cycle === "daily"));
  const bad = clone();
  bad.push({ ...bad[0], stepKey: "new:x", cycle: "yearly", children: [] });
  assert.deepEqual(build(bad), { ok: false, error: TEMPLATE_EDIT_MSG.cycleInvalid });
});

test("AC3 (dữ liệu): bỏ tick việc cha / mục con được lưu; tick lại thì bật lại", () => {
  const draft = clone();
  draft[0].enabled = false;
  draft[2].children[0].enabled = false;
  const steps = ok(build(draft));
  assert.equal(steps.find((s) => s.stepKey === "daily")!.enabled, false);
  assert.equal(steps.find((s) => s.stepKey === draft[2].children[0].stepKey)!.enabled, false);
  // Mục con của việc cha tắt vẫn giữ tick của chính nó (không sinh vì việc cha tắt — activeSteps).
  assert.ok(steps.filter((s) => s.parentStepKey === "daily").every((s) => s.enabled));
  const again = draftFromSteps(steps);
  again[0].enabled = true;
  again[2].children[0].enabled = true;
  const back = buildVersionSteps({ parents: again, base: steps, usedKeys: new Set(), newKey });
  assert.ok(back.ok);
  assert.ok(back.ok && sameSteps(back.steps, base));
});

test("bước lạ / lặp / đổi vai trò → chặn (gọi thẳng máy chủ với dữ liệu giả)", () => {
  const forged = clone();
  forged[0].children[0].stepKey = "khong-co";
  assert.deepEqual(build(forged), { ok: false, error: TEMPLATE_EDIT_MSG.stepKeyInvalid });
  const dup = clone();
  dup[0].children.push({ ...dup[0].children[0] });
  assert.deepEqual(build(dup), { ok: false, error: TEMPLATE_EDIT_MSG.duplicateStep });
  const role = clone();
  role.push({ ...role[0], stepKey: role[0].children[0].stepKey, children: [] });
  assert.equal(build(role).ok, false);
  assert.deepEqual(build([]), { ok: false, error: TEMPLATE_EDIT_MSG.noSteps });
});

test("kiểm trường: tên trống, mã hạn, số ngày, giờ hạn, sàn, nhóm, phần", () => {
  const cases: [(d: DraftParent[]) => void, string][] = [
    [(d) => (d[0].children[0].title = "   "), TEMPLATE_EDIT_MSG.titleRequired],
    [(d) => (d[0].title = "x".repeat(201)), TEMPLATE_EDIT_MSG.titleTooLong],
    [(d) => (d[0].dueCode = "M6"), TEMPLATE_EDIT_MSG.dueCodeInvalid],
    [(d) => (d[0].dueOffset = -1), TEMPLATE_EDIT_MSG.dueOffsetInvalid],
    [(d) => (d[0].dueOffset = 1.5), TEMPLATE_EDIT_MSG.dueOffsetInvalid],
    [(d) => (d[0].dueTime = "25:00"), TEMPLATE_EDIT_MSG.dueTimeInvalid],
    [(d) => (d[0].platform = "lazada"), TEMPLATE_EDIT_MSG.platformInvalid],
    [(d) => (d[0].children[0].opsGroup = "XYZ"), TEMPLATE_EDIT_MSG.groupInvalid],
    [(d) => (d[0].groupName = "Khác"), TEMPLATE_EDIT_MSG.sectionInvalid],
  ];
  for (const [mutate, error] of cases) {
    const d = clone();
    mutate(d);
    assert.deepEqual(build(d), { ok: false, error });
  }
});

test("AC7: ghi chú bắt buộc khi lưu", () => {
  assert.deepEqual(checkNote(""), { ok: false, error: TEMPLATE_EDIT_MSG.noteRequired });
  assert.deepEqual(checkNote("   \n "), { ok: false, error: TEMPLATE_EDIT_MSG.noteRequired });
  assert.deepEqual(checkNote(undefined), { ok: false, error: TEMPLATE_EDIT_MSG.noteRequired });
  assert.deepEqual(checkNote("x".repeat(1001)), { ok: false, error: TEMPLATE_EDIT_MSG.noteTooLong });
  assert.deepEqual(checkNote("  Đổi tên mục CS  "), { ok: true, note: "Đổi tên mục CS" });
});

test("số phiên bản mới = lớn nhất + 1 (bản code lẫn bản màn hình)", () => {
  assert.equal(nextVersionNumber(null), 1);
  assert.equal(nextVersionNumber(undefined), 1);
  assert.equal(nextVersionNumber(2), 3);
  assert.equal(nextVersionNumber(7), 8);
});

test("bản đang dùng / chờ áp (AC5): mẫu chưa sửa tay → bản code tự dùng; đã sửa tay → bản code chờ áp, màn sửa báo", () => {
  assert.equal(codeVersionPending(false), false);
  assert.equal(codeVersionPending(true), true);
  const v = (id: string, version: number, pending = false, appliedFromId: string | null = null) => ({ id, version, pending, appliedFromId });
  // v1, v2 code; v3 màn hình; v4 code chờ áp.
  const list = [v("a", 1), v("b", 2), v("c", 3), v("d", 4, true)];
  assert.equal(currentVersionOf(list)?.id, "c");
  assert.equal(releaseNoticeOf(list)?.id, "d");
  // CEO bấm "Dùng bản mới từ phát hành" → v5 lấy nội dung v4 → hết báo, v5 đang dùng.
  const applied = [...list, v("e", 5, false, "d")];
  assert.equal(currentVersionOf(applied)?.id, "e");
  assert.equal(releaseNoticeOf(applied), null);
  // Lại có bản code mới (v6 chờ áp) → báo bản mới nhất; bản chờ áp cũ hơn chưa dùng thì không báo.
  assert.equal(releaseNoticeOf([...list, v("f", 5, true)])?.id, "f");
  assert.equal(releaseNoticeOf([v("a", 1), v("b", 2)]), null);
  assert.equal(currentVersionOf([]), null);
});

test("AC6 (luật): chỉ CEO hoặc Admin sửa được", () => {
  assert.equal(canEditOpsTemplate({ isAdmin: true, isCeo: false, isManager: false }), true);
  assert.equal(canEditOpsTemplate({ isAdmin: false, isCeo: true, isManager: false }), true);
  assert.equal(canEditOpsTemplate({ isAdmin: false, isCeo: false, isManager: true }), false);
  assert.equal(canEditOpsTemplate({ isAdmin: false, isCeo: false, isManager: false }), false);
});

test("AC6 (máy chủ): mọi hàm của màn sửa mẫu kiểm quyền CEO / Admin ngay sau đăng nhập, trước khi đọc gì", () => {
  const src = readFileSync(join(__dirname, "..", "..", "actions", "process-template-edit.ts"), "utf8");
  const fns = [...src.matchAll(/export async function (\w+)\([^)]*\)[^\n]*\{\n([\s\S]*?)\n\}/g)];
  assert.deepEqual(fns.map((m) => m[1]).sort(), ["applyReleaseTemplateVersion", "saveProcessTemplateVersion"]);
  for (const [, name, body] of fns) {
    const lines = body.split("\n").map((l) => l.trim());
    assert.equal(lines[0], "const session = await requireAuth();", name);
    assert.equal(lines[1], "await assertProcessTemplateEditor(session, TEMPLATE_EDIT_MSG.denied);", name);
  }
});

test("ghi chú tự động khi dùng bản mới từ phát hành", () => {
  assert.equal(releaseApplyNote({ version: 4, note: null }), "Dùng bản mẫu mới từ phát hành (v4)");
  assert.equal(releaseApplyNote({ version: 4, note: "Đổi 5.1" }), "Dùng bản mẫu mới từ phát hành (v4): Đổi 5.1");
});
