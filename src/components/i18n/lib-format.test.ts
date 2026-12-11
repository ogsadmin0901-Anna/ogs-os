// Bản dịch câu chữ sinh trong src/lib (OGS-130): bản VI phải trùng hàm gốc trong src/lib (trừ chỗ đã Việt hoá thuật ngữ),
// bản EN không còn chữ tiếng Việt.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createTranslator } from "next-intl";
import en from "../../../messages/en.json";
import { testTranslator } from "@/i18n/test-translator";
import type { Translate } from "@/i18n/translate";
import { remainingText } from "@/lib/calendar-task-metrics";
import { formatDuration } from "@/lib/calendar-time";
import { formatLongDate, formatMonthTitle, formatWeekHeading, formatWeekHeadingShort } from "@/lib/calendar-month";
import { checkInDateLabel } from "@/lib/projects/check-in";
import { PLAN_STATUSES, planChipOf } from "@/lib/projects/plan";
import { taskTypeLabel } from "@/lib/projects/model";
import { sprintRangeLabel } from "@/lib/sprint-history";
import { waitingAgeLabel } from "@/lib/waiting/waiting-model";
import { cellOptions, displayValue, SHEET_LABELS_VI, type SheetColumn, type SheetLookups } from "@/lib/crm/customer-sheet-model";
import {
  LIB_FORMAT_NS,
  ageLabel,
  checkInLabel,
  dateRangeLabel,
  durationLabel,
  planChipText,
  progressLabel,
  remainingLabel,
  taskTypeText,
} from "./lib-format";

const vi = testTranslator(LIB_FORMAT_NS);
const enT = createTranslator({ locale: "en", messages: en, namespace: LIB_FORMAT_NS as never, timeZone: "Asia/Ho_Chi_Minh" });
const tEn: Translate = (key, values) => (enT as unknown as Translate)(key, values);
const VI_CHARS = /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i;

test("bản VI trùng hàm gốc trong src/lib", () => {
  for (const remainingMinutes of [null, 0, 90, -45]) assert.equal(remainingLabel(vi, { remainingMinutes }), remainingText({ remainingMinutes }));
  for (const m of [15, 60, 135]) assert.equal(durationLabel(vi, m), formatDuration(m));
  const now = new Date("2026-10-20T10:00:00Z");
  for (const ms of [10_000, 5 * 60_000, 3 * 3_600_000, 2 * 86_400_000]) {
    const since = new Date(now.getTime() - ms);
    assert.equal(ageLabel(vi, since, now), waitingAgeLabel(since, now));
  }
  for (const at of [null, "x", "2026-10-14T03:00:00Z"]) assert.equal(checkInLabel(vi, at), checkInDateLabel(at));
  for (const [a, b] of [["2026-10-14", "2026-10-28"], ["2026-10-14", null], [null, "2026-10-28"], [null, null]] as const) {
    assert.equal(dateRangeLabel(vi, a, b), sprintRangeLabel(a, b));
  }
  for (const name of [null, "Story", "Task"]) assert.equal(taskTypeText(vi, name), taskTypeLabel(name));
  for (const status of [null, ...PLAN_STATUSES]) {
    for (const counts of [{ pending: 0, needsChanges: 0 }, { pending: 2, needsChanges: 0 }, { pending: 2, needsChanges: 1 }, { pending: 0, needsChanges: 3 }]) {
      assert.deepEqual(planChipText(vi, status, counts), planChipOf(status, counts));
    }
  }
});

test("bản EN không còn chữ tiếng Việt", () => {
  const texts = [
    remainingLabel(tEn, { remainingMinutes: null }),
    remainingLabel(tEn, { remainingMinutes: 90 }),
    remainingLabel(tEn, { remainingMinutes: -45 }),
    durationLabel(tEn, 135),
    ageLabel(tEn, new Date(0), new Date(2 * 86_400_000)),
    ageLabel(tEn, new Date(0), new Date(1000)),
    checkInLabel(tEn, null),
    dateRangeLabel(tEn, "2026-10-14", null),
    progressLabel(tEn, { mode: "checklist", percent: 60, done: 3, total: 5 }),
    progressLabel(tEn, { mode: "done", percent: 100 }),
    taskTypeText(tEn, null),
    planChipText(tEn, "dang-len-plan", { pending: 0, needsChanges: 0 })?.text ?? "",
    planChipText(tEn, null, { pending: 0, needsChanges: 0 })?.text ?? "",
    formatMonthTitle("2026-10-19", "en"),
    formatLongDate("2026-10-19", "en"),
    formatWeekHeading("2026-09-30", "en"),
    formatWeekHeadingShort("2026-09-30", "en"),
    formatDuration(135, "en"),
  ];
  for (const text of texts) assert.ok(!VI_CHARS.test(text) && !/Tháng|Còn|Vượt/.test(text), text);
  assert.equal(formatLongDate("2026-10-19", "en"), "Monday, October 19, 2026");
  assert.equal(formatMonthTitle("2026-10-19"), "Tháng 10, 2026");
});

test("ô Sheet khách: chữ ô trống / Có-Không theo bộ chữ truyền vào", () => {
  const lookups = { members: [], sources: [], groups: [] } as unknown as SheetLookups;
  const owner = { key: "owner", label: "PIC", kind: "select", width: 150 } as SheetColumn;
  const checkbox = { key: "cf:1", label: "X", kind: "select", width: 150, field: { id: "1", type: "CHECKBOX", options: null } } as unknown as SheetColumn;
  assert.equal(cellOptions(owner, lookups, null)[0].label, SHEET_LABELS_VI.unassigned);
  const labels = { empty: "Empty", unassigned: "Unassigned", noGroup: "No group", yes: "Yes", no: "No" };
  assert.equal(cellOptions(owner, lookups, null, labels)[0].label, "Unassigned");
  assert.deepEqual(cellOptions(checkbox, lookups, null, labels).map((o) => o.label), ["Empty", "Yes", "No"]);
  assert.equal(displayValue(checkbox, "true", lookups, undefined, labels), "Yes");
  assert.equal(displayValue(checkbox, "true", lookups), "Có");
});
