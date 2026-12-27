// OGS-291 — giới hạn thời gian chờ cho 1 lần tải dữ liệu: quá hạn → báo lỗi (màn lỗi + Thử lại) thay vì để trang đứng mãi ở khung xám.

/** Lỗi khi quá thời gian chờ. */
export class TimeoutError extends Error {
  constructor(label: string, ms: number) {
    super(`${label}: timed out after ${ms} ms`);
    this.name = "TimeoutError";
  }
}

/** Trả kết quả của `work`, hoặc ném TimeoutError nếu sau `ms` mili giây vẫn chưa xong. Luôn dọn hẹn giờ. */
export function withTimeout<T>(work: Promise<T>, ms: number, label = "load"): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(label, ms)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}
