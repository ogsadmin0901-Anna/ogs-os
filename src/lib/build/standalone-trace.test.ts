import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import nextConfig, { STANDALONE_MODULE_SYNC_PACKAGES } from "../../../next.config";

// OGS-233: bản standalone (phát hành) thiếu file "module-sync" (require.mjs) của gói phụ mà exceljs kéo theo → route Xuất Excel lỗi 500.
// Test đi hết cây gói chạy (dependencies) của serverExternalPackages trong node_modules: gói nào có exports "module-sync" phải nằm trong
// STANDALONE_MODULE_SYNC_PACKAGES (next.config.ts) để outputFileTracingIncludes chép kèm. Nâng cấp thư viện kéo thêm gói kiểu này →
// test đỏ, thêm tên gói vào danh sách.

const ROOT = path.resolve(__dirname, "../../..");

interface Pkg {
  name: string;
  dir: string;
  json: { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; exports?: unknown };
}

/** Tìm thư mục gói như Node: node_modules của thư mục hiện tại rồi đi lên tới gốc repo. */
function findPkg(name: string, fromDir: string): Pkg | null {
  let dir = fromDir;
  for (;;) {
    const file = path.join(dir, "node_modules", name, "package.json");
    if (existsSync(file)) return { name, dir: path.dirname(file), json: JSON.parse(readFileSync(file, "utf8")) };
    if (dir === ROOT || path.dirname(dir) === dir) return null;
    dir = path.dirname(dir);
  }
}

/** Đích "module-sync" trong exports (lồng mảng / object), không có → null. */
function moduleSyncTarget(exportsField: unknown): string | null {
  if (Array.isArray(exportsField)) {
    for (const x of exportsField) {
      const hit = moduleSyncTarget(x);
      if (hit) return hit;
    }
    return null;
  }
  if (!exportsField || typeof exportsField !== "object") return null;
  for (const [key, value] of Object.entries(exportsField)) {
    if (key === "module-sync" && typeof value === "string") return value;
    const hit = moduleSyncTarget(value);
    if (hit) return hit;
  }
  return null;
}

function runtimeTree(roots: readonly string[]): Pkg[] {
  const seen = new Map<string, Pkg>();
  const queue: Array<[string, string]> = roots.map((n) => [n, ROOT]);
  while (queue.length) {
    const [name, from] = queue.shift()!;
    const pkg = findPkg(name, from);
    if (!pkg || seen.has(pkg.dir)) continue;
    seen.set(pkg.dir, pkg);
    for (const dep of Object.keys({ ...pkg.json.dependencies, ...pkg.json.optionalDependencies })) queue.push([dep, pkg.dir]);
  }
  return [...seen.values()];
}

test("gói có exports module-sync trong cây exceljs đều được chép kèm vào bản standalone", () => {
  const externals = nextConfig.serverExternalPackages ?? [];
  assert.ok(externals.includes("exceljs"));
  const tree = runtimeTree(externals);
  assert.ok(tree.some((p) => p.name === "unzipper"), "đã đi được vào cây phụ thuộc của exceljs");
  const moduleSync = [...new Set(tree.filter((p) => moduleSyncTarget(p.json.exports)).map((p) => p.name))].sort();
  const listed = new Set<string>(STANDALONE_MODULE_SYNC_PACKAGES);
  assert.deepEqual(
    moduleSync.filter((n) => !listed.has(n)),
    [],
    "thêm các gói này vào STANDALONE_MODULE_SYNC_PACKAGES trong next.config.ts",
  );
  for (const p of tree.filter((x) => listed.has(x.name))) {
    const target = moduleSyncTarget(p.json.exports);
    assert.ok(target?.endsWith(".mjs") && existsSync(path.join(p.dir, target)), `${p.name}: file module-sync phải là .mjs có thật`);
  }
});

test("outputFileTracingIncludes chép file .mjs của các gói đó cho mọi API (gồm route xuất Excel Chấm công & OT)", () => {
  const includes = nextConfig.outputFileTracingIncludes ?? {};
  const forApi = includes["/api/**/*"] ?? [];
  for (const name of STANDALONE_MODULE_SYNC_PACKAGES) assert.ok(forApi.includes(`./node_modules/${name}/**/*.mjs`), name);
});
