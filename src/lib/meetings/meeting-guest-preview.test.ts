// node:test — chạy: npx tsx --test src/lib/meetings/meeting-guest-preview.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import { agendaFromDescription, agendaMasked, eventDescription, guestPreview, maskFinancial, MONEY_MASK } from "@/lib/meetings/meeting-guest-preview";

test("maskFinancial: che số tiền / tỉ lệ, giữ ngày giờ và số thường (AC10)", () => {
  const masked = maskFinancial("Báo giá 50tr, cọc 1.200.000 đ, $1,500, VND 300.000, biên lợi nhuận 15%, ngân sách 3 tỷ, 2.500.000.000");
  assert.equal(masked.includes("50tr"), false);
  assert.equal(masked.includes("1.200.000"), false);
  assert.equal(masked.includes("1,500"), false);
  assert.equal(masked.includes("300.000"), false);
  assert.equal(masked.includes("15%"), false);
  assert.equal(masked.includes("3 tỷ"), false);
  assert.equal(masked.includes("2.500.000.000"), false);
  assert.ok(masked.includes(MONEY_MASK));
  assert.equal(maskFinancial("Họp lúc 9h ngày 05/01/2027, phòng 302, quý 1 năm 2027"), "Họp lúc 9h ngày 05/01/2027, phòng 302, quý 1 năm 2027");
});

test("eventDescription: có khách ngoài → che số tiền, không link Ogs OS; chỉ người OGS → Agenda + link", () => {
  assert.equal(eventDescription({ agenda: "Giá 20tr", qmsUrl: "https://os/x", hasGuests: true }), `Giá ${MONEY_MASK}`);
  assert.equal(eventDescription({ agenda: "Giá 20tr", qmsUrl: "https://os/x", hasGuests: false }), "Giá 20tr\n\nMở trên Ogs OS: https://os/x");
  assert.equal(eventDescription({ agenda: null, qmsUrl: null, hasGuests: false }), "");
});

test("agendaFromDescription: bỏ HTML đơn giản + dòng link Ogs OS cuối", () => {
  assert.equal(agendaFromDescription("A<br/>B &amp; C\n\nMở trên Ogs OS: https://os/x"), "A\nB & C");
  assert.equal(agendaFromDescription("<p>Một</p><p>Hai</p>"), "Một\nHai");
});

test("guestPreview: tiêu đề, mô tả công khai, link họp / địa điểm; không có Working link hay Không gian", () => {
  const online = guestPreview({ title: " Demo ", agenda: "Chi phí 5 triệu", mode: "ONLINE", location: null, meetUrl: null });
  assert.deepEqual(online, { title: "Demo", description: `Chi phí ${MONEY_MASK}`, link: null, meetPending: true, place: null, moneyExposed: false });
  const typed = guestPreview({ title: "Demo", agenda: null, mode: "ONLINE", location: "https://zoom.us/j/1", meetUrl: "https://meet.google.com/abc" });
  assert.equal(typed.link, "https://zoom.us/j/1");
  const offline = guestPreview({ title: "Demo", agenda: null, mode: "OFFLINE", location: "Phòng 3", meetUrl: null });
  assert.deepEqual([offline.place, offline.link, offline.meetPending], ["Phòng 3", null, false]);
  assert.deepEqual(Object.keys(online).sort(), ["description", "link", "meetPending", "moneyExposed", "place", "title"]);
});

test("guestPreview: tiêu đề / địa điểm có số tiền → cảnh báo (2 trường này gửi nguyên văn, AC10)", () => {
  assert.equal(guestPreview({ title: "Chốt HĐ 500tr", agenda: null, mode: "ONLINE", location: null, meetUrl: null }).moneyExposed, true);
  assert.equal(guestPreview({ title: "Demo", agenda: null, mode: "OFFLINE", location: "Quán cà phê 50k", meetUrl: null }).moneyExposed, true);
  assert.equal(guestPreview({ title: "Họp quý 1 năm 2027", agenda: "Ngân sách 3 tỷ", mode: "OFFLINE", location: "Phòng 302", meetUrl: null }).moneyExposed, false);
});

test("agendaMasked: chỉ khi có khách ngoài và Agenda có số tiền", () => {
  assert.equal(agendaMasked({ agenda: "Ngân sách 3 tỷ", hasGuests: true }), true);
  assert.equal(agendaMasked({ agenda: "Ngân sách 3 tỷ", hasGuests: false }), false);
  assert.equal(agendaMasked({ agenda: "Chạy demo", hasGuests: true }), false);
  assert.equal(agendaMasked({ agenda: null, hasGuests: true }), false);
});
