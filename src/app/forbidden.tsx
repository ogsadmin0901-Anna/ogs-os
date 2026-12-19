import { NoAccessScreen } from "@/components/os/no-access-screen";

// Mở thẳng link ngoài quyền (OGS-166): layout dashboard gọi forbidden() trước khi trả HTML → HTTP 403 + màn này (không khung menu, không
// tên bản ghi; tiêu đề tab = tên app của layout gốc).
export default function Forbidden() {
  return <NoAccessScreen fullPage />;
}
