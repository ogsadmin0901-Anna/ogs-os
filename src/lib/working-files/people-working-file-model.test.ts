import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { WorkingLinkRow } from "@/lib/crm/customer-working-link-model";
import { filterFinFiles, finOrderedColumns, finRowSource, finVisibleColumns, DEFAULT_FIN_FILE_QUERY, finColumns } from "@/lib/working-files/fin-working-file-model";
import { defaultWorkingFileColumns } from "@/lib/working-files/working-file-model";
import {
  PEOPLE_DEFAULT_COLUMN_IDS,
  PEOPLE_FILE_LAYOUT,
  PEOPLE_TYPE_COLUMN_ID,
  PEOPLE_TYPE_OTHER_ID,
  PEOPLE_TYPE_PAYROLL_ID,
  canSeePeopleFile,
  findPeopleDuplicate,
  googleFileId,
  isSamePeopleLink,
  peopleDuplicateNames,
  peopleEffectiveTypeIds,
  peopleFileSensitivity,
  peopleTypeColumn,
  peopleTypeOptionId,
  peopleTypeTone,
  visiblePeopleFiles,
  withEffectiveTypeCell,
} from "@/lib/working-files/people-working-file-model";

const root = join(__dirname, "..", "..", "..");
const GROUP = "wfc_hr_group";
const columns = [...defaultWorkingFileColumns("hr"), peopleTypeColumn()];
const NO_SALARY = { canSalary: false };
const SALARY = { canSalary: true };

// ---------- Type hiệu lực (G3: suy từ Nhóm lúc đọc) ----------

test("Type đã lưu thắng Nhóm; Type trống → suy từ Nhóm; Nhóm trống / tự thêm → Other", () => {
  assert.deepEqual(peopleEffectiveTypeIds({ [PEOPLE_TYPE_COLUMN_ID]: PEOPLE_TYPE_OTHER_ID, [GROUP]: "wfo_hr_grp_payroll" }), [PEOPLE_TYPE_OTHER_ID]);
  assert.deepEqual(peopleEffectiveTypeIds({ [GROUP]: "wfo_hr_grp_payroll" }), [PEOPLE_TYPE_PAYROLL_ID]);
  assert.deepEqual(peopleEffectiveTypeIds({ [GROUP]: "wfo_hr_grp_labor_contract" }), [peopleTypeOptionId("labor_contract")]);
  assert.deepEqual(peopleEffectiveTypeIds({ [GROUP]: "wfo_hr_grp_insurance" }), [peopleTypeOptionId("insurance")]);
  assert.deepEqual(peopleEffectiveTypeIds({ [GROUP]: "o_tu_them" }), [PEOPLE_TYPE_OTHER_ID]);
  assert.deepEqual(peopleEffectiveTypeIds({}), [PEOPLE_TYPE_OTHER_ID]);
  assert.deepEqual(peopleEffectiveTypeIds(null), [PEOPLE_TYPE_OTHER_ID]);
  assert.deepEqual(peopleEffectiveTypeIds({ [PEOPLE_TYPE_COLUMN_ID]: "", [GROUP]: "wfo_hr_grp_payroll" }), [PEOPLE_TYPE_PAYROLL_ID]);
});

test("Độ nhạy cảm: Lương = lương; Hồ sơ / HĐLĐ / BHXH = hồ sơ; Other / tự thêm = thường; nhiều Type → mức cao nhất", () => {
  assert.equal(peopleFileSensitivity({ [PEOPLE_TYPE_COLUMN_ID]: PEOPLE_TYPE_PAYROLL_ID }), "salary");
  assert.equal(peopleFileSensitivity({ [GROUP]: "wfo_hr_grp_payroll" }), "salary");
  for (const slug of ["profile", "labor_contract", "insurance"] as const) {
    assert.equal(peopleFileSensitivity({ [PEOPLE_TYPE_COLUMN_ID]: peopleTypeOptionId(slug) }), "profile", slug);
  }
  assert.equal(peopleFileSensitivity({ [PEOPLE_TYPE_COLUMN_ID]: PEOPLE_TYPE_OTHER_ID }), "normal");
  assert.equal(peopleFileSensitivity({ [PEOPLE_TYPE_COLUMN_ID]: "o_tu_them" }), "normal");
  assert.equal(peopleFileSensitivity({ [PEOPLE_TYPE_COLUMN_ID]: [PEOPLE_TYPE_OTHER_ID, PEOPLE_TYPE_PAYROLL_ID] }), "salary");
});

// ---------- AC2: lọc quyền ----------

test("AC2: người không có quyền lương không thấy file Lương (kể cả dòng cũ Nhóm Lương, Type trống); có quyền thấy hết", () => {
  const files = [
    { id: "a", values: { [PEOPLE_TYPE_COLUMN_ID]: PEOPLE_TYPE_PAYROLL_ID } },
    { id: "b", values: { [GROUP]: "wfo_hr_grp_payroll" } },
    { id: "c", values: { [PEOPLE_TYPE_COLUMN_ID]: peopleTypeOptionId("profile") } },
    { id: "d", values: { [GROUP]: "wfo_hr_grp_insurance" } },
    { id: "e", values: {} },
    // Nhóm Lương nhưng đã gán Type Other → theo Type (file thường).
    { id: "f", values: { [PEOPLE_TYPE_COLUMN_ID]: PEOPLE_TYPE_OTHER_ID, [GROUP]: "wfo_hr_grp_payroll" } },
  ];
  assert.deepEqual(
    visiblePeopleFiles(files, NO_SALARY).map((f) => f.id),
    ["c", "d", "e", "f"],
  );
  assert.deepEqual(
    visiblePeopleFiles(files, SALARY).map((f) => f.id),
    ["a", "b", "c", "d", "e", "f"],
  );
  assert.equal(canSeePeopleFile({ [GROUP]: "wfo_hr_grp_payroll" }, NO_SALARY), false);
  assert.equal(canSeePeopleFile({ [PEOPLE_TYPE_COLUMN_ID]: peopleTypeOptionId("profile") }, NO_SALARY), true);
});

test("Ô Type gửi ra: dòng cũ chưa có Type → điền Type suy từ Nhóm (badge + bộ lọc); dòng có Type giữ nguyên", () => {
  const typeCol = peopleTypeColumn();
  assert.deepEqual(withEffectiveTypeCell({}, { [GROUP]: "wfo_hr_grp_insurance" }, typeCol), { [typeCol.id]: peopleTypeOptionId("insurance") });
  assert.deepEqual(withEffectiveTypeCell({ [typeCol.id]: PEOPLE_TYPE_OTHER_ID }, { [typeCol.id]: PEOPLE_TYPE_OTHER_ID, [GROUP]: "wfo_hr_grp_payroll" }, typeCol), {
    [typeCol.id]: PEOPLE_TYPE_OTHER_ID,
  });
  // Type đã lưu là lựa chọn đã bị bỏ khỏi cột → không tự điền Type khác.
  assert.deepEqual(withEffectiveTypeCell({}, { [typeCol.id]: "o_da_bo", [GROUP]: "wfo_hr_grp_payroll" }, typeCol), {});
  assert.deepEqual(withEffectiveTypeCell({}, {}, null), {});
});

// ---------- Bố cục 6 cột ----------

test("6 cột mặc định đúng thứ tự Name | URL | Type | Source | Status | Created date; không Nhóm, không Brand", () => {
  const shown = finVisibleColumns(finColumns(columns), null, PEOPLE_FILE_LAYOUT);
  assert.deepEqual(
    shown.map((c) => c.id),
    [...PEOPLE_DEFAULT_COLUMN_IDS],
  );
  assert.deepEqual(
    shown.map((c) => c.name),
    ["Name", "URL", "Type", "Source", "Status", "Created time"],
  );
  assert.ok(!finOrderedColumns(columns, PEOPLE_FILE_LAYOUT).some((c) => c.key === "group" || c.type === "BRAND"));
});

test("Source / lọc theo bố cục People; màu Type dùng lại badge FIN", () => {
  const row = (id: string, cells: WorkingLinkRow["cells"]) => ({ id, name: id, cells });
  const rows = [
    row("a", { wfc_hr_source: "wfo_hr_src_internal", wfc_hr_status: "wfo_hr_st_active", [PEOPLE_TYPE_COLUMN_ID]: PEOPLE_TYPE_PAYROLL_ID }),
    row("b", { wfc_hr_source: "wfo_hr_src_external", wfc_hr_status: "wfo_hr_st_closed", [PEOPLE_TYPE_COLUMN_ID]: PEOPLE_TYPE_OTHER_ID }),
  ];
  assert.equal(finRowSource(rows[0], columns, PEOPLE_FILE_LAYOUT)?.kind, "internal");
  assert.equal(finRowSource(rows[1], columns, PEOPLE_FILE_LAYOUT)?.kind, "external");
  // Mặc định Status = Active.
  assert.deepEqual(
    filterFinFiles(rows, DEFAULT_FIN_FILE_QUERY, columns, PEOPLE_FILE_LAYOUT).map((r) => r.id),
    ["a"],
  );
  assert.deepEqual(
    filterFinFiles(rows, { ...DEFAULT_FIN_FILE_QUERY, status: "all", source: "external" }, columns, PEOPLE_FILE_LAYOUT).map((r) => r.id),
    ["b"],
  );
  // Tìm theo tên Type (không dấu).
  assert.deepEqual(
    filterFinFiles(rows, { ...DEFAULT_FIN_FILE_QUERY, status: "all", q: "luong" }, columns, PEOPLE_FILE_LAYOUT).map((r) => r.id),
    ["a"],
  );
  assert.equal(peopleTypeTone(PEOPLE_TYPE_PAYROLL_ID), "type-bank");
  assert.equal(peopleTypeTone(PEOPLE_TYPE_OTHER_ID), "");
  assert.equal(peopleTypeTone("o_tu_them"), "");
});

// ---------- AC1: chặn trùng ----------

test("ID file Google: Drive / Docs / Sheets / Slides / thư mục / ?id=; link khác → null", () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz_-012";
  assert.equal(googleFileId(`https://drive.google.com/file/d/${id}/view?usp=sharing`), id);
  assert.equal(googleFileId(`https://docs.google.com/spreadsheets/d/${id}/edit#gid=0`), id);
  assert.equal(googleFileId(`https://docs.google.com/document/u/0/d/${id}/edit`), id);
  assert.equal(googleFileId(`https://docs.google.com/presentation/d/${id}`), id);
  assert.equal(googleFileId(`https://drive.google.com/drive/u/1/folders/${id}`), id);
  assert.equal(googleFileId(`https://drive.google.com/open?id=${id}`), id);
  assert.equal(googleFileId(`https://example.com/file/d/${id}`), null);
  assert.equal(googleFileId("khong phai link"), null);
});

test("AC1: cùng URL (chuẩn hoá) hoặc cùng ID file Drive → trùng; link khác → không", () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz_-012";
  const files = [
    { id: "x", url: `https://docs.google.com/spreadsheets/d/${id}/edit` },
    { id: "y", url: "https://example.com/Bao-Cao/" },
  ];
  assert.equal(findPeopleDuplicate(`https://docs.google.com/spreadsheets/d/${id}/edit`, files, null), "x");
  assert.equal(findPeopleDuplicate(`https://drive.google.com/file/d/${id}/view`, files, null), "x");
  assert.equal(findPeopleDuplicate("  HTTPS://EXAMPLE.COM/Bao-Cao  ", files, null), "y");
  assert.equal(findPeopleDuplicate("https://example.com/bao-cao", files, null), null);
  assert.equal(findPeopleDuplicate(`https://docs.google.com/spreadsheets/d/${id}/edit`, files, "x"), null);
  assert.equal(isSamePeopleLink("https://a.com/x", "https://a.com/y"), false);
  assert.deepEqual(peopleDuplicateNames(`https://drive.google.com/open?id=${id}`, [{ id: "x", name: "Bảng lương", url: files[0].url }], null), ["Bảng lương"]);
});

// ---------- AC3: file SQL chỉ thêm ----------

test("AC3: file SQL OGS-424 chỉ thêm cột Type (id trùng code), không UPDATE / DELETE dòng nào, không BEGIN / COMMIT", () => {
  const sql = readFileSync(join(root, "prisma/sql/2027-01-01-ogs424-people-working-file-type.sql"), "utf8");
  const body = sql
    .split("\n")
    .filter((l) => !l.trimStart().startsWith("--"))
    .join("\n");
  assert.doesNotMatch(body, /\b(UPDATE|DELETE|DROP|ALTER|TRUNCATE|BEGIN|COMMIT)\b/i);
  assert.match(body, /ON CONFLICT DO NOTHING;/);
  const col = peopleTypeColumn();
  assert.ok(body.includes(`('${col.id}', 'HR', 'type', 'Type', 'SELECT', ${col.position}, false,`));
  for (const o of col.options) assert.ok(body.includes(`{"id": "${o.id}", "name": "${o.name}", "color": "${o.color}"}`), o.id);
});
