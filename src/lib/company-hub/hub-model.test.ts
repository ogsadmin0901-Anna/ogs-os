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
  isHttpUrl,
  hubLinkKind,
  hubLinkText,
  primaryLinkUrl,
  hubDetailHref,
  checkHubFile,
  isHubFileViewable,
  cleanHubContent,
  HUB_LINKS_MAX,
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

const normal: HubViewer = { userId: "u1", canView: true, canManage: false, canViewCore: false, canDelete: false };
const manager: HubViewer = { userId: "u2", canView: true, canManage: true, canViewCore: false, canDelete: false };
const ceo: HubViewer = { userId: "u3", canView: true, canManage: true, canViewCore: true, canDelete: true };
const outsider: HubViewer = { userId: "u4", canView: false, canManage: false, canViewCore: false, canDelete: false };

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

test("quyền: view / manage / core; admin có cả 3 (không có Xoá — OGS-252); tài khoản hệ thống không vào Hub", () => {
  assert.deepEqual(hubViewerFromGrants("a", grants(["companyHub.view"])), { userId: "a", canView: true, canManage: false, canViewCore: false, canDelete: false });
  assert.deepEqual(hubViewerFromGrants("a", grants(["companyHub.manage"])), { userId: "a", canView: true, canManage: true, canViewCore: false, canDelete: false });
  assert.deepEqual(hubViewerFromGrants("a", grants([], { isAdmin: true })), { userId: "a", canView: true, canManage: true, canViewCore: true, canDelete: false });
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

test("OGS-99 kiểm link: mọi link http(s) đều hợp lệ (bỏ luật chỉ Google / Notion); không phải http(s) → invalid", () => {
  assert.equal(checkHubLink("https://docs.google.com/document/d/abc/edit"), "ok");
  assert.equal(checkHubLink("https://www.notion.so/ogs/Page-123"), "ok");
  assert.equal(checkHubLink("https://dropbox.com/x"), "ok");
  assert.equal(checkHubLink("http://banhang.shopee.vn/portal"), "ok");
  assert.equal(checkHubLink("docs.google.com/document/d/abc"), "invalid");
  assert.equal(checkHubLink("javascript:alert(1)"), "invalid");
  assert.equal(checkHubLink("ftp://x.com/a"), "invalid");
  assert.equal(checkHubLink(""), "invalid");
  assert.equal(isHttpUrl("https://x.com"), true);
  assert.equal(safeHref("javascript:alert(1)"), null);
  assert.equal(safeHref("https://x.com/a"), "https://x.com/a");
});

test("OGS-99 icon theo loại link: Drive / Docs / Sheets / Slides / Notion / web", () => {
  assert.equal(hubLinkKind("https://drive.google.com/drive/folders/1abc"), "drive");
  assert.equal(hubLinkKind("https://docs.google.com/document/d/abc/edit"), "docs");
  assert.equal(hubLinkKind("https://docs.google.com/u/1/spreadsheets/d/abc/edit"), "sheets");
  assert.equal(hubLinkKind("https://docs.google.com/presentation/d/abc/edit"), "slides");
  assert.equal(hubLinkKind("https://www.notion.so/ogs/Page-1"), "notion");
  assert.equal(hubLinkKind("https://ogs.notion.site/Page-1"), "notion");
  assert.equal(hubLinkKind("https://evil-notion.so/x"), "web");
  assert.equal(hubLinkKind("https://seller.tiktok.com/x"), "web");
  assert.equal(hubLinkKind("not a link"), "web");
  assert.equal(hubLinkText({ url: "https://www.notion.so/ogs/a", label: null }), "notion.so");
  assert.equal(hubLinkText({ url: "https://x.com", label: " Bảng giá " }), "Bảng giá");
  assert.equal(primaryLinkUrl([{ url: "https://a" }, { url: "https://b" }]), "https://a");
  assert.equal(primaryLinkUrl([]), null);
  assert.equal(hubDetailHref("market", "abc"), "/company-hub/market/abc");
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

test("AC4 (OGS-34) / AC7 (OGS-99): phiên bản theo link chính — tạo mới, đổi link chính hoặc nhãn thì thêm; mẫu không link thì không", () => {
  const before = { url: "https://docs.google.com/document/d/a/edit", versionLabel: "v1" };
  assert.equal(shouldAddTemplateVersion(null, before), true);
  assert.equal(shouldAddTemplateVersion(before, { ...before }), false);
  assert.equal(shouldAddTemplateVersion(before, { ...before, url: "https://docs.google.com/document/d/b/edit" }), true);
  assert.equal(shouldAddTemplateVersion(before, { ...before, versionLabel: "v2" }), true);
  assert.equal(shouldAddTemplateVersion({ url: "x", versionLabel: null }, { url: "x", versionLabel: "" }), false);
  assert.equal(shouldAddTemplateVersion(null, { url: null, versionLabel: "v1" }), false);
  assert.equal(shouldAddTemplateVersion(before, { url: null, versionLabel: "v1" }), false);
  assert.equal(shouldAddTemplateVersion({ url: null, versionLabel: "v1" }, before), true);
});

const docLink = [{ url: "https://drive.google.com/drive/folders/1abc" }];

test("nhập liệu: bắt buộc đủ ô, mặc định Nội bộ; mọi link http(s) hợp lệ", () => {
  const ok = companyInfoInput.safeParse({ kind: "LOGO", groupKey: "brand", name: " Logo ", ownerId: "u1", links: [{ url: " https://dropbox.com/logo.png ", label: "" }] });
  assert.ok(ok.success);
  assert.equal(ok.data.sharingLevel, "INTERNAL");
  assert.equal(ok.data.name, "Logo");
  assert.deepEqual(ok.data.links, [{ url: "https://dropbox.com/logo.png", label: null }]);
  const missing = companyInfoInput.safeParse({ kind: "LOGO", groupKey: "brand", name: "", ownerId: "u1", links: docLink });
  assert.ok(!missing.success);
  assert.equal(firstIssueCode(missing.error), "nameRequired");
  const noOwner = templateInput.safeParse({ name: "A", kind: "SOP", groupKey: "sop_ops", serviceGroup: "Live", links: docLink });
  assert.ok(!noOwner.success);
  assert.equal(firstIssueCode(noOwner.error), "ownerRequired");
  const badLevel = templateInput.safeParse({ name: "A", kind: "SOP", serviceGroup: "Live", ownerId: "u", links: docLink, sharingLevel: "PUBLIC" });
  assert.ok(!badLevel.success);
  // Ô cũ (url / notionUrl) không còn nhận.
  assert.ok(!companyInfoInput.safeParse({ kind: "LOGO", name: "A", ownerId: "u1", url: "https://x.com" }).success);
});

test("AC4 (OGS-99): link không phải http/https → linkInvalid; thiếu cả nội dung / link / file → bodyRequired", () => {
  const base = { issueDate: "2026-12-01", topic: "Phí sàn", category: "SHOPEE", groupKey: "shopee" };
  const none = marketUpdateInput.safeParse(base);
  assert.ok(!none.success);
  assert.equal(firstIssueCode(none.error), "bodyRequired");
  // Nội dung rỗng của trình soạn thảo ("<p></p>") coi như không có.
  const emptyHtml = marketUpdateInput.safeParse({ ...base, content: "<p></p>", links: [] });
  assert.ok(!emptyHtml.success);
  assert.equal(firstIssueCode(emptyHtml.error), "bodyRequired");
  for (const url of ["drive.google.com/x", "javascript:alert(1)", "ftp://x.com/a"]) {
    const bad = marketUpdateInput.safeParse({ ...base, links: [{ url }] });
    assert.ok(!bad.success, url);
    assert.equal(firstIssueCode(bad.error), "linkInvalid");
  }
  const noUrl = marketUpdateInput.safeParse({ ...base, links: [{ url: "", label: "Drive" }] });
  assert.equal(!noUrl.success && firstIssueCode(noUrl.error), "linkRequired");
  // Market Update nhận mọi link http/https (Drive, Notion, web sàn) — không còn bắt buộc Notion.
  assert.ok(marketUpdateInput.safeParse({ ...base, links: docLink }).success);
  assert.ok(marketUpdateInput.safeParse({ ...base, links: [{ url: "https://www.notion.so/ogs/2026-12-01" }] }).success);
  assert.ok(marketUpdateInput.safeParse({ ...base, content: "<p>Shopee tăng phí</p>" }).success);
  assert.ok(marketUpdateInput.safeParse({ ...base, newFileKeys: ["company-hub/u/1-abc-a.pdf"] }).success);
  const badCat = marketUpdateInput.safeParse({ ...base, category: "FACEBOOK", links: docLink });
  assert.ok(!badCat.success);
  const tooMany = marketUpdateInput.safeParse({ ...base, links: Array.from({ length: HUB_LINKS_MAX + 1 }, () => docLink[0]) });
  assert.equal(!tooMany.success && firstIssueCode(tooMany.error), "tooManyLinks");
  const tooManyFiles = marketUpdateInput.safeParse({ ...base, fileIds: Array.from({ length: 15 }, (_, i) => `f${i}`), newFileKeys: Array.from({ length: 6 }, (_, i) => `k${i}`) });
  assert.equal(!tooManyFiles.success && firstIssueCode(tooManyFiles.error), "tooManyFiles");
});

test("Training: cần nội dung / link / file; ngày / thứ tự sai bị chặn", () => {
  const none = trainingInput.safeParse({ topic: "A", groupKey: "reference" });
  assert.ok(!none.success);
  assert.equal(firstIssueCode(none.error), "bodyRequired");
  assert.ok(trainingInput.safeParse({ topic: "A", groupKey: "reference", content: "# Hi" }).success);
  assert.ok(trainingInput.safeParse({ topic: "A", groupKey: "reference", links: [{ url: "https://notion.so/x" }] }).success);
  assert.ok(!trainingInput.safeParse({ topic: "A", content: "x", onboardingOrder: -1 }).success);
  assert.ok(!templateInput.safeParse({ name: "A", kind: "SOP", serviceGroup: "L", ownerId: "u", links: docLink, lastReviewedAt: "2026-13-45" }).success);
});

test("file: đuôi / cỡ như đính kèm task; chỉ ảnh / PDF mở xem ngay", () => {
  assert.equal(checkHubFile({ name: "bao-cao.PDF", size: 1000 }), null);
  assert.equal(checkHubFile({ name: "a.exe", size: 10 }), "fileType");
  assert.equal(checkHubFile({ name: "khong-duoi", size: 10 }), "fileType");
  assert.equal(checkHubFile({ name: "clip.mp4", size: 26 * 1024 * 1024 }), "fileTooLarge");
  assert.equal(isHubFileViewable("application/pdf"), true);
  assert.equal(isHubFileViewable("image/png"), true);
  assert.equal(isHubFileViewable("application/vnd.openxmlformats-officedocument.wordprocessingml.document"), false);
  assert.equal(cleanHubContent("  "), null);
  assert.equal(cleanHubContent("<p><br></p>"), null);
  assert.equal(cleanHubContent("<p>Hi</p>"), "<p>Hi</p>");
  assert.equal(cleanHubContent("# markdown cũ"), "# markdown cũ");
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

test("OGS-100 — filledColumns: cột mà mọi dòng đều trống thì ẩn", async () => {
  const { filledColumns } = await import("@/lib/company-hub/hub-model");
  const rows = [
    { source: "Báo A", impact: null, followUp: "  ", effectiveDate: null },
    { source: null, impact: null, followUp: null, effectiveDate: "2026-12-01" },
  ];
  const cols = filledColumns(rows, ["source", "impact", "followUp", "effectiveDate"] as const);
  assert.deepEqual([...cols].sort(), ["effectiveDate", "source"]);
  assert.equal(filledColumns([] as typeof rows, ["source"] as const).size, 0);
});
