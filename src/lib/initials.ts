/**
 * Initials an toàn từ tên người (tối đa 2 ký tự).
 * Chịu được name null/undefined/rỗng → trả "?" thay vì ném lỗi.
 * Dùng cho mọi avatar text trong app — KHÔNG gọi name.split() trực tiếp ở UI nữa.
 */
export function getInitials(name?: string | null): string {
  return (
    (name ?? "")
      .split(" ")
      .map((part) => part[0] ?? "")
      .join("")
      .slice(0, 2)
      .toUpperCase() || "?"
  );
}
