// node:test — chạy: npx tsx --test src/lib/url-state-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalSearch, firstParam, isCodeLike, listOf, mergeSearch, oneOf, pageParam, toParams, type UrlCodec } from "@/lib/url-state-model";

interface Demo {
  status: "all" | "open" | "done";
  sort: "new" | "old";
  page: number;
}

const codec: UrlCodec<Demo> = {
  keys: ["status", "sort", "page"],
  parse: (p) => ({
    status: oneOf(firstParam(p, "status"), ["all", "open", "done"] as const, "all"),
    sort: oneOf(firstParam(p, "sort"), ["new", "old"] as const, "new"),
    page: pageParam(firstParam(p, "page")),
  }),
  write: (s) => {
    const p = new URLSearchParams();
    if (s.status !== "all") p.set("status", s.status);
    if (s.sort !== "new") p.set("sort", s.sort);
    if (s.page > 1) p.set("page", String(s.page));
    return p;
  },
};

test("mergeSearch: giữ tham số của khu khác, thay phần của bộ lọc, bỏ giá trị mặc định", () => {
  assert.equal(mergeSearch("?view=tasks&status=open", codec, { status: "done", sort: "old", page: 3 }), "?view=tasks&status=done&sort=old&page=3");
  assert.equal(mergeSearch("?view=tasks&status=open", codec, { status: "all", sort: "new", page: 1 }), "?view=tasks");
  assert.equal(mergeSearch("", codec, { status: "all", sort: "new", page: 1 }), "");
});

test("canonicalSearch: tham số sai / lạ bỏ qua, dùng mặc định (không báo lỗi)", () => {
  assert.equal(canonicalSearch(codec, "?status=xyz&sort=old&page=-2&evil=<script>"), "sort=old");
  assert.equal(canonicalSearch(codec, "status=open&page=2"), "status=open&page=2");
  assert.equal(canonicalSearch(codec, null), "");
});

test("listOf / pageParam / isCodeLike", () => {
  assert.deepEqual(listOf("a,b,a,zz, b", ["a", "b"] as const), ["a", "b"]);
  assert.equal(pageParam("0"), 1);
  assert.equal(pageParam("12"), 12);
  assert.equal(pageParam("1e3"), 1);
  assert.equal(isCodeLike("cmabc123xyz"), true);
  assert.equal(isCodeLike("Nguyễn Văn A"), false);
  assert.equal(isCodeLike("a@b.com"), false);
  assert.equal(toParams("?a=1").get("a"), "1");
});
