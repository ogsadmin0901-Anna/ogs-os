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

## Chuyển dữ liệu cũ sang V6.3 có duyệt (OGS-182)

Lệnh `npm run data:v63` — sửa giá trị cột của **dòng đang có** trên OS (không tạo / xoá dòng), mỗi lần chuyển có bảng đối chiếu Excel để
Anna duyệt ngoài hệ thống. Không nhập Google Sheet.

```bash
# 1. Xem trước — CHỈ ĐỌC (transaction READ ONLY), chạy được ở mọi DB kể cả production. Xuất DOI-CHIEU-V63-<ngày>-<giờ>.xlsx
npm run data:v63 -- preview [--only invoice-revenue-type | OGS-180] [--out ./doi-chieu]
# 2. Anna sửa cột "Giá trị mới" ở sheet "Đối chiếu" (nhận mã hoặc chữ: Doanh thu / Đặt cọc / Thu hộ (TK 3388)), gửi lại file.
# 3. Áp đúng file đã duyệt — BẮT BUỘC --approved-by. Người có quyền DB production chạy, sau khi Anna duyệt.
npm run data:v63 -- apply --file ./doi-chieu/da-duyet.xlsx --approved-by "Anna" [--approved-at "2026-12-20 09:30"] [--by "Tên người chạy"]
# 4. Hoàn tác theo lô (cũng phải có người duyệt)
npm run data:v63 -- rollback --batch IMP-20261220-001 --approved-by "Anna"
```

| Tình huống | Xử lý |
|---|---|
| apply / rollback thiếu `--approved-by` | Từ chối trước khi mở DB, không ghi gì |
| File thiếu cột, bảng / cột không có trong danh sách được chuyển, Giá trị mới sai, dòng trùng | Dừng cả lô, liệt kê dòng lỗi |
| Giá trị cũ trong file không còn khớp DB / dòng không còn | Dừng cả lô (1 transaction, khoá dòng FOR UPDATE), không áp dòng nào, liệt kê dòng lệch |
| Dòng Giá trị mới = Giá trị cũ | Bỏ qua (không ghi, không liên kết) |
| Áp xong | 1 lô `import_batch` (kind `DATA_FIX_V63`, mã IMP-…, `confirmedAt` = giờ duyệt, summary có từng ô cũ → mới + số dòng bảng trước / sau), 1 `import_record` / ô đã đổi (source `DATA_FIX`, entityType `FIELD_UPDATE`), 1 dòng `audit_log` (`data_fix.apply`: người duyệt, giờ duyệt, mã lô, số dòng, file + sha256, người chạy) |
| Số dòng bảng giảm sau khi ghi | Huỷ cả lô (lệnh chỉ UPDATE — chốt an toàn) |
| Hoàn tác | Cả lô hoặc không ô nào: ô đã bị sửa tiếp sau khi áp → dừng, liệt kê; dòng đã bị xoá → bỏ qua. Ghi `audit_log` `data_fix.rollback`. `npm run import:rollback` trên lô này báo dùng lệnh trên |

Chốt "chỉ DB giả" (`importRefusal`) vẫn giữ cho `import:legacy` / `import:rollback`; chỉ lệnh `data:v63 apply | rollback` có
`--approved-by` mới được ghi DB production.

Danh sách lần chuyển: `data-fix-conversions.ts` (`DATA_FIX_CONVERSIONS`). Hiện có:

- `invoice-revenue-type` (OGS-182, mục áp): gắn Loại doanh thu cho hóa đơn cũ — đề xuất mặc định "Doanh thu" (giá trị db push điền),
  Ghi chú có hợp đồng, số HĐ, ngày, tiền trước VAT để Anna nhận ra khoản Đặt cọc / Thu hộ.
- `ogs180-notification-category`, `-read-at`, `-work-item`, `-context` (OGS-180, **chỉ xem trước**, `data-fix-ogs180.ts`): dựng cũ → mới
  đúng như 7 câu UPDATE của `prisma/sql/2026-12-19-ogs180-notifications.sql` (nhóm theo loại, giờ đọc = giờ tạo, gắn việc theo link,
  dòng ngữ cảnh). Chọn cả 4 bằng `--only OGS-180`.
- `ogs201-hr-finance-revoke` (OGS-201, **chỉ xem trước**, `data-fix-ogs201.ts`): liệt kê đúng các dòng quyền `finance.view` /
  `finance.manage` của vai trò hệ thống HR mà `prisma/sql/2026-12-21-ogs201-hr-finance-view.sql` sẽ xoá (Giá trị mới trống = xoá), Ghi chú
  có số người đang giữ vai trò HR. Chọn bằng `--only OGS-201`.
- `ogs250-bank-match-legacy` (OGS-250, **chỉ xem trước**, `data-fix-ogs250.ts`): liệt kê đúng các dòng khớp "OS (cũ)" (MAT-NNNN) mà
  `prisma/sql/2026-12-24-ogs250-bank-sheet05-06.sql` sẽ THÊM vào `fin_bank_match` từ liên kết cũ chặng thu / khoản chi → giao dịch NH
  (Mã = BNK, Giá trị mới = MAT · INV/EXP mã chứng từ · số tiền khớp). Liên kết cũ giữ nguyên. Chọn bằng `--only OGS-250`. Hoàn tác:
  `prisma/sql/manual/2026-12-24-ogs250-bank-match-rollback.sql`.
- `ogs246-holiday-unconfirmed` (OGS-246, **chỉ xem trước**, `data-fix-ogs246.ts`): liệt kê đúng 2 dòng ngày lễ 2027 (Giỗ Tổ 16/04, Nghỉ bù
  1/5 03/05) mà `prisma/sql/2026-12-24-ogs246-attendance-rules.sql` sẽ đổi sang Chưa xác nhận và để trống ngày (Giá trị mới trống). Chọn
  bằng `--only OGS-246`. Hoàn tác: `prisma/sql/manual/2026-12-24-ogs246-attendance-rules-rollback.sql`.
- `ogs316-original-due-date` (OGS-316, **chỉ xem trước**, `data-fix-ogs316.ts`): liệt kê đúng các việc cũ mà
  `prisma/sql/2026-12-27-ogs316-original-due-date.sql` sẽ điền Deadline gốc (`work_item.original_due_date`): Hạn đầu tiên khác rỗng trong
  lịch sử sửa Hạn, không có lịch sử thì Hạn hiện tại (Ghi chú ghi rõ lấy từ đâu + Hạn hiện tại). Việc không có Hạn không đổi. Chọn bằng
  `--only OGS-316`.
- `ogs373-user-locale-vi` (OGS-373, **chỉ xem trước**, `data-fix-ogs373.ts`): liệt kê đúng các tài khoản đang lưu ngôn ngữ "en" mà
  `prisma/sql/2026-12-28-ogs373-user-locale-reset-vi.sql` sẽ đưa về "vi" (Mã = tên đăng nhập). Chọn bằng `--only OGS-373`.
- `ogs368-annex-status` + `ogs368-annex-signed-date` (OGS-368, **chỉ xem trước**, `data-fix-ogs368.ts`): liệt kê đúng các phụ lục mà
  `prisma/sql/2026-12-29-ogs368-prj-quote-annex.sql` sẽ đổi trạng thái (Nháp / Chờ CEO duyệt / CEO đã duyệt → Đang soạn; Đã cấp PRJ → Đã
  ký) và điền Ngày ký theo lúc tải file ký cũ (Mã = số phụ lục; Ghi chú = khách → nhãn · PRJ · lúc CEO duyệt, giữ nguyên). Chọn bằng
  `--only OGS-368`.
- `ogs394-client-dealing-contract` (OGS-394, **chỉ xem trước**, `data-fix-ogs394.ts`): liệt kê đúng các khách có Trạng thái hồ sơ cũ
  «Dealing contract» đang ở Đang chào dịch vụ mà `prisma/sql/2026-12-30-ogs394-dealing-contract-negotiating.sql` sẽ chuyển sang Đang đàm phán
  HĐ (Mã = mã CUS; Ghi chú = tên khách · Trạng thái hồ sơ · Không gian · ngày tạo). Chọn bằng `--only OGS-394`.
- `ogs359-working-link-hide-url-created` (OGS-359, **chỉ xem trước**, `data-fix-ogs359.ts`): liệt kê đúng các cột URL / Created time của
  bảng Working link khách (cấu hình cột dùng chung mọi khách) đang hiện mà `prisma/sql/2026-12-29-ogs359-working-link-hide-url-created.sql`
  sẽ chuyển sang ẩn (Mã = key cột). Chọn bằng `--only OGS-359`.
- `ogs355-space-gen-type`, `ogs355-work-item-area-general`, `ogs355-space-gen-members` (OGS-355, **chỉ xem trước**, `data-fix-ogs355.ts`):
  liệt kê đúng những gì `prisma/sql/2026-12-29-ogs355-2-space-general.sql` sẽ đổi — space General (GEN) CRM → SIMPLE (Ghi chú báo số dòng
  dữ liệu CRM; có thì file sẽ DỪNG, không đổi gì), việc của GEN → Không gian GENERAL (Mã = mã việc), người dùng V6.3 chưa ở GEN → thêm làm
  Thành viên (Mã = tên đăng nhập). Chọn bằng `--only OGS-355`. Hoàn tác: `prisma/sql/manual/2026-12-29-ogs355-rollback.sql`.
- `ogs329-user-v63-roles` (OGS-329, **chỉ xem trước**, `data-fix-ogs329.ts`): liệt kê đúng các tài khoản đã có vai V6.3 (`v63_role`) mà
  `prisma/sql/2026-12-29-ogs329-v63-roles-list.sql` sẽ điền danh sách vai `v63_roles` = [vai đang giữ] (Mã = tên đăng nhập). Chọn bằng
  `--only OGS-329`.
- `ogs396-fin-working-file-type` (OGS-396, **chỉ xem trước**, `data-fix-ogs396.ts`): liệt kê đúng các link Working File Tài chính cũ mà
  `prisma/sql/2026-12-30-ogs396-fin-working-file-type.sql` sẽ gán Type theo Nhóm (Thuế → Tax, Hợp đồng → Contract, Hóa đơn → Invoice,
  Ngân hàng → Bank, trống / khác → Other); Mã = tên link. Nhóm, ID, URL, ngày tạo giữ nguyên. Chọn bằng `--only OGS-396`.
- `ogs409-xoa-khach-thu-abc` (OGS-409, **chỉ xem trước**, `data-fix-ogs409.ts`): khách nhập thử «Abc» (id s105k7giumnohmn3c8530wf4,
  CUS001, space FIN cũ) mà `prisma/sql/2026-12-31-ogs409-xoa-khach-thu-abc.sql` sẽ xoá. Dòng đầu = khách + kết luận (Xoá / Giữ nguyên vì có
  dữ liệu thật); mỗi dòng sau = 1 bảng đang trỏ tới khách (dò mọi khoá ngoại tới `crm_customer`): số dòng, "Xoá cùng (tự sinh)" (lịch sử
  đổi thông tin, brief trống) hay "CHẶN", Ghi chú = tối đa 5 dòng mẫu. Có dòng CHẶN → file SQL không xoá gì, phát hành vẫn chạy. Khách đã
  xoá → 0 dòng. Chọn bằng `--only OGS-409`.
- `ogs410-xoa-khach-thu-abc-kem-nhan` (OGS-410, **chỉ xem trước**, `data-fix-ogs410.ts`): tiếp OGS-409 — các nhãn (kể cả đã ẩn) của khách
  thử «Abc» (id s105k7giumnohmn3c8530wf4, CUS001) mà `prisma/sql/2026-12-31-ogs410-xoa-khach-thu-abc-kem-nhan.sql` sẽ xoá rồi xoá khách.
  Dòng đầu = khách + tên nhãn + kết luận + số dòng chặn; mỗi nhãn 1 dòng (đang dùng / đã ẩn, số dòng trỏ tới nhãn — dò mọi khoá ngoại tới
  `customer_brand`); mỗi bảng đang trỏ tới khách / nhãn 1 dòng (số dòng, "Xoá cùng (tự sinh)" hay "CHẶN", tối đa 5 dòng mẫu). Chỉ cần 1 nhãn có
  dữ liệu → file SQL không xoá nhãn nào, không xoá khách, phát hành vẫn chạy. Khách đã xoá → 0 dòng. Chọn bằng `--only OGS-410`.
- `ogs411-xoa-viec-thu-nhan-asdasa` (OGS-411, **chỉ xem trước**, `data-fix-ogs411.ts`): tiếp OGS-410 — việc thử gắn nhãn «asdasa»
  (id huqdtg5b39zqcdvg9tkeq923, tính cả việc đã xoá mềm) mà `prisma/sql/2026-12-31-ogs411-xoa-viec-thu-nhan-asdasa.sql` sẽ xoá hẳn, rồi xoá
  nhãn và khách thử «Abc» (CUS001). Dòng đầu = nhãn + khách + mã, tiêu đề việc + kết luận + chỗ đang chặn; mỗi việc 1 dòng (không gian, đã xoá
  mềm chưa, có gắn khách Abc không); mỗi bảng đang trỏ tới việc / khách / nhãn 1 dòng (dò mọi khoá ngoại; số dòng, "Xoá cùng (tự sinh)" —
  lịch sử hoạt động, lịch sử sprint, thứ tự cá nhân, thông báo, dòng gắn khách–việc — hay "CHẶN", tối đa 5 dòng mẫu). Từ 2 việc trở lên,
  việc không gắn khách Abc, hay có dòng CHẶN → file SQL không xoá gì, phát hành vẫn chạy. Đã xoá → 0 dòng. Chọn bằng `--only OGS-411`.
- `ogs429-template-version-code-key` (OGS-429, **chỉ xem trước**, `data-fix-ogs429.ts`): liệt kê đúng các phiên bản mẫu quy trình đã nạp
  trước OGS-429 mà `prisma/sql/2026-12-31-ogs429-template-edit.sql` sẽ ghi nguồn = code + mã bản code (Mã = tên mẫu · số phiên bản; Ghi chú =
  ngày nạp · người nạp). Nội dung mẫu, số phiên bản, bản đang dùng không đổi. Chọn bằng `--only OGS-429`.
- `ogs431-client-columns-show`, `ogs431-client-created-rename`, `ogs431-fin-brand-column`, `ogs431-fin-brand-pref` (OGS-431, **chỉ xem
  trước**, `data-fix-ogs431.ts`): đúng các dòng `prisma/sql/2026-12-31-ogs431-2-working-link-brand-date.sql` sẽ đổi — cột URL / Created của
  Working link khách chuyển sang hiện (Mã = key cột), tên "Created time" → "Created date", cột Brand mới của Working File Tài chính (dòng
  thêm), lựa chọn cột đã lưu của từng người thêm Brand (Mã = tên đăng nhập; cũ / mới = danh sách cột). Không đụng link nào. Chọn bằng
  `--only OGS-431`.
- `ogs439-doi-ma-khach-thu-abc` (OGS-439, **chỉ xem trước**, `data-fix-ogs439.ts`): khách thử «Abc» (id s105k7giumnohmn3c8530wf4) mà
  `prisma/sql/2027-01-02-ogs439-doi-ma-khach-thu-abc.sql` sẽ đổi mã CUS001 → TEST-ABC (Anna chốt 02/01/2027, không xoá khách, không đụng
  Couple TX). Đã có khách khác mang mã TEST-ABC → ghi chú "CHẶN", file không đổi. Đã đổi / đã xoá → 0 dòng. Chọn bằng `--only OGS-439`.
- `ogs446-*` (OGS-446, **chỉ xem trước**, `data-fix-ogs446.ts`): 4 mục theo 4 câu UPDATE của `prisma/sql/2027-01-02-ogs446-pnl-khop-fo.sql` —
  Sub-category Payroll → Ghi P&L = Có (trừ 3335 / 3331 / 242 / 1281); 2 dòng «Chứng chỉ tiền gửi Bảo Lộc» (16/12 + 29/12/2026) → Sub-category
  «Tiền gửi / Đầu tư»; INV-2026-041 Loại thu cọc / thu hộ → Dịch vụ (ghi chú có nguồn tạo, người tạo, lần sửa cuối, nhật ký); dự án id
  xcvptvb0jwnlbrkrzz3p3y6g PRJ021 → PRJ016 (đã có dự án khác mang PRJ016 → "CHẶN"). File đã chạy → 0 dòng. Chọn bằng `--only OGS-446`.
- `ogs448-*` (OGS-448, **chỉ xem trước**, `data-fix-ogs448.ts`): `prisma/sql/2027-01-02-ogs448-payroll-len-pnl.sql` bỏ cờ «không lên P&L» của
  khoản chi Payroll (override trống / 334 / 3383; giữ thuế 3335 / 3331, tiền gửi 1281). Mục `ogs448-payroll-bo-co` = từng khoản sẽ bỏ cờ (file đã
  chạy → 0 dòng); `ogs448-payroll-thang-cc` = bảng Payroll 2026 theo tháng × CC01–CC04 / thiếu CC (số đang lên P&L → sau khi sửa, chưa duyệt,
  ô «FO sheet 08» / «Chênh lệch» để trống; sheet 04 FO chỉ có Payroll CC03 — CC01 / CC04 của FO sheet 08 từ file HR); `ogs448-con-ngoai-pnl` =
  khoản 2026 vẫn không lên P&L theo Category / Sub-category / override; `ogs448-tien-gui-thang11` = EXP-2026-0125 «Chứng chỉ tiền gửi Bảo Lộc»
  03/11/2026 → «Tiền gửi / Đầu tư» 1281 (file `prisma/sql/2027-01-02-ogs448-tien-gui-bao-loc-thang11.sql`); `ogs448-tra-truoc-replus` =
  EXP-2026-0103 Replus thuê văn phòng 20.280.000 (TK 242) → phân bổ 36 tháng từ 10/2026 vào Chi phí G&A (file
  `prisma/sql/2027-01-02-ogs448-phan-bo-tra-truoc-replus.sql`, có câu trước db push); `ogs448-tra-truoc-phan-mem` = 3 khoản phần mềm trả trước
  EXP-2026-0003 (36 tháng), 0004, 0007 (24 tháng), từ 01/2026 → cộng 139.444 ₫/tháng vào Chi phí G&A (file
  `prisma/sql/2027-01-02-ogs448-tra-truoc-phan-bo-phan-mem.sql`; khoản không có / số tiền chưa VAT khác bảng FO → «CHẶN», file bỏ qua);
  `ogs448-ga-2026-thang` = G&A 2026 theo tháng trước / sau 4 khoản phân bổ, so FO sheet 08 (T1–T9 139.444, T10–T12 702.778, cả năm
  66.095.364 ±12), báo kỳ đã khoá.
  Chọn bằng `--only OGS-448`.
- `ogs449-tien-gui-cctg` (OGS-449, **chỉ xem trước**, `data-fix-ogs449.ts`): các khoản `prisma/sql/2027-01-02-ogs449-tien-gui-cctg.sql` sẽ
  THÊM vào bảng mới `fin_deposit` (sổ Tiền gửi & CCTG) — mỗi giao dịch NH «Gửi tiền có kỳ hạn» / «Tất toán tiền gửi» 1 dòng (Mã = mã BNK):
  loại, số sổ, gốc / giá mua, Đang giữ / Đã tất toán, giao dịch tất toán ghép được; ghi chú phần thiếu (số sổ, ngày mở của sổ mở trước 2026,
  lãi sheet 03, mệnh giá CCTG). Giao dịch tất toán không thấy số sổ → "Chưa ghép". Chưa db push → câu không đọc `fin_deposit`. File đã chạy →
  chỉ còn dòng "Chưa ghép". Chọn bằng `--only OGS-449`.

**Mục chỉ xem trước** (`previewOnly`): file SQL của US tự chạy khi phát hành (không sửa file). Dòng ra sheet riêng **"Chỉ xem trước"**
(lệnh `apply` chỉ đọc sheet "Đối chiếu" và từ chối dòng của mục này). Chỉ lấy dòng câu UPDATE sẽ đổi → file đã chạy rồi thì 0 dòng. DB
chưa có cột (chưa db push) → chạy `proposalSqlBeforePush` (giá trị cũ = giá trị db push điền). Luật phát hành: README gốc, mục CI/CD.
Đã kiểm trên Postgres thật: xem trước (cả trước và sau db push) khớp đúng từng ô file SQL đổi, DB không đổi; chạy file xong → 0 dòng.

Thêm lần chuyển mới:
- Sửa dữ liệu bằng lệnh áp có duyệt: 1 mục trong `DATA_FIX_CONVERSIONS` (bảng, cột, kiểu, giá trị được phép, câu SELECT đề xuất 5 cột
  `id, code, old, new, note`). Lần chuyển mà DB chưa có cột và không có `proposalSqlBeforePush` → xem trước tự bỏ qua, ghi lý do.
- US có file SQL sửa dòng cũ (OGS-168, 169, 171…): mục `previewOnly: true` + `sqlFile` + câu SELECT chỉ lấy dòng câu UPDATE sẽ đổi (+
  `proposalSqlBeforePush` nếu cột do db push tạo), kèm test so với file SQL như `data-fix-conversions.test.ts`. Không bỏ câu UPDATE khỏi
  file SQL.

| File | Việc |
|---|---|
| `data-fix-conversions.ts` | Danh sách lần chuyển + cột được phép sửa (thuần) |
| `data-fix-ogs180.ts` | Mục chỉ xem trước của OGS-180 (thuần) |
| `data-fix-ogs201.ts` | Mục chỉ xem trước của OGS-201 — thu quyền Finance của HR cũ (thuần) |
| `data-fix-ogs250.ts` | Mục chỉ xem trước của OGS-250 — chuyển liên kết cũ sang bảng Đối soát (thuần) |
| `data-fix-ogs246.ts` | Mục chỉ xem trước của OGS-246 — lịch lễ 2027 Chưa xác nhận (thuần) |
| `data-fix-ogs316.ts` | Mục chỉ xem trước của OGS-316 — Deadline gốc của việc cũ (thuần) |
| `data-fix-ogs373.ts` | Mục chỉ xem trước của OGS-373 — đưa ngôn ngữ "en" đã lưu về "vi" (thuần) |
| `data-fix-ogs368.ts` | Mục chỉ xem trước của OGS-368 — trạng thái phụ lục cũ → 6 trạng thái mới, Ngày ký (thuần) |
| `data-fix-ogs394.ts` | Mục chỉ xem trước của OGS-394 — khách «Dealing contract» đang Đang chào dịch vụ → Đang đàm phán HĐ (thuần) |
| `data-fix-ogs359.ts` | Mục chỉ xem trước của OGS-359 — ẩn cột URL / Created time của bảng Working link khách (thuần) |
| `data-fix-ogs355.ts` | Mục chỉ xem trước của OGS-355 — space General sang mẫu Đơn giản, việc sang Không gian General (thuần) |
| `data-fix-ogs329.ts` | Mục chỉ xem trước của OGS-329 — điền danh sách vai V6.3 cho tài khoản đang có vai (thuần) |
| `data-fix-ogs396.ts` | Mục chỉ xem trước của OGS-396 — gán Type cho Working File Tài chính cũ theo Nhóm (thuần) |
| `data-fix-ogs409.ts` | Mục chỉ xem trước của OGS-409 — xoá khách nhập thử «Abc» (CUS001), liệt kê mọi dữ liệu gắn kèm (thuần) |
| `data-fix-ogs410.ts` | Mục chỉ xem trước của OGS-410 — xoá nhãn của khách thử «Abc» (CUS001) rồi xoá khách, liệt kê nhãn + dữ liệu gắn kèm (thuần) |
| `data-fix-ogs411.ts` | Mục chỉ xem trước của OGS-411 — xoá việc thử gắn nhãn «asdasa», rồi xoá nhãn và khách thử «Abc» (CUS001), liệt kê việc + dữ liệu gắn kèm (thuần) |
| `data-fix-ogs429.ts` | Mục chỉ xem trước của OGS-429 — mã bản code cho phiên bản mẫu đã nạp (thuần) |
| `data-fix-ogs431.ts` | Mục chỉ xem trước của OGS-431 — bật cột URL / Created date Working link khách, thêm cột Brand Working File Tài chính (thuần) |
| `data-fix-ogs439.ts` | Mục chỉ xem trước của OGS-439 — đổi mã khách thử «Abc» CUS001 → TEST-ABC (thuần) |
| `data-fix-ogs448.ts` | Mục chỉ xem trước của OGS-448 — bỏ cờ «không lên P&L» khoản chi Payroll + bảng Payroll 2026 tháng × CC, tiền gửi tháng 11, lịch phân bổ trả trước (Replus + 3 phần mềm) + bảng G&A 2026 (thuần) |
| `data-fix-model.ts` | Bảng đối chiếu (dựng / đọc lại), kiểm dòng, so giá trị cũ, chặn chạy, giờ duyệt, nội dung audit (thuần) |
| `data-fix.ts` | Khung xem trước / áp / hoàn tác qua `DataFixStore` |
| `data-fix-db.ts`, `data-fix-memory.ts` | Bản Prisma (DB thật) / bản bộ nhớ (test) |
| `data-fix-cli.ts`, `scripts/data-v63.ts` | Lệnh |
