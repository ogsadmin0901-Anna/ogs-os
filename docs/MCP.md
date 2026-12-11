# Connector MCP của Ogs OS

Claude / ChatGPT nối vào Ogs OS qua `POST /api/mcp` (OAuth, `src/lib/mcp/route.ts`). Mọi công cụ chạy **dưới tên và quyền của người đã kết
nối** (`runAsMcpUser` → `requireAuth()` trả đúng người đó), gọi lại server action của Web nên cùng luật quyền, cùng lịch sử. Không có công
cụ xoá.

| File | Vai trò |
| --- | --- |
| `src/lib/mcp/tool-defs.ts` | Khai công cụ (tên, mô tả tiếng Việt, tham số) + đọc tham số chung. Có test. |
| `src/lib/mcp/overview-model.ts` | Khai công cụ tổng quan (tiến độ tuần, dự án, mục tiêu). |
| `src/lib/mcp/crm-model.ts` | Khai công cụ CRM + đọc tham số / đổi tên danh mục (thuần, có test `crm-model.test.ts`). |
| `src/lib/mcp/tools.ts` | Xử lý công cụ việc / lịch / Bộ nhớ / code; gom mọi bảng xử lý (`callTool`). |
| `src/lib/mcp/tools-overview.ts`, `src/lib/mcp/tools-crm.ts` | Xử lý công cụ tổng quan / CRM. |
| `src/lib/mcp/tool-error.ts` | `ToolInputError` — lỗi trả cho model đọc (isError). |

Công cụ ghi có `readOnlyHint: false`; công cụ CRM ghi còn mở đầu mô tả bằng `[WRITE — hỏi người dùng xác nhận trước khi gọi]` để client hỏi
người dùng trước khi chạy (client quyết có hỏi hay không). Lỗi nghiệp vụ trả bằng tiếng Việt (`isError: true`).

Thao tác ghi qua connector để lại 1 dòng lịch sử field `viaClaude` (`src/lib/mcp/via-claude.ts`): lịch sử việc / deal hiện "… thao tác qua
Claude: Tạo deal", lịch sử khách hiện "Thao tác qua Claude/MCP: Sửa trạng thái hồ sơ". Người tạo / sửa vẫn ghi như thao tác trên Web.

## Công cụ CRM (OGS-77)

8 công cụ: `search_customers`, `get_customer` (đọc) · `create_customer`, `update_customer`, `add_customer_contact`,
`add_customer_activity`, `create_deal`, `update_deal` (ghi).

**Chọn space.** Ô `space` (mã space CRM) không bắt buộc: người dùng chỉ ở 1 space CRM → dùng space đó; ở nhiều space mà tạo / tìm không
truyền `space` → lỗi kèm danh sách mã space để hỏi lại. Tra theo mã khách / deal mà không truyền `space` → tìm trong mọi space CRM của người
dùng; mã có ở nhiều space → lỗi kèm danh sách mã space.

**Quyền.** Xem = thành viên space CRM (như Web, `requireSales`). Không được → "Bạn không có quyền xem khách hàng ở space X", không trả dữ
liệu nào (kể cả số lượng). Ghi = đúng quyền của server action (Tạo khách hàng, sửa khách của mình / người khác, tạo / sửa work item). MST,
tên xuất hoá đơn, địa chỉ thanh toán chỉ có trong `get_customer` (khoá `billing`) khi người dùng có "Xem thông tin hoá đơn khách".

**Tên danh mục.** Ngành, Nguồn lead / Deal Source, Đối tác, Trạng thái hồ sơ, Stage, Service Category nhận theo TÊN (không phân biệt hoa
thường / khoảng trắng; không khớp đúng thì thử bỏ dấu). PIC nhận username (hoặc đúng họ tên). Không khớp → lỗi kèm danh sách tên đúng;
không tự tạo mục mới.

**Server action được gọi lại (không có luồng ghi thứ hai):**

| Công cụ | Server action |
| --- | --- |
| `search_customers` | `getCustomers` (`src/actions/crm.ts`) |
| `get_customer` | `getCustomer360`, `getCustomerInfo`, `getCustomerContacts`, `getCustomerDealTab`, `getCustomerWork`, `getCustomerActivities`, `getCustomerProfile` |
| `create_customer` / `update_customer` | `createCustomer` / `updateCustomer` (mã CUS, chặn trùng tên, `assertProfileStatusTransition`, ẩn hoá đơn) + `updateCustomerProfile` cho tỉnh / quốc gia |
| `add_customer_contact` | `createCustomerContact` |
| `add_customer_activity` | `createCustomerActivity` |
| `create_deal` / `update_deal` | `createWorkItem` / `updateWorkItem` → `dealCreatePlan` / `dealUpdatePatch` (mã DEAL, stage mặc định, lý do mất bắt buộc khi Lost); sang Won lần đầu → `planWonDealProject` / `runWonDealProject` tự tạo dự án PRJ (OGS-142) |

**Không làm qua MCP:** xoá khách / deal; hợp đồng, hoá đơn, số tài chính.
**Won lần đầu (OGS-142):** `update_deal` sang stage nhóm Won → hệ thống tự tạo 1 dự án PRJ trong space CRM của khách (gắn khách, tên = tên
deal, chép dịch vụ / NMV / ngân sách / kỳ đo). `project_pic` (username, trống = người phụ trách khách), `project_start_date` (trống = hôm
nay). Deal đã có dự án → không tạo thêm; tạo lỗi → deal giữ stage cũ. Câu trả lời có `project_created`.
Deal Status (Open / Won / Lost) tự tính theo stage — công cụ không nhận.

### Ví dụ

`create_customer`

```json
{ "name": "Khách Test MCP", "pic": "an.thien", "industry": "F&B", "lead_source": "Giới thiệu", "province": "Hà Nội" }
```
```json
{ "ok": true, "message": "Đã tạo khách CUS013 – Khách Test MCP",
  "customer": { "code": "CUS013", "name": "Khách Test MCP", "pic": { "username": "an.thien", "name": "Thiên An" },
    "profile_status": "Pitching", "industry": "F&B", "lead_source": "Giới thiệu", "url": "https://os.ogs.vn/spaces/…/customers/…" } }
```

Gọi lại với `"name": "khách test mcp"` → lỗi `Đã có khách tên này: CUS013 – Khách Test MCP`.

`update_customer` sang Active khi thiếu thông tin

```json
{ "customer": "CUS013", "profile_status": "Active" }
```
→ lỗi `Chưa chuyển sang Active được. Thiếu: Pháp nhân ký HĐ, Đầu mối chính` (khách giữ trạng thái cũ).

`search_customers`

```json
{ "q": "nexhub", "profile_status": "Pitching" }
```
```json
{ "space": "CRM", "count": 1, "shown": 1,
  "customers": [{ "code": "CUS012", "name": "Nexhub", "company": null, "pic": "Thiên An",
    "profile_status": "Pitching", "industry": "Công nghệ", "lead_source": "Inbound", "url": "https://os.ogs.vn/spaces/…/customers/…" }] }
```

`get_customer` — `{ "customer": "CUS012" }` → thông tin hồ sơ, `contacts`, `open_deals`, `projects`, `due_tasks`, `recent_activities`,
`url`; có thêm `billing` chỉ khi người dùng có quyền hoá đơn.

`add_customer_contact`

```json
{ "customer": "CUS012", "full_name": "Nguyễn Văn A", "job_title": "CEO", "role": "DECISION", "phone": "0901234567", "channel": "ZALO", "is_primary": true }
```
→ `{ "ok": true, "message": "Đã thêm đầu mối Nguyễn Văn A cho CUS012", "contacts": [ … ] }`

`add_customer_activity`

```json
{ "customer": "CUS012", "type": "MEETING", "at": "2026-12-10T15:00", "title": "Demo bảng điểm", "summary": "Khách muốn báo giá gói 12 tháng" }
```
→ `{ "ok": true, "activity": { "type": "MEETING", "at": "2026-12-10T08:00:00.000Z", … } }`

`create_deal`

```json
{ "customer": "CUS012", "title": "Nexhub – SEO 2027", "service_category": "SEO", "channel": "DIRECT", "value": 120000000, "currency": "VND", "expected_close_date": "2027-01-15" }
```
```json
{ "ok": true, "message": "Đã tạo deal DEAL007 – Nexhub – SEO 2027 (stage Pitching, Open)",
  "deal": { "code": "DEAL007", "task_key": "CRM-45", "stage": "Pitching", "deal_status": "Open", "value": 120000000, "currency": "VND",
    "url": "https://os.ogs.vn/spaces/…/customers/…?tab=deals&deal=…" } }
```

`update_deal`

```json
{ "deal": "DEAL007", "stage": "Cancel" }
```
→ lỗi `Nhập lý do mất / tạm dừng trước khi chuyển deal sang Cancel (Lost)`.

```json
{ "deal": "DEAL007", "stage": "Sign off", "project_pic": "nguyen.a", "project_start_date": "2026-12-15" }
```
```json
{ "ok": true, "message": "Đã sửa deal DEAL007 – Nexhub – SEO 2027 (stage Sign off, Won) — đã tạo dự án PRJ023", "deal": { … },
  "project_created": { "code": "PRJ023", "name": "Nexhub – SEO 2027", "url": "https://os.ogs.vn/spaces/…/projects/…" } }
```
