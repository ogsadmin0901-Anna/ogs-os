import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRoleProfileReport, roleLockError, ROLE_PROFILE_LIMITS, RoleProfileInputError } from "./role-profile-model";

const valid = () => ({
  role: "dev",
  agentName: "dev-1",
  promptMd: "# Vai Dev\n\nĐọc spec rồi làm.\n",
  model: "claude-opus-5-5",
  effort: "medium",
  tools: ["Read", "Grep", "Glob", "Edit", "Write", "Bash"],
  browser: false,
  limits: { maxTurns: 80, maxBudgetUsd: 5, runTimeoutMin: 45, dailyBudgetUsd: 30 },
  knowledgeSource: "os",
  runnerVersion: "0.4.0",
});

/** Ném RoleProfileInputError với message khớp `re`. */
const bad = (body: unknown, re: RegExp) =>
  assert.throws(
    () => parseRoleProfileReport(body),
    (e: unknown) => e instanceof RoleProfileInputError && re.test(e.message),
  );

test("parseRoleProfileReport: body hợp lệ giữ nguyên, promptMd nguyên văn", () => {
  const r = parseRoleProfileReport(valid());
  assert.deepEqual(r, { ...valid(), promptVersion: null });
});

test("parseRoleProfileReport: chuẩn hoá vai (pm = po), trim chuỗi, bỏ trùng tools, trường nullable bỏ trống → null", () => {
  const r = parseRoleProfileReport({
    promptMd: valid().promptMd,
    role: " PM ",
    agentName: " po ",
    model: " claude-sonnet ",
    tools: [" Read ", "Read", "Bash(npm test:*)", "mcp__browser__browser_click"],
    browser: true,
    limits: { maxTurns: 500, maxBudgetUsd: 100, runTimeoutMin: 240 },
    knowledgeSource: "file",
  });
  assert.equal(r.role, "po");
  assert.equal(r.agentName, "po");
  assert.equal(r.model, "claude-sonnet");
  assert.equal(r.effort, null);
  assert.equal(r.runnerVersion, null);
  assert.deepEqual(r.tools, ["Read", "Bash(npm test:*)", "mcp__browser__browser_click"]);
  assert.equal(r.browser, true);
  assert.deepEqual(r.limits, { maxTurns: 500, maxBudgetUsd: 100, runTimeoutMin: 240, dailyBudgetUsd: null });
  assert.equal(r.knowledgeSource, "file");
  assert.equal(parseRoleProfileReport({ ...valid(), effort: null, runnerVersion: "" }).runnerVersion, null);
  assert.deepEqual(parseRoleProfileReport({ ...valid(), tools: [] }).tools, []);
});

test("parseRoleProfileReport: không phải object / trường lạ → lỗi", () => {
  bad(null, /JSON object/);
  bad([], /JSON object/);
  bad("dev", /JSON object/);
  bad({ ...valid(), token: "x" }, /trường lạ "token"/);
  bad({ ...valid(), limits: { ...valid().limits, maxTokens: 1 } }, /limits: trường lạ "maxTokens"/);
});

test("parseRoleProfileReport: vai sai / thiếu → lỗi", () => {
  bad({ ...valid(), role: "boss" }, /role phải là một trong: po, dev, review, uiux, tester, research/);
  bad({ ...valid(), role: undefined }, /role/);
  bad({ ...valid(), role: 3 }, /role/);
});

test("parseRoleProfileReport: agentName / promptMd / model / effort / runnerVersion", () => {
  bad({ ...valid(), agentName: "dev 1" }, /agentName/);
  bad({ ...valid(), agentName: "dev/1" }, /agentName/);
  bad({ ...valid(), agentName: "a".repeat(ROLE_PROFILE_LIMITS.agentName + 1) }, /agentName/);
  bad({ ...valid(), agentName: "" }, /agentName/);
  bad({ ...valid(), promptMd: "  \n " }, /promptMd/);
  bad({ ...valid(), promptMd: 1 }, /promptMd/);
  bad({ ...valid(), promptMd: "x".repeat(ROLE_PROFILE_LIMITS.promptChars + 1) }, /promptMd.*100000/);
  bad({ ...valid(), model: "" }, /model/);
  bad({ ...valid(), model: "m".repeat(ROLE_PROFILE_LIMITS.model + 1) }, /model/);
  bad({ ...valid(), effort: "e".repeat(ROLE_PROFILE_LIMITS.effort + 1) }, /effort/);
  bad({ ...valid(), effort: 2 }, /effort/);
  bad({ ...valid(), runnerVersion: "v".repeat(ROLE_PROFILE_LIMITS.runnerVersion + 1) }, /runnerVersion/);
});

test("parseRoleProfileReport: tools — mảng chuỗi, ≤ 40 mục, mỗi mục ≤ 80 ký tự đúng bộ ký tự", () => {
  bad({ ...valid(), tools: "Read,Grep" }, /tools/);
  bad({ ...valid(), tools: ["Read", 1] }, /tools\[1\]/);
  bad({ ...valid(), tools: ["Read", " "] }, /tools\[1\]/);
  bad({ ...valid(), tools: ["Bash(rm -rf $HOME)"] }, /tools\[0\] có ký tự lạ/);
  bad({ ...valid(), tools: ["Read;curl"] }, /ký tự lạ/);
  // Luật quyền theo đường dẫn (Agent CSKH: đọc trong thư mục làm việc, chỉ sửa sổ ghi nhớ).
  assert.deepEqual(parseRoleProfileReport({ ...valid(), tools: ["Read(./**)", "Edit(./ghi-nho.md)", "Read(~/x)"] }).tools, ["Read(./**)", "Edit(./ghi-nho.md)", "Read(~/x)"]);
  bad({ ...valid(), tools: ["x".repeat(ROLE_PROFILE_LIMITS.tool + 1)] }, /tools\[0\]/);
  bad({ ...valid(), tools: Array.from({ length: ROLE_PROFILE_LIMITS.tools + 1 }, (_, i) => `t${i}`) }, /tối đa 40/);
  // 41 mục nhưng trùng → còn 40, nhận.
  const forty = Array.from({ length: ROLE_PROFILE_LIMITS.tools }, (_, i) => `t${i}`);
  assert.equal(parseRoleProfileReport({ ...valid(), tools: [...forty, "t0"] }).tools.length, 40);
});

test("parseRoleProfileReport: browser boolean, knowledgeSource os | file", () => {
  bad({ ...valid(), browser: "true" }, /browser/);
  bad({ ...valid(), browser: undefined }, /browser/);
  bad({ ...valid(), knowledgeSource: "db" }, /knowledgeSource/);
  bad({ ...valid(), knowledgeSource: undefined }, /knowledgeSource/);
});

test("parseRoleProfileReport: limits — số dương, maxTurns nguyên ≤ 500, budget ≤ 100, timeout ≤ 240, trần ngày dương hoặc null", () => {
  const lim = (patch: Record<string, unknown>) => ({ ...valid(), limits: { ...valid().limits, ...patch } });
  bad({ ...valid(), limits: null }, /limits/);
  bad({ ...valid(), limits: [] }, /limits/);
  bad(lim({ maxTurns: 0 }), /maxTurns/);
  bad(lim({ maxTurns: 1.5 }), /maxTurns phải là số nguyên/);
  bad(lim({ maxTurns: 501 }), /maxTurns tối đa 500/);
  bad(lim({ maxTurns: "80" }), /maxTurns/);
  bad(lim({ maxBudgetUsd: 0 }), /maxBudgetUsd/);
  bad(lim({ maxBudgetUsd: 100.01 }), /maxBudgetUsd tối đa 100/);
  bad(lim({ maxBudgetUsd: Number.POSITIVE_INFINITY }), /maxBudgetUsd/);
  bad(lim({ runTimeoutMin: -1 }), /runTimeoutMin/);
  bad(lim({ runTimeoutMin: 241 }), /runTimeoutMin tối đa 240/);
  bad(lim({ runTimeoutMin: undefined }), /runTimeoutMin/);
  bad(lim({ dailyBudgetUsd: 0 }), /dailyBudgetUsd/);
  bad(lim({ dailyBudgetUsd: -5 }), /dailyBudgetUsd/);
  assert.equal(parseRoleProfileReport(lim({ maxBudgetUsd: 0.5, dailyBudgetUsd: null })).limits.dailyBudgetUsd, null);
  assert.equal(parseRoleProfileReport(lim({ dailyBudgetUsd: 1000 })).limits.dailyBudgetUsd, 1000);
});

test("parseRoleProfileReport: có token / khoá ở promptMd hoặc trường chuỗi bất kỳ → lỗi, không nhắc lại giá trị", () => {
  const anthropicKey = ["sk", "ant", "a1b2c3d4e5f6g7h8i9j0k1l2m3"].join("-");
  const qmsToken = `qmsa_${"Z9".repeat(10)}`;
  const rejects = (body: unknown, field: RegExp) =>
    assert.throws(
      () => parseRoleProfileReport(body),
      (e: unknown) =>
        e instanceof RoleProfileInputError && field.test(e.message) && !e.message.includes(anthropicKey) && !e.message.includes(qmsToken),
    );
  rejects({ ...valid(), promptMd: `# Dev\nDùng key ${anthropicKey} khi gọi API.` }, /"promptMd" có vẻ chứa API key/);
  rejects({ ...valid(), promptMd: "Kết nối postgresql://bot:hunter22@10.0.0.1:5432/qms" }, /promptMd.*chuỗi kết nối/);
  rejects({ ...valid(), promptMd: "password = s3cretValue" }, /promptMd.*mật khẩu/);
  rejects({ ...valid(), runnerVersion: qmsToken }, /"runnerVersion" có vẻ chứa token agent QMS/);
  rejects({ ...valid(), model: anthropicKey }, /"model"/);
  rejects({ ...valid(), effort: "secret=abcdefgh" }, /"effort" có vẻ chứa mật khẩu/);
  rejects({ ...valid(), agentName: qmsToken }, /"agentName"/);
  rejects({ ...valid(), tools: ["Read", qmsToken] }, /"tools\[1\]"/);
  // Nhắc tới "mật khẩu" bằng lời thì vẫn nhận.
  assert.ok(parseRoleProfileReport({ ...valid(), promptMd: "Không bao giờ ghi mật khẩu hay token vào bình luận." }));
});

test("parseRoleProfileReport: promptVersion (bản file vai trò sửa trên OS đang dùng) — tuỳ chọn, chuỗi / số, thiếu = file gốc", () => {
  assert.equal(parseRoleProfileReport(valid()).promptVersion, null);
  assert.equal(parseRoleProfileReport({ ...valid(), promptVersion: null }).promptVersion, null);
  assert.equal(parseRoleProfileReport({ ...valid(), promptVersion: " abc123 " }).promptVersion, "abc123");
  assert.equal(parseRoleProfileReport({ ...valid(), promptVersion: 7 }).promptVersion, "7");
  for (const bad of [true, {}, "x".repeat(ROLE_PROFILE_LIMITS.promptVersion + 1), "có dấu cách"]) {
    assert.throws(() => parseRoleProfileReport({ ...valid(), promptVersion: bad }), RoleProfileInputError);
  }
});

test("roleLockError: vai của bot chốt theo lần báo đầu — báo vai khác bị từ chối (bot không tự nâng quyền PO / kiểm)", () => {
  assert.equal(roleLockError([], "dev"), null);
  assert.equal(roleLockError(["dev"], "dev"), null);
  assert.equal(roleLockError(["dev", "dev"], "dev"), null);
  assert.match(roleLockError(["tester"], "po") ?? "", /đã chốt vai "tester"/);
  assert.match(roleLockError(["dev"], "pm") ?? "", /đã chốt vai "dev"/);
});
