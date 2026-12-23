// node:test — chạy: node --import tsx --test src/lib/projects/project-tabs.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CLIENT_PROJECT_TABS,
  PROJECT_TABS,
  clientProjectTabHref,
  parseClientProjectTab,
  parseProjectTab,
  projectIssuedFrom,
  visibleClientProjectTabs,
} from "./project-tabs";

const limited = (...groups: string[]) => ({ kind: "limited" as const, groups });

test("dự án nội bộ giữ 8 tab cũ", () => {
  assert.deepEqual([...PROJECT_TABS], ["overview", "progress", "checkins", "learnings", "discovery", "chat", "memory", "files"]);
  assert.equal(parseProjectTab("chat"), "chat");
  assert.equal(parseProjectTab("services"), "overview");
});

test("dự án khách: 4 tab đúng thứ tự", () => {
  assert.deepEqual([...CLIENT_PROJECT_TABS], ["overview", "services", "tasks", "annex-files"]);
});

test("dự án khách = cấp từ phụ lục hoặc cấp thẳng từ hợp đồng", () => {
  assert.equal(projectIssuedFrom({ annexId: "a1", contractId: null }), "annex");
  assert.equal(projectIssuedFrom({ annexId: null, contractId: null, issuedAnnexId: "a1" }), "annex");
  assert.equal(projectIssuedFrom({ annexId: null, contractId: "c1" }), "contract");
  assert.equal(projectIssuedFrom({ annexId: null, contractId: null, issuedAnnexId: null }), null);
});

test("Phụ lục & file chỉ CEO và Finance", () => {
  assert.deepEqual(visibleClientProjectTabs({ kind: "all" }), [...CLIENT_PROJECT_TABS]);
  assert.deepEqual(visibleClientProjectTabs(limited("finance")), [...CLIENT_PROJECT_TABS]);
  assert.deepEqual(visibleClientProjectTabs(limited("manager")), ["overview", "services", "tasks"]);
  assert.deepEqual(visibleClientProjectTabs(limited("staff")), ["overview", "services", "tasks"]);
  assert.deepEqual(visibleClientProjectTabs(limited("people")), ["overview", "services", "tasks"]);
  assert.deepEqual(visibleClientProjectTabs(undefined), ["overview", "services", "tasks"]);
});

test("?tab= sai hoặc bị cấm → Tổng quan", () => {
  const mgr = visibleClientProjectTabs(limited("manager"));
  assert.equal(parseClientProjectTab("annex-files", mgr), "overview");
  assert.equal(parseClientProjectTab("tasks", mgr), "tasks");
  assert.equal(parseClientProjectTab("progress", mgr), "overview", "tab cũ của dự án nội bộ");
  assert.equal(parseClientProjectTab(undefined, mgr), "overview");
  assert.equal(parseClientProjectTab(["annex-files"], visibleClientProjectTabs({ kind: "all" })), "annex-files");
});

test("clientProjectTabHref", () => {
  assert.equal(clientProjectTabHref("s", "p", "overview"), "/spaces/s/projects/p");
  assert.equal(clientProjectTabHref("s", "p", "tasks"), "/spaces/s/projects/p?tab=tasks");
});
