import { test } from "node:test";
import assert from "node:assert/strict";
import vi from "../../../messages/vi.json";
import en from "../../../messages/en.json";
import { PERMISSION_MODULES, PERMISSIONS } from "@/lib/rbac/catalog";
import { spacePermissionCatalog } from "@/lib/space-permissions";
import { testTranslator } from "@/i18n/test-translator";
import { pairLabel } from "./matrix-model";
import { globalModuleLabel, globalPermissionLabel, localizeSpaceCatalog, permissionMessageId } from "./permission-labels";

type Tree = { [key: string]: string | Tree };
const at = (tree: Tree, path: string): unknown => path.split(".").reduce<unknown>((node, part) => (node as Tree | undefined)?.[part], tree);
const ns = "common.permissionCatalog";

test("mọi quyền toàn app + module có nhãn ở cả vi và en", () => {
  for (const messages of [vi, en] as unknown as Tree[]) {
    for (const p of PERMISSIONS) assert.equal(typeof at(messages, `${ns}.global.${permissionMessageId(p.key)}`), "string", p.key);
    for (const m of PERMISSION_MODULES) assert.equal(typeof at(messages, `${ns}.module.${m.key}`), "string", m.key);
  }
});

test("mọi quyền không gian có nhãn (+ gợi ý nếu catalog có) ở cả vi và en", () => {
  for (const messages of [vi, en] as unknown as Tree[]) {
    for (const kind of ["CRM", "SCRUM"]) {
      for (const group of spacePermissionCatalog(kind)) {
        assert.equal(typeof at(messages, `${ns}.spaceGroup.${group.key}`), "string", group.key);
        for (const def of group.permissions) {
          const base = `${ns}.space.${permissionMessageId(def.key)}`;
          assert.equal(typeof at(messages, `${base}.label`), "string", def.key);
          assert.equal(typeof at(messages, `${base}.hint`), def.hint ? "string" : "undefined", `${def.key} hint`);
        }
      }
    }
  }
});

test("dịch theo key; cặp của mình / người khác vẫn gộp được nhãn ở bản EN", () => {
  const t = testTranslator(ns);
  assert.equal(globalPermissionLabel(t, "goals.create"), "Tạo mục tiêu");
  assert.equal(globalModuleLabel(t, "hr"), "Nhân sự");
  const crm = localizeSpaceCatalog(t, spacePermissionCatalog("CRM"));
  assert.equal(crm.find((g) => g.key === "general")?.label, "Chung");
  const enPairs = (en as unknown as Tree).common as Tree;
  const space = ((enPairs.permissionCatalog as Tree).space as Tree);
  const label = (id: string) => ((space[id] as Tree).label as string);
  assert.equal(pairLabel({ key: "issue.edit_own", label: label("issue_edit_own") }, { key: "issue.edit", label: label("issue_edit") }), "Edit work items");
});
