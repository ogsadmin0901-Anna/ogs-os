// node:test — chạy: node --import tsx --test src/lib/projects/project-code-change.test.ts
// OGS-115: đổi mã dự án (Admin hệ thống). Store giả lập 1 space trong bộ nhớ, có transaction (lỗi → trả về trạng thái trước).
// Bản chạy trên Postgres thật: project-code-change.db.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { changeProjectCodeWith, ProjectCodeChangeError, type ProjectCodeLogEntry, type ProjectCodeStore } from "@/lib/projects/project-code-change";
import {
  formatProjectCode,
  isProjectCodeInput,
  normalizeProjectCodeInput,
  projectCodeNumber,
  raisedProjectCounter,
  type ProjectCodeErrorReason,
} from "@/lib/projects/project-code-model";
import { testTranslator } from "@/i18n/test-translator";
import vi from "../../../messages/vi.json";
import en from "../../../messages/en.json";

interface State {
  projects: { id: string; spaceId: string; name: string; projectCode: string | null }[];
  counter: Map<string, number>;
  logs: ProjectCodeLogEntry[];
  /** Việc / nhóm việc / mục tiêu / lịch / chat — nối dự án theo id. */
  links: { kind: "task" | "epic" | "goal" | "calendar" | "chat"; id: string; projectId: string }[];
}

const S = "space-ogs";

function seed(): State {
  const links: State["links"] = [];
  for (let i = 1; i <= 51; i++) links.push({ kind: "task", id: `t${i}`, projectId: "p-ogs" });
  links.push(
    { kind: "epic", id: "e1", projectId: "p-ogs" },
    { kind: "goal", id: "g-revenue", projectId: "p-ogs" },
    { kind: "calendar", id: "cal1", projectId: "p-ogs" },
    { kind: "chat", id: "ch1", projectId: "p-ogs" },
    { kind: "task", id: "t-other", projectId: "p-b" },
  );
  return {
    projects: [
      { id: "p-ogs", spaceId: S, name: "OGS AI OS", projectCode: "PRJ001" },
      { id: "p-a", spaceId: S, name: "Dự án A", projectCode: "PRJ002" },
      { id: "p-b", spaceId: S, name: "Dự án B", projectCode: "PRJ003" },
      { id: "p-none", spaceId: S, name: "Dự án chưa có mã", projectCode: null },
      { id: "p-other-space", spaceId: "space-khac", name: "Dự án space khác", projectCode: "PRJ000" },
    ],
    counter: new Map([[S, 3]]),
    logs: [],
    links,
  };
}

const clone = (s: State): State => ({
  projects: s.projects.map((p) => ({ ...p })),
  counter: new Map(s.counter),
  logs: s.logs.map((l) => ({ ...l })),
  links: s.links.map((l) => ({ ...l })),
});

function storeOf(s: State): ProjectCodeStore {
  return {
    findProject: async (id) => s.projects.find((p) => p.id === id) ?? null,
    findCodeHolder: async (spaceId, code, exceptId) =>
      s.projects.find((p) => p.spaceId === spaceId && p.id !== exceptId && p.projectCode?.toUpperCase() === code.toUpperCase()) ?? null,
    updateCode: async (id, code) => {
      const p = s.projects.find((x) => x.id === id)!;
      // Như unique (spaceId, projectCode) của DB.
      if (s.projects.some((x) => x.id !== id && x.spaceId === p.spaceId && x.projectCode === code)) throw Object.assign(new Error("unique"), { code: "P2002" });
      p.projectCode = code;
    },
    raiseProjectCounter: async (spaceId) => {
      const codes = s.projects.filter((p) => p.spaceId === spaceId).map((p) => p.projectCode);
      s.counter.set(spaceId, raisedProjectCounter(s.counter.get(spaceId), codes));
    },
    logChange: async (entry) => {
      s.logs.push(entry);
    },
  };
}

/** Như db.$transaction: lỗi → bỏ mọi thay đổi. */
async function inTx<T>(state: { current: State }, fn: (store: ProjectCodeStore) => Promise<T>): Promise<T> {
  const draft = clone(state.current);
  const out = await fn(storeOf(draft));
  state.current = draft;
  return out;
}

/** Như nextProjectCode (project-code-db.ts): bộ đếm + 1, bỏ qua số đã có dự án dùng. */
function nextCode(s: State, spaceId: string): string {
  for (;;) {
    const current = s.counter.get(spaceId);
    const value =
      current === undefined
        ? Math.max(0, ...s.projects.filter((p) => p.spaceId === spaceId).map((p) => projectCodeNumber(p.projectCode) ?? 0)) + 1
        : current + 1;
    s.counter.set(spaceId, value);
    const code = formatProjectCode(value);
    if (!s.projects.some((p) => p.spaceId === spaceId && p.projectCode === code)) return code;
  }
}

const reasonOf = async (p: Promise<unknown>): Promise<{ reason: ProjectCodeErrorReason; values: Record<string, string> }> => {
  try {
    await p;
  } catch (err) {
    assert.ok(err instanceof ProjectCodeChangeError, "lỗi nghiệp vụ là ProjectCodeChangeError (action dịch sang câu theo ngôn ngữ)");
    return { reason: err.reason, values: err.values };
  }
  assert.fail("phải bị chặn");
};

const change = (state: { current: State }, newCode: unknown, projectId = "p-ogs") =>
  inTx(state, (store) => changeProjectCodeWith(store, { projectId, newCode, userId: "u-admin" }));

test("AC7: định dạng PRJ + đúng 3 chữ số (cho phép PRJ000); tự bỏ khoảng trắng, viết hoa", () => {
  assert.equal(normalizeProjectCodeInput(" prj000 "), "PRJ000");
  assert.equal(normalizeProjectCodeInput("PRJ 001"), "PRJ001");
  assert.equal(normalizeProjectCodeInput(42), "");
  for (const ok of ["PRJ000", "PRJ001", "PRJ022", "PRJ999"]) assert.equal(isProjectCodeInput(ok), true, ok);
  for (const bad of ["", "PRJ1", "PRJ01", "PRJ1000", "ABC001", "PRJ00A", "PRJ-001", "XPRJ001", "INT001"]) assert.equal(isProjectCodeInput(bad), false, bad);
});

test("AC1 + AC5: đổi OGS AI OS PRJ001 → PRJ000 — mã mới, 51 việc / nhóm việc / mục tiêu / lịch / chat vẫn gắn, 1 dòng nhật ký, bộ đếm không lùi", async () => {
  const state = { current: seed() };
  const before = state.current.links.map((l) => ({ ...l }));
  const r = await change(state, "prj000");
  assert.deepEqual(r, { projectId: "p-ogs", spaceId: S, oldCode: "PRJ001", newCode: "PRJ000" });
  const s = state.current;
  assert.equal(s.projects.find((p) => p.id === "p-ogs")!.projectCode, "PRJ000");
  assert.deepEqual(s.links, before, "liên kết nối theo id → không đổi gì");
  assert.equal(s.links.filter((l) => l.projectId === "p-ogs" && l.kind === "task").length, 51);
  assert.deepEqual(s.logs, [{ projectId: "p-ogs", oldCode: "PRJ001", newCode: "PRJ000", changedById: "u-admin" }]);
  assert.equal(s.counter.get(S), 3, "đổi xuống PRJ000 → bộ đếm giữ nguyên");
  // Dự án ở space khác cùng mã PRJ000 không ảnh hưởng (kiểm trùng theo space).
  assert.equal(s.projects.find((p) => p.id === "p-other-space")!.projectCode, "PRJ000");
});

test("AC2 + AC6: sau khi đổi, PRJ001 trống — nhập lô PRJ001…PRJ021 không trùng; bộ đếm = max → dự án tạo mới nhận PRJ022", async () => {
  const state = { current: seed() };
  // Space đích của lô nhập: chỉ có OGS AI OS.
  state.current.projects = state.current.projects.filter((p) => p.id === "p-ogs" || p.spaceId !== S);
  state.current.counter.set(S, 1);
  await change(state, "PRJ000");
  const s = state.current;
  assert.equal(s.projects.some((p) => p.spaceId === S && p.projectCode === "PRJ001"), false, "không còn dự án nào dùng PRJ001");
  for (let i = 1; i <= 21; i++) {
    const code = formatProjectCode(i);
    assert.equal(s.projects.some((p) => p.spaceId === S && p.projectCode === code), false, `${code} không bị chặn vì trùng`);
    s.projects.push({ id: `imp-${i}`, spaceId: S, name: `Khách ${i}`, projectCode: code });
  }
  // Cuối lô nhập: bộ đếm = GREATEST(đang có, mã lớn nhất đã nhập) (OGS-112).
  s.counter.set(S, raisedProjectCounter(s.counter.get(S), s.projects.filter((p) => p.spaceId === S).map((p) => p.projectCode)));
  assert.equal(s.counter.get(S), 21);
  assert.equal(nextCode(s, S), "PRJ022");
});

test("AC3 + AC7 + ngoại lệ: sai dạng / mã đã có dự án khác giữ (nêu tên) / trùng mã hiện tại / không có dự án → chặn, không ghi gì", async () => {
  const state = { current: seed() };
  const snapshot = clone(state.current);
  assert.equal((await reasonOf(change(state, "PRJ1"))).reason, "format");
  assert.equal((await reasonOf(change(state, "ABC001"))).reason, "format");
  assert.equal((await reasonOf(change(state, "PRJ1000"))).reason, "format");
  assert.equal((await reasonOf(change(state, null))).reason, "format");
  assert.deepEqual(await reasonOf(change(state, "prj002")), { reason: "taken", values: { code: "PRJ002", name: "Dự án A" } });
  assert.deepEqual(await reasonOf(change(state, "PRJ001")), { reason: "same", values: { code: "PRJ001" } });
  assert.equal((await reasonOf(change(state, "PRJ000", "khong-co"))).reason, "notFound");
  assert.deepEqual(state.current, snapshot, "không ghi gì");
});

test("đổi lên mã lớn hơn bộ đếm → bộ đếm lên bằng mã đó, dự án mới tiếp theo không trùng; dự án chưa có mã ghi mã cũ rỗng", async () => {
  const state = { current: seed() };
  await change(state, "PRJ050", "p-b");
  assert.equal(state.current.counter.get(S), 50);
  assert.equal(nextCode(state.current, S), "PRJ051");
  await change(state, "PRJ010", "p-none");
  assert.deepEqual(state.current.logs.at(-1), { projectId: "p-none", oldCode: "", newCode: "PRJ010", changedById: "u-admin" });
  assert.equal(state.current.counter.get(S), 51, "không lùi");
});

test("2 người đổi cùng lúc sang cùng 1 mã → ràng buộc duy nhất chặn người sau (P2002), lượt đó không ghi gì", async () => {
  const state = { current: seed() };
  const snapshot = clone(state.current);
  // Người 2 kiểm "chưa ai giữ PRJ009" xong thì người 1 ghi PRJ009 trước → updateCode của người 2 đụng unique.
  const draft = clone(state.current);
  draft.projects.find((p) => p.id === "p-a")!.projectCode = "PRJ009";
  await assert.rejects(
    changeProjectCodeWith({ ...storeOf(draft), findCodeHolder: async () => null }, { projectId: "p-b", newCode: "PRJ009", userId: "u-2" }),
    (e: unknown) => (e as { code?: string }).code === "P2002",
  );
  assert.deepEqual(state.current, snapshot);
});

test("raisedProjectCounter = max(bộ đếm, số PRJ lớn nhất) — chưa có bộ đếm coi là 0, bỏ qua mã không phải PRJ", () => {
  assert.equal(raisedProjectCounter(3, ["PRJ000", "PRJ002", "INT001"]), 3);
  assert.equal(raisedProjectCounter(3, ["PRJ021"]), 21);
  assert.equal(raisedProjectCounter(undefined, ["PRJ004", null]), 4);
  assert.equal(raisedProjectCounter(null, []), 0);
});

test("câu lỗi theo i18n (VI + EN đủ khoá): sai dạng, trùng mã, không có quyền…", () => {
  const t = testTranslator("components.projects.projectCodeDialog.errors");
  assert.equal(t("format"), "Mã dự án phải có dạng PRJ + 3 chữ số, VD PRJ000");
  assert.equal(t("taken", { code: "PRJ002", name: "Dự án A" }), 'Mã PRJ002 đang thuộc dự án "Dự án A" — chọn mã khác');
  assert.equal(t("forbidden"), "Chỉ quản trị viên hệ thống được đổi mã dự án");
  const reasons: ProjectCodeErrorReason[] = ["forbidden", "format", "same", "taken", "notFound"];
  const viErr = vi.components.projects.projectCodeDialog.errors as Record<string, string>;
  const enErr = en.components.projects.projectCodeDialog.errors as Record<string, string>;
  for (const r of [...reasons, "takenNow"]) {
    assert.ok(viErr[r], `vi có ${r}`);
    assert.ok(enErr[r], `en có ${r}`);
  }
});

const ROOT = join(__dirname, "..", "..", "..");
const src = (p: string) => readFileSync(join(ROOT, p), "utf8");

test("AC4 (+ OGS-374 thêm CEO V6.3): action changeProjectCode kiểm Admin hệ thống / CEO ở dòng đầu, ghi trong 1 transaction; nút chỉ hiện cho Admin / CEO", () => {
  const actions = src("src/actions/projects.ts");
  const body = actions.slice(actions.indexOf("export async function changeProjectCode("));
  assert.ok(body.length > 0, "có action changeProjectCode");
  const lines = body.split("\n").slice(1, 3).map((l) => l.trim());
  assert.equal(lines[0], "const session = await requireAuth();");
  assert.equal(lines[1], 'if (!isSystemAdmin(session) && !isCeoCaller(session)) throw new ActionError(await projectCodeErrorText({ reason: "forbidden" }));');
  assert.match(body.slice(0, body.indexOf("\n}\n")), /db\.\$transaction\(\(tx\) => changeProjectCodeWith\(prismaProjectCodeStore\(tx\)/);
  assert.match(actions, /canChangeCode: isSystemAdmin\(session\) \|\| isCeoCaller\(session\)/);
  const header = src("src/components/projects/project-header.tsx");
  assert.match(header, /\{detail\.canChangeCode && \(/);
  assert.match(header, /<ProjectCodeDialog project=\{detail\}/);
});

test("AC5: bộ đếm nâng bằng GREATEST (không bao giờ hạ); nhật ký ghi cùng transaction", () => {
  const db = src("src/lib/projects/project-code-change-db.ts");
  assert.match(db, /GREATEST\("crm_code_counter"\."value", EXCLUDED\."value"\)/);
  assert.match(db, /tx\.spaceProjectCodeLog\.create/);
  const sql = src("prisma/sql/manual/ogs115-ogs-ai-os-prj000.sql");
  assert.match(sql, /GREATEST\("crm_code_counter"\."value", EXCLUDED\."value"\)/);
  assert.match(sql, /PRJ000 đã có dự án khác/, "file SQL dự phòng có kiểm trùng");
});

test("AC8: trạng thái dự án hiện nhãn theo khoá i18n (không còn chữ PENDING thô)", () => {
  // OGS-100 gộp trước → giữ bản OGS-100 (spec mục 12): viên trạng thái lấy nhãn từ khoá common.goalStatus.<STATUS>.label.
  assert.equal(testTranslator("common.goalStatus")("PENDING.label"), "Chưa cập nhật");
  const lozenge = src("src/components/goals/goal-ui.tsx");
  assert.match(lozenge, /\{tStatus\(`\$\{status\}\.label`\)\}/);
  assert.doesNotMatch(lozenge, /\{meta\.label\}/);
  for (const file of ["project-status.tsx", "project-check-in-tab.tsx"]) {
    assert.match(src(`src/components/projects/${file}`), /<GoalStatusLozenge /, file);
  }
  // OGS-274: danh sách dự án chỉ còn chấm màu (không chữ) — tên trạng thái vẫn lấy theo khoá i18n, ở title + chữ cho trình đọc màn hình.
  const list = src("src/components/projects/project-list.tsx");
  assert.match(list, /<ProjectStatusDot status=\{p\.status\} label=\{statusLabel\} \/>/);
  assert.match(list, /tlCheckInStatus\(p\.status\)/);
});
