# Đồng bộ Google Calendar hai chiều cho Meeting (OGS-372)

Meeting trên Ogs OS và event trên Google Calendar luôn khớp nhau. Mỗi người tự kết nối Google; token chỉ nằm ở máy chủ.
Ogs OS chỉ đọc **lịch phụ "OGS Meeting"** do chính Ogs OS tạo — không bao giờ đọc lịch chính / lịch cá nhân.

Code: `src/lib/google/meeting-gsync-model.ts` (luật thuần, có test) · `meeting-gsync-core.ts` (DB, lịch "OGS Meeting", khoá) ·
`meeting-gsync-push.ts` (OS → Google, xung đột) · `meeting-gsync-pull.ts` (Google → OS) · `meeting-gsync.ts` (vòng nền 10 phút) ·
`src/instrumentation.ts` → `src/instrumentation-node.ts` (bật vòng nền lúc khởi động; chỉ import trong khối
`NEXT_RUNTIME === "nodejs"` để gói Edge không kéo Redis / Prisma).

## 1. Sơ đồ đồng bộ

```mermaid
flowchart TD
  A[OS tạo / sửa / hủy Meeting] --> B[Bảng ghép: Chờ đồng bộ]
  B --> C[Đọc event trên lịch OGS Meeting của Chủ trì]
  C -->|chưa có| C1[Tạo event, id cố định theo Meeting + lịch, gắn ogsMeetingId]
  C -->|có| C2{So 3 bên với bản đã khớp}
  C2 -->|chỉ OS đổi| C3[PATCH If-Match etag]
  C2 -->|chỉ Google đổi| C4[Ghi vào Meeting]
  C2 -->|cùng trường 2 phía| X[Xung đột: giữ bản OS, chờ Chủ trì chọn]
  C1 --> D[Lưu etag + bản đã khớp: Đã đồng bộ]
  C3 --> D
  C4 --> D
  C3 -->|412: Google vừa sửa| C
  C -->|429 / 5xx / mạng| E[Chờ đồng bộ, thử lại sau 1-2-4-8-16 phút; lần 5 → Lỗi]
  C -->|401 / token bị thu hồi| N[Chưa kết nối: dừng đẩy, giữ thay đổi]

  F[Vòng nền 10 phút / mở trang Lịch / vừa kết nối] --> G[events.list syncToken trên lịch OGS Meeting]
  G -->|410 Gone| H[Xoá syncToken, đọc lại toàn bộ, đối chiếu bảng ghép]
  G --> I{Event đã có trong bảng ghép?}
  I -->|có, etag trùng| I0[Bỏ qua: event mình vừa đẩy]
  I -->|có, status cancelled| K[Meeting Đã hủy, giữ lịch sử + dòng ghép]
  I -->|có| C2
  I -->|chưa, có ogsMeetingId| L[Chỉ ghép lại, không tạo Meeting: chặn vòng lặp]
  I -->|chưa, cùng iCalUID ở lịch người OGS khác| M[Gộp vào Meeting đó, người này thành người tham dự]
  I -->|chưa, là chuỗi lặp| R[events.instances 90 ngày tới: mỗi buổi 1 Meeting]
  I -->|chưa| J[Tạo Meeting: Chủ trì = chủ lịch, Không gian Khác]
```

Trạng thái badge (dòng ghép của Chủ trì):

```mermaid
stateDiagram-v2
  [*] --> ChuaKetNoi
  ChuaKetNoi --> ChoDongBo: Chủ trì kết nối / kết nối lại Google
  ChoDongBo --> DaDongBo: đẩy / đọc thành công
  ChoDongBo --> Loi: hết 5 lần thử / lỗi quyền
  Loi --> ChoDongBo: Thử lại
  DaDongBo --> ChoDongBo: có sửa mới
  DaDongBo --> XungDot: hai phía sửa cùng trường
  XungDot --> ChoDongBo: Chủ trì chọn bản
```

### Luật chính

| Tình huống | Cách làm |
|---|---|
| Họp mới từ OS | 1 event trên lịch "OGS Meeting" của Chủ trì, người được mời nằm trong chính event (Google gửi đúng 1 lời mời). Không tạo event trên lịch người tham dự. |
| Event cũ OGS-371 trên lịch chính | Giữ nguyên chỗ, ghép `calendarId = primary:<chủ lịch>`. Chỉ OS → Google (không đọc lịch chính). |
| Chặn vòng lặp | Event OS tạo mang `extendedProperties.private.ogsMeetingId`; etag trùng etag vừa đẩy → bỏ qua. |
| Chống trùng | Cùng iCalUID (+ giờ gốc của buổi) trên lịch nhiều người OGS → 1 Meeting. Người đồng bộ đầu tiên là Chủ trì. |
| Thử lại an toàn | id event cố định theo Meeting + lịch → thử lại mà event đã có thì Google báo 409 → dùng lại, không tạo event thứ 2. |
| Xung đột | Trường đổi ở cả 2 phía kể từ bản đã khớp → giữ bản OS, badge Xung đột. Khác trường → tự gộp. |
| Google hủy | Meeting Đã hủy, giữ lịch sử + dòng ghép, không tạo lại. |
| Organizer là người ngoài | Trường của Meeting chỉ xem; người OGS chỉ đổi được RSVP của mình. |
| Họp lặp từ Google | Mỗi buổi trong 90 ngày tới = 1 Meeting, ghép theo id buổi (recurringEventId + originalStartTime). Sửa 1 buổi chỉ đổi buổi đó. |
| Múi giờ | Lưu UTC; giờ Google luôn kèm offset (thiếu thì đọc `start.timeZone`). Event cả ngày giữ đúng ngày (00:00 giờ VN). |
| Khách ngoài | Mô tả = Agenda đã che số tiền (•••), không Working link / Không gian / khách hàng / link Ogs OS. Form hiện "Khách ngoài sẽ thấy" trước khi lưu; tiêu đề / địa điểm có số tiền (gửi nguyên văn) → cảnh báo vàng. |
| Google sửa mô tả của họp có khách | Mô tả trên Google là bản đã che số → không lấy thẳng về Agenda; báo Xung đột (khung ghi rõ bản Google đã che số), Chủ trì chọn. |
| Sửa họp đến từ Google có khách ngoài | Khách đã có được giữ dù người sửa không có quyền mời khách; chỉ thêm khách MỚI mới cần quyền (CEO / Quản lý). |
| Lượt đọc gặp Meeting đang được đẩy | Không bỏ qua: dòng ghép chuyển Chờ đồng bộ, lượt đẩy kế tiếp (≤ 10 phút) đọc lại event mới nhất rồi gộp. |
| Người dùng xoá lịch "OGS Meeting" | Bỏ dòng ghép trên lịch đó, tạo lịch mới, Meeting do OS tổ chức đẩy lại. Họp do người ngoài tổ chức: giữ dòng ghép, KHÔNG tạo lại event (tránh mời lại Organizer ngoài). |

### Theo tài liệu Google Calendar API (guide "Synchronize resources efficiently")

- Lần đầu / sau 410 / đối soát 24 giờ: `events.list` **không** `syncToken`, đọc hết các trang, lấy `nextSyncToken` ở trang cuối.
- Các lần sau: `events.list?syncToken=…` chỉ trả phần thay đổi; event đã xoá luôn có (`status: cancelled`).
- Không gửi kèm `syncToken`: `timeMin`, `timeMax`, `q`, `updatedMin`, `orderBy`, `iCalUID`, `privateExtendedProperty`,
  `sharedExtendedProperty`. Các tham số còn lại giữ **y hệt** lần đầu: `singleEvents=false`, `showDeleted=true`.
- `syncToken` hết hạn → 410 Gone → xoá token, đọc lại toàn bộ (bảng ghép đảm bảo không tạo trùng).
- Sửa event: `PATCH` kèm `If-Match: <etag>` → Google trả 412 nếu event vừa bị sửa phía Google (đọc lại, so lại).

## 2. Các bước Anna làm trên Google Cloud (TRƯỚC khi phát hành)

1. Vào console.cloud.google.com, chọn project Google của Ogs OS.
2. "APIs & Services" → "Library": kiểm "Google Calendar API" đang **Enabled**.
3. "Google Auth Platform" (hoặc "OAuth consent screen") → "Data Access" → "Add or remove scopes".
4. Tìm và tích `https://www.googleapis.com/auth/calendar.app.created`, **giữ nguyên** `calendar.events`, bấm "Update" rồi "Save".
5. Mục "Audience": "Internal" thì xong. "External" và đã publish → làm theo yêu cầu xác minh trên màn đó, rồi báo lại trong việc OGS-372.
6. Bản chạy thử: bật cùng quyền cho OAuth client của bản chạy thử; ứng dụng đang "Testing" thì thêm 3 tài khoản thử vào "Test users".

Sau khi phát hành, người đang kết nối Google thấy nhắc **"Cần kết nối lại Google để đồng bộ lịch OGS Meeting"** (trang Lịch, form và
chi tiết cuộc họp) — bấm "Kết nối lại" 1 lần là Ogs OS tự tạo lịch "OGS Meeting". Chưa kết nối lại: event cũ trên lịch chính vẫn sửa / hủy
được; họp mới ở trạng thái "Chưa kết nối" và tự đồng bộ ngay sau khi kết nối lại.

## 3. Tài khoản thử (Anna tạo trong Workspace OGS — không gửi mật khẩu trong bình luận)

| Tài khoản | Vai |
|---|---|
| `qa.gcal.organizer@<tên miền OGS>` | Chủ trì trên Ogs OS |
| `qa.gcal.member@<tên miền OGS>` | Người OGS tham dự — kiểm RSVP và chống trùng |
| `qa.gcal.external@<tên miền OGS>` | Đóng vai người ngoài làm Organizer — **không** tạo user Ogs OS |

QA chỉ dùng 3 tài khoản này, không mời khách thật.

## 4. Checklist nghiệm thu (phần Google)

1. Chủ trì kết nối Google → trên Google có lịch "OGS Meeting".
2. Tạo Meeting có member + external → lịch "OGS Meeting" của Chủ trì có đúng 1 event, đủ 2 người được mời; badge "Đã đồng bộ".
3. Tạo event trên "OGS Meeting" bằng Google → trong ≤ 10 phút (hoặc mở trang Lịch) có đúng 1 Meeting; chờ thêm 1 vòng không sinh thêm.
4. Sửa giờ ở OS → Google đổi; sửa giờ trên Google → OS đổi; mã cuộc họp và event giữ nguyên.
5. Hủy ở OS → event Google bị hủy; hủy trên Google → Meeting "Đã hủy", vẫn còn trên Lịch, không tạo lại.
6. Member đổi trả lời trên Google → OS đổi đúng trả lời của member.
7. Event lặp 4 buổi → 4 Meeting; sửa buổi 2 trên Google → chỉ Meeting buổi 2 đổi; tạo event ở múi giờ New York → giờ trên OS đúng.
8. Event trên lịch chính / lịch cá nhân không xuất hiện thành Meeting.
9. Sửa tiêu đề ở cả OS và Google (trước khi vòng đồng bộ chạy) → badge "Xung đột", OS giữ bản OS; bấm "Lấy bản Google" → OS lấy bản Google.
10. Thu hồi quyền ở myaccount.google.com → badge "Chưa kết nối". Ngắt mạng / Google lỗi → "Chờ đồng bộ" rồi "Lỗi" + "Thử lại"; Thử lại
    thành công → "Đã đồng bộ", không có event trùng.
11. Form có khách ngoài → khung "Khách ngoài sẽ thấy" không có Working link, Không gian, khách hàng và số tiền.
12. Meeting cũ (đã đẩy lên lịch chính trước OGS-372) → sửa / hủy từ OS vẫn cập nhật đúng event cũ.

## 5. Cách quay lui

1. Triển khai lại bản code trước OGS-372 (vòng nền tự dừng vì không còn `src/instrumentation*.ts` / `meeting-gsync*.ts`).
2. Chạy tay (bên kỹ thuật, trên server):
   `npx prisma db execute --file prisma/sql/manual/2026-12-29-ogs372-meeting-google-sync-rollback.sql --schema prisma/schema.prisma`
   — xoá 2 bảng mới (`google_meeting_link`, `google_calendar_sync`) và kiểu `GoogleSyncState`.
3. Giữ nguyên: mọi Meeting (kể cả Meeting tạo từ Google), RSVP, khách ngoài. Event cũ trên lịch chính vẫn sửa / hủy được như OGS-371
   (cột `time_block.googleEventId` / `googleOwnerId` không đổi).
4. Lịch "OGS Meeting" trên Google của từng người **không** bị xoá; ai muốn thì tự xoá trong Google Calendar. Sau quay lui, Meeting có event trên
   "OGS Meeting" mà sửa ở OS sẽ được bản cũ tạo lại trên lịch chính (event cũ trên "OGS Meeting" nằm lại — xoá tay nếu cần).
5. (Tuỳ chọn) bỏ quyền `calendar.app.created` ở màn đồng ý OAuth trên Google Cloud.

Tắt riêng vòng nền mà không quay lui: đặt biến môi trường `MEETING_GSYNC_LOOP=off` rồi khởi động lại app (vẫn rà khi người dùng mở trang Lịch).
