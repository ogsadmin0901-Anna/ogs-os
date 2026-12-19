import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { V63_NAV, V63_ROUTE_RULES } from "@/lib/app-shell/v63-nav-model";

// OGS-166 AC3: chặn link ngoài quyền bằng màn Không có quyền — kiểm phần nối dây (layout, khu, trang tạm, cấu hình Next, middleware).

const root = process.cwd();
const read = (rel: string) => readFileSync(join(root, rel), "utf8");
const DASH = "src/app/(dashboard)";

test("layout dashboard chặn theo đường dẫn TRƯỚC khi dựng khung (mở thẳng link → HTTP 403, trang con không render)", () => {
  const src = read(`${DASH}/layout.tsx`);
  const gate = src.indexOf("await enforceRouteGate(dbUser.id)");
  assert.ok(gate > 0);
  assert.ok(gate < src.indexOf("loadShellNav("), "chặn trước khi dựng menu");
  assert.ok(gate < src.indexOf("return ("), "chặn trước khi trả HTML");
});

test("mỗi khu có sẵn bị chặn với vai trò V6.3 có layout gọi enforceAreaGate (chuyển trang trong app)", () => {
  for (const [prefix, , scope] of V63_ROUTE_RULES) {
    if (scope !== "v63") continue;
    const file = `${DASH}${prefix}/layout.tsx`;
    assert.ok(existsSync(join(root, file)), file);
    assert.match(read(file), /await enforceAreaGate\(\)/, file);
  }
  assert.match(read(`${DASH}/spaces/[spaceId]/layout.tsx`), /await enforceRouteGate\(session\.user\.id, `\/spaces\/\$\{spaceId\}`\)/);
});

test("trang tạm V6.3 có trang thật và kiểm quyền ở máy chủ", () => {
  for (const def of Object.values(V63_NAV)) {
    if (!def.placeholder || !def.href) continue;
    const file = `${DASH}${def.href}/page.tsx`;
    assert.ok(existsSync(join(root, file)), file);
    const src = read(file);
    if (def.anyOf.length) {
      for (const p of def.anyOf) assert.ok(src.includes(`"${p}"`), `${file}: ${p}`);
      assert.match(src, /await requirePermissionOrForbidden\(/, file);
    } else assert.match(src, /await requireAuth\(\)/, file);
  }
});

test("màn Không có quyền: chỉ câu chung + nút về Trang chủ, không nhận tham số / dữ liệu bản ghi", () => {
  for (const file of ["src/app/forbidden.tsx", `${DASH}/forbidden.tsx`]) {
    const src = read(file);
    assert.match(src, /<NoAccessScreen/);
    assert.doesNotMatch(src, /params|searchParams|db\.|generateMetadata/, file);
  }
  const screen = read("src/components/os/no-access-screen.tsx");
  assert.match(screen, /t\("title"\)/);
  assert.match(screen, /href="\/"/);
  const vi = JSON.parse(read("messages/vi.json")) as { components: { os: { noAccess: { title: string; home: string } } } };
  assert.equal(vi.components.os.noAccess.title, "Bạn không có quyền xem trang này");
  assert.equal(vi.components.os.noAccess.home, "Về Trang chủ");
});

test("Next bật forbidden() (authInterrupts); middleware luôn ghi đè header đường dẫn", () => {
  assert.match(read("next.config.ts"), /authInterrupts: true/);
  const mw = read("src/middleware.ts");
  assert.match(mw, /requestHeaders\.set\(PATHNAME_HEADER, path\)/);
});
