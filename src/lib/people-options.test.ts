// node:test — chạy: npx tsx --test src/lib/people-options.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { AGENT_GROUP, AGENT_SPACE_KEY, agentsForSpace, agentsLast, groupRuns, humansOnly, isFirstAgent, newAgentIds, spaceAllowsAgents, splitAgents, withAgentFlags, withAgentGroup } from "@/lib/people-options";

interface Person { id: string; name: string; isAgent?: boolean }
interface Opt { v: string; group?: string }

const AN: Person = { id: "u1", name: "An" };
const BOT_PO: Person = { id: "b1", name: "Agent PO", isAgent: true };
const BINH: Person = { id: "u2", name: "Bình", isAgent: false };
const BOT_DEV: Person = { id: "b2", name: "Agent Dev", isAgent: true };

test("humansOnly: bỏ bot (isAgent), giữ người (kể cả không có cờ), giữ thứ tự, không sửa mảng gốc", () => {
  const people = [BOT_PO, AN, BINH, BOT_DEV];
  assert.deepEqual(humansOnly(people), [AN, BINH]);
  assert.deepEqual(people, [BOT_PO, AN, BINH, BOT_DEV]);
  assert.deepEqual(humansOnly([]), []);
});

test("splitAgents / agentsLast: người trước, bot sau, giữ thứ tự trong từng nhóm", () => {
  assert.deepEqual(splitAgents([BOT_PO, AN, BOT_DEV, BINH]), { humans: [AN, BINH], agents: [BOT_PO, BOT_DEV] });
  // Người đang chọn chèn cuối danh sách (withCurrentPerson / ADMIN không là thành viên) vẫn đứng trước nhóm Agent.
  assert.deepEqual(agentsLast([AN, BOT_PO, BOT_DEV, BINH]), [AN, BINH, BOT_PO, BOT_DEV]);
  assert.deepEqual(agentsLast([AN, BINH]), [AN, BINH]);
});

test("isFirstAgent: chỉ đúng ở bot đầu tiên (dropdown tự dựng vẽ 1 tiêu đề \"Agent\")", () => {
  const list = agentsLast([AN, BOT_PO, BINH, BOT_DEV]); // An, Bình, Agent PO, Agent Dev
  assert.deepEqual(list.map((_, i) => isFirstAgent(list, i)), [false, false, true, false]);
  // Chỉ có bot (vd đang tìm "agent") → tiêu đề ngay dòng đầu.
  assert.equal(isFirstAgent([BOT_PO, BOT_DEV], 0), true);
  assert.equal(isFirstAgent([AN, BINH], 1), false);
  assert.equal(isFirstAgent([], 0), false);
});

test("withAgentGroup: lựa chọn của bot có group \"Agent\", của người không có group; bot xếp cuối", () => {
  const options = withAgentGroup([BOT_PO, AN, BINH], (p) => ({ value: p.id, label: p.name }));
  assert.deepEqual(options, [
    { value: "u1", label: "An" },
    { value: "u2", label: "Bình" },
    { value: "b1", label: "Agent PO", group: AGENT_GROUP },
  ]);
  assert.equal(AGENT_GROUP, "Agent");
  // Không có bot → y như map thường (không thêm khoá group).
  assert.deepEqual(withAgentGroup([AN], (p) => ({ value: p.id })), [{ value: "u1" }]);
});

test("withAgentFlags: đánh dấu bot theo danh sách thành viên (người lọc lấy từ việc không kèm cờ)", () => {
  const fromItems = [{ id: "b1", name: "Agent PO" }, { id: "u1", name: "An" }, { id: "x", name: "Đã rời space" }];
  assert.deepEqual(withAgentFlags(fromItems, [AN, BOT_PO]), [
    { id: "b1", name: "Agent PO", isAgent: true },
    { id: "u1", name: "An", isAgent: false },
    { id: "x", name: "Đã rời space", isAgent: false },
  ]);
});

test("groupRuns: chia các lựa chọn liền nhau cùng nhóm, giữ chỉ số gốc (điều hướng bàn phím không đổi)", () => {
  const options: Opt[] = [{ v: "none" }, { v: "u1" }, { v: "b1", group: "Agent" }, { v: "b2", group: "Agent" }];
  assert.deepEqual(groupRuns(options), [
    { group: undefined, items: [{ item: options[0], index: 0 }, { item: options[1], index: 1 }] },
    { group: "Agent", items: [{ item: options[2], index: 2 }, { item: options[3], index: 3 }] },
  ]);
  // Không lựa chọn nào có nhóm → 1 đoạn duy nhất (hiển thị y như cũ).
  assert.deepEqual(groupRuns<Opt>([{ v: "a" }, { v: "b" }]), [{ group: undefined, items: [{ item: { v: "a" }, index: 0 }, { item: { v: "b" }, index: 1 }] }]);
  // Tìm kiếm chỉ còn bot → chỉ đoạn nhóm; không còn lựa chọn → không đoạn nào (không hiện tiêu đề nhóm rỗng).
  assert.deepEqual(groupRuns<Opt>([{ v: "b1", group: "Agent" }]), [{ group: "Agent", items: [{ item: { v: "b1", group: "Agent" }, index: 0 }] }]);
  assert.deepEqual(groupRuns<Opt>([]), []);
});

test("OGS-145 — Agent chỉ chọn được ở space mã OGS (AC8)", () => {
  assert.equal(AGENT_SPACE_KEY, "OGS");
  assert.equal(spaceAllowsAgents("OGS"), true);
  assert.equal(spaceAllowsAgents("ogs"), true);
  assert.equal(spaceAllowsAgents("CRM"), false);
  assert.equal(spaceAllowsAgents("OGSX"), false);
  assert.equal(spaceAllowsAgents(null), false);
  const people = [AN, BOT_PO, BINH];
  assert.deepEqual(agentsForSpace(people, true), people);
  assert.deepEqual(agentsForSpace(people, false), [AN, BINH]);
});

test("OGS-145 — space khác: Agent đã gán giữ / gỡ được, chỉ chặn Agent MỚI (AC9)", () => {
  const agents = new Set(["b1", "b2"]);
  assert.deepEqual(newAgentIds(["u1", "b1"], ["b1"], agents), []);
  assert.deepEqual(newAgentIds(["u1"], ["b1"], agents), []);
  assert.deepEqual(newAgentIds(["u1", "b2"], ["b1"], agents), ["b2"]);
  assert.deepEqual(newAgentIds(["b2", "b2"], [], agents), ["b2"]);
});
