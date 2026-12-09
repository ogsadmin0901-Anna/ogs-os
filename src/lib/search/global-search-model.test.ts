import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canSearch,
  customerHref,
  dealHref,
  flattenSearchHits,
  isExactCodeMatch,
  normalizeSearchQuery,
  orderSearchGroups,
  parseSearchTaskKey,
  projectHref,
  rankSearchHits,
  searchGroupCountText,
  SEARCH_QUERY_MAX,
  workItemHref,
  type SearchGroup,
  type SearchHit,
} from "./global-search-model";

const hit = (id: string, title: string, exact = false): SearchHit => ({ id, title, code: null, oldCode: null, meta: null, href: `/x/${id}`, exact });
const group = (key: SearchGroup["key"], hits: SearchHit[], total = hits.length): SearchGroup => ({ key, label: key, total, hits });

test("normalizeSearchQuery: bỏ khoảng trắng thừa, cắt độ dài, không phải chuỗi → rỗng", () => {
  assert.equal(normalizeSearchQuery("  Công   ty  ABC "), "Công ty ABC");
  assert.equal(normalizeSearchQuery(undefined), "");
  assert.equal(normalizeSearchQuery(42), "");
  assert.equal(normalizeSearchQuery("a".repeat(500)).length, SEARCH_QUERY_MAX);
});

test("canSearch: từ 2 ký tự (sau khi bỏ khoảng trắng) mới tìm", () => {
  assert.equal(canSearch(""), false);
  assert.equal(canSearch(" a "), false);
  assert.equal(canSearch("ab"), true);
  assert.equal(canSearch("  KH "), true);
});

test("parseSearchTaskKey: nhận khoá task theo space", () => {
  assert.deepEqual(parseSearchTaskKey("OGS-55"), { key: "OGS", number: 55 });
  assert.deepEqual(parseSearchTaskKey("ogs 55"), { key: "OGS", number: 55 });
  assert.equal(parseSearchTaskKey("CUS001"), null);
  assert.equal(parseSearchTaskKey("Công ty"), null);
});

test("isExactCodeMatch: đúng mã CUS / DEAL / Mã cũ / OGS-…, không phân biệt hoa thường", () => {
  assert.equal(isExactCodeMatch("cus001", ["CUS001", "KH000123"]), true);
  assert.equal(isExactCodeMatch("KH000123", ["CUS001", "KH000123"]), true);
  assert.equal(isExactCodeMatch("DEAL001", ["DEAL001"]), true);
  assert.equal(isExactCodeMatch("ogs 55", ["OGS-55"]), true);
  assert.equal(isExactCodeMatch("OGS-5", ["OGS-55"]), false);
  assert.equal(isExactCodeMatch("CUS00", ["CUS001"]), false);
  assert.equal(isExactCodeMatch("CUS001", [null, undefined, ""]), false);
  assert.equal(isExactCodeMatch("", ["CUS001"]), false);
});

test("rankSearchHits: đúng mã lên đầu, rồi tên trùng, tên bắt đầu bằng từ khoá, giữ thứ tự còn lại", () => {
  const ranked = rankSearchHits(
    [hit("1", "Công ty An Phát"), hit("2", "An Bình"), hit("3", "an"), hit("4", "Khách mã đúng", true), hit("5", "Bình An")],
    "an",
  );
  assert.deepEqual(ranked.map((h) => h.id), ["4", "3", "2", "1", "5"]);
});

test("rankSearchHits: bỏ dòng trùng id và cắt còn tối đa 5 dòng", () => {
  const hits = [hit("a", "x1", true), ...Array.from({ length: 8 }, (_, i) => hit(String(i), `x${i}`)), hit("a", "x1", true)];
  const ranked = rankSearchHits(hits, "x");
  assert.equal(ranked.length, 5);
  assert.equal(ranked[0].id, "a");
  assert.equal(new Set(ranked.map((h) => h.id)).size, 5);
  assert.equal(rankSearchHits(hits, "x", 2).length, 2);
});

test("orderSearchGroups: bỏ nhóm trống, nhóm có dòng đúng mã đứng đầu, còn lại Khách · Deal · Dự án · Task", () => {
  const groups = [group("task", [hit("t", "t")]), group("project", []), group("deal", [hit("d", "d", true)]), group("customer", [hit("c", "c")])];
  assert.deepEqual(orderSearchGroups(groups).map((g) => g.key), ["deal", "customer", "task"]);
  assert.deepEqual(orderSearchGroups([group("task", [hit("t", "t")]), group("customer", [hit("c", "c")])]).map((g) => g.key), ["customer", "task"]);
});

test("flattenSearchHits + searchGroupCountText", () => {
  const groups = [group("customer", [hit("a", "a"), hit("b", "b")], 12), group("task", [hit("c", "c")], 0)];
  assert.deepEqual(flattenSearchHits(groups).map((h) => h.id), ["a", "b", "c"]);
  assert.equal(searchGroupCountText(groups[0]), "12");
  // Tổng không bao giờ nhỏ hơn số dòng đang hiện.
  assert.equal(searchGroupCountText(groups[1]), "1");
});

test("đường dẫn mở bản ghi gốc", () => {
  assert.equal(customerHref("s1", "c1"), "/spaces/s1/customers/c1");
  assert.equal(dealHref("s1", "d1", "c1"), "/spaces/s1/customers/c1?tab=deals&deal=d1");
  assert.equal(dealHref("s1", "d1", null), "/spaces/s1/work-items/d1");
  assert.equal(projectHref("s1", "p1"), "/spaces/s1/projects/p1");
  assert.equal(workItemHref("s1", "w1"), "/spaces/s1/work-items/w1");
});
