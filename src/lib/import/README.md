# Công cụ import một lần dữ liệu cũ (OGS-70 · DATA-02)

Nhập dữ liệu cũ từ Google Sheet **tải về** (xlsx / csv) vào Ogs OS **một lần**, có kiểm soát: mỗi lượt chạy là 1 **lô** (mã
`IMP-YYYYMMDD-NNN`), có báo cáo đối soát Excel, chạy lại không trùng, hoàn tác cả lô. Không có màn hình — chạy bằng lệnh.

Lượt này: nguồn **SALES** (khách / deal CRM) và **HR** (nhân sự + hợp đồng). FIN Operations / Financial Model làm sau OGS-69.
Financial Model (khi làm): ghi Kế hoạch vào bảng `fin_plan_line` (model `FinPlanLine`, OGS-85) với `source = "IMPORT"`, lineKey
`REVENUE` | `COGS` | `CC:<mã CC>`, số trước VAT theo tháng `YYYY-MM`; nhớ thêm bảng vào `ENTITY_TABLE` / `ROLLBACK_ORDER` để hoàn tác được.

> ⚠️ Chỉ chạy trên **DB dữ liệu giả**. Lệnh từ chối khi thiếu cờ `--confirm-fake-db`, khi `NODE_ENV=production`, hoặc khi
> `DATABASE_URL` trỏ DB production `ogs_os`.

## Chạy

```bash
# DATABASE_URL trỏ DB giả (đặt trong môi trường hoặc .env.local)
npm run import:legacy -- --dir ./du-lieu-cu --sources sales,hr --confirm-fake-db [--crm-space CRM] [--out ./bao-cao] [--by "Tên người chạy"]
npm run import:rollback -- --batch IMP-20261209-001 --confirm-fake-db
```

- `--dir`: thư mục chứa file. Mỗi nguồn: `SALES.xlsx` (mỗi tab 1 sheet) **hoặc** CSV kiểu Google Sheets `SALES - Khách hàng.csv`,
  `SALES - Deal.csv`, `HR - Nhân sự.csv`.
- `--crm-space`: key / id space CRM nhận khách + deal (bỏ trống khi chỉ có 1 space CRM).
- Báo cáo `<mã lô>.xlsx` ghi vào `--out` (mặc định = `--dir`).

Trước khi chạy, DB giả phải có sẵn: space CRM có loại work item "Deal" + Pipeline Stage (Pitching … Cancel), thành viên space
(ghép cột "Người phụ trách" theo username / tên), phòng ban **BOD / FIN / Commercial Operation** (công cụ không tự tạo phòng ban).

## Luật

| Tình huống | Xử lý |
|---|---|
| Thiếu file / sheet / cột bắt buộc | Dừng trước khi tạo lô, không ghi gì |
| Mã trùng (trong file hoặc với OS), mã lệch chuẩn, quan hệ thiếu, dữ liệu sai | Không nhập dòng đó, ghi vào báo cáo kèm lý do. Không tự sửa, không tự ghép, không tự tạo bản ghi cha |
| Deal trạng thái "Pending/ Cancel" | Không nhập deal, liệt kê ở sheet "Chờ OGS duyệt" (khách của dòng đó vẫn nhập nếu hợp lệ) |
| Chạy lại cùng file | Dòng đã nhập ở lô chưa hoàn tác → bỏ qua ("đã có từ lô trước"), không cập nhật đè |
| Lỗi giữa chừng | 1 transaction / nguồn: huỷ phần đã ghi của nguồn đang chạy, lô sang "Lỗi" |
| Hoàn tác | Cả lô hoặc không xoá gì. Bản ghi đã bị sửa sau import (so md5 nội dung) hoặc đang bị dữ liệu ngoài lô trỏ tới (mọi khoá ngoại) → dừng, in danh sách. Lô "Xong" và lô "Lỗi" hoàn tác được |
| Bộ đếm mã | Giữ mã Sheet làm mã chính thức; bộ đếm CUS / DEAL lên số lớn nhất đã nhập; hoàn tác không kéo lùi |

## Trước khi import thật

1. Sửa tên cột / bảng đổi giá trị / chuẩn mã trong `mapping.ts` cho khớp Sheet thật (tên cột hiện là **tên giả**).
   Sheet thật gộp nhiều trường vào 1 cột → phải sửa bộ nhập (`sales.ts`, `hr.ts`).
2. Chạy thử trên bản sao DB, xem báo cáo, hoàn tác, sửa Sheet, chạy lại.
3. Bỏ / đổi điều kiện chặn trong `importRefusal` (`import-model.ts`) — việc riêng, cần người duyệt.

## Code

| File | Việc |
|---|---|
| `mapping.ts` | File cấu hình ghép cột + bảng đổi giá trị cũ + chuẩn mã |
| `import-model.ts` | Luật chung thuần: chặn DB thật, ghép cột, mã lô, số liệu đối soát |
| `table-reader.ts` | Đọc xlsx / csv |
| `sales.ts`, `hr.ts` | Bộ nhập từng nguồn (planSales / planHr thuần + ghi) |
| `engine.ts` | Khung: kiểm cột → lô → từng nguồn → báo cáo; hoàn tác |
| `report.ts` | Báo cáo Excel 7 sheet |
| `store.ts` | Giao diện ghi DB; `prisma-store.ts` (DB thật), `memory-store.ts` (test) |
| `cli.ts` | 2 lệnh (script: `scripts/import-legacy.ts`, `scripts/import-rollback.ts`) |
| `fixtures/`, `test-fixtures.ts` | Bộ dữ liệu giả có cài sẵn ca lỗi |

Thêm nguồn mới: sheet vào `mapping.ts` (`IMPORT_SOURCES`) + 1 bộ nhập + 1 mục `SOURCE_RUNNERS` trong `engine.ts`; bảng mới cần
hoàn tác thì thêm vào `ENTITY_TABLE` (`prisma-store.ts`) và `ROLLBACK_ORDER` (`store.ts`).

DB: bảng `import_batch`, `import_record` (prisma/schema.prisma) + index một phần `import_record_active_uq` (prisma/sql/bootstrap.sql).

## Bộ đọc tab "Customer & Deal Reference" (OGS-91 · DATA-03)

> 10/12: màn riêng của OGS-91 (Khách hàng → "Nhập từ SALES Sheet", `/customers/import-sales-sheet`) **đã bỏ** — trùng với màn
> **Cài đặt CRM → Nhập khách** (OGS-92, có hoàn tác). Nút "Nhập khách" trên danh sách khách giờ mở màn OGS-92. Phần thư viện
> `sales-reference*` dưới đây giữ lại — OGS-92 dùng (đọc tab, khoá + đọc OS). Lệnh `import:legacy` vẫn giữ luật chặn DB thật.

- Đọc tab **"Customer & Deal Reference"** (.xlsx), 6 cột: Customer_ID, Tên khách hàng, Ngành / Industry, Phụ trách / Account Owner,
  Đầu mối KH / Client contact, Nguồn deal / Deal Source (cột hai thứ tiếng khớp cả từng nửa). Gom dòng theo Customer_ID.
- Kết quả mỗi khách: **Tạo mới** · **Đã có, bỏ qua** (OS có khách cùng mã + cùng tên) · **Xung đột** (mã sai dạng, cùng mã khác tên,
  cùng tên khác mã, các dòng lệch Ngành / Phụ trách / Đầu mối, trùng mã / tên với OS — không nhập, không sửa hồ sơ OS).
- Xem trước: chỉ đọc. Xác nhận: đọc lại file + tính lại, 1 transaction — thêm "Giới thiệu" / "Chủ động tiếp cận" vào Nguồn lead nếu chưa có,
  tạo khách (Mã KH = Customer_ID, "Mã cũ" trống) + 1 đầu mối chính (chỉ tên), lô `ImportBatch` (summary `kind = CRM_SALES_REFERENCE`),
  liên kết `ImportRecord` (sheet = `Customer & Deal Reference · <spaceId>`), bộ đếm CUS = max(mã đã nhập, hiện tại).
- Phụ trách / Ngành / Nguồn không khớp danh mục → vẫn nhập, để trống ô đó, ghi cảnh báo. "Đối tác PMAX" → PMAX.

| File | Việc |
|---|---|
| `sales-reference-model.ts` | Đọc tab, ghép cột, gom theo mã, phân loại (thuần) |
| `sales-reference-view.ts` | Nhãn, tổng số, file Excel đối soát (thuần, dùng cả ở trình duyệt) |
| `sales-reference.ts` | Xem trước / xác nhận qua `ReferenceStore` |
| `sales-reference-db.ts` | `ReferenceStore` trên Prisma |
| `sales-reference-fixtures.ts` | Bộ mẫu giả 21 dòng / 16 khách + bộ lỗi |

## Màn "Nhập khách" trong Cài đặt CRM (OGS-92 · DATA-04)

Màn thứ hai đọc cùng tab **"Customer & Deal Reference"**, ở **Cài đặt CRM → Nhập khách** (`/spaces/<id>/settings/customer-import`),
chỉ Admin hệ thống. Dùng lại phần đọc cột / gom dòng / mã CUS / đọc OS + khoá của OGS-91; luật riêng:

- Nhận `.xlsx` và `.csv`, tối đa 2 MB / 500 dòng (kiểm ở máy chủ).
- Phụ trách không ghép được / ghép ra hơn 1 người / chưa là thành viên, Nguồn không có trong danh mục, các dòng cùng mã lệch
  Tên / Đầu mối / Phụ trách / Nguồn → **Lỗi**, khoá nút Nhập. Trùng mã / tên với OS → **Bỏ qua** (không sửa hồ sơ cũ).
- Bấm Nhập: gửi lại file, so mã băm file + mã băm kết quả xem trước, khác → không ghi gì. Lô `kind = CUSTOMERS_ONLY` (cột của
  `import_batch`), liên kết cả khách lẫn đầu mối chính (`CUSTOMER_CONTACT`) → **Hoàn tác** theo luật OGS-70 (`rollbackBatch`).
- Báo cáo đối soát xlsx: route `api/spaces/[spaceId]/customer-import/[code]/report`, mọi ô chữ thoát công thức.
- Liên kết dòng nguồn dùng chung khoá với OGS-91 (`Customer & Deal Reference · <spaceId>`).

| File | Việc |
|---|---|
| `customer-import-model.ts` | Đọc file (xlsx/csv, giới hạn), phân loại Tạo / Bỏ qua / Lỗi (thuần) |
| `customer-import-view.ts`, `customer-import-i18n.ts` | Nhãn VI/EN, tổng số, báo cáo đối soát + `escapeFormula` (thuần) |
| `customer-import.ts` | Xem trước / bấm Nhập qua `ReferenceStore` |
| `customer-import-db.ts`, `customer-import-queries.ts` | Bản Prisma, đọc lịch sử lô |
| `customer-import-fixtures.ts` | Bộ mẫu giả 21 dòng / 16 khách (phụ trách Thu Trang) + bộ lỗi |
| `src/actions/crm-customer-import.ts` | Server actions (kiểm Admin hệ thống đầu tiên) |

## Màn "Nhập dự án" trong Cài đặt space (OGS-112)

Đọc cùng tab **"Customer & Deal Reference"**, ở **Cài đặt space (có mục Dự án) → Nhập dự án** (`/spaces/<id>/settings/project-import`),
chỉ Admin hệ thống. **Mỗi dòng = 1 dự án**, Project_ID = mã dự án chính thức (không cấp mã khác, không gộp dòng cùng khách + dịch vụ).

- Cột đọc: Project_ID, Customer_ID, Tên khách hàng, Dịch vụ / Service Category, Phụ trách / Account Owner (hoặc "PIC"). Cột Giá trị bỏ qua.
- Admin chọn **space CRM** để tra khách (theo Customer_ID, tên trong file phải khớp tên OS) và danh mục Service Category.
- **Lỗi** (khoá nút Nhập cả lô, không ghi đè, không tự bỏ dòng): mã trống / sai dạng (PRJ + 3 số như mã OS tự cấp) / trùng trong file /
  đã có trên OS (kể cả dự án nội bộ PRJ001); khách không tìm được / không khớp; dịch vụ trống / không có trong danh mục; PIC không ghép
  được / hơn 1 người / chưa là thành viên space đích. PIC trống → cảnh báo, dự án không PIC.
- Tên dự án = "Tên khách – Dịch vụ"; trạng thái mặc định hệ thống (PENDING "Chưa check-in"); ngày trống. Chỉ tạo dự án + liên kết
  khách–dự án — không khách / deal, không nhóm chat, không người tham gia, không thư mục Bộ nhớ (tự tạo khi mở dự án lần đầu).
- Bấm Nhập: 1 transaction — khoá luồng nhập của space + dòng bộ đếm PRJ (dự án tạo tay cùng lúc phải chờ), đọc lại OS, so mã băm file +
  kết quả xem trước, ghi, **đọc lại đối soát** (lệch → huỷ cả lô), bộ đếm PRJ = max(hiện tại, số lớn nhất vừa nhập). Lô `kind = PROJECTS_SALES`.
- Hoàn tác (luật OGS-70): loại bản ghi `PROJECT` (space_project) + `PROJECT_CUSTOMER` (crm_customer_project — bảng nối không có cột id:
  entityId = id dự án, `ENTITY_KEY` trong `prisma-store.ts`; dấu md5 tính trên mọi dòng nối của dự án → thêm / bớt khách sau khi nhập
  là "đã bị sửa"). Bộ đếm PRJ không lùi.
- Báo cáo đối soát: route `api/spaces/[spaceId]/project-import/[code]/report`.

| File | Việc |
|---|---|
| `project-import-model.ts` | Đọc file, phân loại Tạo / Lỗi, đối soát đọc lại (thuần) |
| `project-import-view.ts`, `project-import-i18n.ts` | Nhãn VI/EN, báo cáo đối soát (thuần) |
| `project-import.ts` | Xem trước / bấm Nhập qua `ProjectImportStore` |
| `project-import-db.ts`, `project-import-queries.ts` | Bản Prisma, đọc lịch sử lô |
| `project-import-fixtures.ts` | Bộ mẫu giả 21 dòng PRJ001–PRJ021 + bộ lỗi |
| `project-import.db.test.ts` | AC1–AC5 trên Postgres thật (chỉ chạy khi có `PROJECT_IMPORT_TEST_DATABASE_URL`, từ chối DB `ogs_os*`) |
| `src/actions/project-import.ts` | Server actions (kiểm Admin hệ thống đầu tiên) |
