// 10 trường tự tính đã có trong Ogs OS (OGS-83 · Data Hub 07.4) — danh mục CHỈ ĐỌC, khai trong code, trỏ tới file / hàm đang tính.
// Test (computed-fields.test.ts) đọc từng file và kiểm hàm có `export function <tên>` → đổi tên / chuyển hàm thì test báo.
// `formula` = công thức nội bộ (diễn giải) — chỉ hiện với quyền datahub.formula.view. Chưa tìm thấy nơi tính → file / hàm null, KHÔNG tự
// viết công thức mới (PMAX nhận / % PMAX Share: hoãn ở OGS-60, chưa có công thức nguồn).

export interface ComputedField {
  key: string;
  name: string;
  /** Đường dẫn từ gốc repo; null = chưa xác định nơi tính. */
  file: string | null;
  /** Tên hàm export trong file; null = chưa xác định. */
  fn: string | null;
  /** Công thức nội bộ (diễn giải) — theo quyền. */
  formula: string | null;
  /** Ghi chú cho người đọc (nguồn số, chỗ hiện). */
  note: string;
}

const FINANCE = "src/lib/finance/finance-formulas.ts";

export const COMPUTED_FIELDS: readonly ComputedField[] = [
  {
    key: "deal-status",
    name: "Deal Status",
    file: "src/lib/crm/deal-model.ts",
    fn: "statusOfPhase",
    formula: "Phase của Pipeline Stage: Lead / Qualified → Open; Won → Won; Lost → Lost (bảng 8 stage DEAL_PIPELINE_STAGES)",
    note: "CRM → Deal (OGS-60)",
  },
  {
    key: "pmax-received",
    name: "PMAX nhận",
    file: null,
    fn: null,
    formula: null,
    note: "Chưa xác định nơi tính — hoãn ở OGS-60, chưa có công thức nguồn",
  },
  {
    key: "pmax-share",
    name: "% PMAX Share",
    file: null,
    fn: null,
    formula: null,
    note: "Chưa xác định nơi tính — hoãn ở OGS-60, chưa có công thức nguồn",
  },
  {
    key: "ogs-profit",
    name: "OGS Profit",
    file: FINANCE,
    fn: "ogsProfit",
    formula: "Giá trị hợp đồng trước VAT − COGS (tổng khoản chi trước VAT gắn hợp đồng)",
    note: "Finance → Hợp đồng (OGS-69)",
  },
  {
    key: "cogs-ratio",
    name: "% COGS",
    file: FINANCE,
    fn: "cogsRatio",
    formula: "COGS ÷ Giá trị trước VAT; giá trị = 0 → để trống",
    note: "Finance → Hợp đồng (OGS-69)",
  },
  {
    key: "contract-value-vat",
    name: "Contract Value gồm VAT",
    file: FINANCE,
    fn: "withVat",
    formula: "Giá trị trước VAT × (1 + VAT%), làm tròn về đồng",
    note: "Finance → Hợp đồng / Hóa đơn (OGS-69)",
  },
  {
    key: "contract-months",
    name: "Số tháng",
    file: FINANCE,
    fn: "contractMonths",
    formula: "(năm KT − năm BĐ) × 12 + (tháng KT − tháng BĐ) + 1; thiếu ngày → để trống",
    note: "Finance → Hợp đồng (OGS-69)",
  },
  {
    key: "outstanding",
    name: "Outstanding",
    file: FINANCE,
    fn: "invoiceFacts",
    formula: "Tiền gồm VAT − Đã về OGS (chặng đích OGS đã nối giao dịch NH chiều Vào); hợp đồng = tổng các hóa đơn (contractFacts)",
    note: "Finance → Hóa đơn / Hợp đồng (OGS-69)",
  },
  {
    key: "days-overdue",
    name: "Days Overdue",
    file: FINANCE,
    fn: "daysOverdue",
    formula: "Hôm nay − Hạn thanh toán, chỉ khi Outstanding > 0; nhỏ nhất 0",
    note: "Finance → Hóa đơn (OGS-69)",
  },
  {
    key: "payment-status",
    name: "Payment Status",
    file: FINANCE,
    fn: "paymentStatus",
    formula: "Xét lần lượt: Outstanding ≤ 0 → Đã thu; Days Overdue > 0 → Quá hạn; Đã về > 0 → Thu một phần; còn lại → Chưa thu",
    note: "Finance → Hóa đơn / Hợp đồng (OGS-69)",
  },
];
