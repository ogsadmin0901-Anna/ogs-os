import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeFinanceSeedRefusal } from "@/lib/finance/fake-seed-guard";
import { FAKE_PRICE_CHECK_NOTE, fakeDraftFiles } from "@/lib/crm/proposal-draft-fake";
import { cleanQuoteFileUrl } from "@/lib/quotes/quote-model";

// OGS-200 AC5 — script dữ liệu DRAFT giả: đủ 1 Báo giá (Google Sheet, có dòng kiểm giá) + 1 Deck (Google Slides); từ chối chạy ở production /
// DB thật (fake-seed-guard dùng chung với các script giả khác).

test("bộ file giả: 1 Báo giá có dòng kiểm giá + 1 Deck, link Google hợp lệ cho Báo giá", () => {
  const files = fakeDraftFiles({ brandName: "Nhãn A", requestId: "req1", round: 2 });
  assert.deepEqual(files.map((f) => f.kind), ["QUOTATION", "PROPOSAL"]);
  const [quote, deck] = files;
  assert.equal(quote.priceCheckNote, FAKE_PRICE_CHECK_NOTE);
  assert.equal(FAKE_PRICE_CHECK_NOTE, "giá giữ nguyên theo Master Quotation");
  assert.match(quote.url, /^https:\/\/docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9]+\/edit$/);
  assert.match(deck.url, /^https:\/\/docs\.google\.com\/presentation\/d\/[A-Za-z0-9]+\/edit$/);
  assert.equal(deck.priceCheckNote, null);
  assert.ok(quote.title.includes("vòng 2") && quote.title.includes("(giả)"));
  assert.deepEqual(cleanQuoteFileUrl(quote.url, { r2Base: "https://files.example", brandId: "b1" }), { value: quote.url }, "Đưa vào Báo giá nhận link");
});

test("script giả từ chối NODE_ENV=production, DB thật ogs_os, thiếu cờ", () => {
  const url = "postgresql://u:p@localhost:5432/agt_fake";
  assert.equal(fakeFinanceSeedRefusal(["--confirm-fake-db"], { DATABASE_URL: url }), null);
  assert.ok(fakeFinanceSeedRefusal([], { DATABASE_URL: url }));
  assert.ok(fakeFinanceSeedRefusal(["--confirm-fake-db"], { DATABASE_URL: url, NODE_ENV: "production" }));
  assert.ok(fakeFinanceSeedRefusal(["--confirm-fake-db"], { DATABASE_URL: "postgresql://u:p@localhost:5432/ogs_os" }));
});
