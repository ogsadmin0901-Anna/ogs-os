// Tiện ích nhỏ cho trang CRM phía server (đọc tham số URL, khối báo thiếu quyền).

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Đọc tham số URL dạng chuỗi (lấy giá trị đầu nếu lặp). */
export function param(sp: Record<string, string | string[] | undefined>, key: string): string {
  const v = sp[key];
  return (Array.isArray(v) ? v[0] : v)?.trim() ?? "";
}

/** Khối báo không xem được (thiếu quyền / không phải thành viên space CRM). */
export function AccessNotice({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-900" role="alert">
      {message}
    </div>
  );
}

/** Người trong ô chọn PIC / lọc sale của trang CRM. */
export interface CrmPerson {
  id: string;
  name: string;
  avatarUrl?: string | null;
}
