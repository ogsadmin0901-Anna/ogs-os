import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { PWA_THEME_COLOR, splashSize } from "@/lib/pwa/pwa-model";

// Ảnh splash khi mở app trên iPhone (OGS-74): nền xanh #1E3A2B, logo giữa màn. Safari không tự vẽ splash từ manifest như Android
// → layout gốc khai <link rel="apple-touch-startup-image"> trỏ về đây theo kích thước từng máy (iosSplashImages). Công khai, không
// chứa dữ liệu người dùng; chỉ vẽ đúng các cỡ iPhone đã khai (cỡ khác → 404); trình duyệt cache 7 ngày.

let logo: Promise<string | null> | null = null;
function logoDataUrl(): Promise<string | null> {
  // Thiếu file (thư mục public chưa chép cạnh server) → splash chỉ có nền xanh.
  logo ??= readFile(path.join(process.cwd(), "public", "pwa-512.png"))
    .then((buf) => `data:image/png;base64,${buf.toString("base64")}`)
    .catch(() => null);
  return logo;
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const size = splashSize(url.searchParams.get("w"), url.searchParams.get("h"));
  if (!size) return new Response("Not found", { status: 404 });
  const { w, h } = size;
  const side = Math.round(Math.min(w, h) * 0.32);
  const src = await logoDataUrl();
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: PWA_THEME_COLOR }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse chỉ nhận <img>. */}
        {src && <img src={src} width={side} height={side} alt="" style={{ borderRadius: Math.round(side * 0.22) }} />}
      </div>
    ),
    { width: w, height: h, headers: { "Cache-Control": "public, max-age=604800" } },
  );
}
