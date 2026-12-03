// node:test — chạy: npx tsx --tsconfig tsconfig.json --test src/lib/user-profile.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AVATAR_SOURCE_MAX_BYTES,
  AVATAR_SOURCE_SIZE_ERROR,
  AVATAR_TYPE_ERROR,
  EMAIL_ERROR,
  PHONE_ERROR,
  avatarSourceError,
  normalizeVnPhone,
  profileUpdateSchema,
} from "./user-profile";

test("normalizeVnPhone giữ kiểu 0… và bỏ dấu phân cách", () => {
  assert.equal(normalizeVnPhone("0912 345 678"), "0912345678");
  assert.equal(normalizeVnPhone("0912.345.678"), "0912345678");
  assert.equal(normalizeVnPhone("(091) 234-5678"), "0912345678");
  assert.equal(normalizeVnPhone("024 3826 1234"), "02438261234"); // cố định 11 số
});

test("normalizeVnPhone chuẩn hoá kiểu quốc tế về +84…", () => {
  assert.equal(normalizeVnPhone("+84 912 345 678"), "+84912345678");
  assert.equal(normalizeVnPhone("84912345678"), "+84912345678");
  assert.equal(normalizeVnPhone("0084 912 345 678"), "+84912345678");
  assert.equal(normalizeVnPhone("+84 0912 345 678"), "+84912345678");
});

test("normalizeVnPhone từ chối số sai", () => {
  for (const bad of ["", "12345", "091234567", "09123456789", "0112345678", "+1 912 345 678", "0912abc678", "+84 12 345 678"]) {
    assert.equal(normalizeVnPhone(bad), null, bad);
  }
});

test("profileUpdateSchema: field tuỳ chọn rỗng → null, chuẩn hoá phone/email", () => {
  const ok = profileUpdateSchema.parse({ name: "  An  ", jobTitle: " ", phone: "0912.345.678", contactEmail: " An@Example.COM " });
  assert.deepEqual(ok, { name: "An", jobTitle: null, phone: "0912345678", contactEmail: "an@example.com" });
});

test("profileUpdateSchema: câu lỗi tiếng Việt, strict chặn field lạ", () => {
  const phone = profileUpdateSchema.safeParse({ name: "An", jobTitle: "", phone: "12345", contactEmail: "" });
  assert.equal(phone.success, false);
  assert.equal(phone.error?.issues[0]?.message, PHONE_ERROR);

  const email = profileUpdateSchema.safeParse({ name: "An", jobTitle: "", phone: "", contactEmail: "an@" });
  assert.equal(email.error?.issues[0]?.message, EMAIL_ERROR);

  const name = profileUpdateSchema.safeParse({ name: "   ", jobTitle: "", phone: "", contactEmail: "" });
  assert.equal(name.success, false);

  const extra = profileUpdateSchema.safeParse({ name: "An", jobTitle: "", phone: "", contactEmail: "", role: "ADMIN" });
  assert.equal(extra.success, false);
});

test("avatarSourceError: chỉ JPG/PNG/WebP ≤ 10MB", () => {
  assert.equal(avatarSourceError({ name: "a.jpg", type: "image/jpeg", size: 1000 }), null);
  assert.equal(avatarSourceError({ name: "a.webp", type: "", size: 1000 }), null);
  assert.equal(avatarSourceError({ name: "a.gif", type: "image/gif", size: 1000 }), AVATAR_TYPE_ERROR);
  assert.equal(avatarSourceError({ name: "a.png", type: "image/svg+xml", size: 1000 }), AVATAR_TYPE_ERROR);
  assert.equal(avatarSourceError({ name: "a.png", type: "image/png", size: AVATAR_SOURCE_MAX_BYTES + 1 }), AVATAR_SOURCE_SIZE_ERROR);
});

test("avatar crop: zoom 1 phủ kín khung, tâm giữ nguyên khi phóng to, vùng nguồn nằm trong ảnh", async () => {
  const { centeredOffset, clampOffset, sourceRect, zoomAroundCenter } = await import("./avatar-image");
  const g = { naturalWidth: 2000, naturalHeight: 1000, viewport: 200, zoom: 1 };
  const center = centeredOffset(g); // ảnh hiển thị 400×200 → lệch trái 100
  assert.deepEqual(center, { x: -100, y: 0 });
  assert.deepEqual(sourceRect(g, center), { sx: 500, sy: 0, size: 1000 });

  // Kéo quá mép → bị chặn lại, không lộ nền.
  assert.deepEqual(clampOffset(g, { x: 50, y: 30 }), { x: 0, y: 0 });
  assert.deepEqual(clampOffset(g, { x: -999, y: -999 }), { x: -200, y: 0 });

  // Zoom 2 quanh tâm: tâm ảnh (1000, 500) vẫn ở tâm khung, cạnh vùng nguồn còn một nửa.
  const zoomed = zoomAroundCenter(g, center, 2);
  const rect = sourceRect({ ...g, zoom: 2 }, zoomed);
  assert.equal(rect.size, 500);
  assert.equal(rect.sx + rect.size / 2, 1000);
  assert.equal(rect.sy + rect.size / 2, 500);
});
