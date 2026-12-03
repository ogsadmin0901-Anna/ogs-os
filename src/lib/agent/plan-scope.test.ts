import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canWriteTasks,
  checkAdoptScope,
  checkCreateScope,
  checkSpecWrite,
  checkTargetWrite,
  checkTargetDrops,
  checkUpdateScope,
  lockedFieldsIn,
  NO_TASK_WRITE,
  type PlanItemFacts,
  type PlanProjectRef,
  type PlanWriter,
} from "./plan-scope";
import type { PlanStatus } from "@/lib/projects/plan";
import type { PlanItemState } from "@/lib/projects/plan-item";

const PO: PlanWriter = { isAdmin: false, canPlan: true, botId: "bot-po" };
const ADMIN: PlanWriter = { isAdmin: true, canPlan: false, botId: "bot-admin" };
const PLAIN: PlanWriter = { isAdmin: false, canPlan: false, botId: "bot-dev" };

const project = (planStatus: PlanStatus | null, plannerId: string | null = "bot-po", id = "p1"): PlanProjectRef => ({
  id,
  name: `Dự án ${id}`,
  plannerId,
  planStatus,
});

test("canWriteTasks: ADMIN hoặc canPlan; bot thường thì không", () => {
  assert.equal(canWriteTasks(ADMIN), true);
  assert.equal(canWriteTasks(PO), true);
  assert.equal(canWriteTasks(PLAIN), false);
});

test("checkCreateScope: bot không ADMIN, không canPlan → 403 như cũ", () => {
  const r = checkCreateScope(PLAIN, { kind: "story", project: project(null) });
  assert.deepEqual(r, { status: 403, message: NO_TASK_WRITE });
});

test("checkCreateScope: ADMIN không bị giới hạn dự án / plan", () => {
  assert.equal(checkCreateScope(ADMIN, { kind: "story", project: null }), null);
  assert.equal(checkCreateScope(ADMIN, { kind: "epic", project: project("da-duyet", "someone") }), null);
});

test("checkCreateScope: canPlan tạo Epic / US trong dự án mình lên plan BẤT KỲ lúc nào (không còn khoá theo trạng thái plan cả dự án)", () => {
  for (const s of [null, "dang-len-plan", "cho-duyet", "can-sua", "da-duyet"] as const) {
    assert.equal(checkCreateScope(PO, { kind: "epic", project: project(s) }), null, `epic ${s}`);
    assert.equal(checkCreateScope(PO, { kind: "story", project: project(s) }), null, `story ${s}`);
  }
});

test("checkCreateScope: US vào Epic người tạo / Epic PO chờ duyệt / đã duyệt → được; Epic đã bỏ → 409", () => {
  for (const p of [null, "de-xuat", "can-sua", "da-duyet"] as const) {
    assert.equal(checkCreateScope(PO, { kind: "story", project: project("cho-duyet"), parentPlanState: p }), null, String(p));
  }
  const r = checkCreateScope(PO, { kind: "story", project: project("cho-duyet"), parentPlanState: "da-bo" });
  assert.equal(r?.status, 409);
  assert.match(r?.message ?? "", /bỏ/);
});

test("checkCreateScope: Epic thiếu project / US không có cha là Epic dự án → 403", () => {
  assert.match(checkCreateScope(PO, { kind: "epic", project: null })?.message ?? "", /project/);
  assert.equal(checkCreateScope(PO, { kind: "epic", project: null })?.status, 403);
  assert.match(checkCreateScope(PO, { kind: "story", project: null })?.message ?? "", /parent/);
});

test("checkCreateScope: dự án do bot khác / người khác lên plan → 403", () => {
  assert.equal(checkCreateScope(PO, { kind: "epic", project: project(null, "bot-other") })?.status, 403);
  assert.equal(checkCreateScope(PO, { kind: "story", project: project(null, null) })?.status, 403);
});

test("checkCreateScope: Epic của dự án không có cha (bot lên plan); ADMIN thì như cũ", () => {
  assert.equal(checkCreateScope(PO, { kind: "epic", project: project("dang-len-plan"), hasParent: true })?.status, 403);
  assert.equal(checkCreateScope(PO, { kind: "story", project: project("dang-len-plan"), hasParent: true }), null);
  assert.equal(checkCreateScope(ADMIN, { kind: "epic", project: project(null), hasParent: true }), null);
});

const facts = (planState: PlanItemState | null, over: Partial<PlanItemFacts> = {}): PlanItemFacts => ({
  planState,
  started: false,
  pipeline: false,
  ...over,
});

const upd = (over: Partial<Parameters<typeof checkUpdateScope>[1]> = {}) => ({
  kind: "story" as const,
  project: project("dang-len-plan"),
  fields: ["title"],
  changesKind: false,
  item: facts("de-xuat"),
  ...over,
});

test("checkUpdateScope: bot không ADMIN, không canPlan → 403", () => {
  assert.equal(checkUpdateScope(PLAIN, upd())?.status, 403);
});

test("checkUpdateScope: canPlan sửa việc ngoài dự án — chỉ mô tả / repo / nhãn (PM-AI làm tiếp US giao thẳng), cấu trúc vẫn 403", () => {
  const out = { project: null, item: facts(null) };
  assert.equal(checkUpdateScope(PO, upd({ ...out, fields: ["repos"] })), null);
  assert.equal(checkUpdateScope(PO, upd({ ...out, fields: ["description", "repos"] })), null);
  assert.equal(checkUpdateScope(PO, upd({ ...out, fields: ["labels", "repos"] })), null);
  assert.equal(checkUpdateScope(PO, upd({ ...out, fields: ["repos", "title"] }))?.status, 403);
  assert.equal(checkUpdateScope(PO, upd({ ...out, fields: [] }))?.status, 403);
  assert.equal(checkUpdateScope(PLAIN, upd({ ...out, fields: ["repos"] }))?.status, 403);
});

test("checkUpdateScope: việc NGƯỜI TẠO trong dự án → PO không sửa trường nào (403 rõ lý do), kể cả mô tả, bỏ, đổi Epic cha", () => {
  for (const fields of [["title"], ["description"], ["repos"], ["labels"], ["assignee", "sprint"], ["planState"], ["parent"]]) {
    const r = checkUpdateScope(PO, upd({ item: facts(null), fields, newParentProject: fields[0] === "parent" ? project("dang-len-plan") : undefined }));
    assert.equal(r?.status, 403, fields.join(","));
    assert.match(r?.message ?? "", /người tạo/);
  }
  // Dự án bot khác lên plan / người tự quản lý: cũng vậy.
  assert.equal(checkUpdateScope(PO, upd({ project: project(null, "bot-khac"), item: facts(null), fields: ["description"] }))?.status, 403);
});

test("checkUpdateScope: việc người tạo đang trong dây chuyền agent (giao bot / có nhãn ai:*) → PO vẫn làm rõ spec (mô tả, repo, nhãn); cấu trúc vẫn 403", () => {
  const live = facts(null, { pipeline: true });
  assert.equal(checkUpdateScope(PO, upd({ item: live, fields: ["description", "repos", "labels"] })), null);
  assert.equal(checkUpdateScope(PO, upd({ project: project("da-duyet", "bot-khac"), item: live, fields: ["description"] })), null);
  assert.equal(checkUpdateScope(PO, upd({ item: live, fields: ["title"] }))?.status, 403);
  assert.equal(checkUpdateScope(PO, upd({ item: live, fields: ["planState"] }))?.status, 403);
});

test("checkUpdateScope: việc PO đề xuất ở dự án bot KHÁC lên plan → cả spec cũng 403 (chỉ Agent lên plan của dự án sửa)", () => {
  const other = project("cho-duyet", "bot-khac");
  for (const st of ["de-xuat", "can-sua", "da-duyet"] as const) {
    assert.equal(checkUpdateScope(PO, upd({ project: other, item: facts(st), fields: ["description", "repos"] }))?.status, 403, st);
  }
  assert.equal(checkUpdateScope(PO, upd({ project: other, fields: ["title"] }))?.status, 403);
  // Việc người tạo đang trong dây chuyền: vẫn làm rõ spec như cũ (luồng 2), kể cả dự án bot khác lên plan.
  assert.equal(checkUpdateScope(PO, upd({ project: other, item: facts(null, { pipeline: true }), fields: ["description"] })), null);
});

test("checkUpdateScope: việc đã bỏ → spec cũng 409", () => {
  assert.equal(checkUpdateScope(PO, upd({ item: facts("da-bo"), fields: ["description"] }))?.status, 409);
});

test("checkUpdateScope: ADMIN như cũ (mọi việc, kể cả việc người tạo / ngoài dự án)", () => {
  assert.equal(checkUpdateScope(ADMIN, upd({ project: project("da-duyet", "x"), item: facts(null), fields: ["title", "assignee"] })), null);
  assert.equal(checkUpdateScope(ADMIN, upd({ project: null, item: facts(null), fields: ["parent"], newParentProject: null })), null);
});

test("checkUpdateScope: targets chỉ cho Epic gắn dự án — áp cả ADMIN (400)", () => {
  assert.equal(checkUpdateScope(ADMIN, upd({ fields: ["targets"] }))?.status, 400);
  assert.equal(checkUpdateScope(PO, upd({ kind: "epic", project: null, fields: ["targets"] }))?.status, 400);
  assert.equal(checkUpdateScope(PO, upd({ kind: "epic", fields: ["targets"] })), null);
});

test("checkUpdateScope: việc de-xuat / can-sua → sửa đủ mọi trường (kể cả cấu trúc, đặt planState), bất kể trạng thái plan cả dự án", () => {
  const fields = ["title", "type", "assignee", "sprint", "points", "description", "labels", "status", "planState"];
  for (const ps of [null, "dang-len-plan", "cho-duyet", "can-sua", "da-duyet"] as const) {
    for (const st of ["de-xuat", "can-sua"] as const) {
      assert.equal(checkUpdateScope(PO, upd({ project: project(ps), item: facts(st), fields })), null, `${ps} ${st}`);
    }
  }
  assert.equal(checkUpdateScope(PO, upd({ kind: "epic", item: facts("de-xuat"), fields: ["title", "targets"] })), null);
});

test("checkUpdateScope: việc đã duyệt CHƯA vào làm → chỉ mô tả, repo, nhãn; trường khác (kể cả bỏ) → 403", () => {
  const ok = facts("da-duyet");
  assert.equal(checkUpdateScope(PO, upd({ item: ok, fields: ["description", "repos", "labels"] })), null);
  for (const f of ["title", "assignee", "sprint", "points", "priority", "status", "deadline", "planState"]) {
    const r = checkUpdateScope(PO, upd({ item: ok, fields: [f] }));
    assert.equal(r?.status, 403, f);
    assert.match(r?.message ?? "", /đã duyệt/);
  }
  assert.equal(checkUpdateScope(PO, upd({ kind: "epic", item: ok, fields: ["targets"] }))?.status, 403);
});

test("checkUpdateScope: việc ĐÃ VÀO LÀM → như cũ: khoá tên / loại / cha / người làm / sprint / điểm / chỉ tiêu (409); trường khác sửa được", () => {
  const started = facts("da-duyet", { started: true, pipeline: true });
  for (const f of ["title", "type", "parent", "assignee", "sprint", "points"]) {
    const r = checkUpdateScope(PO, upd({ item: started, fields: [f], newParentProject: f === "parent" ? project("da-duyet") : undefined }));
    assert.equal(r?.status, 409, f);
    assert.match(r?.message ?? "", new RegExp(f));
  }
  const free = ["description", "repos", "labels", "priority", "status", "estimate", "deadline", "startDate", "endDate"];
  assert.equal(checkUpdateScope(PO, upd({ item: started, fields: free })), null);
});

test("checkUpdateScope: việc đã bỏ → bot không sửa được (chỉ người khôi phục)", () => {
  const r = checkUpdateScope(PO, upd({ item: facts("da-bo"), fields: ["title"] }));
  assert.equal(r?.status, 409);
  assert.match(r?.message ?? "", /bỏ/);
});

test("checkUpdateScope: không đổi Epic ↔ US / Task; Epic không có cha", () => {
  assert.equal(checkUpdateScope(PO, upd({ fields: ["type"], changesKind: true }))?.status, 403);
  assert.equal(checkUpdateScope(PO, upd({ kind: "epic", fields: ["parent"], newParentProject: null }))?.status, 403);
});

test("checkUpdateScope: đổi cha → Epic cha mới phải thuộc dự án bot lên plan (trạng thái plan dự án không còn chặn)", () => {
  for (const s of [null, "cho-duyet", "can-sua", "da-duyet"] as const) {
    assert.equal(checkUpdateScope(PO, upd({ fields: ["parent"], newParentProject: project(s, "bot-po", "p2") })), null, String(s));
  }
  assert.equal(checkUpdateScope(PO, upd({ fields: ["parent"], newParentProject: null }))?.status, 403);
  assert.equal(checkUpdateScope(PO, upd({ fields: ["parent"], newParentProject: project(null, "bot-other", "p2") }))?.status, 403);
});

test("lockedFieldsIn: giữ thứ tự PLAN_LOCKED_FIELDS, bỏ trường không khoá (repos là spec, không khoá)", () => {
  assert.deepEqual(lockedFieldsIn(["labels", "points", "title", "description", "repos"]), ["title", "points"]);
  assert.deepEqual(lockedFieldsIn([]), []);
});

test("checkTargetWrite: Agent lên plan ghi chỉ tiêu ở mọi trạng thái plan (không còn khoá theo plan cả dự án)", () => {
  for (const s of [null, "dang-len-plan", "cho-duyet", "can-sua", "da-duyet"] as const) {
    assert.equal(checkTargetWrite(PO, project(s)), null, String(s));
  }
});

test("checkTargetWrite: bot khác (không phải Agent lên plan) → 403, kể cả bot ADMIN", () => {
  assert.equal(checkTargetWrite({ ...PO, botId: "bot-khac" }, project("dang-len-plan"))?.status, 403);
  assert.equal(checkTargetWrite({ ...ADMIN, botId: "bot-po", canPlan: false }, project("dang-len-plan"))?.status, 403);
  assert.equal(checkTargetWrite(ADMIN, project("dang-len-plan"))?.status, 403);
});

test("checkTargetWrite: không canPlan → 403 trước mọi luật khác", () => {
  assert.equal(checkTargetWrite({ ...PLAIN, botId: "bot-po" }, project("cho-duyet"))?.status, 403);
  assert.equal(checkTargetWrite(PLAIN, project(null, null))?.status, 403);
});

// ---------- Đưa mục Discovery "Làm ngay" vào dự án (adoptFor) ----------

const item = (over: Partial<{ intake: "PROPOSED" | "NEXT" | "LATER" | "ACCEPTED" | "DECLINED"; discoveryProjectId: string | null }> = {}) => ({
  intake: "ACCEPTED" as const,
  discoveryProjectId: "p1",
  ...over,
});

test("checkAdoptScope: Agent lên plan + đúng mục của dự án → được (đường riêng)", () => {
  assert.equal(checkAdoptScope(PO, { project: project("da-duyet"), item: item() }), null);
});

test("checkAdoptScope: dự án chưa có plan nào (null) + đúng planner → được (không có plan để giữ)", () => {
  assert.equal(checkAdoptScope(PO, { project: project(null), item: item() }), null);
});

test("checkAdoptScope: bot khác (không phải Agent lên plan của dự án) → 403, kể cả bot ADMIN", () => {
  assert.equal(checkAdoptScope({ ...PO, botId: "bot-khac" }, { project: project("da-duyet"), item: item() })?.status, 403);
  assert.equal(checkAdoptScope(ADMIN, { project: project("da-duyet"), item: item() })?.status, 403);
  assert.equal(checkAdoptScope(PLAIN, { project: project("da-duyet", "bot-dev"), item: item() })?.status, 403);
});

test("checkAdoptScope: mục chưa được người quyết Làm ngay → 409", () => {
  for (const intake of ["PROPOSED", "NEXT", "LATER", "DECLINED"] as const) {
    const r = checkAdoptScope(PO, { project: project("da-duyet"), item: item({ intake }) });
    assert.equal(r?.status, 409, intake);
  }
});

test("checkAdoptScope: adoptFor trỏ mục của dự án khác / chưa gắn dự án → 403", () => {
  assert.equal(checkAdoptScope(PO, { project: project("da-duyet"), item: item({ discoveryProjectId: "p2" }) })?.status, 403);
  assert.equal(checkAdoptScope(PO, { project: project("da-duyet"), item: item({ discoveryProjectId: null }) })?.status, 403);
});

test("checkAdoptScope: plan dự án đang lên / đã gửi / cần sửa không còn chặn (không còn khoá theo plan cả dự án)", () => {
  for (const s of ["dang-len-plan", "cho-duyet", "can-sua"] as const) {
    assert.equal(checkAdoptScope(PO, { project: project(s), item: item() }), null, s);
  }
});

test("checkTargetDrops: bot chỉ bỏ được chỉ tiêu chưa có số thực tế và chưa gắn Epic", () => {
  const rows = [
    { id: "t1", name: "Doanh thu", actual: null, epicCount: 0 },
    { id: "t2", name: "Khách mới", actual: 12, epicCount: 0 },
    { id: "t3", name: "Đơn hàng", actual: null, epicCount: 2 },
    { id: "t4", name: "Lượt tải", actual: 0, epicCount: 0 },
  ];
  // Gửi đủ → không bỏ gì.
  assert.equal(checkTargetDrops(rows, ["t1", "t2", "t3", "t4"]), null);
  // Chỉ bỏ dòng trống → được.
  assert.equal(checkTargetDrops(rows, ["t2", "t3", "t4"]), null);
  // Bỏ dòng đã có số thực tế (kể cả 0) / đã gắn Epic → 409, nêu tên, bảo gửi lại.
  for (const [sent, name] of [
    [["t1", "t3", "t4"], "Khách mới"],
    [["t1", "t2", "t4"], "Đơn hàng"],
    [["t1", "t2", "t3"], "Lượt tải"],
  ] as const) {
    const denied = checkTargetDrops(rows, sent);
    assert.equal(denied?.status, 409, name);
    assert.match(denied?.message ?? "", new RegExp(name));
    assert.match(denied?.message ?? "", /gửi lại/);
  }
});

test("checkSpecWrite (PUT /description, mọi bot): việc người tạo trong dự án ngoài dây chuyền → 403; còn lại được", () => {
  const p = project("cho-duyet");
  assert.equal(checkSpecWrite(PLAIN, p, facts(null))?.status, 403);
  assert.equal(checkSpecWrite(PO, p, facts(null))?.status, 403);
  assert.equal(checkSpecWrite(ADMIN, p, facts(null)), null);
  assert.equal(checkSpecWrite(PLAIN, p, facts(null, { pipeline: true })), null);
  assert.equal(checkSpecWrite(PLAIN, null, facts(null)), null);
  for (const s of ["de-xuat", "can-sua", "da-duyet"] as const) assert.equal(checkSpecWrite(PO, p, facts(s)), null, s);
  assert.equal(checkSpecWrite(PO, p, facts("da-bo"))?.status, 409);
  assert.equal(checkSpecWrite(ADMIN, p, facts("da-bo")), null);
});
