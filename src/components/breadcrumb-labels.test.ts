import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import vi from "../../messages/vi.json";
import en from "../../messages/en.json";
import { createTranslator } from "next-intl";
import { BREADCRUMB_NS, hasRouteLabel, pathLabels, PATH_LABEL_KEYS, ROUTE_LABEL_KEYS, routeLabels, unknownSegmentText } from "./breadcrumb-labels";
import type { Translate } from "@/i18n/translate";

const DASHBOARD = join(__dirname, "..", "app", "(dashboard)");

/** Segment tĩnh của mọi route dưới (dashboard): bỏ [param] và (group). */
function staticSegments(dir: string, out = new Set<string>()): Set<string> {
  for (const name of readdirSync(dir)) {
    if (!statSync(join(dir, name)).isDirectory()) continue;
    if (!name.startsWith("[") && !name.startsWith("(")) out.add(name);
    staticSegments(join(dir, name), out);
  }
  return out;
}

const translator = (messages: unknown, locale: string): Translate => {
  const t = createTranslator({ locale, messages: messages as never, namespace: BREADCRUMB_NS as never });
  return (key, values) => (t as unknown as Translate)(key, values);
};

test("mọi segment tĩnh dưới (dashboard) đều có nhãn breadcrumb", () => {
  const missing = [...staticSegments(DASHBOARD)].filter((seg) => !hasRouteLabel(seg));
  assert.deepEqual(missing, []);
});

test("mọi khoá nhãn có ở cả vi và en; nhãn khác nhau theo ngôn ngữ", () => {
  const tVi = translator(vi, "vi");
  const tEn = translator(en, "en");
  for (const key of [...Object.values(ROUTE_LABEL_KEYS), ...Object.values(PATH_LABEL_KEYS)]) {
    const ns = BREADCRUMB_NS.split(".").reduce<Record<string, unknown>>((node, part) => node[part] as Record<string, unknown>, vi as never);
    const nsEn = BREADCRUMB_NS.split(".").reduce<Record<string, unknown>>((node, part) => node[part] as Record<string, unknown>, en as never);
    assert.equal(typeof ns[key], "string", `vi thiếu ${key}`);
    assert.equal(typeof nsEn[key], "string", `en thiếu ${key}`);
  }
  assert.equal(routeLabels(tVi).get("hr"), "Nhân sự");
  assert.equal(routeLabels(tVi).get("org"), "Sơ đồ tổ chức");
  assert.equal(routeLabels(tEn).get("hr"), "HR");
  assert.equal(routeLabels(tEn).get("org"), "Org chart");
  assert.equal(pathLabels(tVi).get("hr/roles"), "Phân quyền");
  assert.equal(routeLabels(tVi).get("pipeline"), "Pipeline");
  assert.equal(routeLabels(tEn).get("pipeline"), "Pipeline");
});

test("segment lạ: không viết hoa chữ trên URL — mã có số giữ nguyên, còn lại nhãn trung tính", () => {
  assert.equal(unknownSegmentText("OGS-12", "Chi tiết"), "OGS-12");
  assert.equal(unknownSegmentText("cm3x0abcdefghijklmnopqrstu", "Chi tiết"), "Chi tiết");
  assert.equal(unknownSegmentText("weird", "Chi tiết"), "Chi tiết");
});
