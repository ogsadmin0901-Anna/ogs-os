/** So sánh "tự nhiên" (số trong chuỗi theo giá trị): EXECUTION-2 < EXECUTION-10; không phân biệt hoa thường / dấu. */
const collator = new Intl.Collator("vi", { numeric: true, sensitivity: "base" });

export function naturalCompare(a: string, b: string): number {
  return collator.compare(a, b);
}
