import { test } from "node:test";
import assert from "node:assert/strict";
import {
  REPO_INPUT_LIMITS,
  REPO_LIMITS,
  RepoInputError,
  findNeedsCycle,
  formatEnvText,
  isSafeGitRef,
  normalizeGithubRepo,
  parseEnvText,
  parseRepoInput,
  readPreview,
  resolveTaskRepos,
  toAgentRepoView,
  type AgentRepoRow,
} from "./repo-model";

const preview = () => ({
  setup: "npx prisma db push\n\n  npx tsx prisma/bootstrap-admin.ts  ",
  start: "npx next dev -H ${HOST} -p ${PORT}",
  healthPath: "/login",
  needsDb: true,
  needs: [],
  env: "DATABASE_URL=${DB_URL}\nAUTH_SECRET=${RANDOM}\nNEXTAUTH_URL=${URL}",
  loginHint: "admin / admin123 (tạo lúc chuẩn bị)",
  startTimeoutSec: 300,
});

const valid = () => ({
  key: "arena-qms",
  githubRepo: "Arena-Billiard/arena-qms",
  name: "Ogs OS",
  kind: "web",
  description: "Next.js 15 App Router + Prisma.",
  baseBranch: "develop",
  installCommands: "npm ci",
  checkCommands: "npx tsc --noEmit -p .\nnpx eslint .",
  allowedDomains: ["dl.google.com"],
  preview: preview(),
  active: true,
});

/** Ném RepoInputError với message khớp `re`. */
const bad = (body: unknown, re: RegExp) =>
  assert.throws(
    () => parseRepoInput(body),
    (e: unknown) => e instanceof RepoInputError && re.test(e.message),
  );

const withPreview = (patch: Record<string, unknown>) => ({ ...valid(), preview: { ...preview(), ...patch } });

test("parseRepoInput: dữ liệu hợp lệ → chuẩn hoá (lệnh bỏ dòng trống, env chữ → object)", () => {
  const r = parseRepoInput(valid());
  assert.deepEqual(r, {
    key: "arena-qms",
    githubRepo: "Arena-Billiard/arena-qms",
    name: "Ogs OS",
    kind: "web",
    description: "Next.js 15 App Router + Prisma.",
    baseBranch: "develop",
    installCommands: "npm ci",
    checkCommands: "npx tsc --noEmit -p .\nnpx eslint .",
    allowedDomains: ["dl.google.com"],
    preview: {
      platform: "web",
      setup: ["npx prisma db push", "npx tsx prisma/bootstrap-admin.ts"],
      start: "npx next dev -H ${HOST} -p ${PORT}",
      healthPath: "/login",
      needsDb: true,
      needs: [],
      env: { DATABASE_URL: "${DB_URL}", AUTH_SECRET: "${RANDOM}", NEXTAUTH_URL: "${URL}" },
      loginHint: "admin / admin123 (tạo lúc chuẩn bị)",
      startTimeoutSec: 300,
    },
    active: true,
  });
});

test("parseRepoInput: preview đã kiểm đọc lại bằng readPreview y nguyên (khớp hợp đồng bộ chạy)", () => {
  const r = parseRepoInput(valid());
  assert.deepEqual(readPreview(JSON.parse(JSON.stringify(r.preview))), r.preview);
});

test("parseRepoInput: tối thiểu → mặc định (develop, không lệnh, không chạy thử, bật)", () => {
  const r = parseRepoInput({ key: " Arena-BE ", githubRepo: "https://github.com/Arena-Billiard/arena-be.git", name: " Backend ", kind: "backend" });
  assert.deepEqual(r, {
    key: "arena-be",
    githubRepo: "Arena-Billiard/arena-be",
    name: "Backend",
    kind: "backend",
    description: "",
    baseBranch: "develop",
    installCommands: "",
    checkCommands: "",
    allowedDomains: [],
    preview: null,
    active: true,
  });
});

test("parseRepoInput: preview tối thiểu (chỉ lệnh chạy) → mặc định như readPreview", () => {
  const r = parseRepoInput({ ...valid(), preview: { start: "npm start" } });
  assert.deepEqual(r.preview, { platform: "web", setup: [], start: "npm start", healthPath: "/", needsDb: false, needs: [], env: {}, loginHint: null, startTimeoutSec: 180 });
});

test("parseRepoInput: trường lạ / sai kiểu → lỗi", () => {
  bad("x", /không hợp lệ/);
  bad({ ...valid(), token: "x" }, /trường lạ "token"/);
  bad(withPreview({ port: 3000 }), /Chạy thử: trường lạ "port"/);
  bad({ ...valid(), preview: "npm start" }, /Cách chạy thử không hợp lệ/);
  bad({ ...valid(), active: "yes" }, /Bật \/ tắt/);
  bad({ ...valid(), installCommands: 5 }, /Lệnh cài không hợp lệ/);
  bad(withPreview({ needsDb: "true" }), /Cần cơ sở dữ liệu thử/);
});

test("parseRepoInput: key / GitHub / tên / loại", () => {
  bad({ ...valid(), key: "" }, /Thiếu key/);
  bad({ ...valid(), key: "arena qms" }, /Key "arena qms" không hợp lệ/);
  bad({ ...valid(), key: "-arena" }, /Key/);
  bad({ ...valid(), key: "a".repeat(REPO_LIMITS.key + 1) }, /Key/);
  bad({ ...valid(), githubRepo: "arena-qms" }, /owner\/repo/);
  bad({ ...valid(), githubRepo: "Arena-Billiard/.." }, /owner\/repo/);
  bad({ ...valid(), githubRepo: "https://gitlab.com/a/b" }, /owner\/repo/);
  bad({ ...valid(), name: "  " }, /Thiếu tên/);
  bad({ ...valid(), name: "a\nb" }, /Tên chỉ được 1 dòng/);
  bad({ ...valid(), name: "x".repeat(REPO_LIMITS.name + 1) }, /Tên dài quá/);
  bad({ ...valid(), kind: "desktop" }, /Loại repo không hợp lệ/);
  bad({ ...valid(), kind: undefined }, /Loại repo/);
});

test("normalizeGithubRepo: link https / ssh / .git / dấu / cuối", () => {
  assert.equal(normalizeGithubRepo("https://github.com/Arena-Billiard/arena-qms/"), "Arena-Billiard/arena-qms");
  assert.equal(normalizeGithubRepo("git@github.com:Arena-Billiard/arena-qms.git"), "Arena-Billiard/arena-qms");
  assert.equal(normalizeGithubRepo(" www.github.com/a/b "), "a/b");
  assert.equal(normalizeGithubRepo("a/b.js"), "a/b.js");
});

test("isSafeGitRef + nhánh gốc", () => {
  for (const ok of ["develop", "main", "release/2026-11", "feat_x.1"]) assert.equal(isSafeGitRef(ok), true, ok);
  for (const no of ["", "-x", "a..b", "a/", "/a", "a//b", "a.lock", "a/.b", "a.", "HEAD", "a b", "a~1", "a:b", "a@{1}"]) {
    assert.equal(isSafeGitRef(no), false, no);
  }
  assert.equal(parseRepoInput({ ...valid(), baseBranch: "  " }).baseBranch, "develop");
  bad({ ...valid(), baseBranch: "--upload-pack=x" }, /Nhánh gốc/);
});

test("parseRepoInput: lệnh cài / kiểm — mỗi dòng 1 lệnh, giới hạn số dòng / độ dài", () => {
  assert.equal(parseRepoInput({ ...valid(), checkCommands: "\r\n a \r\n\r\n b\n" }).checkCommands, "a\nb");
  bad({ ...valid(), installCommands: Array.from({ length: REPO_LIMITS.commands + 1 }, (_, i) => `cmd ${i}`).join("\n") }, /tối đa 30 lệnh/);
  bad({ ...valid(), checkCommands: `ok\n${"x".repeat(REPO_LIMITS.command + 1)}` }, /Lệnh kiểm dòng 2 dài quá/);
  bad({ ...valid(), installCommands: "npm ci\u0000" }, /ký tự lạ/);
  bad(withPreview({ setup: [1] }), /Lệnh chuẩn bị không hợp lệ/);
});

test("parseRepoInput: tên miền thư viện — chỉ hostname, '*.' ở đầu, không IP", () => {
  const r = parseRepoInput({ ...valid(), allowedDomains: "DL.google.com, *.gradle.org\nrepo.maven.apache.org. dl.google.com" });
  assert.deepEqual(r.allowedDomains, ["dl.google.com", "*.gradle.org", "repo.maven.apache.org"]);
  bad({ ...valid(), allowedDomains: ["https://dl.google.com"] }, /không kèm http/);
  bad({ ...valid(), allowedDomains: ["dl.google.com/maven"] }, /không kèm http/);
  bad({ ...valid(), allowedDomains: ["registry.npmjs.org:443"] }, /không kèm http/);
  for (const d of ["*.com", "localhost", "10.0.0.1", "a.*.com", "*", "-a.com", "a_b.com", "db.local", "x.localhost", "metadata.google.internal"]) {
    bad({ ...valid(), allowedDomains: [d] }, /không hợp lệ/);
  }
  bad({ ...valid(), allowedDomains: Array.from({ length: REPO_LIMITS.allowedDomains + 1 }, (_, i) => `d${i}.example.com`) }, /tối đa 30/);
  bad({ ...valid(), allowedDomains: [1] }, /Tên miền thư viện không hợp lệ/);
});

test("parseRepoInput: chạy thử — lệnh chạy bắt buộc 1 dòng, đường dẫn kiểm sống, thời gian chờ", () => {
  bad(withPreview({ start: "" }), /Thiếu lệnh chạy/);
  bad(withPreview({ start: undefined }), /Thiếu lệnh chạy/);
  bad(withPreview({ start: "a\nb" }), /Lệnh chạy chỉ được 1 dòng/);
  bad(withPreview({ healthPath: "login" }), /bắt đầu bằng "\/"/);
  bad(withPreview({ healthPath: "//evil.com" }), /Đường dẫn kiểm sống/);
  bad(withPreview({ healthPath: "/a b" }), /Đường dẫn kiểm sống/);
  assert.equal(parseRepoInput(withPreview({ healthPath: "" })).preview?.healthPath, "/");
  for (const t of [9, 901, 12.5, "300"]) bad(withPreview({ startTimeoutSec: t }), /từ 10 đến 900/);
  assert.equal(parseRepoInput(withPreview({ startTimeoutSec: 10 })).preview?.startTimeoutSec, 10);
  assert.equal(parseRepoInput(withPreview({ startTimeoutSec: 900 })).preview?.startTimeoutSec, 900);
  assert.equal(parseRepoInput(withPreview({ loginHint: "  " })).preview?.loginHint, null);
  bad(withPreview({ loginHint: "x".repeat(301) }), /Tài khoản thử dài quá/);
});

test("parseRepoInput: chạy sau repo — key hợp lệ, bỏ trùng, không phải chính nó", () => {
  const r = parseRepoInput(withPreview({ needs: ["Arena-BE", "arena-be", "arena-crm"] }));
  assert.deepEqual(r.preview?.needs, ["arena-be", "arena-crm"]);
  bad(withPreview({ needs: ["arena-qms"] }), /chính nó/);
  bad(withPreview({ needs: ["bad key"] }), /Chạy sau repo "bad key" không hợp lệ/);
  bad(withPreview({ needs: "arena-be" }), /Chạy sau repo không hợp lệ/);
});

test("parseRepoInput: biến môi trường — tên, số lượng, độ dài, dạng object", () => {
  const r = parseRepoInput(withPreview({ env: { NODE_ENV: " development ", API_URL: "${URL:arena-be}/api" }, needs: ["arena-be"] }));
  assert.deepEqual(r.preview?.env, { NODE_ENV: "development", API_URL: "${URL:arena-be}/api" });
  bad(withPreview({ env: "database_url=x" }), /Tên biến "database_url" không hợp lệ/);
  bad(withPreview({ env: "1A=x" }), /Tên biến "1A"/);
  bad(withPreview({ env: { A: 1 } }), /giá trị phải là chữ/);
  bad(withPreview({ env: ["A=1"] }), /Biến môi trường không hợp lệ/);
  bad(withPreview({ env: `A=${"x".repeat(REPO_LIMITS.envValue + 1)}` }), /Biến A: giá trị dài quá/);
  bad(withPreview({ env: Array.from({ length: REPO_LIMITS.envVars + 1 }, (_, i) => `V${i}=1`).join("\n") }), /tối đa 60 biến/);
});

test("parseRepoInput: placeholder — chỉ nhận ${HOST} ${PORT} ${URL} ${DB_URL} ${RANDOM} ${URL:<key>}", () => {
  const ok = parseRepoInput(withPreview({ env: "A=http://${HOST}:${PORT}\nB=${URL}/x\nC=${RANDOM}${RANDOM}\nD=$HOME" }));
  assert.equal(ok.preview?.env.A, "http://${HOST}:${PORT}");
  bad(withPreview({ env: "A=${SECRET_KEY}" }), /Biến A: "\$\{SECRET_KEY\}" không có/);
  bad(withPreview({ env: "A=${host}" }), /không có/);
  bad(withPreview({ env: "A=${URL:arena-be}" }), /phải chọn arena-be ở Chạy sau repo/);
  bad(withPreview({ env: "A=${URL:Bad Key}", needs: [] }), /key repo không hợp lệ/);
  bad(withPreview({ env: "A=${DB_URL}", needsDb: false }), /bật Cần cơ sở dữ liệu thử/);
  bad(withPreview({ env: "A=${HOST" }), /thiếu dấu "\}"/);
});

test("parseEnvText / formatEnvText: dòng trống, chú thích #, nháy bao ngoài, trùng tên, thiếu '='", () => {
  assert.deepEqual(parseEnvText('\n# chú thích\nA = 1\nB="x y"\nC=\'z\'\nD=a=b\nE=\n'), { A: "1", B: "x y", C: "z", D: "a=b", E: "" });
  assert.throws(() => parseEnvText("A=1\nA=2"), /ghi 2 lần/);
  assert.throws(() => parseEnvText("A=1\nnoequals"), /dòng 2: ghi dạng TÊN=giá trị/);
  assert.throws(() => parseEnvText("=x"), /dòng 1/);
  const env = { DATABASE_URL: "${DB_URL}", AUTH_SECRET: "${RANDOM}" };
  assert.deepEqual(parseEnvText(formatEnvText(env)), env);
});

test("parseRepoInput: chặn bí mật thật ở lệnh / biến / mô tả / tài khoản thử", () => {
  const gh = "ghp_" + "a".repeat(36);
  bad({ ...valid(), installCommands: `git clone https://${gh}@github.com/a/b` }, /Lệnh cài dòng 1 có vẻ chứa token GitHub/);
  bad({ ...valid(), checkCommands: `ok\nANTHROPIC_API_KEY=sk-ant-${"x".repeat(30)} npm test` }, /Lệnh kiểm dòng 2 có vẻ chứa API key/);
  bad(withPreview({ setup: ["psql postgres://app:S3cretPw@db.local/app -c 'select 1'"] }), /Lệnh chuẩn bị dòng 1 có vẻ chứa chuỗi kết nối có mật khẩu/);
  bad(withPreview({ start: `TOKEN=qmsa_${"x".repeat(20)} npm start` }), /Lệnh chạy có vẻ chứa token agent QMS/);
  bad(withPreview({ env: "DATABASE_URL=postgresql://u:realpass@10.0.0.5:5432/prod" }), /Biến DATABASE_URL có vẻ chứa chuỗi kết nối/);
  bad({ ...valid(), description: "Dùng password: Arena@2026 để vào" }, /Mô tả có vẻ chứa mật khẩu/);
  bad(withPreview({ loginHint: "admin, mật khẩu: admin123" }), /Tài khoản thử có vẻ chứa .* admin \/ admin123/);
  assert.equal(parseRepoInput(withPreview({ loginHint: "admin / admin123" })).preview?.loginHint, "admin / admin123");
});

test("parseRepoInput: trường cũ defaultSpaceIds (tab mở từ trước) → nhận nhưng bỏ qua, không lưu", () => {
  for (const legacy of [["a1", "b2"], "a1", [{ in: ["x"] }], null]) {
    const r = parseRepoInput({ ...valid(), defaultSpaceIds: legacy });
    assert.equal("defaultSpaceIds" in r, false);
  }
});

// ---------- Repo hiệu lực của việc (repo dùng chung — không mặc định theo space) ----------

const repoRow = (key: string, over: Partial<AgentRepoRow> = {}): AgentRepoRow => ({
  key,
  githubRepo: `arena/${key}`,
  name: key.toUpperCase(),
  kind: "web",
  description: "",
  baseBranch: "develop",
  installCommands: "npm ci",
  checkCommands: "",
  allowedDomains: [],
  preview: null,
  active: true,
  ...over,
});

test("resolveTaskRepos: chỉ repo việc tự khai, giữ thứ tự khai, bỏ trùng / key không còn", () => {
  const rows = [repoRow("arena-qms"), repoRow("arena-be", { kind: "backend" })];
  const r = resolveTaskRepos(["arena-be", "gone", "arena-qms", "arena-be"], rows);
  assert.equal(r.source, "task");
  assert.deepEqual(r.repos.map((x) => x.key), ["arena-be", "arena-qms"]);
});

test("resolveTaskRepos: repo đã tắt bị bỏ; chỉ còn repo tắt → none", () => {
  const rows = [repoRow("arena-qms"), repoRow("old", { active: false })];
  assert.deepEqual(resolveTaskRepos(["old", "arena-qms"], rows).repos.map((x) => x.key), ["arena-qms"]);
  assert.deepEqual(resolveTaskRepos(["old"], rows), { repos: [], source: "none" });
});

test("resolveTaskRepos: việc chưa chọn repo → rỗng, KHÔNG lấy repo nào theo space (Agent Dev hỏi PO)", () => {
  const rows = [repoRow("arena-qms"), repoRow("arena-be")];
  assert.deepEqual(resolveTaskRepos([], rows), { repos: [], source: "none" });
  assert.deepEqual(resolveTaskRepos([], []), { repos: [], source: "none" });
});

test("toAgentRepoView: defaultSpaceKeys luôn [] (giữ trường cho bộ chạy cũ), lệnh tách dòng, loại lạ → other", () => {
  const v = toAgentRepoView(repoRow("x", { kind: "cobol", installCommands: "npm ci\n\n npm run gen ", preview: { start: "npm start" } }));
  assert.deepEqual(v.defaultSpaceKeys, []);
  assert.equal(v.kind, "other");
  assert.deepEqual(v.installCommands, ["npm ci", "npm run gen"]);
  assert.equal(v.preview?.start, "npm start");
});

test("findNeedsCycle: không vòng / vòng trực tiếp / vòng gián tiếp / đổi key", () => {
  const rows = [
    { key: "be", preview: { start: "x", needs: ["db"] } },
    { key: "db", preview: { start: "x" } },
    { key: "app", preview: { start: "x", needs: ["web"] } },
    { key: "old", preview: null },
  ];
  assert.equal(findNeedsCycle("web", ["be"], rows), null);
  assert.deepEqual(findNeedsCycle("db", ["be"], rows), ["db", "be", "db"]);
  assert.deepEqual(findNeedsCycle("web", ["app"], rows), ["web", "app", "web"]);
  assert.equal(findNeedsCycle("web", [], rows), null);
  // Đang sửa "be" (đã bỏ hàng cũ của nó khỏi rows): needs mới thay needs cũ.
  assert.equal(findNeedsCycle("be", [], rows.filter((r) => r.key !== "be")), null);
});

test("repo mobile: chạy thử trên máy ảo Android chỉ cần tài khoản thử; đọc lại / trả bộ chạy giữ platform android", () => {
  const input = { ...valid(), key: "arena-mobile", githubRepo: "Arena-Billiard/arena-mobile", kind: "mobile", preview: { platform: "android", loginHint: "0900000001 / test1234" } };
  const repo = parseRepoInput(input);
  assert.deepEqual(repo.preview, {
    platform: "android",
    setup: [],
    start: "",
    healthPath: "/",
    needsDb: false,
    needs: [],
    env: {},
    loginHint: "0900000001 / test1234",
    startTimeoutSec: REPO_INPUT_LIMITS.startTimeoutDefaultSec,
  });
  assert.deepEqual(readPreview(repo.preview), repo.preview);
  // Repo mobile bật chạy thử luôn là máy ảo Android, dù form không gửi platform; lệnh web gửi kèm bị bỏ.
  assert.equal(parseRepoInput({ ...input, preview: { start: "npm start", loginHint: "" } }).preview?.platform, "android");
  assert.equal(parseRepoInput({ ...input, preview: { platform: "android" } }).preview?.loginHint, null);
});

test("platform android chỉ cho repo loại mobile; preview web cũ đọc lại là platform web", () => {
  assert.throws(() => parseRepoInput(withPreview({ platform: "android" })), RepoInputError);
  assert.throws(() => parseRepoInput(withPreview({ platform: "ios" })), RepoInputError);
  assert.equal(parseRepoInput(valid()).preview?.platform, "web");
  assert.equal(readPreview({ start: "npm start" })?.platform, "web");
  assert.equal(readPreview({ platform: "android", start: "" })?.platform, "android");
  assert.equal(readPreview({ start: "" }), null);
});
