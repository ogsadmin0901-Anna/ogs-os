import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QUOTE_MSG,
  QUOTE_STEPS,
  QuoteError,
  addWorkingDays,
  appendixTaskDescription,
  canSupersede,
  cleanQuoteFileUrl,
  confirmProblem,
  isQuoteReadOnly,
  parseConfirmBody,
  parseConfirmedAt,
  parseQuoteFileBody,
  quoteAbilities,
  quoteActorOf,
  quoteCan,
  quoteDto,
  quoteWrongVersionMessage,
  type QuoteAction,
  type QuoteActor,
} from "./quote-model";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";

// OGS-176 — luật thuần của Báo giá. Luồng DB thật (AC1–AC3, gọi song song): quote-store.db.test.ts.

const limited = (groups: ("finance" | "people" | "manager" | "staff")[], teams: string[] = []): WorkViewScope => ({
  kind: "limited",
  userId: "u1",
  groups,
  clientTeamIds: teams,
  internalTeamIds: groups.includes("manager") ? teams : [],
  ownTeamId: teams[0] ?? null,
});

const ceo = quoteActorOf("u1", { kind: "all" });
const finance = quoteActorOf("u1", limited(["finance"]));
const staff = quoteActorOf("u1", limited(["staff"], ["team-a"]));
const manager = quoteActorOf("u1", limited(["manager"], ["team-a", "team-a1"]));
const people = quoteActorOf("u1", limited(["people"]));

const teamA = { ownerId: "owner", teamId: "team-a" };
const teamA1 = { ownerId: "owner", teamId: "team-a1" };
const teamB = { ownerId: "owner", teamId: "team-b" };
const mine = { ownerId: "u1", teamId: null };

const ALL: QuoteAction[] = ["view", "create", "edit", "new-version", "submit", "mgr-approve", "ceo-approve", "send", "confirm"];
const allowed = (actor: QuoteActor, customer: { ownerId: string | null; teamId: string | null }) =>
  ALL.filter((a) => quoteCan(actor, customer, a));

test("quyền: CEO làm được mọi bước, kể cả khách nhóm khác", () => {
  assert.deepEqual(allowed(ceo, teamB), ALL);
});

test("AC4: Finance chỉ xem — submit / duyệt / xác nhận bị chặn", () => {
  assert.deepEqual(allowed(finance, teamA), ["view"]);
  assert.deepEqual(allowed(finance, teamB), ["view"]);
});

test("AC4: Nhân viên soạn / nộp / phiên bản mới nhưng không lưu xác nhận, không duyệt", () => {
  assert.deepEqual(allowed(staff, teamA), ["view", "create", "edit", "new-version", "submit"]);
  assert.equal(quoteCan(staff, teamA, "confirm"), false);
  assert.deepEqual(allowed(staff, teamB), [], "khách nhóm khác: không thấy");
  assert.deepEqual(allowed(staff, mine), ["view", "create", "edit", "new-version", "submit"], "khách mình phụ trách");
});

test("AC4: Quản lý duyệt để trình / gửi / lưu xác nhận khách nhóm mình (cả phòng con); khách ngoài nhóm → chặn", () => {
  assert.deepEqual(allowed(manager, teamA), ["view", "create", "edit", "new-version", "submit", "mgr-approve", "send", "confirm"]);
  assert.deepEqual(allowed(manager, teamA1), ["view", "create", "edit", "new-version", "submit", "mgr-approve", "send", "confirm"]);
  assert.equal(quoteCan(manager, teamB, "mgr-approve"), false);
  assert.equal(quoteCan(manager, teamA, "ceo-approve"), false, "duyệt cuối chỉ CEO");
});

test("People không thấy báo giá; Finance kiêm Nhân viên: hợp quyền", () => {
  assert.deepEqual(allowed(people, teamA), []);
  const both = quoteActorOf("u1", limited(["finance", "staff"], ["team-a"]));
  assert.deepEqual(allowed(both, teamA), ["view", "create", "edit", "new-version", "submit"]);
  assert.deepEqual(allowed(both, teamB), ["view"]);
});

test("bot (tài khoản hệ thống) chỉ xem, kể cả khi phạm vi là toàn bộ", () => {
  const bot = quoteActorOf("bot", { kind: "all" }, true);
  assert.deepEqual(allowed(bot, teamA), ["view"]);
});

test("quoteAbilities = quoteCan từng nút", () => {
  const can = quoteAbilities(manager, teamA);
  assert.equal(can.confirm, true);
  assert.equal(can["ceo-approve"], false);
});

test("chuỗi trạng thái: Nháp → Chờ quản lý rà → Chờ CEO duyệt → CEO đã duyệt → Đã gửi khách", () => {
  assert.deepEqual(QUOTE_STEPS.submit, { from: "DRAFT", to: "PENDING_MANAGER" });
  assert.deepEqual(QUOTE_STEPS["mgr-approve"], { from: "PENDING_MANAGER", to: "PENDING_CEO" });
  assert.deepEqual(QUOTE_STEPS["ceo-approve"], { from: "PENDING_CEO", to: "CEO_APPROVED" });
  assert.deepEqual(QUOTE_STEPS.send, { from: "CEO_APPROVED", to: "SENT" });
});

test("chỉ đọc từ CEO đã duyệt trở đi; phiên bản mới trừ bản Khách xác nhận", () => {
  assert.equal(isQuoteReadOnly("DRAFT"), false);
  assert.equal(isQuoteReadOnly("PENDING_CEO"), false);
  for (const s of ["CEO_APPROVED", "SENT", "CONFIRMED", "SUPERSEDED"] as const) assert.equal(isQuoteReadOnly(s), true, s);
  assert.equal(canSupersede("SENT"), true);
  assert.equal(canSupersede("CONFIRMED"), false);
  assert.equal(canSupersede("SUPERSEDED"), false);
});

test("AC2: xác nhận sai phiên bản / chưa gửi / đã thay thế → bị chặn; đúng phiên bản đã gửi → nhận", () => {
  assert.equal(confirmProblem({ status: "SENT", version: 2 }, 1), quoteWrongVersionMessage(1, 2));
  assert.equal(confirmProblem({ status: "CEO_APPROVED", version: 2 }, 2), QUOTE_MSG.notSent);
  assert.equal(confirmProblem({ status: "DRAFT", version: 1 }, 1), QUOTE_MSG.notSent);
  assert.equal(confirmProblem({ status: "SUPERSEDED", version: 1 }, 1), QUOTE_MSG.superseded);
  assert.equal(confirmProblem({ status: "SENT", version: 2 }, 2), null);
  assert.match(quoteWrongVersionMessage(1, 2), /phiên bản 1 .* phiên bản 2/);
});

test("QuoteError giữ mã HTTP", () => {
  const err = new QuoteError("x", 422);
  assert.equal(err.httpStatus, 422);
  assert.equal(err.message, "x");
});

test("link file: http(s); file kho Ogs OS phải đúng nhãn", () => {
  const ctx = { r2Base: "https://cdn.example.vn", brandId: "b1" };
  assert.deepEqual(cleanQuoteFileUrl("https://drive.google.com/x", ctx), { value: "https://drive.google.com/x" });
  assert.deepEqual(cleanQuoteFileUrl("https://cdn.example.vn/quotes/b1-123-bao-gia.pdf", ctx), { value: "https://cdn.example.vn/quotes/b1-123-bao-gia.pdf" });
  assert.deepEqual(cleanQuoteFileUrl("https://cdn.example.vn/quotes/b2-123-bao-gia.pdf", ctx), { error: QUOTE_MSG.fileInvalid });
  assert.deepEqual(cleanQuoteFileUrl("https://cdn.example.vn/tasks/b1-123-x.pdf", ctx), { error: QUOTE_MSG.fileInvalid });
  assert.deepEqual(cleanQuoteFileUrl("javascript:alert(1)", ctx), { error: QUOTE_MSG.fileInvalid });
  assert.deepEqual(cleanQuoteFileUrl("", ctx), { error: QUOTE_MSG.fileRequired });
  assert.deepEqual(parseQuoteFileBody({ file_url: "https://x.vn/a.pdf", status: "SENT" }, ctx), { error: "Trường không hỗ trợ: status" });
  assert.deepEqual(parseQuoteFileBody({}, ctx, { optional: true }), { value: { fileUrl: null } });
});

test("thân /confirm: đủ 4 trường, phiên bản số nguyên ≥ 1, ngày hợp lệ", () => {
  const ctx = { r2Base: "", brandId: "b1" };
  const ok = parseConfirmBody({ confirmed_version: 2, confirmed_at: "2026-12-18", confirmer_name: "  Anh  Minh ", evidence_url: "https://x.vn/mail.pdf" }, ctx);
  assert.ok("value" in ok);
  if ("value" in ok) {
    assert.equal(ok.value.confirmedVersion, 2);
    assert.equal(ok.value.confirmerName, "Anh Minh");
    assert.equal(ok.value.confirmedAt.toISOString(), "2026-12-17T17:00:00.000Z");
  }
  const base = { confirmed_version: 2, confirmed_at: "2026-12-18", confirmer_name: "A", evidence_url: "https://x.vn/a" };
  assert.deepEqual(parseConfirmBody({ ...base, confirmed_version: 0 }, ctx), { error: QUOTE_MSG.confirmVersionInvalid });
  assert.deepEqual(parseConfirmBody({ ...base, confirmed_version: 1.5 }, ctx), { error: QUOTE_MSG.confirmVersionInvalid });
  assert.deepEqual(parseConfirmBody({ ...base, confirmed_at: "2026-02-30" }, ctx), { error: QUOTE_MSG.confirmDateInvalid });
  assert.deepEqual(parseConfirmBody({ ...base, confirmer_name: " " }, ctx), { error: QUOTE_MSG.confirmerRequired });
  assert.deepEqual(parseConfirmBody({ ...base, evidence_url: "" }, ctx), { error: QUOTE_MSG.evidenceRequired });
  assert.deepEqual(parseConfirmBody({ ...base, result: "VALID" }, ctx), { error: "Trường không hỗ trợ: result" });
  assert.equal(parseConfirmedAt("2026-12-18T10:00:00Z")?.toISOString(), "2026-12-18T10:00:00.000Z");
});

test("hạn việc Soạn phụ lục: 3 ngày làm việc, bỏ thứ Bảy / Chủ nhật", () => {
  assert.equal(addWorkingDays("2026-12-18", 3), "2026-12-23"); // thứ Sáu → thứ Tư
  assert.equal(addWorkingDays("2026-12-14", 3), "2026-12-17"); // thứ Hai → thứ Năm
  assert.equal(addWorkingDays("2026-12-19", 3), "2026-12-23"); // thứ Bảy → thứ Tư
});

test("mô tả việc Soạn phụ lục: có link báo giá + phiên bản, chặn HTML", () => {
  const html = appendixTaskDescription({
    customerName: "Khách <A>",
    brandName: "Nhãn B",
    version: 2,
    quoteHref: "/spaces/s/customers/c#quote-q",
    fileUrl: "https://x.vn/v2.pdf",
    confirmedYmd: "2026-12-18",
    confirmerName: "Anh Minh",
    evidenceUrl: "https://x.vn/mail.pdf",
  });
  assert.match(html, /Khách &lt;A&gt;/);
  assert.match(html, /phiên bản 2/);
  assert.match(html, /href="\/spaces\/s\/customers\/c#quote-q"/);
  assert.match(html, /18\/12\/2026/);
});

test("dữ liệu trả về: snake_case, read_only theo trạng thái", () => {
  const dto = quoteDto({
    id: "q",
    clientId: "c",
    brandId: "b",
    version: 2,
    fileUrl: "https://x.vn/v2.pdf",
    status: "CEO_APPROVED",
    createdAt: new Date("2026-12-18T00:00:00Z"),
    sentAt: null,
    mgrApprovedAt: new Date("2026-12-18T01:00:00Z"),
    ceoApprovedAt: new Date("2026-12-18T02:00:00Z"),
    createdBy: { id: "u1", name: "A" },
    mgrApprovedBy: { id: "u2", name: "B" },
    ceoApprovedBy: { id: "u3", name: "C" },
    confirmation: null,
  });
  assert.equal(dto.status_label, "CEO đã duyệt");
  assert.equal(dto.read_only, true);
  assert.equal(dto.mgr_approved_by?.name, "B");
  assert.equal(dto.sent_at, null);
});
