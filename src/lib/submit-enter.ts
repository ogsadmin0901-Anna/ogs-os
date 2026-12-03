// Enter để TẠO / GỬI trong ô nhập 1 dòng. Gõ tiếng Việt (Telex / VNI) thì phím Enter đầu tiên chỉ chốt chữ đang gõ dở
// (isComposing — Safari báo keyCode 229) → không được tính là gửi, nếu không sẽ tạo trùng. Giữ phím (lặp) cũng bỏ qua.

interface EnterLike {
  key: string;
  keyCode?: number;
  repeat?: boolean;
  nativeEvent?: { isComposing?: boolean };
}

/** Phím Enter "thật" để gửi: không đang gõ bộ gõ, không phải phím lặp. */
export function isSubmitEnter(e: EnterLike): boolean {
  if (e.key !== "Enter") return false;
  if (e.nativeEvent?.isComposing || e.keyCode === 229) return false;
  return !e.repeat;
}
