import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeBriefText, PROJECT_BRIEF_FIELDS } from "./project-brief";

test("normalizeBriefText: không gửi thì không đổi", () => {
  assert.equal(normalizeBriefText(undefined), undefined);
});

test("normalizeBriefText: xoá hết chữ (rỗng, chỉ khoảng trắng, null) thì lưu null", () => {
  assert.equal(normalizeBriefText(""), null);
  assert.equal(normalizeBriefText("   \n\t "), null);
  assert.equal(normalizeBriefText(null), null);
});

test("normalizeBriefText: cắt khoảng trắng đầu cuối, giữ xuống dòng ở giữa", () => {
  assert.equal(normalizeBriefText("  Dòng 1\n\nDòng 2  \n"), "Dòng 1\n\nDòng 2");
});

test("PROJECT_BRIEF_FIELDS: đúng thứ tự và chữ người giao viết", () => {
  assert.deepEqual(
    PROJECT_BRIEF_FIELDS.map((f) => f.title),
    ["What we're doing", "Why we're doing it"],
  );
  assert.equal(PROJECT_BRIEF_FIELDS[0].description, "Describe this project and the work it entails.");
  assert.equal(PROJECT_BRIEF_FIELDS[1].description, "Explain why this work is happening and the reasons that are driving it.");
});
