import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import * as XLSX from "xlsx";
import { assertZipWithinLimits, PlanFileError, PLAN_FILE_MAX_UNZIPPED_BYTES, PLAN_FILE_MAX_ZIP_ENTRIES, PLAN_FILE_MAX_ZIP_INPUT_BYTES, xlsxToText } from "./plan-file";

function book(sheets: Record<string, unknown[][]>, tweak?: (wb: XLSX.WorkBook) => void): Buffer {
  const wb = XLSX.utils.book_new();
  for (const [name, rows] of Object.entries(sheets)) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name);
  }
  tweak?.(wb);
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

test("xlsxToText: mỗi sheet một khối + bảng Markdown", () => {
  const buf = book({
    "Mục tiêu": [["Chỉ tiêu", "Giá trị"], ["Doanh thu", 100], ["Khách", 50]],
    "Giải pháp": [["A", "B"], ["x", "y"]],
  });
  const r = xlsxToText(buf);
  assert.ok(r.text.includes("## Sheet: Mục tiêu"));
  assert.ok(r.text.includes("## Sheet: Giải pháp"));
  assert.deepEqual(r.sheets, [
    { name: "Mục tiêu", rows: 3, cols: 2 },
    { name: "Giải pháp", rows: 2, cols: 2 },
  ]);
  assert.equal(r.truncated, false);
});

test("xlsxToText: ô công thức lấy giá trị đã tính", () => {
  const buf = book({ S: [[2]] }, (wb) => {
    wb.Sheets.S["B1"] = { t: "n", f: "A1*2", v: 4 };
    wb.Sheets.S["!ref"] = "A1:B1";
  });
  const r = xlsxToText(buf);
  assert.ok(r.text.includes("| 2 | 4 |"), r.text);
});

test("xlsxToText: ô gộp chỉ ghi 1 lần ở ô trên-trái", () => {
  const buf = book({ S: [["Tiêu đề", "TRUNG"], ["a", "b"]] }, (wb) => {
    wb.Sheets.S["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }];
  });
  const r = xlsxToText(buf);
  assert.ok(r.text.includes("Tiêu đề"));
  assert.ok(!r.text.includes("TRUNG"), r.text);
});

test("xlsxToText: vùng gộp khổng lồ không treo, giá trị trên-trái vẫn 1 lần", () => {
  const buf = book({ S: [["Goc", "TRUNG"], ["a", "b"]] });
  const wb = XLSX.read(buf, { type: "buffer" });
  wb.Sheets.S["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 1048575, c: 16383 } }];
  const big = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const t0 = Date.now();
  const r = xlsxToText(big);
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(r.text.split("Goc").length - 1, 1);
  assert.ok(!r.text.includes("TRUNG"));
});

test("xlsxToText: 5000 vùng gộp khổng lồ chồng nhau vẫn chạy nhanh", () => {
  const buf = book({ S: [["Goc", "TRUNG"], ["a", "b"]] });
  const wb = XLSX.read(buf, { type: "buffer" });
  wb.Sheets.S["!merges"] = Array.from({ length: 5000 }, () => ({ s: { r: 0, c: 0 }, e: { r: 1048575, c: 16383 } }));
  const big = XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
  const t0 = Date.now();
  const r = xlsxToText(big);
  assert.ok(Date.now() - t0 < 3000);
  assert.equal(r.text.split("Goc").length - 1, 1);
});

test("xlsxToText: dòng trống xen kẽ không bị coi là cắt", () => {
  const r = xlsxToText(book({ S: [["a"], [], ["b"], [], [], ["c"]] }));
  assert.equal(r.truncated, false);
  assert.ok(!r.text.includes("(đã cắt"));
  assert.ok(r.text.includes("| c |"));
});

test("xlsxToText: vượt maxBytes giữ phần đầu + ghi chú, sheet sau vẫn có tên", () => {
  const rows = Array.from({ length: 50 }, (_, i) => [`cot-a-${i}`, `cot-b-${i}`]);
  const buf = book({ Dau: rows, Sau: [["x", "y"]] });
  const r = xlsxToText(buf, { maxBytes: 300 });
  assert.equal(r.truncated, true);
  assert.ok(r.text.includes("## Sheet: Dau"));
  assert.ok(r.text.includes("cot-a-0"), r.text);
  assert.ok(r.text.includes("(đã cắt"));
  assert.ok(r.text.includes("## Sheet: Sau"));
  assert.ok(Buffer.byteLength(r.text, "utf8") < 600);
});

test("xlsxToText: sheet khổng lồ bị cắt dòng + cột, vẫn báo kích thước thật", () => {
  const buf = book({ Big: [["a"]] }, (wb) => {
    wb.Sheets.Big["B1"] = { t: "s", v: "z" };
    wb.Sheets.Big["DZ3000"] = { t: "s", v: "far" };
    wb.Sheets.Big["!ref"] = "A1:DZ3000";
  });
  const r = xlsxToText(buf, { maxRows: 10 });
  assert.equal(r.truncated, true);
  assert.equal(r.sheets[0].rows, 3000);
  assert.ok(r.text.includes("(đã cắt"));
  assert.ok(Buffer.byteLength(r.text, "utf8") < 5000);
});

test("xlsxToText: chỉ đọc 20 sheet đầu, ghi chú sheet bị bỏ", () => {
  const sheets: Record<string, unknown[][]> = {};
  for (let i = 1; i <= 22; i++) sheets[`S${i}`] = [["v"]];
  const r = xlsxToText(book(sheets));
  assert.equal(r.sheets.length, 20);
  assert.equal(r.truncated, true);
  assert.ok(r.text.includes("S21") && r.text.includes("S22"));
  assert.ok(!r.text.includes("## Sheet: S21"));
});

test("xlsxToText: bỏ qua sheet chỉ có ô trống (0 cột)", () => {
  const r = xlsxToText(book({ Trong: [[]], Co: [["a"]] }));
  assert.deepEqual(r.sheets.map((s) => s.name), ["Co"]);
});

test("xlsxToText: ký tự | được thoát", () => {
  const r = xlsxToText(book({ S: [["a|b", "c"]] }));
  assert.ok(r.text.includes("a\\|b"));
});

test("xlsxToText: cắt ở 2.000 dòng / sheet", () => {
  const rows: unknown[][] = [["n"]];
  for (let i = 0; i < 2499; i++) rows.push([i]);
  const r = xlsxToText(book({ Lon: rows }));
  assert.equal(r.truncated, true);
  assert.ok(r.text.includes("(đã cắt"));
  assert.equal(r.sheets[0].rows, 2500);
});

test("xlsxToText: file hỏng ném PlanFileError", () => {
  assert.throws(() => xlsxToText(Buffer.from("not a zip")), PlanFileError);
});

test("xlsxToText: workbook rỗng", () => {
  const r = xlsxToText(book({ Trong: [] }));
  assert.deepEqual(r.sheets, []);
  assert.equal(r.text, "(File không có dữ liệu)");
});

test("assertZipWithinLimits: workbook bình thường qua", () => {
  assert.doesNotThrow(() => assertZipWithinLimits(book({ S: [["a"]] })));
});

test("assertZipWithinLimits: thư mục khai dung lượng giải nén khổng lồ bị từ chối", () => {
  const buf = book({ S: [["a"]] });
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  const cd = buf.readUInt32LE(eocd + 16);
  buf.writeUInt32LE(PLAN_FILE_MAX_UNZIPPED_BYTES + 1, cd + 24);
  assert.throws(() => xlsxToText(buf), PlanFileError);
});

test("assertZipWithinLimits: zip cụt / hỏng bị từ chối", () => {
  const buf = book({ S: [["a"]] });
  assert.throws(() => assertZipWithinLimits(buf.subarray(0, buf.length - 30)), PlanFileError);
  assert.throws(() => assertZipWithinLimits(Buffer.from("PK\x03\x04 không phải zip")), PlanFileError);
});

// ---- zip tự dựng: số khai (local header + thư mục trung tâm) nói dối được, nhiều mục thư mục trỏ chung 1 local header được ----

type ZipFile = { name: string; data: Buffer; method: number; declaredSize: number };

/** Zip tối giản: mỗi file 1 local header; `refs` = mục thư mục trung tâm, mỗi mục trỏ tới file thứ i (mặc định mỗi file 1 mục). */
function craftZip(files: ZipFile[], refs: number[] = files.map((_, i) => i)): Buffer {
  const locals: Buffer[] = [];
  const offsets: number[] = [];
  let at = 0;
  for (const f of files) {
    const name = Buffer.from(f.name);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(f.method, 8);
    h.writeUInt32LE(f.data.length, 18);
    h.writeUInt32LE(f.declaredSize, 22);
    h.writeUInt16LE(name.length, 26);
    offsets.push(at);
    locals.push(h, name, f.data);
    at += h.length + name.length + f.data.length;
  }
  const cd: Buffer[] = [];
  for (const i of refs) {
    const f = files[i];
    const name = Buffer.from(f.name);
    const h = Buffer.alloc(46);
    h.writeUInt32LE(0x02014b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(20, 6);
    h.writeUInt16LE(f.method, 10);
    h.writeUInt32LE(f.data.length, 20);
    h.writeUInt32LE(f.declaredSize, 24);
    h.writeUInt16LE(name.length, 28);
    h.writeUInt32LE(offsets[i], 42);
    cd.push(h, name);
  }
  const cdBuf = Buffer.concat(cd);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(refs.length, 8);
  eocd.writeUInt16LE(refs.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(at, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

const MB = 1024 * 1024;

test("assertZipWithinLimits: zip tự dựng khai thật, nhỏ → qua", () => {
  const text = Buffer.from("xin chào");
  const zip = craftZip([
    { name: "a.txt", data: deflateRawSync(text), method: 8, declaredSize: text.length },
    { name: "b.txt", data: text, method: 0, declaredSize: text.length },
  ]);
  assert.doesNotThrow(() => assertZipWithinLimits(zip));
});

test("assertZipWithinLimits: khai 100 byte mà giải nén thật > 100 MB (1 mục) → từ chối", () => {
  const bomb = deflateRawSync(Buffer.alloc(PLAN_FILE_MAX_UNZIPPED_BYTES + 1));
  const zip = craftZip([{ name: "xl/worksheets/sheet1.xml", data: bomb, method: 8, declaredSize: 100 }]);
  assert.throws(() => assertZipWithinLimits(zip), (e: unknown) => e instanceof PlanFileError && /quá lớn khi giải nén/.test(e.message));
  assert.throws(() => xlsxToText(zip), PlanFileError);
});



test("assertZipWithinLimits: số khai ở local header vượt trần (SheetJS cấp bộ nhớ theo số này) → từ chối", () => {
  const text = Buffer.from("a");
  const zip = craftZip([{ name: "a.xml", data: deflateRawSync(text), method: 8, declaredSize: 0xfffffff0 }]);
  assert.throws(() => assertZipWithinLimits(zip), (e: unknown) => e instanceof PlanFileError && /quá lớn khi giải nén/.test(e.message));
});

test("assertZipWithinLimits: mục giải nén hỏng / kiểu nén lạ → từ chối", () => {
  const garbage = Buffer.from([0xff, 0xff, 0xff, 0xff, 0x00, 0x12]);
  assert.throws(() => assertZipWithinLimits(craftZip([{ name: "a.xml", data: garbage, method: 8, declaredSize: 10 }])), PlanFileError);
  const cut = deflateRawSync(Buffer.alloc(10_000, 97)).subarray(0, 5);
  assert.throws(() => assertZipWithinLimits(craftZip([{ name: "a.xml", data: cut, method: 8, declaredSize: 10_000 }])), PlanFileError);
  const lzma = { name: "a.xml", data: Buffer.from("x"), method: 14, declaredSize: 1 };
  assert.throws(() => assertZipWithinLimits(craftZip([lzma])), PlanFileError);
});

const tooBig = (e: unknown) => e instanceof PlanFileError && /quá lớn khi giải nén/.test(e.message);

test("assertZipWithinLimits: nhiều mục riêng khai 1 byte, mỗi mục 40 MB thật → cộng dồn thật, vượt 100 MB thì từ chối", () => {
  const chunk = deflateRawSync(Buffer.alloc(40 * MB));
  const file = (i: number): ZipFile => ({ name: `s${i}.xml`, data: chunk, method: 8, declaredSize: 1 });
  assert.doesNotThrow(() => assertZipWithinLimits(craftZip([file(1), file(2)])), "80 MB thật vẫn trong trần");
  assert.throws(() => assertZipWithinLimits(craftZip([file(1), file(2), file(3)])), tooBig);
});

test("assertZipWithinLimits: mục stored tính đúng số byte có thật (khai 0)", () => {
  const nearlyFull = { name: "a.xml", data: deflateRawSync(Buffer.alloc(PLAN_FILE_MAX_UNZIPPED_BYTES - MB / 2)), method: 8, declaredSize: 1 };
  const stored = { name: "b.bin", data: Buffer.alloc(MB), method: 0, declaredSize: 0 };
  assert.doesNotThrow(() => assertZipWithinLimits(craftZip([nearlyFull])));
  assert.throws(() => assertZipWithinLimits(craftZip([nearlyFull, stored])), tooBig);
});

test("assertZipWithinLimits: nhiều mục thư mục trỏ CHUNG 1 local header → từ chối", () => {
  const text = Buffer.from("xin chào");
  const files: ZipFile[] = [{ name: "a.xml", data: deflateRawSync(text), method: 8, declaredSize: text.length }];
  assert.doesNotThrow(() => assertZipWithinLimits(craftZip(files, [0])));
  assert.throws(() => assertZipWithinLimits(craftZip(files, [0, 0])), PlanFileError);
});

test("assertZipWithinLimits: vùng nén khai dài lấn sang mục sau / thư mục trung tâm → từ chối", () => {
  const text = Buffer.from("xin chào");
  const a = { name: "a.xml", data: deflateRawSync(text), method: 8, declaredSize: text.length };
  const b = { name: "b.xml", data: deflateRawSync(text), method: 8, declaredSize: text.length };
  const zip = craftZip([a, b]);
  assert.doesNotThrow(() => assertZipWithinLimits(zip));
  const cd = zip.readUInt32LE(zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 16);
  const overlapNext = Buffer.from(zip);
  overlapNext.writeUInt32LE(a.data.length + 5, cd + 20); // mục đầu khai số byte nén chồng lên local header mục sau
  assert.throws(() => assertZipWithinLimits(overlapNext), PlanFileError);
  const overlapCd = Buffer.from(zip);
  const secondCd = cd + 46 + Buffer.byteLength(a.name);
  overlapCd.writeUInt32LE(b.data.length + 5, secondCd + 20); // mục cuối lấn vào thư mục trung tâm
  assert.throws(() => assertZipWithinLimits(overlapCd), PlanFileError);
});

test("assertZipWithinLimits: luồng nén khai ngắn hơn thật (không kết thúc trong vùng của mục) → từ chối", () => {
  const data = deflateRawSync(Buffer.alloc(10_000, 97));
  const zip = craftZip([{ name: "a.xml", data, method: 8, declaredSize: 10_000 }]);
  const cd = zip.readUInt32LE(zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06])) + 16);
  zip.writeUInt32LE(data.length - 3, cd + 20);
  assert.throws(() => assertZipWithinLimits(zip), PlanFileError);
});

test("assertZipWithinLimits: nhồi khối deflate rỗng (ra 0 byte, tốn CPU) → vượt trần byte nén thì từ chối", () => {
  // Khối stored rỗng chưa-cuối = 5 byte (00 | LEN 0000 | NLEN FFFF); kết thúc bằng khối rỗng cuối (03 00).
  const perEntry = 16 * 1024;
  const blocks = Math.floor((perEntry - 2) / 5);
  const empty = Buffer.concat([Buffer.alloc(blocks * 5, Buffer.from([0x00, 0x00, 0x00, 0xff, 0xff])), Buffer.from([0x03, 0x00])]);
  const entries = Math.ceil(PLAN_FILE_MAX_ZIP_INPUT_BYTES / empty.length) + 1;
  assert.ok(entries <= PLAN_FILE_MAX_ZIP_ENTRIES, "đủ mục mà không chạm trần số mục");
  const file = (i: number): ZipFile => ({ name: `e${i}`, data: empty, method: 8, declaredSize: 0 });
  assert.doesNotThrow(() => assertZipWithinLimits(craftZip([file(0), file(1)])), "vài mục khối rỗng vẫn hợp lệ");
  const zip = craftZip(Array.from({ length: entries }, (_, i) => file(i)));
  assert.throws(() => assertZipWithinLimits(zip), tooBig);
});

test("assertZipWithinLimits: quá số mục cho phép → từ chối", () => {
  const files = (n: number): ZipFile[] => Array.from({ length: n }, (_, i) => ({ name: `f${i}`, data: Buffer.alloc(0), method: 0, declaredSize: 0 }));
  assert.doesNotThrow(() => assertZipWithinLimits(craftZip(files(PLAN_FILE_MAX_ZIP_ENTRIES))));
  assert.throws(
    () => assertZipWithinLimits(craftZip(files(PLAN_FILE_MAX_ZIP_ENTRIES + 1))),
    (e: unknown) => e instanceof PlanFileError && /quá nhiều thành phần/.test(e.message),
  );
});
