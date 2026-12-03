import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canSeeEventOf, effectiveBlockProduct, storedBlockProductId, taskProduct } from "./time-block-product";

// npx tsx --tsconfig tsconfig.json --test src/lib/time-block-product.test.ts

const A = { id: "pA", name: "App" };
const B = { id: "pB", name: "Scoreboard" };

describe("taskProduct", () => {
  it("uses the item's own product first", () => {
    assert.deepEqual(taskProduct({ product: A, parent: { product: B } }), A);
  });

  it("falls back to the parent (Epic) product when the item has none", () => {
    assert.deepEqual(taskProduct({ product: null, parent: { product: B } }), B);
  });

  it("returns null without item, product or parent", () => {
    assert.equal(taskProduct(null), null);
    assert.equal(taskProduct(undefined), null);
    assert.equal(taskProduct({ product: null, parent: null }), null);
    assert.equal(taskProduct({ product: null, parent: { product: null } }), null);
  });
});

describe("effectiveBlockProduct", () => {
  it("derives the product from the linked task, ignoring the stored column", () => {
    assert.deepEqual(effectiveBlockProduct({ product: A, workItem: { product: B, parent: null } }), B);
  });

  it("linked task without product → no product even if a stale value is stored", () => {
    assert.equal(effectiveBlockProduct({ product: A, workItem: { product: null, parent: null } }), null);
  });

  it("free event uses its own product", () => {
    assert.deepEqual(effectiveBlockProduct({ product: A, workItem: null }), A);
    assert.equal(effectiveBlockProduct({ product: null, workItem: null }), null);
  });
});

describe("storedBlockProductId", () => {
  it("is always null for linked events", () => {
    assert.equal(storedBlockProductId(true, "pA"), null);
    assert.equal(storedBlockProductId(true, undefined, "pA"), null);
  });

  it("stores the chosen product for free events (null clears)", () => {
    assert.equal(storedBlockProductId(false, "pA"), "pA");
    assert.equal(storedBlockProductId(false, null, "pB"), null);
  });

  it("keeps the current value when the patch does not send a product", () => {
    assert.equal(storedBlockProductId(false, undefined, "pB"), "pB");
    assert.equal(storedBlockProductId(false, undefined), null);
  });
});

describe("canSeeEventOf", () => {
  const event = { userId: "owner", attendeeIds: ["guest"] };

  it("owner and attendees always see the event", () => {
    assert.equal(canSeeEventOf(event, "owner", new Set()), true);
    assert.equal(canSeeEventOf(event, "guest", new Set()), true);
  });

  it("others see it only when they can view the owner's or an attendee's calendar", () => {
    assert.equal(canSeeEventOf(event, "x", new Set(["owner"])), true);
    assert.equal(canSeeEventOf(event, "x", new Set(["guest"])), true);
    assert.equal(canSeeEventOf(event, "x", new Set(["someone-else"])), false);
    assert.equal(canSeeEventOf({ userId: "owner", attendeeIds: [] }, "x", new Set()), false);
  });
});
