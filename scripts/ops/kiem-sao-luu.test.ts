import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// OGS-263: 2 script chạy tay trên máy chủ thật bằng root — file kiểm phải CHỈ ĐỌC, script khôi phục không bao giờ đụng ogs_os.
const KIEM = "scripts/ops/kiem-sao-luu.sh";
const KHOI_PHUC = "scripts/ops/khoi-phuc-thu.sh";
const read = (file: string) => readFileSync(join(process.cwd(), file), "utf8");
// Bỏ dòng chú thích để chỉ xét lệnh thật.
const code = (file: string) =>
  read(file)
    .split("\n")
    .filter((line) => !/^\s*#/.test(line))
    .join("\n");

function runRestore(env: Record<string, string>, args: string[] = []) {
  return spawnSync("bash", [KHOI_PHUC, ...args], {
    cwd: process.cwd(),
    encoding: "utf8",
    // Không có PostgreSQL thật: PG_RUN_AS="" + cổng không ai nghe → nếu script lỡ đi tới bước vào DB thì cũng không vào được.
    env: { NODE_ENV: "test", PATH: process.env.PATH ?? "/usr/bin:/bin", PG_RUN_AS: "", PGHOST: "127.0.0.1", PGPORT: "1", ...env },
  });
}

test("OGS-263: 2 script đúng cú pháp bash", () => {
  for (const file of [KIEM, KHOI_PHUC]) {
    const r = spawnSync("bash", ["-n", file], { cwd: process.cwd(), encoding: "utf8" });
    assert.equal(r.status, 0, `${file}: ${r.stderr}`);
  }
});

test("OGS-263: không chứa mật khẩu / DATABASE_URL, vào DB bằng user postgres", () => {
  for (const file of [KIEM, KHOI_PHUC]) {
    const c = code(file);
    for (const word of ["DATABASE_URL", "PGPASSWORD", "password=", "postgresql://", "postgres://"]) {
      assert.equal(c.includes(word), false, `${file} chứa ${word}`);
    }
    assert.match(c, /PG_RUN_AS="\$\{PG_RUN_AS-postgres\}"/, file);
    assert.match(c, /runuser -u "\$PG_RUN_AS" --/, file);
  }
});

test("OGS-263: file kiểm chỉ đọc — không ghi / xoá / tạo DB, không in file cấu hình sao lưu", () => {
  const c = code(KIEM);
  for (const re of [/\brm\b/, /\bmv\b/, /\bdropdb\b/, /\bcreatedb\b/, /pg_restore[^\n]*\s-d\b/, /(^|[;&|]\s*|--\s+)pg_dump\s/m, /\brclone\s+(copy|sync|delete|purge|config)\b/]) {
    assert.doesNotMatch(c, re, String(re));
  }
  // Ghi ra file: chỉ cho phép > /dev/null hoặc 2>/dev/null.
  for (const m of c.matchAll(/[^<>&2]>\s*("?[^\s&|;)]+)/g)) {
    assert.match(m[1], /^\/dev\/null$/, `ghi ra ${m[1]}`);
  }
  assert.doesNotMatch(c, /(cat|less|head|tail|source|\.)\s+"\$BACKUP_CONF"/, "không in / nạp file cấu hình");
  assert.doesNotMatch(c, /rclone\s+(config\s+show|listremotes\s*$)/m, "không in tên / khoá remote");
  assert.match(c, /default_transaction_read_only=on/);
});

test("OGS-263: script khôi phục từ chối DB đích là ogs_os (mọi kiểu viết) và DB hệ thống", () => {
  for (const target of ["ogs_os", "OGS_OS", "Ogs_Os", "postgres", "template1"]) {
    const r = runRestore({ TARGET_DB: target, BACKUP_DIR: "/khong-co" });
    assert.equal(r.status, 1, target);
    assert.match(r.stderr, /DỪNG: Từ chối/, target);
  }
  const same = runRestore({ TARGET_DB: "ban_sao", SOURCE_DB: "ban_sao" });
  assert.equal(same.status, 1);
  assert.match(same.stderr, /trùng DB thật/);
});

test("OGS-263: script khôi phục dừng rõ ràng khi không có bản sao", () => {
  const dir = mkdtempSync(join(tmpdir(), "ogs263-"));
  try {
    const empty = runRestore({ BACKUP_DIR: dir });
    assert.equal(empty.status, 1);
    assert.match(empty.stderr, /Không có bản sao nào/);
    const missing = runRestore({ BACKUP_DIR: join(dir, "khong-co") });
    assert.equal(missing.status, 1);
    assert.match(missing.stderr, /Không có thư mục bản sao/);
    const noFile = runRestore({}, [join(dir, "khong-co.dump")]);
    assert.equal(noFile.status, 1);
    assert.match(noFile.stderr, /Không có file bản sao/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("OGS-263: script khôi phục kiểm chỗ trống trước khi tạo DB thử, chỉ xoá DB do chính nó tạo", () => {
  const c = code(KHOI_PHUC);
  const spaceCheck = c.indexOf("Không đủ chỗ trống");
  const create = c.indexOf('as_pg createdb "$TARGET_DB"');
  assert.ok(spaceCheck > 0 && create > spaceCheck, "kiểm chỗ trống phải trước createdb");
  assert.ok(c.indexOf("đã có sẵn") < create, "DB thử có sẵn → dừng, không tự xoá");
  assert.match(c, /if \[ "\$CREATED" -eq 1 \]/);
  assert.match(c, /pg_restore --no-owner --no-privileges --exit-on-error -d "\$TARGET_DB"/);
  // DB thật chỉ được đọc.
  for (const m of c.matchAll(/psql_\w+ "\$SOURCE_DB"/g)) assert.equal(m[0], 'psql_ro "$SOURCE_DB"');
  assert.match(c, /KHÔI PHỤC THỬ THÀNH CÔNG/);
  assert.match(c, /Bản sao đã dùng: .*tạo lúc/);
});
