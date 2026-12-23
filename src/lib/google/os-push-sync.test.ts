// node:test — chạy: npx tsx --test src/lib/google/os-push-sync.test.ts
// OGS-217 — đẩy OS → Google với Google Calendar GIẢ (lịch trong bộ nhớ) + kho liên kết giả.
import { test } from "node:test";
import assert from "node:assert/strict";
import { runPushJobs, type PushDeps, type PushJob } from "@/lib/google/os-push-sync";
import type { PushLink, PushRef, TaskPushSource } from "@/lib/google/os-push-model";

interface FakeEvent {
  owner: string;
  body: Record<string, unknown>;
}

/** Google giả: mỗi token = 1 người; `events` = mọi sự kiện trên mọi lịch. */
function fakeWorld(opts: { tokens?: Record<string, string | null>; failInsert?: boolean } = {}) {
  const events = new Map<string, FakeEvent>();
  const links: (PushLink & { ref: PushRef })[] = [];
  const errors: string[] = [];
  let seq = 0;
  const tokens = opts.tokens ?? { u1: "t-u1", u2: "t-u2" };
  const ownerOf = (token: string) => Object.entries(tokens).find(([, t]) => t === token)?.[0] ?? "?";
  const deps: PushDeps = {
    token: async (userId) => tokens[userId] ?? null,
    hash: (summary) => summary,
    onError: (message) => errors.push(message),
    google: {
      async insert(token, body) {
        if (opts.failInsert) throw new Error("Google Calendar 503");
        const id = `ev${++seq}`;
        events.set(id, { owner: ownerOf(token), body });
        return id;
      },
      async replace(token, eventId, body) {
        const found = events.get(eventId);
        if (!found || found.owner !== ownerOf(token)) return false;
        events.set(eventId, { owner: found.owner, body });
        return true;
      },
      async remove(token, eventId) {
        const found = events.get(eventId);
        if (found && found.owner === ownerOf(token)) events.delete(eventId);
      },
    },
    store: {
      async createLink({ ref, ownerId, eventId, hash }) {
        if (links.some((l) => l.ref.kind === ref.kind && l.ref.id === ref.id && l.ownerId === ownerId)) return "duplicate";
        links.push({ id: `l${++seq}`, ref, ownerId, eventId, hash });
        return "created";
      },
      async updateHash(linkId, hash) {
        const found = links.find((l) => l.id === linkId);
        if (found) found.hash = hash;
      },
      async deleteLink(linkId) {
        const at = links.findIndex((l) => l.id === linkId);
        if (at >= 0) links.splice(at, 1);
      },
    },
  };
  const linksOf = (ref: PushRef): PushLink[] =>
    links.filter((l) => l.ref.kind === ref.kind && l.ref.id === ref.id).map((l) => ({ id: l.id, ownerId: l.ownerId, eventId: l.eventId, hash: l.hash }));
  const run = (source: TaskPushSource | null, ref: PushRef = { kind: "work_item", id: "w1" }, onlyOwner?: string) => {
    const job: PushJob = { ref, source, links: linksOf(ref) };
    return runPushJobs([job], new Set(Object.keys(tokens).filter((u) => tokens[u])), deps, onlyOwner);
  };
  return { events, links, errors, run };
}

const TASK: TaskPushSource = {
  kind: "work_item",
  id: "w1",
  title: "Gửi báo giá",
  status: "TODO",
  assigneeId: "u1",
  deadline: new Date("2026-12-24T00:00:00.000Z"),
  deadlineAt: null,
  active: true,
  hidden: false,
  url: "https://os.ogs.vn/spaces/s1/work-items/w1",
};

const onCalendar = (world: ReturnType<typeof fakeWorld>, owner: string) => [...world.events.values()].filter((e) => e.owner === owner);

test("AC1: tạo việc có hạn → lịch Google của PIC có sự kiện đúng ngày; lưu lại không tạo trùng", async () => {
  const world = fakeWorld();
  await world.run(TASK);
  await world.run(TASK);
  const mine = onCalendar(world, "u1");
  assert.equal(mine.length, 1);
  assert.deepEqual(mine[0].body.start, { date: "2026-12-24" });
  assert.equal(world.links.length, 1);
});

test("AC2: đổi hạn → sự kiện đổi theo; đổi PIC → chuyển sang lịch người mới", async () => {
  const world = fakeWorld();
  await world.run(TASK);
  await world.run({ ...TASK, deadlineAt: new Date("2026-12-26T03:00:00.000Z"), deadline: new Date("2026-12-26T00:00:00.000Z") });
  assert.deepEqual(onCalendar(world, "u1")[0].body.end, { dateTime: "2026-12-26T03:00:00.000Z", timeZone: "Asia/Ho_Chi_Minh" });
  await world.run({ ...TASK, assigneeId: "u2" });
  assert.equal(onCalendar(world, "u1").length, 0);
  assert.equal(onCalendar(world, "u2").length, 1);
  assert.deepEqual(world.links.map((l) => l.ownerId), ["u2"]);
});

test("AC3: Xong / Huỷ / xoá việc → sự kiện bị xoá; sự kiện tự tạo bên Google không bị đụng", async () => {
  for (const next of [{ ...TASK, status: "DONE" }, { ...TASK, status: "CANCELLED" }, null]) {
    const world = fakeWorld();
    world.events.set("own", { owner: "u1", body: { summary: "Sinh nhật" } });
    await world.run(TASK);
    await world.run(next);
    assert.deepEqual([...world.events.keys()], ["own"]);
    assert.equal(world.links.length, 0);
  }
});

test("mở lại việc còn hạn → tạo lại sự kiện", async () => {
  const world = fakeWorld();
  await world.run(TASK);
  await world.run({ ...TASK, status: "DONE" });
  await world.run({ ...TASK, status: "IN_PROGRESS" });
  assert.equal(onCalendar(world, "u1").length, 1);
});

test("AC4: Google lỗi → không ném lỗi (việc vẫn lưu), chỉ ghi log; lần sau Google ổn thì vá", async () => {
  const broken = fakeWorld({ failInsert: true });
  await assert.doesNotReject(broken.run(TASK));
  assert.equal(broken.links.length, 0);
  assert.match(broken.errors[0], /create work_item:w1/);
});

test("sự kiện đã bị xoá bên Google (404) → bỏ liên kết; lần rà sau tạo lại", async () => {
  const world = fakeWorld();
  await world.run(TASK);
  world.events.clear();
  await world.run({ ...TASK, title: "Gửi báo giá (bản 2)" });
  assert.equal(world.links.length, 0);
  await world.run({ ...TASK, title: "Gửi báo giá (bản 2)" });
  assert.equal(onCalendar(world, "u1")[0].body.summary, "Gửi báo giá (bản 2)");
});

test("PIC chưa kết nối → không ghi gì; PIC ngắt kết nối → giữ sự kiện đã đẩy, ngừng cập nhật", async () => {
  const notConnected = fakeWorld({ tokens: { u2: "t-u2" } });
  await notConnected.run(TASK);
  assert.equal(notConnected.events.size, 0);

  const world = fakeWorld({ tokens: { u1: "t-u1" } });
  await world.run(TASK);
  const later = fakeWorld({ tokens: { u1: null } });
  later.events.set("ev1", world.events.get("ev1")!);
  later.links.push(...world.links);
  await later.run({ ...TASK, status: "DONE" });
  assert.equal(later.events.size, 1);
  assert.equal(later.links.length, 1);
});

test("AC7: việc Riêng tư → \"Bận (OS)\" bên Google", async () => {
  const world = fakeWorld();
  await world.run({ ...TASK, hidden: true });
  assert.equal(onCalendar(world, "u1")[0].body.summary, "Bận (OS)");
});

test("hai lượt tạo cùng lúc → chỉ giữ 1 sự kiện", async () => {
  const world = fakeWorld();
  // Cả 2 lượt đều đọc "chưa có liên kết" trước khi lượt kia ghi.
  await Promise.all([world.run(TASK), world.run(TASK)]);
  assert.equal(world.links.length, 1);
  assert.equal(onCalendar(world, "u1").length, 1);
});
