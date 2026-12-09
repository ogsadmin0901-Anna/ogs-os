import type { MetadataRoute } from "next";
import { getBranding } from "@/lib/branding";
import { buildPwaManifest } from "@/lib/pwa/pwa-model";

// Manifest PWA (OGS-74): cài Ogs OS lên màn hình chính — mở dạng app (không thanh trình duyệt), nền + splash #1E3A2B.
// Tên theo Cài đặt giao diện (OGS-9). Phục vụ ở /manifest.webmanifest (middleware cho qua khi chưa đăng nhập).
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const { appName } = await getBranding();
  return buildPwaManifest(appName);
}
