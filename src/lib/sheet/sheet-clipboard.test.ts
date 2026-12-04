import { test } from "node:test";
import assert from "node:assert/strict";
import { parseClipboardText, parseTsvText, toTsvText } from "./sheet-clipboard";

test("parseTsvText: 3 dòng × 2 cột chép từ Google Sheets, bỏ dòng trống cuối", () => {
  assert.deepEqual(parseTsvText("a@x.vn\tCông ty A\r\nb@x.vn\tCông ty B\r\nc@x.vn\tCông ty C\r\n"), [
    ["a@x.vn", "Công ty A"],
    ["b@x.vn", "Công ty B"],
    ["c@x.vn", "Công ty C"],
  ]);
});

test("parseTsvText: chữ có ; và , vẫn là 1 ô (không đoán dấu tách như ô số)", () => {
  assert.deepEqual(parseTsvText("vip, enterprise; hà nội"), [["vip, enterprise; hà nội"]]);
});

test("parseTsvText: ô trong ngoặc kép chứa xuống dòng / tab / ngoặc kép", () => {
  assert.deepEqual(parseTsvText('"dòng 1\ndòng 2"\tB\n"có ""ngoặc"""\t"a\tb"'), [
    ["dòng 1\ndòng 2", "B"],
    ['có "ngoặc"', "a\tb"],
  ]);
});

test("parseTsvText: ngoặc kép không đóng đúng chỗ → giữ nguyên chữ", () => {
  assert.deepEqual(parseTsvText('"abc\tx'), [['"abc', "x"]]);
  assert.deepEqual(parseTsvText('"12" inch\tx'), [['"12" inch', "x"]]);
});

test("parseTsvText: rỗng / chỉ xuống dòng → không có ô; ô trống giữa dòng giữ lại", () => {
  assert.deepEqual(parseTsvText(""), []);
  assert.deepEqual(parseTsvText("\r\n"), []);
  assert.deepEqual(parseTsvText("a\t\tc"), [["a", "", "c"]]);
});

test("toTsvText ↔ parseTsvText: chép ra rồi dán lại giữ đúng nội dung", () => {
  const matrix = [
    ["Nguyễn Văn A", "ghi chú\nnhiều dòng", 'có "ngoặc"'],
    ["", "x\ty", "0901234567"],
  ];
  assert.deepEqual(parseTsvText(toTsvText(matrix)), matrix);
});

test("parseClipboardText (ô số KPI) giữ hành vi cũ", () => {
  assert.deepEqual(parseClipboardText("1,2tr\n3"), [["1,2tr"], ["3"]]);
  assert.deepEqual(parseClipboardText("1;2\n3;4\n"), [["1", "2"], ["3", "4"]]);
});
