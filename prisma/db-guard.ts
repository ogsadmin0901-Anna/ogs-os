// Chặn thao tác PHÁ DỮ LIỆU lên DB production (DB đang chạy) — xét theo TÊN DB trong DATABASE_URL.
// KHÔNG dựa vào NODE_ENV: .env.production không set NODE_ENV nên check kiểu đó lọt.

export const PROD_DB_NAME = "ogs_os";
export const DEV_DB_NAME = "ogs_os_dev";

/** Cờ vượt chặn cho lệnh Prisma phá dữ liệu trên prod — phải gõ ĐÚNG tên DB prod (cố ý, không nhầm). */
export const PROD_OVERRIDE_ENV = "ALLOW_PROD_DATA_LOSS";

export function dbNameOf(url: string | undefined): string | null {
  if (!url) return null;
  try {
    return decodeURIComponent(new URL(url).pathname.replace(/^\//, "")) || null;
  } catch {
    return null;
  }
}

/** host:port/db — KHÔNG kèm user/password, an toàn để in log. */
export function describeDb(url: string | undefined): string {
  if (!url) return "(DATABASE_URL trống)";
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || "5432"}${u.pathname}`;
  } catch {
    return "(DATABASE_URL không parse được)";
  }
}

/** Script xoá/ghi đè dữ liệu (seed...) CHỈ được chạy trên DB dev. Không có cờ vượt. */
export function assertDevDatabase(script: string, url = process.env.DATABASE_URL): void {
  if (dbNameOf(url) === DEV_DB_NAME) return;
  console.error(`❌ ${script}: từ chối — DATABASE_URL đang trỏ tới ${describeDb(url)}.`);
  console.error(`   Script này chỉ được chạy trên DB "${DEV_DB_NAME}".`);
  process.exit(1);
}

/** Lệnh Prisma CLI có thể xoá dữ liệu: reset, migrate dev, push chấp nhận mất data, seed, SQL tuỳ ý. */
export function destructivePrismaCommand(args: readonly string[]): string | null {
  const [cmd, sub] = args;
  if (cmd === "migrate" && (sub === "reset" || sub === "dev")) return `migrate ${sub}`;
  if (cmd === "db" && sub === "seed") return "db seed";
  if (cmd === "db" && sub === "execute") return "db execute";
  if (cmd === "db" && sub === "push") {
    const flag = args.find((a) => a === "--force-reset" || a === "--accept-data-loss");
    if (flag) return `db push ${flag}`;
  }
  return null;
}

/** Gọi trong prisma.config.ts — chặn lệnh phá dữ liệu khi DATABASE_URL trỏ tới DB prod. */
export function assertSafePrismaCommand(args: readonly string[], url = process.env.DATABASE_URL): void {
  if (dbNameOf(url) !== PROD_DB_NAME) return;
  const danger = destructivePrismaCommand(args);
  if (!danger || process.env[PROD_OVERRIDE_ENV] === PROD_DB_NAME) return;
  console.error(`❌ Chặn \`prisma ${danger}\` trên DB PRODUCTION ${describeDb(url)} — lệnh này có thể xoá dữ liệu.`);
  console.error(`   Nếu THẬT SỰ cố ý (đã backup): ${PROD_OVERRIDE_ENV}=${PROD_DB_NAME} npx prisma ...`);
  process.exit(1);
}

/** Cờ bật seed dữ liệu giả (prisma/seed-demo.ts) — chỉ đặt trong lệnh chuẩn bị của bản chạy thử. */
export const DEMO_SEED_ENV = "ALLOW_DEMO_SEED";

/**
 * Lý do TỪ CHỐI seed dữ liệu giả (null = được chạy). Seed giả chỉ dành cho DB thử trống (vd agt_* của bản chạy thử):
 * phải bật cờ ALLOW_DEMO_SEED=true, DATABASE_URL đặt tường minh, và tên DB không phải DB thật (ogs_os, ogs_os_dev,
 * hay bất kỳ tên nào bắt đầu bằng "ogs_os" — bản sao / backup). Không có cờ vượt.
 */
export function demoSeedRefusal(url: string | undefined, env: Readonly<Record<string, string | undefined>>): string | null {
  if (env[DEMO_SEED_ENV] !== "true") return `thiếu cờ ${DEMO_SEED_ENV}=true (chỉ đặt trong bản chạy thử)`;
  if (!url) return "DATABASE_URL trống — phải đặt tường minh (seed giả không đọc file .env)";
  const name = dbNameOf(url);
  if (!name) return "không đọc được tên DB trong DATABASE_URL";
  if (name === PROD_DB_NAME || name === DEV_DB_NAME || name.toLowerCase().startsWith(PROD_DB_NAME)) {
    return `DB "${name}" là DB thật (prod / dev) — seed giả chỉ chạy trên DB thử trống`;
  }
  return null;
}
