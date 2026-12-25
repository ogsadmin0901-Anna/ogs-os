import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

// Ngôn ngữ giao diện VI / EN (OGS-73): cấu hình mỗi request ở src/i18n/request.ts — không chèn /en vào đường dẫn.
const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

/** Gói phụ của exceljs có exports "module-sync" (OGS-233) — xem outputFileTracingIncludes. */
export const STANDALONE_MODULE_SYNC_PACKAGES = ["generator-function", "async-function"] as const;

const nextConfig: NextConfig = {
  output: "standalone",

  // OGS-195: xuất Excel báo cáo Chấm công & OT bằng exceljs — để nguyên gói Node (không gộp vào bundle máy chủ; standalone tự chép kèm).
  // OGS-266: Web Push (web-push) — gói Node thuần (https, crypto), cũng để nguyên.
  serverExternalPackages: ["exceljs", "web-push"],

  // OGS-233: trace standalone của Next bỏ sót file "module-sync" (require.mjs) của gói phụ mà exceljs kéo theo (unzipper → … →
  // is-generator-function / is-async-function). Node ≥ 22.12 nạp đúng file đó → thiếu là route xuất Excel lỗi 500 "Chưa xử lý được".
  // Chép kèm cho mọi API (các API xuất Excel sau này dùng chung). Thêm gói có exports "module-sync" mới vào STANDALONE_MODULE_SYNC_PACKAGES
  // — test src/lib/build/standalone-trace.test.ts báo gói còn thiếu.
  outputFileTracingIncludes: {
    "/api/**/*": STANDALONE_MODULE_SYNC_PACKAGES.map((name) => `./node_modules/${name}/**/*.mjs`),
  },

  // Thư mục build — mặc định .next. Đặt NEXT_DIST_DIR (vd .next-prodtest) để build/chạy thử bản production
  // song song với dev server mà không ghi đè .next của nó.
  distDir: process.env.NEXT_DIST_DIR || ".next",

  // Compression
  compress: true,

  // Strict mode for catching issues early
  reactStrictMode: true,

  // Image optimization
  images: {
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24, // 24 hours
  },

  // Trang chủ "/" → Việc của tôi (OGS-71, = tab ?view=tasks của Calendar — OGS-56; MY_WORK_HREF ở src/lib/app-shell/app-nav-model.ts);
  // /my-tasks cũ → cùng chỗ.
  // Chuyển hướng ở tầng config (trước middleware, HTTP 307) để link / bookmark cũ vẫn chạy; query cũ (?group=space)
  // được Next tự nối vào đích. Không dùng redirect() trong page: layout đã stream → Next chuyển hướng phía client,
  // dev báo "Rendered more hooks…".
  async redirects() {
    return [
      { source: "/", destination: "/calendar?view=tasks", permanent: false },
      { source: "/my-tasks", destination: "/calendar?view=tasks", permanent: false },
      // Calendar đã ra khỏi space (QMSDEV-1/7) → lịch cá nhân; ?date / ?week / ?who cũ được /calendar tự đọc
      // (parseCalendarParams). Trước đây là redirect() trong page — cùng lỗi "Rendered more hooks…" ở trên.
      { source: "/spaces/:spaceId/calendar", destination: "/calendar", permanent: false },
    ];
  },

  // Headers for caching static assets
  async headers() {
    const rules = [
      {
        source: "/:path*",
        headers: [{ key: "X-DNS-Prefetch-Control", value: "on" }],
      },
      // Trang Cho phép của connector Claude: không cho nhúng vào khung trang khác (chống lừa bấm "Cho phép").
      {
        source: "/oauth/authorize",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
    // Immutable caching ONLY in production. In dev, Next serves chunks under stable
    // module-path names (e.g. linked-workitems_tsx.js); an immutable Cache-Control pins
    // the OLD chunk in the browser forever → edits never show + stale Server Action IDs
    // ("Failed to find Server Action" that survives rebuilds/restarts).
    if (process.env.NODE_ENV === "production") {
      rules.push({
        source: "/(.*)\\.(js|css|woff2|ico|svg|png|jpg|webp|avif)",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      });
    }
    // Service worker (OGS-74): trình duyệt phải luôn hỏi lại bản mới — không để luật "immutable" ở trên giữ bản cũ.
    rules.push({
      source: "/sw.js",
      headers: [
        { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        { key: "Content-Type", value: "application/javascript; charset=utf-8" },
      ],
    });
    return rules;
  },

  // Experimental optimizations
  experimental: {
    optimizePackageImports: ["sonner", "lucide-react", "@radix-ui/react-icons", "recharts"],
    // Middleware mặc định cắt body ở 10MB → file 10–20MB (giới hạn của route upload) luôn lỗi.
    // Mỗi route upload tự giới hạn dung lượng của mình.
    middlewareClientMaxBodySize: 25 * 1024 * 1024,
    // Server action mặc định nhận ≤ 1MB — import Excel khách hàng gửi tối đa 5.000 dòng (file ≤ 5MB).
    serverActions: { bodySizeLimit: "5mb" },
    // OGS-166: forbidden() → màn Không có quyền (src/app/forbidden.tsx, HTTP 403) khi mở link ngoài quyền (src/lib/rbac/forbidden.ts).
    authInterrupts: true,
  },
};

export default withNextIntl(nextConfig);
