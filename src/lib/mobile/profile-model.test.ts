import { test } from "node:test";
import assert from "node:assert/strict";
import { profileUpdateSchema } from "@/lib/user-profile";
import { profileFieldErrorBody } from "./profile-model";

test("tên rỗng → fields.name và error là câu đó", () => {
  const parsed = profileUpdateSchema.safeParse({ name: "  " });
  assert.equal(parsed.success, false);
  if (parsed.success) return;
  const body = profileFieldErrorBody(parsed.error);
  assert.equal(body.fields.name, "Họ tên không được để trống");
  assert.equal(body.error, "Họ tên không được để trống");
});

test("email sai → fields.contactEmail có câu lỗi", () => {
  const parsed = profileUpdateSchema.safeParse({ name: "An", jobTitle: "", phone: "", contactEmail: "khong-phai-email" });
  assert.equal(parsed.success, false);
  if (parsed.success) return;
  const body = profileFieldErrorBody(parsed.error);
  assert.equal(body.fields.contactEmail, "Email không hợp lệ");
  assert.equal(body.error, "Email không hợp lệ");
});
