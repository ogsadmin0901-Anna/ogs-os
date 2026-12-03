import { test } from "node:test";
import assert from "node:assert/strict";
import {
  allReleased,
  doneAfterRelease,
  groupPendingByRepo,
  holdsForRelease,
  isMergeSuccess,
  manualCutoff,
  mergeRepoKeys,
  parseReleaseBody,
  releasableBy,
  releasedHistoryText,
  shortRef,
  type MergeRow,
} from "./release-model";
import { bearerToken, opsTokenMatches } from "./release-route";

const at = (h: number, m = 0) => new Date(Date.UTC(2026, 10, 20, h, m));
const merge = (repoKey: string, mergedH: number, releasedAt: Date | null = null): MergeRow => ({ repoKey, mergedAt: at(mergedH), releasedAt });

test("releasableBy: chỉ lần gộp cùng repo, chưa phát hành, gộp trước / đúng mốc", () => {
  const rows = [merge("arena-qms", 1), merge("arena-qms", 3), merge("arena-qms", 2), merge("arena-app", 1), merge("arena-qms", 0, at(0, 30))];
  const hit = releasableBy(rows, "arena-qms", at(2));
  assert.deepEqual(hit.map((r) => r.mergedAt.getUTCHours()).sort(), [1, 2]);
  assert.equal(releasableBy(rows, "arena-qms", at(0, 59)).length, 0);
  assert.equal(releasableBy(rows, "khac", at(9)).length, 0);
});

test("allReleased / holdsForRelease: mọi repo phát hành mới Done; không lần gộp → không giữ", () => {
  assert.equal(allReleased([]), false);
  assert.equal(holdsForRelease([]), false);
  const one = [merge("a", 1, at(2)), merge("b", 1)];
  assert.equal(allReleased(one), false);
  assert.equal(holdsForRelease(one), true);
  const both = [merge("a", 1, at(2)), merge("b", 1, at(3))];
  assert.equal(allReleased(both), true);
  assert.equal(holdsForRelease(both), false);
});

test("doneAfterRelease: cần ai:xong + chưa DONE + phát hành hết", () => {
  const released = [merge("a", 1, at(2))];
  assert.equal(doneAfterRelease({ status: "IN_PROGRESS", aiState: "ai:xong", merges: released }), true);
  // Phát hành trước khi tới ai:xong (còn bước người "Deploy dev") → chưa Done.
  assert.equal(doneAfterRelease({ status: "IN_PROGRESS", aiState: "ai:cho-nguoi", merges: released }), false);
  // Gọi lặp: đã DONE → không Done lần 2.
  assert.equal(doneAfterRelease({ status: "DONE", aiState: "ai:xong", merges: released }), false);
  assert.equal(doneAfterRelease({ status: "IN_PROGRESS", aiState: "ai:xong", merges: [merge("a", 1, at(2)), merge("b", 1)] }), false);
});

test("2 repo: phát hành repo 1 → vẫn chờ; phát hành repo 2 → Done", () => {
  let rows = [merge("arena-qms", 1), merge("arena-app", 1)];
  const mark = (repo: string, cutoff: Date) => {
    const hit = new Set(releasableBy(rows, repo, cutoff));
    rows = rows.map((r) => (hit.has(r) ? { ...r, releasedAt: cutoff } : r));
  };
  mark("arena-qms", at(5));
  assert.equal(doneAfterRelease({ status: "IN_PROGRESS", aiState: "ai:xong", merges: rows }), false);
  mark("arena-app", at(6));
  assert.equal(doneAfterRelease({ status: "IN_PROGRESS", aiState: "ai:xong", merges: rows }), true);
});

test("parseReleaseBody: repo bắt buộc đúng dạng key; ref tuỳ chọn; mốc mặc định = now", () => {
  const now = at(10);
  assert.deepEqual(parseReleaseBody({ repo: "arena-qms" }, now), { ok: true, value: { repo: "arena-qms", ref: null, releasedAt: now } });
  const ok = parseReleaseBody({ repo: " Arena-QMS ", ref: "abc1234", releasedAt: at(9).toISOString() }, now);
  assert.deepEqual(ok, { ok: true, value: { repo: "arena-qms", ref: "abc1234", releasedAt: at(9) } });
  for (const bad of [null, [], "x", {}, { repo: "" }, { repo: "a b" }, { repo: 1 }, { repo: "a", ref: 5 }, { repo: "a", extra: 1 }]) {
    assert.equal(parseReleaseBody(bad, now).ok, false, JSON.stringify(bad));
  }
  assert.equal(parseReleaseBody({ repo: "a", ref: "x".repeat(101) }, now).ok, false);
  assert.equal(parseReleaseBody({ repo: "a", ref: "a\nb" }, now).ok, false);
  assert.equal(parseReleaseBody({ repo: "a", releasedAt: "hôm qua" }, now).ok, false);
  assert.equal(parseReleaseBody({ repo: "a", releasedAt: at(11).toISOString() }, now).ok, false);
  assert.equal(parseReleaseBody({ repo: "a", releasedAt: new Date(now.getTime() - 8 * 86_400_000).toISOString() }, now).ok, false);
  assert.equal(parseReleaseBody({ repo: "a", releasedAt: at(10, 5).toISOString() }, now).ok, true);
});

test("bearerToken + opsTokenMatches: so hằng thời gian, secret chưa cấu hình → luôn sai", () => {
  assert.equal(bearerToken("Bearer abc"), "abc");
  assert.equal(bearerToken("bearer   abc  "), "abc");
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken(null), null);
  const secret = "s".repeat(32);
  assert.equal(opsTokenMatches(secret, secret), true);
  assert.equal(opsTokenMatches(secret, `${secret}x`), false);
  assert.equal(opsTokenMatches(secret, "t".repeat(32)), false);
  assert.equal(opsTokenMatches(secret, null), false);
  assert.equal(opsTokenMatches(undefined, secret), false);
  assert.equal(opsTokenMatches("ngan", "ngan"), false);
});

test("lịch sử + mã commit ngắn", () => {
  assert.equal(shortRef("0123456789abcdef0123456789abcdef01234567"), "0123456");
  assert.equal(shortRef("v1.2.0"), "v1.2.0");
  assert.equal(releasedHistoryText([{ repoKey: "arena-qms", ref: "0123456789abcdef" }, { repoKey: "arena-app", ref: null }]), "Đã phát hành — arena-qms 0123456, arena-app");
});

test("mergeRepoKeys bỏ trùng giữ thứ tự", () => {
  assert.deepEqual(mergeRepoKeys(["b", "a", "b"]), ["b", "a"]);
});

test("groupPendingByRepo: nhóm theo repo, mới gộp trước, tên repo + lần phát hành cuối", () => {
  const item = (id: string, repoKey: string, h: number) => ({ workItemId: id, code: id, title: id, spaceId: "s", mergedAt: at(h), aiState: "ai:xong", status: "IN_PROGRESS", repoKey });
  const groups = groupPendingByRepo(
    [item("1", "zz", 1), item("2", "arena-qms", 1), item("3", "arena-qms", 3)],
    new Map([["arena-qms", "Ogs OS"]]),
    new Map([["arena-qms", { releasedAt: at(0), ref: "abc", source: "deploy" }]]),
  );
  assert.deepEqual(groups.map((g) => g.repoKey), ["arena-qms", "zz"]);
  assert.deepEqual(groups[0].items.map((i) => i.workItemId), ["3", "2"]);
  assert.equal(groups[0].repoName, "Ogs OS");
  assert.equal(groups[0].lastRelease?.ref, "abc");
  assert.equal(groups[1].lastRelease, null);
});

test("manualCutoff: tất cả → now; tới 1 việc → mergedAt của việc đó; việc lạ → null", () => {
  const items = [{ workItemId: "a", mergedAt: at(1) }, { workItemId: "b", mergedAt: at(3) }];
  assert.deepEqual(manualCutoff(items, null, at(9)), at(9));
  assert.deepEqual(manualCutoff(items, "a", at(9)), at(1));
  assert.equal(manualCutoff(items, "x", at(9)), null);
});

test("isMergeSuccess: chỉ Đang gộp → Xong / bước người sau gộp", () => {
  assert.equal(isMergeSuccess("ai:dang-gop", "ai:xong"), true);
  assert.equal(isMergeSuccess("ai:dang-gop", "ai:cho-nguoi"), true);
  assert.equal(isMergeSuccess("ai:dang-gop", "ai:dang-code"), false);
  assert.equal(isMergeSuccess("ai:dang-gop", "ai:cho-duyet-code"), false);
  assert.equal(isMergeSuccess("ai:dang-gop", "ai:can-nguoi"), false);
  assert.equal(isMergeSuccess("ai:cho-test", "ai:xong"), false);
  assert.equal(isMergeSuccess(null, "ai:xong"), false);
});
