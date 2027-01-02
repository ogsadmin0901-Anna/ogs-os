// Danh sách các lần chuyển dữ liệu cũ sang mô hình V6.3 (OGS-182) — THUẦN (chỉ hằng + câu SQL cố định, không đụng DB).
// Lệnh `npm run data:v63` (data-fix-cli.ts) chỉ được sửa đúng các cột khai ở đây: bảng / cột / kiểu trong file Excel đã duyệt phải
// khớp 1 mục, nếu không thì dừng cả lô. Tên bảng / cột / kiểu chỉ lấy từ đây (không bao giờ lấy từ file) rồi mới ghép vào câu SQL.
//
// Có 2 loại mục:
//   - Mục áp (vd hoá đơn cũ OGS-182): xem trước → Anna sửa cột "Giá trị mới" → `apply` có người duyệt → hoàn tác theo lô.
//   - Mục CHỈ XEM TRƯỚC (`previewOnly`, vd OGS-180): file SQL của US tự chạy khi phát hành (không sửa file đó). Mục này dựng bảng cũ → mới
//     ĐÚNG như các câu UPDATE của file để Anna duyệt TRƯỚC khi phát hành; không có bước áp (lệnh apply từ chối dòng của mục này).
//     File SQL đã chạy rồi → 0 dòng. DB chưa có cột (chưa db push của bản phát hành) → dùng `proposalSqlBeforePush` (giá trị cũ = giá
//     trị db push sẽ điền).
//
// US có file SQL sửa dòng cũ (OGS-168, 169, 171…) tự thêm mục chỉ xem trước của mình TRƯỚC khi gộp:
//   1. Thêm mục vào DATA_FIX_CONVERSIONS: `previewOnly: true`, `sqlFile`, `field` (bảng, cột) + `proposalSql` (SELECT chỉ đọc trả đúng 5
//      cột "id", "code", "old", "new", "note", chỉ các dòng câu UPDATE sẽ đổi) + `proposalSqlBeforePush` nếu cột do db push tạo.
//   2. Thêm test so mục với câu UPDATE của file SQL (xem data-fix-conversions.test.ts) và dòng trong src/lib/import/README.md.

import { OGS180_CONVERSIONS } from "@/lib/import/data-fix-ogs180";
import { OGS201_CONVERSIONS } from "@/lib/import/data-fix-ogs201";
import { OGS250_CONVERSIONS } from "@/lib/import/data-fix-ogs250";
import { OGS246_CONVERSIONS } from "@/lib/import/data-fix-ogs246";
import { OGS316_CONVERSIONS } from "@/lib/import/data-fix-ogs316";
import { OGS373_CONVERSIONS } from "@/lib/import/data-fix-ogs373";
import { OGS368_CONVERSIONS } from "@/lib/import/data-fix-ogs368";
import { OGS394_CONVERSIONS } from "@/lib/import/data-fix-ogs394";
import { OGS359_CONVERSIONS } from "@/lib/import/data-fix-ogs359";
import { OGS355_CONVERSIONS } from "@/lib/import/data-fix-ogs355";
import { OGS329_CONVERSIONS } from "@/lib/import/data-fix-ogs329";
import { OGS396_CONVERSIONS } from "@/lib/import/data-fix-ogs396";
import { OGS409_CONVERSIONS } from "@/lib/import/data-fix-ogs409";
import { OGS410_CONVERSIONS } from "@/lib/import/data-fix-ogs410";
import { OGS411_CONVERSIONS } from "@/lib/import/data-fix-ogs411";
import { OGS429_CONVERSIONS } from "@/lib/import/data-fix-ogs429";
import { OGS431_CONVERSIONS } from "@/lib/import/data-fix-ogs431";
import { OGS439_CONVERSIONS } from "@/lib/import/data-fix-ogs439";
import { OGS446_CONVERSIONS } from "@/lib/import/data-fix-ogs446";
import { OGS448_CONVERSIONS } from "@/lib/import/data-fix-ogs448";
import { OGS449_CONVERSIONS } from "@/lib/import/data-fix-ogs449";

/** Cột được phép sửa qua lệnh chuyển dữ liệu. */
export interface FieldSpec {
  /** Tên bảng Postgres (đúng @@map). */
  table: string;
  /** Tên cột Postgres (đúng @map). */
  column: string;
  /** Tên hiển thị trong file / báo cáo. */
  label: string;
  /** Kiểu Postgres để ép kiểu khi ghi (enum: tên enum trong ngoặc kép). */
  pgType: string;
  /** Cột mã hiển thị (vd "code") — null = bảng không có mã. */
  codeColumn: string | null;
  /** Giá trị mới được phép (mã lưu DB) → các cách viết được chấp nhận trong file (so không dấu, không phân biệt hoa thường). null = tự do. */
  allowed: Readonly<Record<string, readonly string[]>> | null;
  /** Cột cho phép trống (ô trống = NULL). */
  nullable: boolean;
}

export interface DataFixConversion {
  /** Mã ngắn, dùng ở tham số --only. */
  key: string;
  /** US gốc. */
  ticket: string;
  /** Mô tả cho người duyệt. */
  title: string;
  field: FieldSpec;
  /** SELECT chỉ đọc: "id", "code", "old", "new", "note" (đều là text). Sắp xếp cố định. */
  proposalSql: string;
  /** Chỉ xem trước: file SQL tự chạy khi phát hành sửa dòng cũ, lệnh không áp. */
  previewOnly?: boolean;
  /** File SQL tự chạy có câu UPDATE mà mục chỉ xem trước mô phỏng. */
  sqlFile?: string;
  /** Câu đề xuất khi DB chưa có cột (chưa db push): giá trị cũ = giá trị db push sẽ điền. Không có → bỏ qua mục, ghi lý do. */
  proposalSqlBeforePush?: string;
}

export const REVENUE_TYPE_FIELD: FieldSpec = {
  table: "fin_invoice",
  column: "revenue_type",
  label: "Hóa đơn · Loại doanh thu",
  pgType: '"FinRevenueType"',
  codeColumn: "code",
  allowed: {
    REVENUE: ["Doanh thu"],
    DEPOSIT: ["Đặt cọc", "Dat coc"],
    COLLECTION_3388: ["Thu hộ (TK 3388)", "Thu hộ", "Thu ho", "3388", "TK 3388"],
  },
  nullable: false,
};

/** Định dạng tiền 1.234.567 trong câu SQL đề xuất. */
const vnd = (expr: string) => `replace(to_char(${expr}, 'FM999,999,999,999,999,990'), ',', '.') || ' ₫ trước VAT'`;

export const DATA_FIX_CONVERSIONS: readonly DataFixConversion[] = [
  {
    key: "invoice-revenue-type",
    ticket: "OGS-182",
    title: "Gắn Loại doanh thu cho hóa đơn cũ (Doanh thu / Đặt cọc / Thu hộ TK 3388) — mặc định Doanh thu, Anna sửa cột Giá trị mới",
    field: REVENUE_TYPE_FIELD,
    proposalSql: `
      SELECT i."id"::text AS "id",
             i."code"::text AS "code",
             i."revenue_type"::text AS "old",
             i."revenue_type"::text AS "new",
             concat_ws(' · ',
               concat_ws(' ', c."code", nullif(btrim(c."title"), '')),
               CASE WHEN nullif(btrim(i."invoiceNo"), '') IS NOT NULL THEN 'Số HĐ ' || btrim(i."invoiceNo") END,
               CASE WHEN i."issueDate" IS NOT NULL THEN 'Ngày ' || to_char(i."issueDate", 'YYYY-MM-DD') ELSE 'Chưa có ngày' END,
               ${vnd(`i."amountExVat"`)},
               nullif(left(btrim(i."note"), 200), '')
             ) AS "note"
        FROM "fin_invoice" i
        JOIN "fin_contract" c ON c."id" = i."contractId"
       ORDER BY i."issueDate" ASC NULLS LAST, i."code" ASC`,
  },
  // OGS-180 (đã trên develop): chỉ xem trước — file SQL tự chạy khi phát hành.
  ...OGS180_CONVERSIONS,
  // OGS-201: chỉ xem trước — file SQL tự chạy khi phát hành xoá quyền Finance của vai trò HR cũ.
  ...OGS201_CONVERSIONS,
  // OGS-250: chỉ xem trước — file SQL tự chạy khi phát hành chuyển liên kết cũ sang bảng khớp fin_bank_match ("OS (cũ)").
  ...OGS250_CONVERSIONS,
  // OGS-246: chỉ xem trước — file SQL tự chạy khi phát hành đổi Giỗ Tổ / Nghỉ bù 1/5 năm 2027 thành Chưa xác nhận, để trống ngày.
  ...OGS246_CONVERSIONS,
  // OGS-316: chỉ xem trước — file SQL tự chạy khi phát hành điền bù Deadline gốc của việc cũ (lịch sử sửa Hạn, không có thì Hạn hiện tại).
  ...OGS316_CONVERSIONS,
  // OGS-373: chỉ xem trước — file SQL tự chạy khi phát hành đưa ngôn ngữ "en" đã lưu của mọi tài khoản về "vi" một lần.
  ...OGS373_CONVERSIONS,
  // OGS-368: chỉ xem trước — file SQL tự chạy khi phát hành đổi trạng thái phụ lục cũ sang 6 trạng thái mới + điền Ngày ký.
  ...OGS368_CONVERSIONS,
  // OGS-394: chỉ xem trước — file SQL tự chạy khi phát hành chuyển khách «Dealing contract» đang Đang chào dịch vụ sang Đang đàm phán HĐ.
  ...OGS394_CONVERSIONS,
  // OGS-359: chỉ xem trước — file SQL tự chạy khi phát hành ẩn cột URL / Created time của bảng Working link khách một lần.
  ...OGS359_CONVERSIONS,
  // OGS-355: chỉ xem trước — file SQL tự chạy khi phát hành đổi space General (GEN) CRM → Đơn giản, việc → Không gian General, thêm thành viên V6.3.
  ...OGS355_CONVERSIONS,
  // OGS-329: chỉ xem trước — file SQL tự chạy khi phát hành điền danh sách vai V6.3 (v63_roles) = vai đang giữ.
  ...OGS329_CONVERSIONS,
  // OGS-396: chỉ xem trước — file SQL tự chạy khi phát hành thêm cột Type của Working File Tài chính, gán Type cho link cũ theo Nhóm.
  ...OGS396_CONVERSIONS,
  // OGS-409: chỉ xem trước — file SQL tự chạy khi phát hành xoá khách nhập thử «Abc» (CUS001) nếu không gắn dữ liệu thật; liệt kê mọi dữ liệu gắn kèm.
  ...OGS409_CONVERSIONS,
  // OGS-410: chỉ xem trước — file SQL tự chạy khi phát hành xoá các nhãn của khách thử «Abc» (CUS001) rồi xoá khách nếu không nhãn nào có dữ liệu.
  ...OGS410_CONVERSIONS,
  // OGS-411: chỉ xem trước — file SQL tự chạy khi phát hành xoá việc thử gắn nhãn «asdasa», rồi xoá nhãn và khách thử «Abc» (CUS001) nếu qua chốt.
  ...OGS411_CONVERSIONS,
  // OGS-429: chỉ xem trước — file SQL tự chạy khi phát hành ghi nguồn = code + mã bản code cho phiên bản mẫu đã nạp (seed nhận bản code theo mã).
  ...OGS429_CONVERSIONS,
  // OGS-431: chỉ xem trước — file SQL tự chạy khi phát hành bật cột URL / Created (đổi tên Created date) của Working link khách, thêm cột
  // Brand cho Working File Tài chính và thêm Brand vào lựa chọn cột đã lưu của từng người.
  ...OGS431_CONVERSIONS,
  // OGS-439: chỉ xem trước — file SQL tự chạy khi phát hành đổi mã khách thử «Abc» CUS001 → TEST-ABC (Anna chốt, không xoá khách).
  ...OGS439_CONVERSIONS,
  // OGS-446: chỉ xem trước — file SQL tự chạy khi phát hành: Payroll Ghi P&L, 2 dòng chứng chỉ tiền gửi → Tiền gửi / Đầu tư, INV-2026-041 → Dịch vụ,
  // dự án Adiva Consulting PRJ021 → PRJ016.
  ...OGS446_CONVERSIONS,
  // OGS-448: chỉ xem trước — file SQL tự chạy khi phát hành bỏ cờ «không lên P&L» của khoản chi Payroll (lương lên P&L); kèm bảng Payroll 2026
  // theo tháng × Cost Center để đối chiếu FO sheet 08.
  ...OGS448_CONVERSIONS,
  // OGS-449: chỉ xem trước — file SQL tự chạy khi phát hành tạo sổ Tiền gửi & CCTG từ giao dịch NH (chỉ thêm dòng vào bảng mới).
  ...OGS449_CONVERSIONS,
];

export function conversionByKey(key: string): DataFixConversion | undefined {
  return DATA_FIX_CONVERSIONS.find((c) => c.key === key);
}

/** Mục khai báo của (bảng, cột) — chỉ cột của mục ÁP mới được sửa (mục chỉ xem trước không bao giờ được ghi bằng lệnh). */
export function fieldOf(table: string, column: string): FieldSpec | undefined {
  return DATA_FIX_CONVERSIONS.find((c) => !c.previewOnly && c.field.table === table && c.field.column === column)?.field;
}

/** Mục chỉ xem trước của (bảng, cột) — để báo lỗi rõ khi file đã duyệt có dòng của mục này. */
export function previewOnlyConversionOf(table: string, column: string): DataFixConversion | undefined {
  return DATA_FIX_CONVERSIONS.find((c) => c.previewOnly && c.field.table === table && c.field.column === column);
}
