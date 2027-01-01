import { test } from "node:test";
import assert from "node:assert/strict";
import { DICTIONARIES, dictKey, type Dictionary } from "./dictionaries";
import { englishWordsInVi, findEnglishInVi, isVietnameseAsciiSyllable, stripIcu, type MessageTree } from "./vi-purity";

// OGS-73 AC2 + OGS-234: bản VI không lẫn chữ tiếng Anh — quét MỌI bộ chữ (dictionaries.ts: messages/vi.json + các bộ từ điển riêng
// CEO mục tiêu kinh doanh, Chat, Commerce, Company Hub, Hệ thống, Doanh thu / Chi phí / Lợi nhuận, Loại nhân sự, Nhập khách, Nhập dự án).
// Chỉ giữ tiếng Anh cho tên riêng / thương hiệu, từ mượn quen dùng (VI_KEEP_PHRASES) và tên cột / tên file Excel mà khách nhập
// (VI_EXCEL_KEEP_PHRASES + EXCEL_WORDS_BY_PREFIX dưới). Test quét chữ cứng (hardcoded-scan) bắt chữ trong component.

/** Khoá giữ nguyên vì là cú pháp / định danh kỹ thuật, không phải chữ: "@all" (nhắc cả kênh), "release_manager" (ví dụ mã vai trò). */
const ALLOWED_KEYS: ReadonlySet<string> = new Set([
  "components.chat.chatComposer.all",
  "components.roles.roleCreateDialog.releaseManager",
  // OGS-240: tên Trạng thái HĐ đúng nguyên văn Mockup V6.3 Anna duyệt — "Đang review HĐ".
  "common.finContractStatus.REVIEW",
  // OGS-254: câu mô tả trang Thông báo đúng nguyên văn Mockup V6.3 — "Chuông trong app. Push điện thoại là tùy chọn."
  "app.dashboard.notifications.page.moTa",
  // OGS-265: chữ xác nhận gửi góp ý đúng nguyên văn spec — "Đã gửi tới Admin".
  "components.feedbackWidget.daGuiToiAdmin",
  // OGS-293: tên tab ngắn của Vận hành thương mại đúng nguyên văn PO chốt (Anna duyệt 26/12, vừa màn 390px) — "Social/DTC", "Live",
  // "KOL/Affiliate".
  "commerce:tab.social",
  "commerce:tab.live",
  "commerce:tab.kol",
  // OGS-309: tên kiểu "Nhóm theo" đúng nguyên văn người giao + spec PO chốt (Anna 27/12) — "Brand/Client".
  "components.myTasks.myWorkBlocks.kieu.client",
  // OGS-315: tên nhóm "Việc Dev/Agent" và lựa chọn "Chỉ Dev/Agent" đúng nguyên văn người giao + spec PO (Anna 27/12).
  "components.myTasks.myWorkFilter.devAgent",
  "components.myTasks.myWorkFilter.devAgentChi",
  "components.myTasks.myWorkFilter.chipDevAgent",
  // OGS-318: tên cột bảng + kiểu "Nhóm theo" + chữ thẻ / thẻ Nguyên tắc đúng nguyên văn Mockup V3 / Master Prompt V3 Anna duyệt (27/12) —
  // "Brand", "Status", "Deadline", "Mã task", "Theo deadline gốc", "Inbox dành cho việc cần quyết định…".
  "components.myTasks.myWorkBlocks.kieu.brand",
  "components.myTasks.workV3.col.brand",
  "components.myTasks.workV3.col.status",
  "components.myTasks.workV3.col.deadline",
  "components.myTasks.workV3.col.ma",
  "components.myTasks.workV3.cardHint.overdue",
  "components.myTasks.workV3.nguyenTacNoiDung",
  // OGS-406: nút "Rà checklist" của sub-tab Khóa kỳ đúng nguyên văn mockup FIN Studio V4 + spec (Anna 30/12).
  "financePnl:locks.reviewChecklist",
  "financePnl:locks.checklistTitle",
  // OGS-349: chế độ Kanban + tên 5 cột + câu chặn việc cần duyệt đúng nguyên văn người giao + spec PO (Anna 28/12) — "Kanban", "To-do",
  // "In progress", "Waiting", "Review", "Done", "Việc cần duyệt — chuyển sang Review".
  "components.myTasks.workV3.mode.kanban",
  "components.myTasks.workV3.kanban.aria",
  "components.myTasks.workV3.kanban.col.TODO",
  "components.myTasks.workV3.kanban.col.IN_PROGRESS",
  "components.myTasks.workV3.kanban.col.BLOCKED",
  "components.myTasks.workV3.kanban.col.IN_REVIEW",
  "components.myTasks.workV3.kanban.col.DONE",
  "components.myTasks.workV3.kanban.canDuyet",
  "components.myTasks.workV3.kanban.canDuyetGoiY",
  "serverErrors.kanbanViecCanDuyet",
  // OGS-364: dòng gợi ý trên Kanban đúng nguyên văn mockup My Task Studio (.kanbanHint) — "card", tên cột "Done".
  "components.myTasks.workV3.kanban.goiY",
  // OGS-367: chữ drawer Tạo khách hàng (Create Studio V3) đúng nguyên văn mockup Anna duyệt (bình luận 2/4 OGS-367, spec mục 6–7) —
  // "Client Studio", "Thêm Client vào CRM…", "Tags & ghi chú", "Website", "VD: VIP, enterprise", câu ghi chú "…pitching…".
  "components.createStudio.client.crumb",
  "components.createStudio.client.dongPhu",
  "components.createStudio.client.khoiTags",
  "components.createStudio.client.tags",
  "components.createStudio.client.tagsGoiY",
  "components.createStudio.client.website",
  "components.createStudio.client.ghiChuForm",
  // OGS-368: crumb + ô của form Tạo dự án (Create Studio V3) đúng nguyên văn mockup #project (bình luận 2/2 OGS-368) — "Client Studio",
  // "Working link".
  "components.createStudio.project.crumbClientStudio",
  "components.createStudio.project.workingLink",
  // OGS-339: tên thẻ KPI / biểu đồ tab CEO Radar đúng nguyên văn người giao + spec PO (28/12) — "Profit Margin", "Staff Cost/Revenue",
  // "Revenue Target vs Actual theo tháng", "Client Mix theo Tier".
  "components.ceo.radar.dash.margin.title",
  "components.ceo.radar.dash.staff.title",
  "components.ceo.radar.dash.charts.revenue",
  "components.ceo.radar.dash.charts.tierMix",
  // OGS-307: tên 4 khối tab Tất cả đúng nguyên văn người giao + spec PO (Anna 27/12) — "FIN", "Client", "People", "OS".
  "components.myTasks.myWorkBlocks.khoi.client",
  "components.myTasks.myWorkBlocks.khoi.people",
  // OGS-370: Giao đồng loạt — chữ đúng nguyên văn spec PO v2 (mục 4, 7): "Chọn cả team", "Sẽ tạo N task riêng", "Đã tạo N task".
  "components.createStudio.task.chonCaTeam",
  "components.createStudio.task.seTaoNTask",
  "components.createStudio.task.daTaoN",
  "components.createStudio.task.daTaoNTiep",
  // OGS-402: tên cột bảng Hóa đơn / Hợp đồng / Phụ lục + trường drawer đúng nguyên văn spec FIN Studio V4 + mockup Anna (30/12) —
  // "Client/Brand", "Project", "Status", "Client", "Account code".
  "components.finance.revenueV4.col.client",
  "components.finance.revenueV4.col.project",
  "components.finance.revenueV4.col.status",
  "components.finance.revenueV4.contracts.client",
  "components.finance.revenueV4.drawer.accountCode",
  // OGS-404: tên cột bảng Giao dịch đúng nguyên văn spec FIN Studio V4 Tab 5 — "Status đối soát".
  "components.finance.bankV4.col.status",
]);

/**
 * Tên cột / tên file Excel khách nhập trùng từ thường (Category, Line Status…) — chỉ giữ trong đúng nhóm khoá của màn nhập / xuất file đó
 * (spec OGS-234 mục 2). Chữ tiếng Anh khác trong các nhóm này vẫn bị bắt.
 */
const EXCEL_WORDS_BY_PREFIX: readonly { prefix: string; words: readonly string[] }[] = [
  // OGS-369: form Tạo việc chung (Create Studio V3 · US3) — chữ đúng nguyên văn mockup form #task Anna gửi (bình luận 2/3–3/3 OGS-369,
  // mapping OGS-366 chốt 28/12): "Client / Brand / Project", "Others", "Deadline gốc", "Mô tả / checklist", "Link review…", "VD: Review
  // proposal & gửi feedback", "Manager → CEO", "Đang chờ & follow-up", "…không dùng form…", crumb theo trang mở (My Work, Client Studio,
  // Kanban, Dashboard), cột Kanban "In progress" (OGS-349), "space", định dạng ngày dd/mm/yyyy.
  {
    prefix: "components.createStudio.task.",
    words: [
      "work", "client", "studio", "project", "kanban", "dashboard", "space", "review", "proposal", "feedback", "others", "brand", "dd", "mm",
      "yyyy", "deadline", "checklist", "progress", "manager", "form", "follow",
    ],
  },
  // Cột "Category" của file FO "03. OGS_FIN_Operations_Master" (Nhập Thu / Nhập Chi / Xuất Excel — OGS-203).
  { prefix: "components.finance.financeForms.", words: ["category"] },
  { prefix: "components.finance.financeTabs.", words: ["category"] },
  // OGS-403: Tab 4 Chi phí & Thanh toán V4 — tên cột đúng nguyên văn spec Anna chốt 30/12 ("Project/Cost Center", "Category", "Status",
  // "Cost Center"), cột "Account code" của file FO và tên sheet "04 Expense & Payment".
  {
    prefix: "components.finance.expenseV4.",
    words: ["project", "cost", "center", "category", "status", "account", "code", "sheet", "expense", "payment"],
  },
  { prefix: "components.finance.export.", words: ["category"] },
  // OGS-432: Nhập khoản chi từ sheet "04 Expense & Payment" của file FO — tên sheet, tên cột (Transaction_ID, Paid Amount, Vendor_ID, Approval
  // Status) và giá trị "Approved" của cột Approval Status giữ nguyên như file FO (spec mục 4, 7). Cột "Revenue Type" của sheet 03.
  {
    prefix: "components.finance.expenseImport.",
    words: ["sheet", "expense", "payment", "transaction", "paid", "amount", "approved", "vendor", "approval", "status"],
  },
  { prefix: "components.finance.invoiceImport.cot.loai", words: ["revenue", "type"] },
  // OGS-420: tab Tổ chức — tên cột List view và chữ ô trống đúng nguyên văn spec PO v2 (mục 2, 6, AC4): "Headcount thực tế", "Budget
  // headcount", "Chưa có data".
  { prefix: "components.hr.orgChart.", words: ["headcount", "budget", "data"] },
  { prefix: "serverErrors.finExp", words: ["category"] },
  // Cột bảng MAT (đối soát ngân hàng) của file FO: Doc Type, Amount matched, Line Status (OGS-202).
  { prefix: "components.finance.recon.cot.", words: ["doc", "type", "amount", "matched", "line", "status"] },
  { prefix: "components.finance.frame.lineStatus", words: ["line", "status"] },
  // OGS-395: nút "Nhập từ Sheet" / "Xuất Excel (FO)" — chữ "Sheet" đúng nguyên văn spec, cột "(auto)" của file FO.
  { prefix: "components.finance.bankSheet.", words: ["sheet", "auto"] },
  // OGS-404: tab Ngân hàng & Đối soát — "sheet 05 / 06", nút "Nhập từ Sheet", cột "Key (auto)" giữ nguyên như file FO.
  { prefix: "components.finance.bankV4.", words: ["sheet", "key"] },
  { prefix: "common.permissionCatalog.global.finance_bank_sheet", words: ["sheet"] },
  // Tên 2 file nguồn của trang Hệ thống (OGS-206): "Financial Model", "Commercial".
  { prefix: "components.dataHub.import.source.", words: ["financial", "model", "commercial"] },
  // Cột file CSV số liệu quảng cáo khách tải lên (Commerce — OGS-81): date, spend, revenue, orders, orders_net.
  { prefix: "commerce:csv.", words: ["date", "spend", "revenue", "orders", "net"] },
  { prefix: "commerce:detail.csvHint", words: ["date", "spend", "revenue", "orders", "net"] },
  // OGS-271: tab Working link — tên cột, giá trị Type / Source / Status và tên kiểu cột (Text, Number, Select, Multi-select, Date, URL,
  // Checkbox, Person, Created time) giữ đúng tiếng Anh như bảng "Working link" ở Notion OGS | Clients (spec mục 7, Anna chốt 26/12).
  // Drive / Sheet / Slides = tên sản phẩm Google.
  // OGS-356: Client Studio V3 — tên tab / chế độ xem đúng nguyên văn mockup Anna gửi 28/12 ("Khách hàng Studio", "Client 360",
  // "Working link", "List / Kanban").
  { prefix: "components.clients.studio.", words: ["studio", "client", "working", "list", "kanban"] },
  // OGS-360: tab Công việc của Client Studio — chữ đúng nguyên văn mockup Tab 4 Anna gửi 28/12 ("List / Kanban", cột "Brand", "Status",
  // "Deadline", "Mã task", "view của cùng task", nhãn nguồn tạo "ChatGPT tạo" / "Claude tạo" / "Agent tạo").
  { prefix: "components.clients.work.", words: ["list", "kanban", "brand", "status", "deadline", "task", "view", "chatgpt", "claude", "agent"] },
  // OGS-357: tab Danh sách — chữ đúng nguyên văn mockup Tab 1 Anna gửi 28/12 (nút gạt "List / Kanban", thẻ "Pipeline", "Client 360").
  { prefix: "components.clients.list.", words: ["list", "kanban", "pipeline", "client"] },
  // OGS-358: tab Client 360 — chữ nguyên văn mockup Tab 2 Anna gửi 28/12 ("CLIENT 360", "Working link", "5 Active · 1 Closed", "CEO /
  // Finance", "theo deadline").
  { prefix: "components.clients.c360.", words: ["client", "working", "active", "closed", "finance", "deadline"] },
  // OGS-359: ô lọc Source của Client Studio Tab 3 đúng nguyên văn mockup Anna gửi 28/12 — "Mọi source / Internal / External".
  {
    prefix: "components.clients.links.",
    words: [
      "working", "name", "type", "source", "status", "created", "time", "active", "closed", "internal", "external", "drive", "sheet",
      "slides", "text", "number", "select", "multi", "date", "url", "checkbox", "person",
    ],
  },
  { prefix: "serverErrors.workingLink", words: ["working", "name", "type", "source", "status", "internal", "active", "closed"] },
  // OGS-302: phần bảng / ô / hộp Sửa cột dùng chung (Working link của khách + Working File Tài chính / Nhân sự) — cùng luật với tab Working
  // link ở trên. Tên tab "Working File" giữ đúng chữ người giao (Anna 26/12).
  {
    prefix: "components.workingLinks.",
    words: [
      "working", "name", "type", "source", "status", "created", "time", "active", "closed", "internal", "drive", "sheet", "slides",
      "text", "number", "select", "multi", "date", "url", "checkbox", "person", "brand",
    ],
  },
  { prefix: "components.workingFiles.", words: ["working", "active", "closed", "drive", "sheet", "slides"] },
  // OGS-396: FIN Studio V4 — tab Working File của Tài chính: tên cột / giá trị / ô lọc đúng nguyên văn spec + mockup Client Studio V3 (Name,
  // URL, Type, Source, Status, Created time, "Mọi type / source / status", Internal / External, Drive / Sheet / Doc / Slides).
  {
    prefix: "components.workingFiles.fin.",
    // OGS-431: + cột / ô lọc "Brand", "Created date".
    words: ["working", "type", "source", "status", "internal", "external", "active", "closed", "created", "time", "date", "drive", "sheet", "doc", "slides", "brand"],
  },
  { prefix: "serverErrors.workingFileKhongXoaType", words: ["type"] },
  { prefix: "serverErrors.workingFileKhongXoaBrand", words: ["brand"] },
  { prefix: "serverErrors.workingFileBrandKhongDung", words: ["brand"] },
  // OGS-396: tab Công việc của Tài chính — 6 cột đúng nguyên văn spec (Task | Brand | Status | Priority | Deadline | Task code), thanh
  // "Weekly progress", ô lọc Brand, "Kanban".
  {
    prefix: "components.finance.tasks.",
    words: ["task", "brand", "status", "priority", "deadline", "code", "weekly", "progress", "kanban"],
  },
  // OGS-418: tab Công việc của People — nhóm "Backlog – chưa có ngày" đúng nguyên văn spec v2, kiểu xem "Kanban" (như FIN / Client Studio).
  { prefix: "components.hr.peopleWork.", words: ["backlog", "kanban"] },
  { prefix: "common.financeTab.files", words: ["working"] },
  { prefix: "components.hr.hrUi.tab.files", words: ["working"] },
  { prefix: "serverErrors.workingFile", words: ["working"] },
  // OGS-375: câu chặn "X chưa ở space này — thêm vào space trước" và dòng lịch sử "Thêm làm thành viên space" đúng nguyên văn spec PO v1.
  { prefix: "serverErrors.openAssigneeChuaOSpace", words: ["space"] },
  { prefix: "components.spaces.workItemHistory.field.spaceJoin", words: ["space"] },
  // OGS-371: form / chi tiết Cuộc họp — "Online / Offline", "Agenda / tài liệu", "Working link" đúng nguyên văn mockup #meeting + spec PO v1
  // (Anna gửi 28/12).
  { prefix: "components.meetings.", words: ["online", "offline", "agenda", "working"] },
  { prefix: "serverErrors.meeting", words: ["agenda", "working"] },
  // OGS-311: "Đang chờ" — nhãn "Follow-up" và ô "Ngày follow-up" giữ đúng nguyên văn spec (PO v2, Anna giao 27/12).
  { prefix: "components.workWaiting.", words: ["follow", "up"] },
  { prefix: "components.spaces.workItemHistory.field.waitingFollowUpDate", words: ["follow", "up"] },
  { prefix: "serverErrors.waitingNgayKhongHopLe", words: ["follow", "up"] },
  // OGS-316: chế độ "Workload" của Việc của tôi và cột "Deadline gốc" — giữ đúng chữ người giao + spec PO chốt (Anna 27/12).
  { prefix: "components.myTasks.myWorkWorkload.", words: ["workload", "deadline"] },
  { prefix: "components.myTasks.myWorkBlocks.kieu.workload", words: ["workload"] },
  { prefix: "components.myTasks.myWorkBlocks.chipWorkload", words: ["workload"] },
  // OGS-303: CEO Radar — tên khối / nhãn giữ đúng tiếng Anh như mockup Anna duyệt (spec v3 mục 7: Performance, Target Revenue, Target /
  // Actual Client, Tier, Unclassified, Private, Cashflow, Estimated Profit, tên vai và tên 5 mục 01–05). Chữ tiếng Anh khác vẫn bị bắt.
  {
    prefix: "components.ceo.radar.",
    words: [
      "radar", "private", "cashflow", "performance", "target", "revenue", "actual", "client", "clients", "tier", "unclassified", "estimated",
      "profit", "base", "budget", "manager", "senior", "junior", "executive", "intern", "finance", "headcount", "salary", "commission",
      "summary",
      // OGS-363: nhãn mockup Tab 2 «Business pulse», «Client mix theo Tier».
      "business", "pulse", "mix",
    ],
  },
  // OGS-338: tab 1 Mục tiêu kinh doanh — tên 5 khối A–E (Revenue & Clients, Headcount & Salary, Commission & Direct Expenses, P&L Summary,
  // Client Cashflow), cột Forecast / Budget / Actual / Client / Brand / Tier, kịch bản Base / Conservative / Growth giữ đúng nguyên văn spec
  // (như Radar OGS-303). Chữ tiếng Anh khác vẫn bị bắt.
  {
    prefix: "components.ceo.plan.",
    words: [
      "cashflow", "target", "revenue", "actual", "client", "clients", "tier", "base", "conservative", "growth", "budget", "forecast", "manager",
      "staff", "headcount", "salary", "commission", "direct", "expenses", "summary", "brand", "gross", "payroll",
      // OGS-362: chữ nguyên văn mockup Tab 1 Anna gửi (banner «Annual plan», «Actual chỉ đọc từ Finance», «các input bên dưới…», «Tự động ·
      // Finance», «Cài đặt Radar»).
      "finance", "radar", "annual", "plan", "input",
    ],
  },
  { prefix: "components.ceo.radar.planLink.", words: ["revenue", "clients", "headcount", "commission", "summary", "client", "cashflow"] },
  // OGS-338: màn Sub-category — "Category" (cột file FO như form Nhập Chi), "Payroll" (tên Category cố định của file FO).
  { prefix: "components.finance.subCategories.", words: ["category", "payroll"] },
  // OGS-341: tab Danh mục khách hàng — tên thẻ KPI (Active, Pipeline, Top 5, Renewal, Churn), 4 pha Pipeline (Lead / Qualified / Won / Lost),
  // cột bảng khách (Client · Brand · PIC · Status · Tier · Revenue · Margin · Risk), "Deal", "Revenue Actual" giữ đúng nguyên văn spec PO
  // (28/12). Chữ tiếng Anh khác vẫn bị bắt.
  {
    prefix: "components.ceo.clientsTab.",
    words: [
      "active", "pipeline", "top", "renewal", "churn", "deal", "lead", "qualified", "won", "lost", "client", "brand", "pic", "status", "tier",
      "revenue", "actual", "margin", "risk", "space", "crm",
      // Chữ nguyên văn mockup Anna 28/12: "Client portfolio", "Portfolio health", "Active clients", "CEO", "Finance", "weighted forecast".
      "portfolio", "health", "clients", "ceo", "finance", "weighted", "forecast",
    ],
  },
  // OGS-361: tab Dòng tiền & Công nợ — nhãn mockup Anna đặt sẵn (spec mục 11): "Cash control", "Cash balance", "AR Aging", "Cashflow theo
  // tháng". Chữ tiếng Anh khác vẫn bị bắt.
  { prefix: "components.ceo.cash.", words: ["cash", "control", "balance", "aging", "cashflow"] },
  // OGS-343: tab Nhân sự & Năng lực — chữ nguyên văn mockup Tab 6 Anna 28/12 («People & Capacity», «Headcount thực tế», «Capacity sử
  // dụng», «Workload theo role», «Attendance & OT», cột Role · Actual · Budget, «so với plan», Freelancer), tên vai như Cài đặt Radar,
  // «kịch bản Base», «Cài đặt Radar». Chữ tiếng Anh khác vẫn bị bắt.
  {
    prefix: "components.ceo.people.",
    words: [
      "people", "capacity", "headcount", "workload", "role", "attendance", "actual", "budget", "plan", "freelancer", "base", "radar",
      "manager", "senior", "junior", "executive", "intern", "finance",
    ],
  },
  // OGS-342: Tab 5 Hiệu suất công việc — chữ nguyên văn mockup Anna 28/12 + spec PO v2 mục 7: «Delivery Performance», «Delivery pulse»,
  // «Delivery theo PIC», chú thích «Done đúng hạn / Done trễ», «Blocked», «blocker», cột «On-time %», dòng nguồn «…danh sách task.». Chip
  // «Lọc từ CEO» của trang Công việc dùng cùng tên số (Done đúng hạn, Blocked, PIC). Chữ tiếng Anh khác vẫn bị bắt.
  {
    prefix: "components.ceo.ceoTasks.",
    words: ["delivery", "performance", "pulse", "pic", "done", "blocked", "blocker", "on", "time", "task"],
  },
  { prefix: "components.myTasks.ceoLink.", words: ["ceo", "pic", "done", "blocked"] },
  // OGS-344: Tab 7 Quản trị bằng AI — chữ nguyên văn mockup Anna 28/12 + spec PO v2: «AI Control Tower», «AI governance», «Agents · active ·
  // idle», «Runs thành công / lỗi», «Success Rate», «Agent throughput», «Risk alerts», «Agent registry», cột «Status · Success · Failed ·
  // Review · Time saved / ROI · Cost (USD)», trạng thái «Active / Idle / Error», «baseline», «task». Chữ tiếng Anh khác vẫn bị bắt.
  {
    prefix: "components.ceo.aiTab.",
    words: [
      "control", "tower", "governance", "active", "idle", "error", "runs", "success", "rate", "failed", "review", "status", "time", "saved", "cost",
      "throughput", "risk", "alerts", "registry", "baseline", "task",
    ],
  },
  // OGS-337: tên tab "CEO Radar" của CEO Command Center giữ đúng nguyên văn spec (tên khối OGS-303).
  { prefix: "ceoGoals:tabs.radar", words: ["radar"] },
];

function excelWord(key: string, word: string): boolean {
  return EXCEL_WORDS_BY_PREFIX.some((a) => key.startsWith(a.prefix) && a.words.includes(word.toLowerCase()));
}

/** Câu VI còn chữ tiếng Anh trong các bộ chữ (đã trừ ngoại lệ) — dạng "khoá: từ — "câu"". */
function englishLeft(dicts: readonly Dictionary[]): string[] {
  return dicts.flatMap((d) =>
    findEnglishInVi(d.vi)
      .map((f) => ({ ...f, key: dictKey(d, f.key) }))
      .filter((f) => !ALLOWED_KEYS.has(f.key))
      .map((f) => ({ ...f, words: f.words.filter((w) => !excelWord(f.key, w)) }))
      .filter((f) => f.words.length > 0)
      .map((f) => `${f.key}: ${f.words.join(", ")} — "${f.value.slice(0, 80)}"`),
  );
}

test("OGS-234 AC1/AC4: mọi bộ chữ VI (từ điển chính + từ điển riêng) không còn chữ tiếng Anh ngoài danh sách giữ", () => {
  const found = englishLeft(DICTIONARIES);
  assert.deepEqual(found.slice(0, 30), [], `${found.length} câu VI còn chữ tiếng Anh — dịch sang tiếng Việt (chỉ giữ tên riêng / từ mượn / cột Excel)`);
});

test("OGS-234 AC4: thêm 1 chữ tiếng Anh vào bất kỳ bộ từ điển riêng nào → test báo đỏ", () => {
  assert.ok(DICTIONARIES.length >= 10, "đủ các bộ từ điển riêng");
  for (const d of DICTIONARIES) {
    const dirty: Dictionary = { ...d, vi: { ...d.vi, __thu__: "Client Overview" } };
    const found = englishLeft([dirty]);
    assert.equal(found.length, 1, d.name);
    assert.match(found[0], /__thu__: Client, Overview/, d.name);
  }
});

test("OGS-234 AC3: tab Tổng quan CEO bản VI đã Việt hoá, chữ Goals → Mục tiêu", () => {
  const ceo = DICTIONARIES.find((d) => d.name === "ceoGoals")!.vi;
  const tabs = ceo.tabs as MessageTree;
  // OGS-337: tên 7 tab theo spec CEO Command Center.
  assert.equal(tabs.clients, "Danh mục khách hàng");
  assert.equal(tabs.tasks, "Hiệu suất công việc");
  assert.equal(tabs.ai, "Quản trị bằng AI");
  const year = ceo.yearCards as MessageTree;
  assert.match(String(year.editLink), /trang Mục tiêu/);
  assert.match(String(year.footnote), /trang Mục tiêu/);
  assert.doesNotMatch(JSON.stringify(ceo), /Goals/);
});

test("OGS-234: ngoại lệ cũ đã bỏ — tab Tài chính / Nhân sự / Company Hub, Live, Board, Admin, Deal / Pipeline / Brief / Check IN bị bắt", () => {
  for (const s of ["Bank Reconciliation", "All Staff", "Company Info", "Market Update", "Live", "Board", "Admin", "Deal", "Pipeline", "Brief", "Check IN", "Clients", "Finance", "People", "Freelancer"]) {
    assert.notDeepEqual(englishWordsInVi(s), [], s);
  }
  // Vẫn giữ: tên riêng / thương hiệu, từ mượn quen dùng, cột file Excel.
  assert.deepEqual(englishWordsInVi("Company Hub · Chat · Tổng quan CEO · Chấm công & OT · Excel · Google Meet · Zalo"), []);
  assert.deepEqual(englishWordsInVi("Agent, Link, File, Email, Sprint"), []);
  assert.deepEqual(englishWordsInVi("Cột Emp_ID, Customer_ID, Account_Code, Sub-category của file HR Master / SALES Sheet"), []);
});

test("isVietnameseAsciiSyllable: âm tiết không dấu là tiếng Việt, từ tiếng Anh thì không", () => {
  for (const w of ["cho", "theo", "nhanh", "nguyen", "khuya", "Tin"]) assert.ok(isVietnameseAsciiSyllable(w), w);
  for (const w of ["Backlog", "Description", "High", "Done", "Settings", "Calendar", "Goals"]) assert.ok(!isVietnameseAsciiSyllable(w), w);
});

test("englishWordsInVi: bắt từ tiếng Anh, bỏ qua mã / thương hiệu / biến ICU / đường dẫn", () => {
  assert.deepEqual(englishWordsInVi("Mở Backlog của space"), ["Backlog", "space"]);
  assert.deepEqual(englishWordsInVi("Description"), ["Description"]);
  assert.deepEqual(englishWordsInVi("Đã lưu {sprintName} cho CUS-12 · PIC"), []);
  assert.deepEqual(englishWordsInVi("Nhập từ Excel hoặc Google Sheet"), []);
  assert.deepEqual(englishWordsInVi("Link phải bắt đầu bằng http:// hoặc https://"), []);
  assert.deepEqual(englishWordsInVi("{count, plural, one {# việc} other {# việc}}"), []);
  assert.deepEqual(englishWordsInVi("Tải lên <b>file</b> mẫu"), []);
});

test("englishWordsInVi: câu không dấu có từ tiếng Anh trùng âm tiết Việt (No / to / do) vẫn bị bắt (OGS-130)", () => {
  assert.deepEqual(englishWordsInVi("No sprint"), ["No"]);
  assert.deepEqual(englishWordsInVi("to"), ["to"]);
  assert.deepEqual(englishWordsInVi("To do"), ["To", "do"]);
  // Câu tiếng Việt: không dấu nhưng không có từ tiếng Anh, hoặc có dấu (to / no là tiếng Việt)
  assert.deepEqual(englishWordsInVi("Giao cho {name}"), []);
  assert.deepEqual(englishWordsInVi("Tham gia"), []);
  assert.deepEqual(englishWordsInVi("Chữ to, ăn no"), []);
});

test("stripIcu giữ chữ trong nhánh plural / select", () => {
  assert.match(stripIcu("{n, plural, one {# item} other {# items}}"), /items/);
});

test("OGS-226: menu V6.3 bản VI — tên riêng Company Hub / Chat giữ, còn lại tiếng Việt", () => {
  assert.deepEqual(englishWordsInVi("Notification"), ["Notification"]);
  const vi = DICTIONARIES[0].vi;
  const nav = (vi.common as MessageTree).v63Nav as MessageTree;
  assert.deepEqual(Object.values(nav.label as MessageTree), [
    "Tổng quan CEO", "Trang chủ", "Trang chủ Tài chính", "Trang chủ Nhân sự", "Công việc", "Lịch", "Chấm công & OT",
    // OGS-384: space General — cùng tên chip General của hộp Tạo việc.
    "General", "Khách hàng",
    // OGS-226 v2: 3 mục của menu Kinh doanh & Vận hành.
    "Vận hành thương mại", "Mục tiêu", "Sản phẩm",
    "Tài chính", "Nhân sự", "Hệ thống", "Company Hub", "Chat", "Thông báo", "Gửi góp ý",
  ]);
});

test("OGS-226 v3: \"Sales & Operation\" bị bắt ở mọi màn; OGS-272: bỏ hẳn tên vai Kinh doanh & Vận hành", () => {
  assert.deepEqual(englishWordsInVi("Sales & Operation"), ["Sales", "Operation"]);
  assert.deepEqual(englishWordsInVi("Kinh doanh & Vận hành"), []);
  const role = ((DICTIONARIES[0].vi.common as MessageTree).v63Nav as MessageTree).role as MessageTree;
  assert.equal(role.salesops, undefined);
});
