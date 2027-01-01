// node:test — chạy: node --import tsx --test src/lib/users/system-accounts-model.test.ts
// OGS-421: Bot / tài khoản dịch vụ tách khỏi Người dùng; 5 Bot có người phụ trách "Admin OS", mục đích, phạm vi ghi cố định.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIXED_BOT_ROLES, isSystemAccount, sortSystemAccounts, splitAccounts, systemAccountProfile } from "./system-accounts-model";
import vi from "../../../messages/vi.json";
import en from "../../../messages/en.json";

const read = (rel: string) => readFileSync(join(process.cwd(), rel), "utf8");

test("tài khoản hệ thống: bot (SYSTEM / có token agent) hoặc username hệ thống; người thường thì không", () => {
  assert.equal(isSystemAccount({ role: "SYSTEM" }), true);
  assert.equal(isSystemAccount({ role: "ADMIN", isAgent: true }), true);
  assert.equal(isSystemAccount({ role: "ADMIN", systemUsername: true }), true);
  assert.equal(isSystemAccount({ role: "DEV" }), false);
});

test("AC5: tách danh sách — Bot không nằm ở Người dùng", () => {
  const rows = [
    { id: "a", isSystemAccount: false },
    { id: "bot", isSystemAccount: true },
    { id: "b" },
  ];
  const { people, system } = splitAccounts(rows);
  assert.deepEqual(
    people.map((r) => r.id),
    ["a", "b"],
  );
  assert.deepEqual(
    system.map((r) => r.id),
    ["bot"],
  );
});

test("5 Bot có người phụ trách Admin OS + mục đích / phạm vi ở vi và en; tài khoản khác Chưa có dữ liệu", () => {
  assert.deepEqual([...FIXED_BOT_ROLES], ["po", "dev", "review", "uiux", "tester"]);
  type Bots = Record<string, { purpose: string; scope: string }>;
  const viBots = (vi as unknown as { components: { users: { systemAccounts: { bot: Bots } } } }).components.users.systemAccounts.bot;
  const enBots = (en as unknown as { components: { users: { systemAccounts: { bot: Bots } } } }).components.users.systemAccounts.bot;
  for (const role of FIXED_BOT_ROLES) {
    assert.deepEqual(systemAccountProfile(role), { owner: "adminOs", profileKey: role });
    assert.ok(viBots[role]?.purpose && viBots[role]?.scope, role);
    assert.ok(enBots[role]?.purpose && enBots[role]?.scope, role);
  }
  assert.deepEqual(systemAccountProfile("research"), { owner: null, profileKey: null });
  assert.deepEqual(systemAccountProfile(null), { owner: null, profileKey: null });
});

test("thứ tự: 5 Bot theo vai, rồi bot khác, rồi tài khoản dịch vụ", () => {
  const sorted = sortSystemAccounts([
    { name: "admin", botRole: null, isAgent: false },
    { name: "Agent Tester", botRole: "tester", isAgent: true },
    { name: "Trợ lý", botRole: null, isAgent: true },
    { name: "Agent PO", botRole: "po", isAgent: true },
  ]);
  assert.deepEqual(
    sorted.map((r) => r.name),
    ["Agent PO", "Agent Tester", "Trợ lý", "admin"],
  );
});

test("AC5: không lấy / trả token, secret ở màn Tài khoản hệ thống, bộ nạp dữ liệu và danh sách người dùng", () => {
  for (const file of [
    "src/components/users/system-accounts.tsx",
    "src/lib/users/user-management-page-data.ts",
    "src/lib/users/agent-last-seen.ts",
    "src/app/(dashboard)/hr/accounts/system/page.tsx",
  ]) {
    const src = read(file);
    assert.doesNotMatch(src, /tokenHash|\bsecret\s*:|token:\s*true/, file);
  }
  // Bot chỉ lấy thời điểm dùng token.
  assert.match(read("src/lib/users/agent-last-seen.ts"), /agentTokens: \{ where: liveToken, select: \{ lastUsedAt: true \} \}/);
});
