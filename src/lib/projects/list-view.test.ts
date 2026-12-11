// node:test — chạy: npx tsx --test src/lib/projects/list-view.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filterProjects,
  groupProjectsByOwner,
  hasProjectFilter,
  isDefaultPic,
  NONE_KEY,
  parseGroupBy,
  parseIdList,
  parseProjectListQuery,
  projectListPeople,
  projectListSearch,
  usesDefaultPic,
} from "@/lib/projects/list-view";
import { parseProjectTab } from "@/lib/projects/project-tabs";

const A = { id: "a", name: "An", avatarUrl: null };
const B = { id: "b", name: "Bình", avatarUrl: null };
const X = { id: "x", name: "Khách X" };
const Y = { id: "y", name: "Khách Y" };

const project = (name: string, owner: typeof A | null, customer: typeof X | null, startDate: string | null = null) => ({
  name,
  owner,
  customer,
  startDate,
  endDate: null,
});

const P1 = project("Dự án 1", A, X, "2026-11-01");
const P2 = project("Dự án 2", B, X, "2026-11-02");
const P3 = project("Dự án 3", A, Y, "2026-11-03");
const P4 = project("Dự án 4", null, null, "2026-11-04");
const ALL = [P1, P2, P3, P4];
const TODAY = "2026-11-17";

test("AC1 — lọc Người phụ trách = A chỉ còn dự án của A", () => {
  assert.deepEqual(filterProjects(ALL, { pic: ["a"], member: [], customer: [], service: [] }), [P1, P3]);
});

test("AC2 — lọc A VÀ khách X", () => {
  assert.deepEqual(filterProjects(ALL, { pic: ["a"], member: [], customer: ["x"], service: [] }), [P1]);
});

test("lọc nhiều giá trị trong 1 bộ lọc = khớp 1 trong các giá trị; 'none' = chưa có", () => {
  assert.deepEqual(filterProjects(ALL, { pic: ["b", NONE_KEY], member: [], customer: [], service: [] }), [P2, P4]);
  assert.deepEqual(filterProjects(ALL, { pic: [], member: [], customer: [NONE_KEY], service: [] }), [P4]);
  assert.deepEqual(filterProjects(ALL, { pic: [], member: [], customer: [], service: [] }), ALL);
});

// ---------- EXC-1891: tách ô PIC / Tham gia ----------
// X: PIC là A. Y: PIC là B, A tham gia. Z: PIC là A, A cũng tham gia. W: PIC là B, C tham gia.
// Dựng như server trả (projectListPeople): memberIds gộp PIC + người tạo, participantIds chỉ danh sách đã lưu.
const withPeople = <T extends { owner: { id: string } | null }>(p: T, storedMemberIds: string[], createdById: string | null = null) => ({
  ...p,
  createdById,
  ...projectListPeople({ ownerId: p.owner?.id ?? null, createdById, storedMemberIds }),
});
const PX = withPeople(P1, ["c"]);
const PY = withPeople(P2, ["a"]);
const PZ = withPeople(P3, ["a", "c"]);
const PW = withPeople({ ...P2, name: "Dự án W" }, ["c"]);
const SPLIT = [PX, PY, PZ, PW, P4];
const filter = (pic: string[], member: string[], customer: string[] = []) => filterProjects(SPLIT, { pic, member, customer, service: [] });

test("EXC-1891 AC1 — lọc PIC = A chỉ thấy dự án A phụ trách, không gộp dự án A tham gia", () => {
  assert.deepEqual(filter(["a"], []), [PX, PZ]);
  assert.deepEqual(filter(["b"], []), [PY, PW]);
  // "Chưa có người phụ trách" giữ như cũ.
  assert.deepEqual(filter([NONE_KEY], []), [P4]);
});

test("EXC-1891 AC2 — lọc Tham gia = A chỉ thấy dự án có A trong người tham gia; PIC không tự tính là tham gia", () => {
  assert.deepEqual(filter([], ["a"]), [PY, PZ]);
  // X có PIC là A nhưng A không tham gia → không hiện.
  assert.equal(filter([], ["a"]).includes(PX), false);
  // Chọn nhiều người = khớp 1 trong số đó.
  assert.deepEqual(filter([], ["a", "c"]), [PX, PY, PZ, PW]);
  // Dự án không có participantIds (dữ liệu cũ) không khớp ô Tham gia.
  assert.deepEqual(filterProjects(ALL, { pic: [], member: ["a"], customer: [], service: [] }), []);
});

test("EXC-1891 — projectListPeople: memberIds gộp PIC + người tạo, participantIds chỉ người đã lưu", () => {
  assert.deepEqual(projectListPeople({ ownerId: "a", createdById: "b", storedMemberIds: ["c"] }), {
    memberIds: ["a", "b", "c"],
    participantIds: ["c"],
  });
  assert.deepEqual(projectListPeople({ ownerId: null, createdById: null, storedMemberIds: ["c", "c"] }), { memberIds: ["c"], participantIds: ["c"] });
  assert.deepEqual(projectListPeople({ ownerId: null, createdById: null, storedMemberIds: [] }), { memberIds: [], participantIds: [] });
});

test("EXC-1891 AC2 (dữ liệu như server) — PIC / người tạo không có trong danh sách đã lưu thì ô Tham gia không ra", () => {
  // X: PIC A, người tạo D, danh sách đã lưu chỉ có C. Y: PIC B, A tham gia (đã lưu).
  const x = withPeople(P1, ["c"], "d");
  const y = withPeople(P2, ["a"], "b");
  assert.deepEqual(x.memberIds, ["a", "d", "c"]);
  assert.deepEqual(filterProjects([x, y], { pic: [], member: ["a"], customer: [], service: [] }), [y]);
  assert.deepEqual(filterProjects([x, y], { pic: [], member: ["d"], customer: [], service: [] }), []);
  assert.deepEqual(filterProjects([x, y], { pic: ["a"], member: [], customer: [], service: [] }), [x]);
  // A có trong danh sách đã lưu của X (như dự án tạo sau EXC-1788 — PIC được tự thêm khi lưu) → X hiện.
  const x2 = withPeople(P1, ["c", "a"], "d");
  assert.deepEqual(filterProjects([x2, y], { pic: [], member: ["a"], customer: [], service: [] }), [x2, y]);
});

test("EXC-1891 — chọn cả PIC và Tham gia: dự án phải khớp cả 2 (và cả Khách hàng)", () => {
  assert.deepEqual(filter(["a"], ["c"]), [PX, PZ]);
  assert.deepEqual(filter(["b"], ["c"]), [PW]);
  assert.deepEqual(filter(["a"], ["a"]), [PZ]);
  assert.deepEqual(filter(["a"], ["c"], ["y"]), [PZ]);
  assert.deepEqual(filter(["b"], ["a"], ["y"]), []);
});

// Người xem trong các test URL là "me" (không phải PIC của dự án nào) hoặc "a".
const ALLOWED = { picIds: new Set(["a", "b"]), memberIds: new Set(["a", "c"]), customerIds: new Set<string>(), serviceIds: new Set<string>() };

test("EXC-1891 AC3 — link ?pic=A&member=C đọc đúng 2 ô (không tự chọn PIC = mình); đi + về giữ nguyên", () => {
  const q = parseProjectListQuery({ pic: "a", member: "c" }, ALLOWED, "me");
  assert.deepEqual(q, { pic: ["a"], member: ["c"], customer: [], service: [], groupBy: "customer" });
  assert.equal(projectListSearch(q, "me"), "pic=a&member=c");
  // Chỉ có ?member= → ô PIC để trống; "none" và id lạ trong ?member= bị bỏ.
  assert.deepEqual(parseProjectListQuery({ member: "c,none,zzz" }, ALLOWED, "me"), { pic: [], member: ["c"], customer: [], service: [], groupBy: "customer" });
  assert.equal(projectListSearch({ pic: [], member: ["c"], customer: [], service: [], groupBy: "customer" }, "me"), "member=c");
});

test("EXC-1891 AC3 — link cũ ?pic=A vẫn mở được, giờ chỉ lọc theo PIC", () => {
  const q = parseProjectListQuery({ pic: "a" }, ALLOWED, "me");
  assert.deepEqual(q, { pic: ["a"], member: [], customer: [], service: [], groupBy: "customer" });
  assert.deepEqual(filterProjects(SPLIT, q), [PX, PZ]);
});

// ---------- EXC-1891 góp ý binh.lt: bỏ "Của tôi" / "Tất cả", ô PIC mặc định = người xem ----------

test("góp ý binh.lt — mở trang không có lọc người → ô PIC chọn sẵn người xem, chỉ thấy dự án mình là PIC", () => {
  const q = parseProjectListQuery({}, ALLOWED, "a");
  assert.deepEqual(q, { pic: ["a"], member: [], customer: [], service: [], groupBy: "customer" });
  // Dự án A chỉ tham gia (PY) hay chỉ tạo không còn tính là "của tôi".
  assert.deepEqual(filterProjects(SPLIT, q), [PX, PZ]);
  // Người xem chưa phụ trách dự án nào vẫn được chọn sẵn (dù không có trong danh sách PIC) → danh sách trống.
  assert.deepEqual(parseProjectListQuery({}, ALLOWED, "me").pic, ["me"]);
  assert.deepEqual(filterProjects(SPLIT, { pic: ["me"], member: [], customer: [], service: [] }), []);
  // Chỉ lọc Khách hàng / chỉ nhóm vẫn giữ PIC mặc định.
  assert.deepEqual(parseProjectListQuery({ customer: "zzz", groupBy: "pic" }, ALLOWED, "a"), { pic: ["a"], member: [], customer: [], service: [], groupBy: "pic" });
});

test("góp ý binh.lt — bỏ chọn PIC = xem tất cả; link ghi ?scope=all để tải lại không tự chọn lại", () => {
  const all = { pic: [], member: [], customer: [], service: [], groupBy: "customer" as const };
  assert.equal(projectListSearch(all, "a"), "scope=all");
  assert.deepEqual(parseProjectListQuery({ scope: "all" }, ALLOWED, "a"), all);
  assert.deepEqual(filterProjects(SPLIT, all), SPLIT);
  // Link "Tất cả" cũ của EXC-1758 vẫn mở danh sách đầy đủ.
  assert.deepEqual(parseProjectListQuery({ scope: ["all"] }, ALLOWED, "a").pic, []);
  // Giá trị scope lạ (vd link "Của tôi" cũ ?scope=mine) → như mặc định.
  assert.deepEqual(parseProjectListQuery({ scope: "mine" }, ALLOWED, "a").pic, ["a"]);
});

test("góp ý binh.lt — URL mặc định (PIC = mình, không lọc khác) không ghi gì; đi + về giữ nguyên", () => {
  const mine = { pic: ["a"], member: [], customer: [], service: [], groupBy: "customer" as const };
  assert.equal(projectListSearch(mine, "a"), "");
  assert.equal(projectListSearch({ ...mine, groupBy: "none" }, "a"), "groupBy=none");
  // PIC = mình kèm Tham gia → phải ghi ?pic= (vì có ?member= thì không tự chọn PIC).
  const withMember = { ...mine, member: ["c"] };
  assert.equal(projectListSearch(withMember, "a"), "pic=a&member=c");
  assert.deepEqual(parseProjectListQuery({ pic: "a", member: "c" }, ALLOWED, "a"), withMember);
  // Chọn thêm người khác cạnh mình → ghi đủ.
  assert.equal(projectListSearch({ ...mine, pic: ["a", "b"] }, "a"), "pic=a,b");
  assert.equal(isDefaultPic(["a"], "a"), true);
  assert.equal(isDefaultPic(["a", "b"], "a"), false);
  assert.equal(isDefaultPic([], "a"), false);
});

test("usesDefaultPic — chỉ tự chọn PIC khi link không có ?pic=, ?member=, ?scope=all", () => {
  assert.equal(usesDefaultPic({}), true);
  assert.equal(usesDefaultPic({ pic: "", member: "" }), true);
  assert.equal(usesDefaultPic({ scope: "abc" }), true);
  assert.equal(usesDefaultPic({ scope: "all" }), false);
  assert.equal(usesDefaultPic({ pic: "b" }), false);
  assert.equal(usesDefaultPic({ pic: ["a", "b"] }), false);
  assert.equal(usesDefaultPic({ member: "c" }), false);
});

test("EXC-1891 AC4 — chỉ lọc trên dự án người xem được thấy: dự án Riêng tư đã bị bỏ không quay lại qua bộ lọc", () => {
  // Server đã bỏ dự án Riêng tư không được xem (PY) trước khi tới đây.
  const visible = SPLIT.filter((p) => p !== PY);
  assert.deepEqual(filterProjects(visible, { pic: ["b"], member: [], customer: [], service: [] }), [PW]);
  assert.deepEqual(filterProjects(visible, { pic: [], member: ["a"], customer: [], service: [] }), [PZ]);
});

test("AC3 — nhóm theo PIC: tên A→Z, mỗi nhóm có đủ dự án, 'Chưa có người phụ trách' cuối", () => {
  const groups = groupProjectsByOwner([P4, P2, P3, P1], TODAY);
  assert.deepEqual(groups.map((g) => g.owner?.id ?? null), ["a", "b", null]);
  assert.deepEqual(groups[0].items, [P1, P3]);
  assert.equal(groups[1].items.length, 1);
  assert.deepEqual(groups[2].items, [P4]);
});

test("nhóm theo PIC: PIC đã rời space vẫn là 1 nhóm theo tên", () => {
  const gone = { id: "z", name: "Ánh (đã nghỉ)", avatarUrl: null };
  const groups = groupProjectsByOwner([P2, project("Dự án 5", gone, X)], TODAY);
  assert.deepEqual(groups.map((g) => g.owner?.id), ["z", "b"]);
});

test("OGS-116 AC3 — groupBy sai / thiếu / link cũ ?groupBy=product → nhóm theo Khách hàng", () => {
  assert.equal(parseGroupBy("abc"), "customer");
  assert.equal(parseGroupBy(undefined), "customer");
  assert.equal(parseGroupBy(null), "customer");
  assert.equal(parseGroupBy("product"), "customer");
  assert.equal(parseGroupBy("service"), "service");
  assert.equal(parseGroupBy("pic"), "pic");
  assert.equal(parseGroupBy(["none", "pic"]), "none");
});

test("id lạ trong URL bị bỏ qua, không trùng, giữ 'none'", () => {
  const allowed = new Set(["a", "b"]);
  assert.deepEqual(parseIdList("a,zzz, b,a,,none", allowed), ["a", "b", NONE_KEY]);
  assert.deepEqual(parseIdList(undefined, allowed), []);
  assert.deepEqual(parseIdList(["a", "b,c"], allowed), ["a", "b"]);
});

test("URL đi + về giữ nguyên lọc và nhóm (F5 / chia sẻ link)", () => {
  const q = { pic: ["a", NONE_KEY], member: [], customer: ["x", "internal"], service: [NONE_KEY], groupBy: "pic" as const };
  const search = projectListSearch(q, "me");
  assert.equal(search, "pic=a,none&customer=x,internal&service=none&groupBy=pic");
  const params = new URLSearchParams(search);
  const back = parseProjectListQuery(
    { pic: params.get("pic"), customer: params.get("customer"), service: params.get("service"), groupBy: params.get("groupBy") },
    { picIds: new Set(["a", "b"]), memberIds: new Set<string>(), customerIds: new Set(["x", "y", "internal"]), serviceIds: new Set(["s"]) },
    "me",
  );
  assert.deepEqual(back, q);
});

test("hasProjectFilter — có lọc PIC / Tham gia / Khách hàng / Dịch vụ", () => {
  assert.equal(hasProjectFilter({ pic: ["a"], member: [], customer: [], service: [] }), true);
  assert.equal(hasProjectFilter({ pic: [], member: ["c"], customer: [], service: [] }), true);
  assert.equal(hasProjectFilter({ pic: [], member: [], customer: [], service: [] }), false);
  assert.equal(hasProjectFilter({ pic: [], member: [], customer: ["x"], service: [] }), true);
  assert.equal(hasProjectFilter({ pic: [], member: [], customer: [], service: ["s"] }), true);
});

test("AC15 — ?tab= của trang dự án: đúng giá trị → tab đó; thiếu / sai → Tổng quan", () => {
  assert.equal(parseProjectTab("checkins"), "checkins");
  assert.equal(parseProjectTab(["discovery"]), "discovery");
  assert.equal(parseProjectTab("meetings"), "overview", "tab Biên bản họp đã bỏ");
  assert.equal(parseProjectTab("memory"), "memory");
  assert.equal(parseProjectTab("chat"), "chat");
  assert.equal(parseProjectTab("files"), "files");
  assert.equal(parseProjectTab("progress"), "progress", "tab Tiến độ (OGS-66)");
  assert.equal(parseProjectTab(undefined), "overview");
  assert.equal(parseProjectTab("abc"), "overview");
});

test("OGS-63 — projectListCodec: URL ⇄ bộ lọc qua useUrlState, giữ tham số khác, id lạ bỏ qua", async () => {
  const { projectListCodec, projectListFilterLabel } = await import("@/lib/projects/list-view");
  const { canonicalSearch, mergeSearch } = await import("@/lib/url-state-model");
  const codec = projectListCodec(
    { picIds: new Set(["a", "b"]), memberIds: new Set(["c"]), customerIds: new Set(["x"]), serviceIds: new Set(["s"]) },
    "me",
  );
  const q = codec.parse(new URLSearchParams("pic=a,zz&customer=x&service=s&groupBy=pic"));
  assert.deepEqual(q, { pic: ["a"], member: [], customer: ["x"], service: ["s"], groupBy: "pic" });
  assert.equal(mergeSearch("?tab=1&pic=b", codec, q), "?tab=1&pic=a&customer=x&service=s&groupBy=pic");
  // OGS-116: link cũ ?product=…&groupBy=product → bỏ lọc sản phẩm, nhóm theo Khách hàng; ghi lại URL thì xoá tham số cũ.
  const old = codec.parse(new URLSearchParams("pic=a&product=x&groupBy=product"));
  assert.deepEqual(old, { pic: ["a"], member: [], customer: [], service: [], groupBy: "customer" });
  assert.equal(mergeSearch("?pic=a&product=x&groupBy=product", codec, old), "?pic=a");
  assert.equal(canonicalSearch(codec, ""), "");
  assert.equal(canonicalSearch(codec, "scope=all"), "scope=all");
  assert.equal(projectListFilterLabel(new URLSearchParams("customer=x")), "Đã lọc");
  assert.equal(projectListFilterLabel(new URLSearchParams("service=s")), "Đã lọc");
  assert.equal(projectListFilterLabel(new URLSearchParams("product=x")), null);
  assert.equal(projectListFilterLabel(new URLSearchParams("scope=all")), "Tất cả");
  assert.equal(projectListFilterLabel(new URLSearchParams("groupBy=pic")), null);
});

test("OGS-100 — PIC mặc định: CEO / Admin hệ thống = Tất cả (không cần ?scope=all), người khác = Của tôi", async () => {
  const { defaultPicId, projectFilterCount } = await import("@/lib/projects/list-view");
  assert.equal(defaultPicId("me", true), "");
  assert.equal(defaultPicId("me", false), "me");
  const ceo = parseProjectListQuery({}, ALLOWED, defaultPicId("a", true));
  assert.deepEqual(ceo.pic, []);
  assert.equal(projectListSearch(ceo, ""), "");
  // CEO chọn chính mình → ghi rõ ?pic= (mặc định của CEO là Tất cả).
  assert.equal(projectListSearch({ ...ceo, pic: ["a"] }, ""), "pic=a");
  assert.deepEqual(parseProjectListQuery({ pic: "a" }, ALLOWED, "").pic, ["a"]);
  // Người thường: như cũ.
  assert.deepEqual(parseProjectListQuery({}, ALLOWED, defaultPicId("a", false)).pic, ["a"]);
  assert.equal(projectListSearch({ ...ceo, pic: [] }, "a"), "scope=all");
  assert.equal(projectFilterCount({ pic: ["a"], member: [], customer: ["x"], service: ["s"] }), 3);
  assert.equal(projectFilterCount({ pic: [], member: [], customer: [], service: [] }), 0);
});

test("OGS-100 — Của tôi rỗng → tự hiện tất cả kèm cờ nhắc; có lọc khác / có dự án của mình thì giữ nguyên", async () => {
  const { effectiveProjectQuery } = await import("@/lib/projects/list-view");
  const projects = [project("P1", B, null), project("P2", null, X)];
  const mine = { pic: ["a"], member: [], customer: [], service: [], groupBy: "customer" as const };
  const r = effectiveProjectQuery(projects, mine, "a");
  assert.equal(r.widened, true);
  assert.deepEqual(r.query.pic, []);
  assert.equal(filterProjects(projects, r.query).length, 2);
  assert.equal(effectiveProjectQuery([project("P3", A, null), ...projects], mine, "a").widened, false);
  assert.equal(effectiveProjectQuery(projects, { ...mine, customer: ["x"] }, "a").widened, false);
  assert.equal(effectiveProjectQuery(projects, { ...mine, pic: [] }, "").widened, false);
  assert.equal(effectiveProjectQuery([], mine, "a").widened, false);
});

// ---------- OGS-116: lọc / nhóm theo Khách hàng + Dịch vụ ----------

const S1 = { id: "s1", name: "SEO" };
const S2 = { id: "s2", name: "Ads" };
const withBiz = <T extends object>(p: T, isInternal: boolean, service: typeof S1 | null) => ({ ...p, isInternal, service });
const C1 = withBiz(P1, false, S1);
const C2 = withBiz(P2, false, S2);
const C3 = withBiz(P3, false, null);
const C4 = withBiz(P4, false, S1);
const C5 = withBiz(project("Dự án nội bộ", A, null, "2026-11-05"), true, null);
const BIZ = [C1, C2, C3, C4, C5];

test("OGS-116 — lọc Khách hàng: id khách, 'internal' = nội bộ, 'none' = chưa gắn khách (không gồm nội bộ)", () => {
  assert.deepEqual(filterProjects(BIZ, { pic: [], member: [], customer: ["x"], service: [] }), [C1, C2]);
  assert.deepEqual(filterProjects(BIZ, { pic: [], member: [], customer: ["internal"], service: [] }), [C5]);
  assert.deepEqual(filterProjects(BIZ, { pic: [], member: [], customer: [NONE_KEY], service: [] }), [C4]);
});

test("OGS-116 — lọc Dịch vụ; 'none' = chưa gắn dịch vụ; kết hợp VÀ với Khách hàng", () => {
  assert.deepEqual(filterProjects(BIZ, { pic: [], member: [], customer: [], service: ["s1"] }), [C1, C4]);
  assert.deepEqual(filterProjects(BIZ, { pic: [], member: [], customer: [], service: [NONE_KEY] }), [C3, C5]);
  assert.deepEqual(filterProjects(BIZ, { pic: [], member: [], customer: ["x"], service: ["s1"] }), [C1]);
});

test("OGS-116 AC3 — nhóm theo Khách hàng: tên A→Z, 'Nội bộ' rồi 'Chưa gắn khách hàng' cuối", async () => {
  const { groupProjectsByCustomer } = await import("@/lib/projects/list-view");
  const groups = groupProjectsByCustomer([C5, C4, C3, C2, C1], TODAY);
  assert.deepEqual(groups.map((g) => g.key), ["x", "y", "internal", NONE_KEY]);
  assert.deepEqual(groups[0].items, [C1, C2]);
  assert.deepEqual(groups[0].ref, { id: "x", name: "Khách X" });
  assert.equal(groups[2].ref, null);
  assert.deepEqual(groups[3].items, [C4]);
});

test("OGS-116 — nhóm theo Dịch vụ: tên A→Z, 'Chưa gắn dịch vụ' cuối (nội bộ không có nhóm riêng)", async () => {
  const { groupProjectsByService } = await import("@/lib/projects/list-view");
  const groups = groupProjectsByService(BIZ, TODAY);
  assert.deepEqual(groups.map((g) => g.key), ["s2", "s1", NONE_KEY]);
  assert.deepEqual(groups[1].items, [C1, C4]);
  assert.deepEqual(groups[2].items, [C3, C5]);
});
