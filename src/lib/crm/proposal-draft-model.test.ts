import { test } from "node:test";
import assert from "node:assert/strict";
import type { WorkViewScope } from "@/lib/tasks/work-view-model";
import { SERVER_ERROR_SOURCES } from "@/i18n/server-error-sources";
import { BRIEF_REQUIRED_CODES, BRIEF_STATUSES, BriefError, missingRequired } from "@/lib/crm/brand-brief-model";
import {
  DRAFT_MSG,
  REVISION_NOTE_MAX,
  alreadyInQuoteMessage,
  canReviseDraft,
  canStartDraft,
  canUseProposalDraft,
  filesOfRound,
  missingOfError,
  missingRequiredError,
  nextQuoteVersion,
  parseEmptyBody,
  parseReviseBody,
  parseScoreBody,
  priceCheckOf,
  reviseDraftProblem,
  startDraftProblem,
} from "@/lib/crm/proposal-draft-model";

// OGS-200 — luật thuần của khối Bản DRAFT: chuyển trạng thái (409 / 422), quyền theo vai, kiểm thân yêu cầu, câu lỗi có bản dịch.

const limited = (groups: ("ceo" | "manager" | "staff" | "finance" | "people")[], clientTeamIds: string[] = [], userId = "u1"): WorkViewScope => ({
  kind: "limited",
  userId,
  groups,
  clientTeamIds,
  internalTeamIds: [],
  ownTeamId: null,
});
const ALL: WorkViewScope = { kind: "all" };
const CUSTOMER = { ownerId: "owner-x", teamId: "team-a" };
const can = (scope: WorkViewScope | undefined, isBot = false, userId = "u1", customer: { ownerId: string | null; teamId: string | null } = CUSTOMER) => canUseProposalDraft({ userId, scope, isBot, customer });
const status = (err: BriefError | null) => err?.httpStatus ?? null;

// ---------- Quyền ----------

test("quyền: CEO / Admin (scope all) và Manager đúng team được (OGS-329: kể cả kiêm Finance); Manager khác team, Staff, Finance, bot không", () => {
  assert.equal(can(ALL), true, "CEO / Admin");
  assert.equal(can(limited(["manager"], ["team-a"])), true, "Manager của nhóm khách");
  assert.equal(can(limited(["manager"], ["team-b"], "owner-x"), false, "owner-x"), true, "Manager phụ trách khách (owner) dù khác nhóm");
  assert.equal(can(limited(["manager"], ["team-b"])), false, "Manager khác team");
  assert.equal(can(limited(["staff"], ["team-a"])), false, "Commercial Staff cùng nhóm vẫn không");
  assert.equal(can(limited(["finance"])), false, "Finance");
  // OGS-329: gộp quyền nhiều vai — Finance kiêm Manager được như Manager (đúng team); chỉ Finance vẫn không.
  assert.equal(can(limited(["finance", "manager"], ["team-a"])), true, "Finance kiêm Manager: gộp quyền như Manager");
  assert.equal(can(limited(["finance", "manager"], ["team-b"])), false, "Finance kiêm Manager khác team");
  assert.equal(can(limited(["people"])), false, "People");
  assert.equal(can(ALL, true), false, "bot SYSTEM (scope all) không được");
  assert.equal(can(undefined), false, "không có phạm vi");
});

test("quyền: Manager đúng team nhưng khách không có nhóm và không phụ trách → không", () => {
  assert.equal(can(limited(["manager"], ["team-a"]), false, "u1", { ownerId: null, teamId: null }), false);
});

// ---------- Chuyển trạng thái ----------

test("Soạn được từ Đủ thông tin / Đã có DRAFT (và Đang điền cũ khi đã đủ ô); không từ Agent đang soạn", () => {
  assert.equal(canStartDraft("DU_THONG_TIN"), true);
  assert.equal(canStartDraft("DA_CO_DRAFT"), true);
  assert.equal(canStartDraft("DANG_DIEN"), true);
  assert.equal(canStartDraft("AGENT_DANG_SOAN"), false);
  assert.equal(canReviseDraft("DA_CO_DRAFT"), true);
  for (const s of BRIEF_STATUSES.filter((x) => x !== "DA_CO_DRAFT")) assert.equal(canReviseDraft(s), false, s);
});

test("Soạn: Agent đang soạn → 409 đúng câu; thiếu ô → 422 kèm mã ô (missingRequired); đủ ô → được", () => {
  const busy = startDraftProblem("AGENT_DANG_SOAN", []);
  assert.equal(status(busy), 409);
  assert.equal(busy?.message, "Agent đang soạn, chờ xong rồi thử lại");
  assert.equal(status(startDraftProblem("AGENT_DANG_SOAN", ["A04"])), 409, "đang soạn thắng thiếu ô");

  const missing = missingRequired({ A04: "Sữa bột" }, { name: "Nhãn A", industry: null });
  assert.ok(missing.includes("A03") && missing.includes("A05") && !missing.includes("A04") && !missing.includes("A01"));
  const err = startDraftProblem("DANG_DIEN", missing);
  assert.equal(status(err), 422);
  assert.deepEqual(err?.details, { missing });
  assert.deepEqual(missingOfError(err), missing);

  assert.equal(startDraftProblem("DU_THONG_TIN", []), null);
  assert.equal(startDraftProblem("DA_CO_DRAFT", []), null, "soạn lại");
  assert.equal(startDraftProblem("DANG_DIEN", []), null, "trạng thái lưu cũ nhưng đã đủ ô");
});

test("Yêu cầu sửa: Agent đang soạn → 409; chưa có DRAFT → 409; brief mới nhất thiếu ô → 422; đủ → được", () => {
  assert.equal(reviseDraftProblem("AGENT_DANG_SOAN", [], true)?.message, DRAFT_MSG.alreadyDrafting);
  assert.equal(status(reviseDraftProblem("DU_THONG_TIN", [], true)), 409);
  assert.equal(reviseDraftProblem("DA_CO_DRAFT", [], false)?.message, DRAFT_MSG.noDraftToRevise);
  const err = reviseDraftProblem("DA_CO_DRAFT", ["B01"], true);
  assert.equal(status(err), 422);
  assert.deepEqual(missingOfError(err), ["B01"]);
  assert.equal(reviseDraftProblem("DA_CO_DRAFT", [], true), null);
});

test("lỗi thiếu ô: câu có đủ mã theo thứ tự 15 ô; lỗi khác không có mảng missing", () => {
  const err = missingRequiredError(BRIEF_REQUIRED_CODES);
  assert.equal(err.message, `Brief còn thiếu ô bắt buộc: ${BRIEF_REQUIRED_CODES.join(", ")}`);
  assert.equal(missingOfError(new BriefError("x", 409)), null);
  assert.equal(missingOfError(new Error("x")), null);
});

// ---------- Thân yêu cầu ----------

test("chấm điểm: chỉ USED_AS_IS / EDITED / WRONG; trường lạ → lỗi", () => {
  for (const s of ["USED_AS_IS", "EDITED", "WRONG"]) assert.deepEqual(parseScoreBody({ score: s }), { value: { score: s } });
  assert.deepEqual(parseScoreBody({ score: "GOOD" }), { error: DRAFT_MSG.scoreInvalid });
  assert.deepEqual(parseScoreBody({}), { error: DRAFT_MSG.scoreInvalid });
  assert.deepEqual(parseScoreBody({ score: "EDITED", agent: "AG-07" }), { error: "Trường không hỗ trợ: agent" });
});

test("ghi chú Yêu cầu sửa: bắt buộc, bỏ khoảng trắng, tối đa 2000 ký tự", () => {
  assert.deepEqual(parseReviseBody({ note: "  tăng số buổi live  " }), { value: { note: "tăng số buổi live" } });
  assert.deepEqual(parseReviseBody({ note: "   " }), { error: DRAFT_MSG.noteRequired });
  assert.deepEqual(parseReviseBody({}), { error: DRAFT_MSG.noteRequired });
  assert.deepEqual(parseReviseBody({ note: "x".repeat(REVISION_NOTE_MAX) }), { value: { note: "x".repeat(REVISION_NOTE_MAX) } });
  assert.deepEqual(parseReviseBody({ note: "x".repeat(REVISION_NOTE_MAX + 1) }), { error: "Ghi chú yêu cầu sửa tối đa 2000 ký tự" });
  assert.deepEqual(parseReviseBody({ note: 5 }), { error: DRAFT_MSG.bodyInvalid });
  assert.deepEqual(parseReviseBody({ note: "ok", round: 3 }), { error: "Trường không hỗ trợ: round" });
});

test("Soạn / Đưa vào Báo giá: thân rỗng; có trường → lỗi", () => {
  assert.deepEqual(parseEmptyBody({}), { value: null });
  assert.deepEqual(parseEmptyBody({ status: "DA_CO_DRAFT" }), { error: "Trường không hỗ trợ: status" });
});

// ---------- Hiển thị ----------

test("bảng chỉ lấy round đang hiện, Báo giá trước Deck", () => {
  const at = (n: number) => new Date(2026, 11, 23, 9, n);
  const files = [
    { id: "d1", round: 1, kind: "PROPOSAL" as const, createdAt: at(1) },
    { id: "q1", round: 1, kind: "QUOTATION" as const, createdAt: at(2) },
    { id: "d2", round: 2, kind: "PROPOSAL" as const, createdAt: at(3) },
    { id: "q2", round: 2, kind: "QUOTATION" as const, createdAt: at(4) },
  ];
  assert.deepEqual(filesOfRound(files, 2).map((f) => f.id), ["q2", "d2"]);
  assert.deepEqual(filesOfRound(files, 1).map((f) => f.id), ["q1", "d1"]);
  assert.deepEqual(filesOfRound(files, 3), []);
});

test("phiên bản kế tiếp: chưa có báo giá → v1; có v2 → v3", () => {
  assert.equal(nextQuoteVersion(null), 1);
  assert.equal(nextQuoteVersion(undefined), 1);
  assert.equal(nextQuoteVersion(2), 3);
});

test("dòng kiểm giá trống → null (giao diện cảnh báo), có → giữ nguyên chữ", () => {
  assert.equal(priceCheckOf(null), null);
  assert.equal(priceCheckOf("   "), null);
  assert.equal(priceCheckOf(" giá giữ nguyên theo Master Quotation "), "giá giữ nguyên theo Master Quotation");
});

test("câu 409 Đưa vào Báo giá lần hai có số phiên bản", () => {
  assert.equal(alreadyInQuoteMessage(3), "File này đã tạo phiên bản v3");
});

test("mọi câu lỗi DRAFT có trong bảng dịch serverErrors", () => {
  const sources = new Set(Object.values(SERVER_ERROR_SOURCES));
  for (const [k, v] of Object.entries(DRAFT_MSG)) assert.ok(sources.has(v), `${k}: "${v}"`);
});
