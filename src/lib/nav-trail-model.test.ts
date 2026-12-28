// node:test — chạy: npx tsx --test src/lib/nav-trail-model.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  EMPTY_TRAIL,
  backAction,
  fromContextTarget,
  listCrumbLabel,
  listUrl,
  matchListRoute,
  originList,
  parseFromParam,
  rememberedList,
  visitUrl,
  type NavTrail,
} from "@/lib/nav-trail-model";

const walk = (...urls: string[]): NavTrail => urls.reduce((t, u) => visitUrl(t, u).trail, EMPTY_TRAIL);

test("matchListRoute / listCrumbLabel: CRM, Dự án, Việc của tôi", () => {
  const crm = matchListRoute("/spaces/s1/customers?f=open");
  assert.equal(crm?.id, "crm-customers");
  assert.equal(listCrumbLabel(crm!, "/spaces/s1/customers?f=open"), "Khách hàng · Có deal mở");
  assert.equal(matchListRoute("/spaces/s1/projects")?.id, "projects");
  assert.equal(matchListRoute("/calendar?view=tasks&group=space")?.id, "my-work");
  assert.equal(listCrumbLabel(matchListRoute("/calendar?view=tasks&group=space")!, "/calendar?view=tasks&group=space"), "Công việc · Theo space");
  assert.equal(matchListRoute("/calendar"), null);
  assert.equal(matchListRoute("/spaces/s1/customers/c1"), null);
});

test("AC5 — listUrl chỉ giữ tham số lọc của danh sách, bỏ tham số lạ", () => {
  const route = matchListRoute("/spaces/s1/customers")!;
  assert.equal(listUrl(route, "/spaces/s1/customers?f=open&q=0912345678&email=a@b.c&pic=u1"), "/spaces/s1/customers?f=open&pic=u1");
});

test("AC2 — danh sách đã lọc → mở bản ghi: cấp danh sách trỏ về đúng URL đã lọc", () => {
  const trail = walk("/spaces/s1/customers", "/spaces/s1/customers?f=open&sort=touch", "/spaces/s1/customers/c1");
  assert.deepEqual(rememberedList(trail, "/spaces/s1/customers"), {
    href: "/spaces/s1/customers?f=open&sort=touch",
    label: "Khách hàng · Có deal mở",
    routeId: "crm-customers",
    filter: "Có deal mở",
  });
  // Đổi lọc = thay URL, không thêm bước lịch sử.
  assert.equal(trail.stack.length, 2);
});

test("AC1 — Việc của tôi (đã lọc) → task: task nhớ danh sách đã mở nó; Back về danh sách", () => {
  let trail = walk("/calendar?view=tasks", "/calendar?view=tasks&group=space", "/spaces/s2/work-items/w1");
  assert.deepEqual(originList(trail, "/spaces/s2/work-items/w1"), {
    href: "/calendar?view=tasks&group=space",
    label: "Công việc · Theo space",
    routeId: "my-work",
    filter: "Theo space",
    path: "/calendar",
  });
  assert.deepEqual(backAction(trail, "/spaces/s2"), { kind: "back" });
  const back = visitUrl(trail, "/calendar?view=tasks&group=space");
  assert.equal(back.move, "pop");
  trail = back.trail;
  assert.equal(trail.stack.length, 1);
});

test("OGS-190 — danh sách của thẻ Còn phải thu (kỳ + trạng thái HĐ) → hóa đơn: breadcrumb về đúng danh sách đã lọc", () => {
  // OGS-340: kỳ của tab là kỳ chung ?ky= (thay ?month= riêng).
  const list = "/ceo?tab=ops&ky=2026-11&status=SIGNED&card=receivable";
  const trail = walk("/ceo?tab=ops&ky=2026-11&status=SIGNED", list, "/finance/invoices/i1");
  assert.deepEqual(originList(trail, "/finance/invoices/i1"), {
    href: list,
    label: "Tổng quan CEO · Còn phải thu",
    routeId: "ceo-list",
    filter: "Còn phải thu",
    path: "/ceo",
  });
  assert.equal(listUrl(matchListRoute(list)!, `${list}&x=1`), list, "bỏ tham số lạ");
  assert.equal(matchListRoute("/ceo"), null);
  assert.equal(matchListRoute("/ceo?tab=ops&month=2026-11"), null);
});

test("Nút Quay lại: mở bằng link trực tiếp → về danh sách mặc định của khu", () => {
  const trail = walk("/spaces/s1/customers/c1");
  assert.deepEqual(backAction(trail, "/spaces/s1/customers"), { kind: "go", href: "/spaces/s1/customers" });
  assert.equal(rememberedList(trail, "/spaces/s1/customers"), null);
  assert.equal(originList(trail, "/spaces/s1/customers/c1"), null);
});

test("OGS-231 — đã ghé Việc của tôi rồi mở Lịch (cùng /calendar): cấp trang Lịch không mang tên Việc của tôi", () => {
  const trail = walk("/calendar?view=tasks", "/calendar");
  assert.equal(rememberedList(trail, "/calendar", "/calendar"), null);
  assert.equal(rememberedList(trail, "/calendar", "/calendar?view=week"), null);
  // Đang ở đúng Việc của tôi → vẫn là danh sách đã nhớ.
  assert.equal(rememberedList(trail, "/calendar", "/calendar?view=tasks")?.routeId, "my-work");
  // Cấp danh sách phía trên trang đang mở (không phải chính trang) giữ như cũ.
  const crm = walk("/spaces/s1/customers?f=open", "/spaces/s1/customers/c1");
  assert.equal(rememberedList(crm, "/spaces/s1/customers", "/spaces/s1/customers/c1")?.href, "/spaces/s1/customers?f=open");
  assert.equal(rememberedList(crm, "/spaces/s1/customers", "/spaces/s1/customers?f=open")?.label, "Khách hàng · Có deal mở");
});

test("Bản ghi → bản ghi khác: không ghi đè nơi mở bằng trang không phải danh sách", () => {
  const trail = walk("/spaces/s1/projects?scope=all", "/spaces/s1/projects/p1", "/spaces/s1/work-items/w1");
  assert.equal(originList(trail, "/spaces/s1/projects/p1")?.href, "/spaces/s1/projects?scope=all");
  assert.equal(originList(trail, "/spaces/s1/work-items/w1"), null);
});

test("fromContextTarget / parseFromParam", () => {
  assert.deepEqual(fromContextTarget("/spaces/s1/work-items/w1"), { kind: "workItem", spaceId: "s1", id: "w1" });
  assert.deepEqual(fromContextTarget("/spaces/s1/projects/p1"), { kind: "project", spaceId: "s1", id: "p1" });
  assert.equal(fromContextTarget("/spaces/s1/work-items/w1/spec"), null);
  assert.equal(parseFromParam("cmabc123"), "cmabc123");
  assert.equal(parseFromParam("Nguyễn Văn A"), null);
  assert.equal(parseFromParam(""), null);
});
