// Hiệu ứng radar quét của tab 2 «CEO Radar» (OGS-339) — luật THUẦN. Test: radar-dashboard-model.test.ts.
// Người xem tắt hiệu ứng → nhớ trong trình duyệt (localStorage), khoá theo id người xem: tải lại trang vẫn tắt; người khác dùng chung máy
// không bị ảnh hưởng. Chưa chọn / giá trị lạ → bật (mặc định). Máy bật «giảm chuyển động» → radar luôn đứng yên (CSS motion-reduce).

export const RADAR_FX_STORAGE_PREFIX = "ogs.ceo.radarFx.v1";
export const RADAR_FX_OFF = "off";
export const RADAR_FX_ON = "on";

export const radarFxKey = (userId: string): string => `${RADAR_FX_STORAGE_PREFIX}:${userId}`;

/** Giá trị đã lưu → hiệu ứng có chạy không. */
export const radarFxOn = (raw: string | null | undefined): boolean => raw !== RADAR_FX_OFF;
