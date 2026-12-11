import { test } from "node:test";
import assert from "node:assert/strict";
import { customerPicPeople, matchesCustomerPic } from "./customer-pic-filter";

const an = { id: "u-an", name: "An", avatarUrl: "/a.png" };
const binh = { id: "u-binh", name: "Bình", avatarUrl: null };

test("customerPicPeople: gồm thành viên + người đã rời space nhưng còn phụ trách khách, mỗi người 1 lần", () => {
  const people = customerPicPeople(
    [binh, an],
    [{ owner: { id: "u-an", name: "An" } }, { owner: { id: "u-cuong", name: "Cường" } }, { owner: { id: "u-cuong", name: "Cường" } }, { owner: null }],
  );
  assert.deepEqual(people.map((p) => p.id), ["u-an", "u-binh", "u-cuong"]);
  assert.equal(people[0].avatarUrl, "/a.png");
  assert.equal(people[2].avatarUrl, null);
});

test("customerPicPeople: bỏ bot / admin kể cả khi họ đang phụ trách khách", () => {
  const people = customerPicPeople([an, { id: "u-bot", name: "Agent PO" }], [{ owner: { id: "u-admin", name: "Admin" } }], new Set(["u-bot", "u-admin"]));
  assert.deepEqual(people.map((p) => p.id), ["u-an"]);
});

test("customerPicPeople: không có thành viên, không có khách → danh sách rỗng", () => {
  assert.deepEqual(customerPicPeople([], []), []);
});

test("customerPicPeople: xếp theo tên tiếng Việt", () => {
  const people = customerPicPeople([{ id: "3", name: "Đức" }, { id: "1", name: "Dũng" }, { id: "2", name: "Anh" }], []);
  assert.deepEqual(people.map((p) => p.name), ["Anh", "Dũng", "Đức"]);
});

test("matchesCustomerPic: chưa chọn PIC → mọi khách khớp, kể cả khách chưa có PIC", () => {
  assert.equal(matchesCustomerPic({ owner: null }, []), true);
  assert.equal(matchesCustomerPic({ owner: { id: "u-an" } }, []), true);
});

test("matchesCustomerPic: chọn PIC → chỉ khách do người đó phụ trách", () => {
  assert.equal(matchesCustomerPic({ owner: { id: "u-an" } }, ["u-an"]), true);
  assert.equal(matchesCustomerPic({ owner: { id: "u-binh" } }, ["u-an"]), false);
  assert.equal(matchesCustomerPic({ owner: null }, ["u-an"]), false);
});

test("matchesCustomerPic (OGS-133): chọn nhiều PIC → khách của bất kỳ người nào đã chọn", () => {
  assert.equal(matchesCustomerPic({ owner: { id: "u-an" } }, ["u-binh", "u-an"]), true);
  assert.equal(matchesCustomerPic({ owner: { id: "u-binh" } }, ["u-binh", "u-an"]), true);
  assert.equal(matchesCustomerPic({ owner: { id: "u-cuong" } }, ["u-binh", "u-an"]), false);
  assert.equal(matchesCustomerPic({ owner: null }, ["u-binh", "u-an"]), false);
});
