import { test } from "node:test";
import assert from "node:assert/strict";
import {
  checkHubLink,
  companyInfoInput,
  firstIssueCode,
  googleCopyUrl,
  groupMarketUpdates,
  groupTrainingByRole,
  hubMarketWhere,
  hubNamedWhere,
  hubTabHref,
  hubTopicWhere,
  hubViewerFromGrants,
  isNotionUrl,
  marketUpdateInput,
  normalizeHubQuery,
  onboardingPack,
  parseHubTab,
  safeHref,
  shouldAddTemplateVersion,
  templateInput,
  trainingInput,
  type HubViewer,
} from "./hub-model";

const grants = (keys: string[], extra: { isAdmin?: boolean; isSystem?: boolean } = {}) => ({
  isAdmin: !!extra.isAdmin,
  isSystem: !!extra.isSystem,
  keys: new Set(keys),
});

const normal: HubViewer = { userId: "u1", canView: true, canManage: false, canViewCore: false };
const manager: HubViewer = { userId: "u2", canView: true, canManage: true, canViewCore: false };
const ceo: HubViewer = { userId: "u3", canView: true, canManage: true, canViewCore: true };
const outsider: HubViewer = { userId: "u4", canView: false, canManage: false, canViewCore: false };

test("tab mặc định Company Info, tab lạ → Company Info; link tab giữ từ khoá", () => {
  assert.equal(parseHubTab(undefined), "info");
  assert.equal(parseHubTab("market"), "market");
  assert.equal(parseHubTab("xyz"), "info");
  assert.equal(hubTabHref("info"), "/company-hub");
  assert.equal(hubTabHref("templates", "báo giá"), "/company-hub?tab=templates&q=b%C3%A1o+gi%C3%A1");
  assert.equal(normalizeHubQuery("  a   b "), "a b");
  assert.equal(normalizeHubQuery(["x"]), "");
  assert.equal(normalizeHubQuery("x".repeat(300)).length, 100);
});

test("quyền: view / manage / core; admin có cả 3; tài khoản hệ thống không vào Hub", () => {
  assert.deepEqual(hubViewerFromGrants("a", grants(["companyHub.view"])), { userId: "a", canView: true, canManage: false, canViewCore: false });
  assert.deepEqual(hubViewerFromGrants("a", grants(["companyHub.manage"])), { userId: "a", canView: true, canManage: true, canViewCore: false });
  assert.deepEqual(hubViewerFromGrants("a", grants([], { isAdmin: true })), { userId: "a", canView: true, canManage: true, canViewCore: true });
  // Có core.view mà không có quyền Xem Hub → vẫn không vào được.
  assert.equal(hubViewerFromGrants("a", grants(["companyHub.core.view"])).canViewCore, false);
  // Bot / tài khoản duyệt app: dù được gán quyền nào cũng không vào.
  assert.equal(hubViewerFromGrants("bot", grants(["companyHub.view", "companyHub.core.view"], { isSystem: true })).canView, false);
  assert.equal(hubViewerFromGrants("x", grants([])).canView, false);
});

const levelsOf = (where: { AND: object[] }) => where.AND.find((c) => "sharingLevel" in c) as { sharingLevel: { in: string[] } } | undefined;

test("AC1: điều kiện lọc LUÔN có mức chia sẻ — người thường không bao giờ khớp CORE_INTERNAL, kể cả khi tìm", () => {
  for (const where of [hubNamedWhere(normal), hubNamedWhere(normal, "hồ sơ"), hubTopicWhere(normal, "x"), hubMarketWhere(normal, "x")]) {
    assert.deepEqual(levelsOf(where)?.sharingLevel.in, ["INTERNAL", "SHAREABLE"]);
  }
  assert.deepEqual(levelsOf(hubNamedWhere(ceo))?.sharingLevel.in, ["CORE_INTERNAL", "INTERNAL", "SHAREABLE"]);
  // Từ khoá chỉ THÊM điều kiện (AND), không thay điều kiện quyền.
  assert.deepEqual(hubNamedWhere(normal, "abc").AND.at(-1), { name: { contains: "abc", mode: "insensitive" } });
  assert.deepEqual(hubTopicWhere(normal, "abc").AND.at(-1), { topic: { contains: "abc", mode: "insensitive" } });
});

test("người không có quyền Xem Hub: điều kiện không khớp dòng nào (lưới an toàn)", () => {
  assert.ok(hubNamedWhere(outsider).AND.some((c) => JSON.stringify(c) === JSON.stringify({ id: { in: [] } })));
});

test("AC5: Market Update — người không quản lý chỉ thấy bản Đã duyệt; người quản lý thấy cả Chờ duyệt", () => {
  assert.ok(hubMarketWhere(normal).AND.some((c) => JSON.stringify(c) === JSON.stringify({ status: "APPROVED" })));
  assert.ok(!hubMarketWhere(manager).AND.some((c) => "status" in c));
});

test("kiểm link: http(s) + tên miền Google Docs / Drive / Notion; khác → cảnh báo", () => {
  assert.equal(checkHubLink("https://docs.google.com/document/d/abc/edit"), "ok");
  assert.equal(checkHubLink("https://drive.google.com/file/d/abc/view"), "ok");
  assert.equal(checkHubLink("https://www.notion.so/ogs/Page-123"), "ok");
  assert.equal(checkHubLink("https://ogs.notion.site/Page-123"), "ok");
  assert.equal(checkHubLink("https://dropbox.com/x"), "domain");
  assert.equal(checkHubLink("https://evil-notion.so/x"), "domain");
  assert.equal(checkHubLink("docs.google.com/document/d/abc"), "invalid");
  assert.equal(checkHubLink("javascript:alert(1)"), "invalid");
  assert.equal(checkHubLink(""), "invalid");
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("https://x.com/a"), "https://x.com/a");
  assert.equal(isNotionUrl("https://www.notion.so/abc"), true);
  assert.equal(isNotionUrl("https://ogs.notion.site/abc"), true);
  assert.equal(isNotionUrl("https://docs.google.com/x"), false);
  assert.equal(isNotionUrl("notion.so/abc"), false);
});

test("AC3: link Google Docs / Sheets / Slides → /copy; link khác hoặc không nhận dạng → null (chỉ Mở xem)", () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUv";
  assert.equal(googleCopyUrl(`https://docs.google.com/document/d/${id}/edit?usp=sharing`), `https://docs.google.com/document/d/${id}/copy`);
  assert.equal(googleCopyUrl(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`), `https://docs.google.com/spreadsheets/d/${id}/copy`);
  assert.equal(googleCopyUrl(`https://docs.google.com/presentation/d/${id}/view`), `https://docs.google.com/presentation/d/${id}/copy`);
  assert.equal(googleCopyUrl(`https://docs.google.com/u/1/document/d/${id}`), `https://docs.google.com/document/d/${id}/copy`);
  assert.equal(googleCopyUrl(`https://docs.google.com/document/d/e/2PACX-${id}/pub`), null);
  assert.equal(googleCopyUrl(`https://drive.google.com/file/d/${id}/view`), null);
  assert.equal(googleCopyUrl(`https://www.notion.so/${id}`), null);
  assert.equal(googleCopyUrl("not a url"), null);
});

test("AC4: thêm dòng phiên bản khi tạo mới, đổi link hoặc đổi nhãn; không đổi gì thì không thêm", () => {
  const before = { url: "https://docs.google.com/document/d/a/edit", versionLabel: "v1" };
  assert.equal(shouldAddTemplateVersion(null, before), true);
  assert.equal(shouldAddTemplateVersion(before, { ...before }), false);
  assert.equal(shouldAddTemplateVersion(before, { ...before, url: "https://docs.google.com/document/d/b/edit" }), true);
  assert.equal(shouldAddTemplateVersion(before, { ...before, versionLabel: "v2" }), true);
  assert.equal(shouldAddTemplateVersion({ url: "x", versionLabel: null }, { url: "x", versionLabel: "" }), false);
});

test("nhập liệu: bắt buộc đủ ô, mặc định Nội bộ; link khác tên miền vẫn hợp lệ (chỉ cảnh báo)", () => {
  const ok = companyInfoInput.safeParse({ kind: "LOGO", name: " Logo ", ownerId: "u1", url: "https://dropbox.com/logo.png" });
  assert.ok(ok.success);
  assert.equal(ok.data.sharingLevel, "INTERNAL");
  assert.equal(ok.data.name, "Logo");
  const missing = companyInfoInput.safeParse({ kind: "LOGO", name: "", ownerId: "u1", url: "x" });
  assert.ok(!missing.success);
  assert.equal(firstIssueCode(missing.error), "nameRequired");
  const noOwner = templateInput.safeParse({ name: "A", kind: "SOP", serviceGroup: "Live", url: "https://x" });
  assert.ok(!noOwner.success);
  assert.equal(firstIssueCode(noOwner.error), "ownerRequired");
  const badLevel = templateInput.safeParse({ name: "A", kind: "SOP", serviceGroup: "Live", ownerId: "u", url: "https://x", sharingLevel: "PUBLIC" });
  assert.ok(!badLevel.success);
});

test("AC6: Market Update không có link Notion → lỗi notionRequired", () => {
  const base = { issueDate: "2026-12-01", topic: "Phí sàn", category: "SHOPEE" };
  const noLink = marketUpdateInput.safeParse(base);
  assert.ok(!noLink.success);
  assert.equal(firstIssueCode(noLink.error), "notionRequired");
  const drive = marketUpdateInput.safeParse({ ...base, notionUrl: "https://docs.google.com/document/d/abc" });
  assert.ok(!drive.success);
  assert.equal(firstIssueCode(drive.error), "notionRequired");
  assert.ok(marketUpdateInput.safeParse({ ...base, notionUrl: "https://www.notion.so/ogs/2026-12-01" }).success);
  const badCat = marketUpdateInput.safeParse({ ...base, category: "FACEBOOK", notionUrl: "https://notion.so/x" });
  assert.ok(!badCat.success);
});

test("Training: cần link hoặc nội dung; ngày / thứ tự sai bị chặn", () => {
  const none = trainingInput.safeParse({ topic: "A" });
  assert.ok(!none.success);
  assert.equal(firstIssueCode(none.error), "linkOrContentRequired");
  assert.ok(trainingInput.safeParse({ topic: "A", content: "# Hi" }).success);
  assert.ok(trainingInput.safeParse({ topic: "A", url: "https://notion.so/x" }).success);
  assert.ok(!trainingInput.safeParse({ topic: "A", content: "x", onboardingOrder: -1 }).success);
  assert.ok(!templateInput.safeParse({ name: "A", kind: "SOP", serviceGroup: "L", ownerId: "u", url: "x", lastReviewedAt: "2026-13-45" }).success);
});

const role = (id: string, sortOrder: number) => ({ id, name: id.toUpperCase(), sortOrder });
const tr = (id: string, topic: string, roles: ReturnType<typeof role>[], onboarding?: number | null) => ({
  id,
  topic,
  roles,
  inOnboarding: onboarding !== undefined,
  onboardingOrder: onboarding ?? null,
});

test("Training: gói onboarding theo thứ tự đặt; nhóm theo vai trò, không vai trò → Chung ở cuối", () => {
  const rows = [tr("a", "Chọn danh mục", [], 3), tr("b", "Nhập liệu", [role("sale", 3)], 1), tr("c", "Tìm Mã cũ", [role("dev", 2), role("sale", 3)], 2), tr("d", "Không thứ tự", [], null)];
  assert.deepEqual(onboardingPack(rows).map((r) => r.id), ["b", "c", "a", "d"]);
  const groups = groupTrainingByRole(rows);
  assert.deepEqual(groups.map((g) => g.role?.id ?? null), ["dev", "sale", null]);
  assert.deepEqual(groups[1].rows.map((r) => r.id), ["b", "c"]);
  assert.deepEqual(groups[2].rows.map((r) => r.id), ["a", "d"]);
});

test("Market Update: 8 nhóm cố định, mới nhất lên đầu, nhóm rỗng bị bỏ", () => {
  const rows = [
    { id: "1", category: "TIKTOK", issueDate: "2026-11-01", createdAt: "2026-11-01T01:00:00Z" },
    { id: "2", category: "SHOPEE", issueDate: "2026-10-01", createdAt: "2026-10-01T01:00:00Z" },
    { id: "3", category: "SHOPEE", issueDate: "2026-12-01", createdAt: "2026-12-01T01:00:00Z" },
    { id: "4", category: "MACRO", issueDate: "2026-12-02", createdAt: "2026-12-02T01:00:00Z" },
  ];
  const groups = groupMarketUpdates(rows);
  assert.deepEqual(groups.map((g) => g.key), ["SHOPEE", "TIKTOK", "MACRO"]);
  assert.deepEqual(groups[0].rows.map((r) => r.id), ["3", "2"]);
});
