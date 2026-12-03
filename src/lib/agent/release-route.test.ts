import { test } from "node:test";
import assert from "node:assert/strict";
import { handleReleased, type ReleaseRouteDeps } from "./release-route";
import { doneAfterRelease, releasableBy, type MergeRow } from "./release-model";
import type { ReleaseInput } from "./release-model";

const SECRET = "x".repeat(40);
const NOW = new Date(Date.UTC(2026, 10, 20, 10));

/** Giả lập DB: 1 việc ai:xong có lần gộp arena-qms; release đánh dấu + Done như lib/agent/release.ts. */
function fakeDb() {
  const item = { status: "IN_PROGRESS", aiState: "ai:xong", merges: [{ repoKey: "arena-qms", mergedAt: new Date(Date.UTC(2026, 10, 20, 8)), releasedAt: null }] as MergeRow[] };
  let doneCount = 0;
  const deps: ReleaseRouteDeps<{ done: string[] }> = {
    secret: SECRET,
    repoExists: async (key) => key === "arena-qms",
    release: async ({ repo, releasedAt }: ReleaseInput) => {
      const hit = new Set(releasableBy(item.merges, repo, releasedAt));
      item.merges = item.merges.map((m) => (hit.has(m) ? { ...m, releasedAt } : m));
      if (doneAfterRelease(item)) {
        item.status = "DONE";
        doneCount += 1;
        return { done: ["EXC-1"] };
      }
      return { done: [] };
    },
    now: () => NOW,
  };
  return { deps, item, doneCount: () => doneCount };
}

const body = JSON.stringify({ repo: "arena-qms", ref: "abc1234", releasedAt: new Date(Date.UTC(2026, 10, 20, 9)).toISOString() });

test("token sai / thiếu / secret chưa cấu hình → 401, không ghi gì", async () => {
  const { deps, doneCount } = fakeDb();
  assert.equal((await handleReleased(null, body, deps)).status, 401);
  assert.equal((await handleReleased("Bearer sai", body, deps)).status, 401);
  assert.equal((await handleReleased(`Bearer ${SECRET}`, body, { ...deps, secret: undefined })).status, 401);
  assert.equal(doneCount(), 0);
});

test("repo lạ / body sai → 400", async () => {
  const { deps } = fakeDb();
  const auth = `Bearer ${SECRET}`;
  assert.equal((await handleReleased(auth, JSON.stringify({ repo: "khong-co" }), deps)).status, 400);
  assert.equal((await handleReleased(auth, "{", deps)).status, 400);
  assert.equal((await handleReleased(auth, JSON.stringify({ ref: "x" }), deps)).status, 400);
  assert.equal((await handleReleased(auth, "x".repeat(5000), deps)).status, 413);
});

test("gọi đúng → 200 + Done; gọi lặp không Done lần 2", async () => {
  const { deps, item, doneCount } = fakeDb();
  const auth = `Bearer ${SECRET}`;
  const first = await handleReleased(auth, body, deps);
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, { ok: true, done: ["EXC-1"] });
  assert.equal(item.status, "DONE");
  const again = await handleReleased(auth, body, deps);
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, { ok: true, done: [] });
  assert.equal(doneCount(), 1);
});

test("mốc trước lúc gộp → không phát hành việc đó", async () => {
  const { deps, item } = fakeDb();
  const early = JSON.stringify({ repo: "arena-qms", releasedAt: new Date(Date.UTC(2026, 10, 20, 7)).toISOString() });
  const reply = await handleReleased(`Bearer ${SECRET}`, early, deps);
  assert.equal(reply.status, 200);
  assert.equal(item.status, "IN_PROGRESS");
  assert.equal(item.merges[0].releasedAt, null);
});

test("lỗi ghi → 500", async () => {
  const { deps } = fakeDb();
  const original = console.error;
  console.error = () => undefined;
  try {
    const reply = await handleReleased(`Bearer ${SECRET}`, body, { ...deps, release: async () => { throw new Error("db"); } });
    assert.equal(reply.status, 500);
  } finally {
    console.error = original;
  }
});
