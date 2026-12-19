// Đường dẫn của request hiện tại cho server component (OGS-166). Middleware (src/middleware.ts) luôn GHI ĐÈ header này bằng đường dẫn
// thật — kể cả request RSC khi chuyển trang trong app — nên trình duyệt không giả được. Layout đọc để chặn link ngoài quyền bằng màn
// Không có quyền (src/lib/rbac/forbidden.ts). Không import gì: middleware (edge) dùng được.

export const PATHNAME_HEADER = "x-ogs-pathname";
