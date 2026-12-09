// Công cụ connector MCP đưa cho Claude (docs/MCP.md): tên, mô tả, tham số. THUẦN — có test (tool-defs.test.ts). Xử lý: tools.ts.
// Đợt 1: việc (xem / tìm / tạo / sửa / bình luận), lịch, space + sprint + thành viên, Bộ nhớ công ty (đọc + ghi file, không xoá).
// Đợt 2 (2026-11-22): get_context (gói bối cảnh dự án / sản phẩm / việc) + search_knowledge (kho bài học agent, chỉ đọc).
// Đợt 3 (2026-11-23): save_discussion / decide_stories / list_discussions — trao đổi yêu cầu bằng giọng → US → Discovery (lib/discussion/).
// Đợt 4 (2026-11-28): week_progress / list_projects / get_project / list_goals (chỉ đọc — overview-model.ts) + ô
// `project` ở create_task / update_task (Epic trong dự án).
// Đợt 5 (2026-12-01): list_repos / get_tree / read_file / search_code — đọc code GitHub chỉ đọc, quyền theo space / dự án (lib/github/).
// Đợt 6 (OGS-77, 2026-12-10): CRM — tìm / xem / tạo / sửa khách, thêm đầu mối, ghi hoạt động, tạo / sửa deal (crm-model.ts, xử lý
// tools-crm.ts). Chỉ gọi lại server action của Web; không xoá khách / deal, không hợp đồng / hoá đơn / số tài chính.
// KHÔNG có xoá, thu chi, hợp đồng / hoá đơn, nhân sự, chat.

import { OVERVIEW_TOOL_DEFS } from "@/lib/mcp/overview-model";
import { CRM_TOOL_DEFS } from "@/lib/mcp/crm-model";
import { ToolInputError } from "@/lib/mcp/tool-error";

export const TASK_STATUS_VALUES = ["TODO", "IN_PROGRESS", "IN_REVIEW", "DONE", "BLOCKED", "CANCELLED"] as const;
export const TASK_PRIORITY_VALUES = ["CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;

export interface ToolDef {
  name: string;
  title: string;
  description: string;
  inputSchema: { type: "object"; properties: Record<string, unknown>; required?: string[]; additionalProperties: false };
  annotations: { readOnlyHint: boolean; destructiveHint: boolean; idempotentHint?: boolean; openWorldHint: false };
}

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const;

const str = (description: string) => ({ type: "string", description });
const CODE = str("Mã việc dạng KEY-12, vd OGS-12 (mã subtask cũng được)");
const SPACE = str("Mã space, vd EXC (xem list_spaces)");
const REPO = str("Repo dạng owner/repo, vd org/ogs-os (xem list_repos)");
const REF = str("Nhánh, tag hoặc commit (bỏ trống = nhánh mặc định của repo)");
const STATUS_LIST = {
  type: "array",
  items: { type: "string", enum: TASK_STATUS_VALUES },
  description: "Lọc trạng thái: TODO (cần làm), IN_PROGRESS (đang làm), IN_REVIEW (chờ duyệt), DONE (xong), BLOCKED (bị chặn), CANCELLED (hủy). Bỏ trống = mọi trạng thái",
};
const LIMIT = { type: "integer", minimum: 1, maximum: 50, description: "Số việc tối đa (mặc định 20, tối đa 50)" };
export const KNOWLEDGE_DEFAULT = 8;
/** Như DISCUSSION_LIMITS (lib/discussion/types.ts) — khai lại để schema công cụ nói đúng giới hạn cho model. */
export const DISCUSSION_STORIES_MAX = 15;
export const DISCUSSION_LIST_MAX = 10;
const POSITIONS = (description: string) => ({
  type: "array",
  items: { type: "integer", minimum: 1, maximum: DISCUSSION_STORIES_MAX },
  maxItems: DISCUSSION_STORIES_MAX,
  description,
});
const DISCUSSION_STORY_KEYS = ["title", "story", "acceptance", "priority"] as const;
export const KNOWLEDGE_MAX = 20;

const obj = (properties: Record<string, unknown>, required: string[] = []): ToolDef["inputSchema"] => ({
  type: "object",
  properties,
  ...(required.length > 0 && { required }),
  additionalProperties: false,
});

/** Trường của việc dùng chung cho tạo / sửa. */
const TASK_FIELDS = {
  title: str("Tiêu đề việc"),
  description: str("Mô tả (Markdown)"),
  type: str("Loại việc theo tên trong space, vd Story, Task, Bug"),
  status: { type: "string", enum: TASK_STATUS_VALUES, description: "Trạng thái" },
  priority: { type: "string", enum: TASK_PRIORITY_VALUES, description: "Độ ưu tiên" },
  assignee: { type: ["string", "null"], description: "Username người làm (xem list_members); null = bỏ người làm" },
  deadline: { type: ["string", "null"], description: "Hạn chót YYYY-MM-DD; null = bỏ hạn" },
  sprint: { type: ["string", "null"], description: '"current" = sprint tuần này, hoặc tên sprint; null = đưa về Backlog' },
  parent: { type: ["string", "null"], description: "Mã việc cha (Epic / US), vd OGS-12; null = bỏ việc cha" },
  estimate: { type: ["number", "null"], description: "Ước lượng (giờ)" },
};

/** Ô dự án — chỉ cho Epic (US / Task nằm trong dự án qua Epic cha). */
const PROJECT_FIELD = { type: "string", description: "Tên hoặc id dự án (xem list_projects) — chỉ cho Epic" };

export const TOOL_DEFS: readonly ToolDef[] = [
  {
    name: "list_spaces",
    title: "Danh sách space",
    description: "Các space (nhóm làm việc) người dùng tham gia: mã, tên, loại, vai trò của họ. Gọi trước khi cần mã space.",
    inputSchema: obj({}),
    annotations: READ,
  },
  {
    name: "list_sprints",
    title: "Sprint của space",
    description: "Sprint chưa đóng của 1 space (tên, trạng thái, ngày, mục tiêu). include_completed = thêm 5 sprint đã đóng gần nhất.",
    inputSchema: obj({ space: SPACE, include_completed: { type: "boolean", description: "Kèm sprint đã đóng gần đây" } }, ["space"]),
    annotations: READ,
  },
  {
    name: "list_members",
    title: "Thành viên space",
    description: "Thành viên của 1 space: username (dùng để giao việc / mời họp), tên, chức danh. is_bot = agent AI.",
    inputSchema: obj({ space: SPACE }, ["space"]),
    annotations: READ,
  },
  {
    name: "my_tasks",
    title: "Việc của tôi",
    description:
      "Việc đang giao cho người dùng, mới cập nhật trước. Mặc định chỉ việc chưa đóng (TODO + IN_PROGRESS + IN_REVIEW + BLOCKED). current_sprint = chỉ việc trong sprint tuần này.",
    inputSchema: obj({
      space: SPACE,
      status: STATUS_LIST,
      current_sprint: { type: "boolean", description: "Chỉ việc trong sprint tuần này" },
      limit: LIMIT,
    }),
    annotations: READ,
  },
  {
    name: "search_tasks",
    title: "Tìm việc",
    description:
      "Tìm việc người dùng xem được: theo chữ trong tiêu đề hoặc đúng mã (q), space, trạng thái, người làm (username; \"none\" = chưa giao ai), sprint tuần này. Mới cập nhật trước. Mỗi việc có stage = giai đoạn (vd Chờ phát hành).",
    inputSchema: obj({
      q: str("Chữ trong tiêu đề, hoặc mã việc KEY-12"),
      space: SPACE,
      status: STATUS_LIST,
      assignee: str('Username người làm, hoặc "none" = chưa giao ai'),
      current_sprint: { type: "boolean", description: "Chỉ việc trong sprint tuần này" },
      limit: LIMIT,
    }),
    annotations: READ,
  },
  {
    name: "get_task",
    title: "Chi tiết việc",
    description:
      "Chi tiết 1 việc theo mã: trạng thái, giai đoạn (stage — vd Chờ duyệt, Chờ phát hành, Đã phát hành), người làm, người phụ trách, hạn, sprint, mô tả, bình luận gần đây, subtask, link mở trên OS.",
    inputSchema: obj({ code: CODE }, ["code"]),
    annotations: READ,
  },
  {
    name: "create_task",
    title: "Tạo việc",
    description:
      "Tạo 1 việc mới trong space (cần quyền tạo việc ở space đó). Bỏ type = Task. Người tạo = người dùng. Hỏi lại người dùng nếu chưa rõ space hoặc người làm. " +
      "Việc trong 1 dự án: đặt parent = mã Epic của dự án (xem get_project). Epic mới cho dự án: gửi project (bỏ type = Epic).",
    inputSchema: obj({ space: SPACE, ...TASK_FIELDS, project: PROJECT_FIELD }, ["space", "title"]),
    annotations: WRITE,
  },
  {
    name: "update_task",
    title: "Sửa việc",
    description:
      "Sửa 1 việc theo mã: chỉ gửi trường cần đổi (trạng thái, người làm, hạn, sprint, tiêu đề, mô tả…). Subtask chỉ đổi được tiêu đề, mô tả, trạng thái, ưu tiên, người làm, hạn. " +
      "project chỉ dùng cho Epic: đưa Epic vào dự án (cùng space) hoặc null = bỏ khỏi dự án; US / Task theo dự án của Epic cha (đổi parent).",
    inputSchema: obj({ code: CODE, ...TASK_FIELDS, project: { ...PROJECT_FIELD, type: ["string", "null"] } }, ["code"]),
    annotations: { ...WRITE, idempotentHint: true },
  },
  {
    name: "add_comment",
    title: "Bình luận vào việc",
    description: "Thêm 1 bình luận (Markdown) vào việc, đứng tên người dùng. Người liên quan nhận thông báo như bình luận trên OS.",
    inputSchema: obj({ code: CODE, text: str("Nội dung bình luận (Markdown)") }, ["code", "text"]),
    annotations: WRITE,
  },
  {
    name: "my_calendar",
    title: "Lịch của tôi",
    description:
      "Lịch của người dùng trong khoảng ngày (giờ VN, tối đa 42 ngày): sự kiện, lời mời họp, hạn chót việc. Bỏ trống = 7 ngày tới.",
    inputSchema: obj({ from: str("Từ ngày YYYY-MM-DD"), to: str("Đến ngày YYYY-MM-DD (tính cả ngày này)") }),
    annotations: READ,
  },
  {
    name: "create_event",
    title: "Tạo sự kiện lịch",
    description:
      "Tạo 1 sự kiện trên lịch của người dùng. start / end dạng ISO (vd 2026-11-21T15:00:00+07:00; thiếu múi giờ = giờ VN). attendees = username người được mời. task = mã việc gắn kèm (bỏ title thì lấy tên việc).",
    inputSchema: obj(
      {
        title: str("Tiêu đề sự kiện"),
        start: str("Giờ bắt đầu (ISO)"),
        end: str("Giờ kết thúc (ISO)"),
        notes: str("Ghi chú"),
        attendees: { type: "array", items: { type: "string" }, maxItems: 30, description: "Username người được mời" },
        task: CODE,
        google_meet: { type: "boolean", description: "Tạo link Google Meet (người dùng phải đã kết nối Google trong OS)" },
      },
      ["start", "end"],
    ),
    annotations: WRITE,
  },
  {
    name: "search_memory",
    title: "Tìm trong Bộ nhớ công ty",
    description:
      "Tìm trong Bộ nhớ công ty (tài liệu nền, check-in, bài học — cây Công ty → Sản phẩm → Dự án) theo tên + nội dung, ít nhất 2 ký tự. Trả id, đường dẫn, tóm tắt, đoạn khớp. Tra ở đây TRƯỚC khi trả lời câu hỏi về công ty / sản phẩm / dự án; mở đầy đủ bằng read_memory.",
    inputSchema: obj({ q: str("Chữ cần tìm (≥ 2 ký tự)") }, ["q"]),
    annotations: READ,
  },
  {
    name: "list_memory",
    title: "Duyệt Bộ nhớ công ty",
    description:
      "Không có folder_id: cây thư mục Bộ nhớ công ty (id, tên, cấp, số file). Có folder_id: các file trong thư mục đó (id, tên, tóm tắt, nguồn, ngày sửa).",
    inputSchema: obj({ folder_id: str("Id thư mục (lấy từ cây)") }),
    annotations: READ,
  },
  {
    name: "read_memory",
    title: "Đọc file Bộ nhớ công ty",
    description: "Nội dung đầy đủ (Markdown) của 1 file Bộ nhớ công ty theo id (lấy từ search_memory / list_memory).",
    inputSchema: obj({ id: str("Id file") }, ["id"]),
    annotations: READ,
  },
  {
    name: "write_memory",
    title: "Ghi vào Bộ nhớ công ty",
    description:
      "Lưu thông tin lâu dài (quyết định đã chốt, quy ước, bài học, tài liệu nền) vào Bộ nhớ công ty để mọi người + các agent cùng dùng. " +
      "Có id → sửa file đó: mode \"append\" (mặc định) thêm nội dung vào cuối, \"replace\" thay toàn bộ nội dung. Không có id → tạo file mới " +
      "trong folder_id (lấy từ list_memory) với tên name. Tìm file sẵn có (search_memory) trước để không tạo trùng. Hỏi lại người dùng " +
      "trước khi ghi đè (replace). Mỗi lần ghi có lịch sử, đứng tên người dùng. File tự nạp (Họp / Check-in / Bài học / File plan / Tình hình hiện tại) chỉ đọc.",
    inputSchema: obj(
      {
        id: str("Id file cần sửa (bỏ trống = tạo file mới)"),
        folder_id: str("Thư mục chứa file mới (khi tạo)"),
        name: str("Tên file, vd \"Quyết định bảng điểm.md\" (khi tạo; khi sửa = đổi tên)"),
        content: str("Nội dung Markdown"),
        mode: { type: "string", enum: ["append", "replace"], description: "Khi sửa: append (mặc định) hoặc replace" },
        note: str("Ghi chú lần lưu (hiện trong lịch sử)"),
      },
      ["content"],
    ),
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
  {
    name: "get_context",
    title: "Bối cảnh dự án / sản phẩm / việc",
    description:
      "GỌI ĐẦU TIÊN khi người dùng hỏi về 1 dự án, 1 sản phẩm hay 1 việc cụ thể (vd \"dự án X đang thế nào\", \"sản phẩm Y có vấn đề gì\", " +
      "\"OGS-12 là gì\", hoặc trước khi lên kế hoạch / viết spec cho nó). Trả 1 gói Markdown: Tình hình hiện tại (việc mở, trễ hạn, rủi ro, " +
      "chờ người, lỗi đang mở, check-in, góp ý khách — máy dựng từ dữ liệu OS, mới trong 6 giờ) + Tổng quan sản phẩm + Tổng quan công ty; " +
      "với việc: thêm tiêu đề, trạng thái, mô tả ngắn. Truyền đúng 1 trong 3: project, product, task. " +
      "Chỉ gồm những gì người dùng được xem.",
    inputSchema: obj({
      project: str("Tên dự án (hoặc id dự án)"),
      product: str("Tên sản phẩm, vd Scoreboard"),
      task: CODE,
    }),
    annotations: READ,
  },
  {
    name: "search_knowledge",
    title: "Tìm trong kho bài học",
    description:
      "Tìm trong kho bài học của các agent (bài học, quy ước, lỗi hay gặp, cách làm đúng — mục đã được người duyệt, đang dùng) theo chữ q. " +
      "role = chỉ mục áp cho 1 vai agent (po, dev, review, uiux, tester, research, marketing, cskh, ketoan, meeting). Trả tiêu đề, tóm tắt, " +
      "nội dung. Dùng khi người hỏi \"làm X thế nào cho đúng\", \"đã gặp lỗi Y chưa\", hoặc trước khi đề xuất cách làm. Chỉ đọc; chỉ tài khoản Admin dùng được.",
    inputSchema: obj(
      {
        q: str("Chữ cần tìm"),
        role: str("Vai agent để lọc, vd dev (bỏ trống = mọi vai)"),
        limit: { type: "integer", minimum: 1, maximum: KNOWLEDGE_MAX, description: `Số mục tối đa (mặc định ${KNOWLEDGE_DEFAULT}, tối đa ${KNOWLEDGE_MAX})` },
      },
      ["q"],
    ),
    annotations: READ,
  },
  {
    name: "save_discussion",
    title: "Lưu danh sách US từ cuộc trao đổi",
    description:
      "Lưu kết quả 1 cuộc trao đổi yêu cầu với người dùng (thường bằng giọng nói) thành 1 phiên trên OS: danh sách User Story CHỜ DUYỆT + " +
      "tóm tắt (lưu thành file trong Bộ nhớ của dự án / sản phẩm để agent PO đọc khi viết spec). Trước khi bàn, gọi get_context của dự án / " +
      "sản phẩm. CHỈ gọi công cụ này khi người dùng nói \"chốt\", \"lưu danh sách\" (hoặc tương tự) — không tự lưu giữa chừng. Truyền project " +
      "(tên / id dự án) hoặc product (tên sản phẩm). Sản phẩm có Discovery ở nhiều space → công cụ báo danh sách mã space: hỏi người dùng rồi " +
      "gọi lại với space. summary (Markdown) gồm: bối cảnh đã bàn, quyết định đã chốt, câu hỏi còn mở. Mỗi US: title ngắn (dễ đọc to), story " +
      "\"Là … muốn … để …\", acceptance 1–6 dòng tiêu chí chấp nhận, priority. Tối đa 15 US. Sau khi lưu: ĐỌC TO trường say (chỉ số + tiêu " +
      "đề), không đọc tiêu chí trừ khi được hỏi. US chưa vào Discovery cho tới khi người dùng chọn số (decide_stories).",
    inputSchema: obj(
      {
        project: str("Tên dự án (hoặc id dự án) đang bàn"),
        product: str("Tên sản phẩm (hoặc id) đang bàn — khi không bàn về 1 dự án cụ thể"),
        space: str("Mã space Discovery, chỉ khi công cụ báo sản phẩm có nhiều space và người dùng đã chọn"),
        title: str("Tên phiên ngắn, vd \"Bảng điểm — chế độ giải đấu\" (≤ 200 ký tự)"),
        summary: str("Tóm tắt Markdown: bối cảnh đã bàn, quyết định, câu hỏi còn mở (≤ 6.000 ký tự)"),
        stories: {
          type: "array",
          minItems: 1,
          maxItems: DISCUSSION_STORIES_MAX,
          description: "Danh sách US theo thứ tự sẽ đọc (số 1, 2, 3…)",
          items: {
            type: "object",
            properties: {
              title: str("Tiêu đề ngắn (≤ 200 ký tự)"),
              story: str("\"Là <ai>, tôi muốn <gì> để <được gì>\" (≤ 1.000 ký tự)"),
              acceptance: { type: "array", items: { type: "string" }, minItems: 1, maxItems: 6, description: "Tiêu chí chấp nhận, mỗi dòng ≤ 300 ký tự" },
              priority: { type: "string", enum: ["HIGH", "MEDIUM", "LOW"], description: "Ưu tiên (bỏ trống = MEDIUM)" },
            },
            required: ["title", "story", "acceptance"],
            additionalProperties: false,
          },
        },
      },
      ["title", "summary", "stories"],
    ),
    annotations: WRITE,
  },
  {
    name: "decide_stories",
    title: "Duyệt US của phiên trao đổi",
    description:
      "Đưa US của 1 phiên trao đổi vào Discovery (add) hoặc bỏ (drop), theo SỐ đã đọc cho người nghe — vd người nói \"lấy 1, 3, 4, bỏ 2\" → " +
      "add [1, 3, 4], drop [2]. NHẮC LẠI các số và hỏi người dùng xác nhận TRƯỚC khi gọi. US vào đúng Discovery của dự án / sản phẩm của phiên " +
      "(cần quyền tạo việc ở space đó). Số không có hoặc US đã quyết trước đó bị bỏ qua và báo lại, phần còn lại vẫn làm. Trả câu say ngắn để " +
      "đọc to: đã đưa (mã mục), đã bỏ, US còn chờ.",
    inputSchema: obj(
      {
        session_id: str("Id phiên (từ save_discussion / list_discussions)"),
        add: POSITIONS("Số US đưa vào Discovery"),
        drop: POSITIONS("Số US bỏ"),
      },
      ["session_id"],
    ),
    annotations: WRITE,
  },
  {
    name: "list_discussions",
    title: "Phiên trao đổi còn chờ duyệt",
    description:
      "Các phiên trao đổi với Claude gần đây (30 ngày) còn US chờ duyệt, ở các space người dùng xem được — dùng khi người dùng hỏi \"phiên " +
      "hôm qua còn gì chưa duyệt\", \"còn US nào chờ không\". Lọc theo project / product (tên hoặc id); pending_only = false để xem cả phiên đã " +
      "duyệt xong. Mỗi phiên có session_id và US chờ (số + tiêu đề). Đọc to trường say, rồi dùng decide_stories khi người dùng chọn số.",
    inputSchema: obj({
      project: str("Tên dự án (hoặc id)"),
      product: str("Tên sản phẩm (hoặc id)"),
      pending_only: { type: "boolean", description: "Chỉ phiên còn US chờ (mặc định true)" },
    }),
    annotations: READ,
  },
  ...OVERVIEW_TOOL_DEFS,
  {
    name: "list_repos",
    title: "Repo code của công ty",
    description:
      "Mọi repo trong org GitHub của công ty: tên, mô tả, private / archived, nhánh mặc định. can_read_code = true nếu người dùng đọc được " +
      "code repo đó (open_to_all = repo agent mở cho mọi người; spaces = space đã nối). Gọi khi người dùng hỏi có repo nào, repo nào làm gì, " +
      "hoặc muốn kiểm tra / hiểu code của 1 hệ thống. Cách đọc 1 repo: get_tree gốc → read_file README / package.json → search_code tìm chỗ liên quan " +
      "→ read_file từng file. Repo can_read_code = false: báo người dùng nhờ admin mở quyền, không đoán nội dung code. github_error = GitHub đang lỗi.",
    inputSchema: obj({}),
    annotations: READ,
  },
  {
    name: "get_tree",
    title: "Cây thư mục repo",
    description:
      "File / thư mục của 1 repo (mặc định nhánh mặc định của repo). Mặc định chỉ 1 cấp dưới path (thư mục trước); recursive = true → mọi cấp " +
      "(dùng với path hẹp, vd src/lib/mcp). Tối đa 1.000 mục; truncated = true thì thu hẹp path.",
    inputSchema: obj(
      {
        repo: REPO,
        ref: REF,
        path: str("Thư mục, vd src/lib (bỏ trống = gốc repo)"),
        recursive: { type: "boolean", description: "Liệt kê mọi cấp con (mặc định false = 1 cấp)" },
      },
      ["repo"],
    ),
    annotations: READ,
  },
  {
    name: "read_file",
    title: "Đọc file code",
    description:
      "Nội dung 1 file text trong repo (tối đa ~200 KB; truncated = true nếu bị cắt). File nhị phân hoặc thư mục → báo loại, không trả nội dung. " +
      "Lấy đường dẫn từ get_tree hoặc search_code.",
    inputSchema: obj({ repo: REPO, path: str("Đường dẫn file trong repo, vd src/app/page.tsx"), ref: REF }, ["repo", "path"]),
    annotations: READ,
  },
  {
    name: "search_code",
    title: "Tìm code trong repo",
    description:
      "Tìm chữ trong code của 1 repo (GitHub code search, chỉ nhánh mặc định, tối đa 20 file kèm đoạn khớp). Chỉ tìm trong repo đã chọn — " +
      "không dùng repo:/org: trong chữ tìm. GitHub giới hạn ~10 lượt tìm / phút cho cả công ty: tìm chữ cụ thể (tên hàm, tên bảng) thay vì nhiều lượt rộng.",
    inputSchema: obj({ repo: REPO, q: str("Chữ cần tìm (2–200 ký tự)") }, ["repo", "q"]),
    annotations: READ,
  },
  ...CRM_TOOL_DEFS,
];

// ---------- Đọc tham số ----------

/** Tham số sai → câu báo cho model (isError), không phải lỗi máy chủ (lib/mcp/tool-error.ts). */
export { ToolInputError };

export type ToolArgs = Record<string, unknown>;

/** Tham số lạ → báo lỗi (model không tưởng đã ghi mà thật ra bị bỏ qua). */
export function assertKnownArgs(def: ToolDef, args: ToolArgs): void {
  const unknown = Object.keys(args).filter((k) => !Object.hasOwn(def.inputSchema.properties, k));
  if (unknown.length > 0) throw new ToolInputError(`Không nhận tham số: ${unknown.join(", ")}`);
  const missing = (def.inputSchema.required ?? []).filter((k) => args[k] === undefined || args[k] === null || args[k] === "");
  if (missing.length > 0) throw new ToolInputError(`Thiếu tham số: ${missing.join(", ")}`);
}

export function optString(args: ToolArgs, key: string, max: number): string | undefined {
  const v = args[key];
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "string") throw new ToolInputError(`"${key}" phải là chuỗi`);
  const s = v.trim();
  if (s.length > max) throw new ToolInputError(`"${key}" dài quá ${max} ký tự`);
  return s || undefined;
}

export function reqString(args: ToolArgs, key: string, max: number): string {
  const s = optString(args, key, max);
  if (s === undefined) throw new ToolInputError(`Thiếu "${key}"`);
  return s;
}

export function optBool(args: ToolArgs, key: string): boolean {
  const v = args[key];
  if (v === undefined || v === null) return false;
  if (typeof v !== "boolean") throw new ToolInputError(`"${key}" phải là true / false`);
  return v;
}

export function optLimit(args: ToolArgs, fallback: number, max: number): number {
  const v = args.limit;
  if (v === undefined || v === null) return fallback;
  if (typeof v !== "number" || !Number.isInteger(v) || v < 1) throw new ToolInputError(`"limit" phải là số nguyên từ 1`);
  return Math.min(v, max);
}

export function optStatuses(args: ToolArgs): (typeof TASK_STATUS_VALUES)[number][] | undefined {
  const v = args.status;
  if (v === undefined || v === null) return undefined;
  const list = Array.isArray(v) ? v : [v];
  const out: (typeof TASK_STATUS_VALUES)[number][] = [];
  for (const raw of list) {
    const s = typeof raw === "string" ? raw.trim().toUpperCase() : "";
    const hit = TASK_STATUS_VALUES.find((x) => x === s);
    if (!hit) throw new ToolInputError(`"status" chỉ nhận ${TASK_STATUS_VALUES.join(", ")}`);
    if (!out.includes(hit)) out.push(hit);
  }
  return out;
}

export function optUsernames(args: ToolArgs, key: string, max: number): string[] {
  const v = args[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new ToolInputError(`"${key}" phải là danh sách username`);
  const names = [...new Set((v as string[]).map((x) => x.trim().replace(/^@/, "")).filter(Boolean))];
  if (names.length > max) throw new ToolInputError(`"${key}" tối đa ${max} người`);
  return names;
}

const LOCAL_INSTANT = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(\.\d+)?$/;
const OFFSET_INSTANT = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

/** Giờ model gửi → ISO có múi giờ (thiếu múi giờ = giờ VN +07:00; thiếu giây = :00). Sai dạng → ToolInputError. */
export function normalizeInstant(raw: string, key: string): string {
  const s = raw.trim();
  const local = LOCAL_INSTANT.exec(s);
  if (local) return `${local[1]}T${local[2]}${local[3] ?? ":00"}+07:00`;
  const withOffset = OFFSET_INSTANT.exec(s);
  if (withOffset) return `${withOffset[1]}T${withOffset[2]}${withOffset[3] ?? ":00"}${withOffset[5]}`;
  throw new ToolInputError(`"${key}" phải dạng ISO, vd 2026-11-21T15:00:00+07:00`);
}

const YMD = /^\d{4}-\d{2}-\d{2}$/;

/** Ngày YYYY-MM-DD theo giờ VN của `now` cộng `plusDays`. */
export function vnYmd(now: Date, plusDays = 0): string {
  return new Date(now.getTime() + 7 * 3_600_000 + plusDays * 86_400_000).toISOString().slice(0, 10);
}

/** Khoảng ngày của my_calendar: bỏ trống = hôm nay → +7 ngày; chỉ có from → from + 7 ngày. */
export function calendarRange(args: ToolArgs, now: Date): { from: string; to: string } {
  const from = optString(args, "from", 10) ?? vnYmd(now);
  if (!YMD.test(from)) throw new ToolInputError(`"from" phải dạng YYYY-MM-DD`);
  const to = optString(args, "to", 10) ?? new Date(Date.parse(`${from}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  if (!YMD.test(to)) throw new ToolInputError(`"to" phải dạng YYYY-MM-DD`);
  return { from, to };
}

/** Tên trường (tiếng Việt) cho dòng lịch sử "qua Claude". */
const FIELD_VI: Record<string, string> = {
  title: "tiêu đề",
  description: "mô tả",
  type: "loại",
  status: "trạng thái",
  priority: "ưu tiên",
  assignee: "người làm",
  deadline: "hạn",
  sprint: "sprint",
  parent: "việc cha",
  estimate: "ước lượng",
  project: "dự án",
};

export function changedFieldsText(keys: readonly string[]): string {
  return `Sửa ${keys.map((k) => FIELD_VI[k] ?? k).join(", ")}`;
}

export { VIA_CLAUDE_FIELD } from "@/lib/mcp/via-claude";

// ---------- Ghi Bộ nhớ công ty ----------

export type MemoryWritePlan =
  | { kind: "create"; folderId: string; name: string; content: string; note: string }
  | { kind: "update"; id: string; mode: "append" | "replace"; content: string; name?: string; note: string };

const NOTE_MAX = 300;
const VIA = "qua Claude";

/** Ghi chú lịch sử: luôn kèm "qua Claude" (≤ 300 ký tự như ô ghi chú trên OS). */
export function memoryNote(note: string | undefined, fallback: string): string {
  const base = note?.trim() ? `${note.trim()} (${VIA})` : `${fallback} ${VIA}`;
  return [...base].slice(0, NOTE_MAX).join("");
}

/** Tham số write_memory → tạo file mới hoặc sửa file có sẵn. Thiếu folder_id / name khi tạo, mode lạ → ToolInputError. */
export function planMemoryWrite(args: ToolArgs): MemoryWritePlan {
  const content = reqString(args, "content", 200_000);
  const id = optString(args, "id", 40);
  const name = optString(args, "name", 200);
  const note = optString(args, "note", NOTE_MAX);
  const rawMode = optString(args, "mode", 10);
  if (rawMode !== undefined && rawMode !== "append" && rawMode !== "replace") throw new ToolInputError('"mode" chỉ nhận append hoặc replace');
  if (id) {
    const mode = rawMode ?? "append";
    return { kind: "update", id, mode, content, ...(name && { name }), note: memoryNote(note, mode === "append" ? "Thêm nội dung" : "Sửa") };
  }
  if (rawMode !== undefined) throw new ToolInputError('"mode" chỉ dùng khi sửa file có sẵn (có id)');
  const folderId = optString(args, "folder_id", 40);
  if (!folderId) throw new ToolInputError('Tạo file mới cần "folder_id" (xem list_memory)');
  if (!name) throw new ToolInputError('Tạo file mới cần "name"');
  return { kind: "create", folderId, name, content, note: memoryNote(note, "Tạo file") };
}

/** Nội dung sau khi thêm vào cuối: cách 1 dòng trống. */
export function appendMarkdown(current: string, addition: string): string {
  const head = current.replace(/\s+$/, "");
  return head ? `${head}\n\n${addition.trim()}\n` : `${addition.trim()}\n`;
}

// ---------- Bối cảnh (get_context) ----------

export type ContextTarget = { kind: "project"; value: string } | { kind: "product"; value: string } | { kind: "task"; value: string };

const CONTEXT_KEYS = ["project", "product", "task"] as const;
const TASK_CODE_RE = /^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,7}$/;

/** get_context nhận đúng 1 trong project / product / task (task = mã KEY-12, viết hoa). */
export function contextTarget(args: ToolArgs): ContextTarget {
  const given = CONTEXT_KEYS.flatMap((kind) => {
    const value = optString(args, kind, kind === "task" ? 20 : 160);
    return value ? [{ kind, value }] : [];
  });
  if (given.length !== 1) throw new ToolInputError("Truyền đúng 1 trong 3: project (tên / id dự án), product (tên sản phẩm), task (mã việc KEY-12)");
  const [target] = given;
  if (target.kind !== "task") return target;
  const code = target.value.toUpperCase();
  if (!TASK_CODE_RE.test(code)) throw new ToolInputError(`"task" phải là mã việc dạng KEY-12`);
  return { kind: "task", value: code };
}

/** Nhiều dự án / sản phẩm khớp tên → câu nhờ model hỏi lại / chọn (≤ 10 tên). */
export function ambiguousMessage(kind: "dự án" | "sản phẩm", names: readonly string[]): string {
  const shown = names.slice(0, 10);
  const more = names.length > shown.length ? ` và ${names.length - shown.length} ${kind} khác` : "";
  return `Có ${names.length} ${kind} khớp: ${shown.join("; ")}${more}. Gọi lại với đúng tên (hoặc id) ${kind} cần xem.`;
}

// ---------- Phiên trao đổi (save_discussion / decide_stories) ----------

/** Số US người nói ("lấy 1, 3") → số nguyên 1..15, bỏ trùng. Nhận cả chuỗi số ("3"). Bỏ trống = []. */
export function positionList(args: ToolArgs, key: string): number[] {
  const v = args[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v)) throw new ToolInputError(`"${key}" phải là danh sách số, vd [1, 3]`);
  const out: number[] = [];
  for (const raw of v) {
    const n = typeof raw === "string" && /^\s*\d+\s*$/.test(raw) ? Number(raw) : raw;
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1 || n > DISCUSSION_STORIES_MAX) {
      throw new ToolInputError(`"${key}" chỉ nhận số US từ 1 đến ${DISCUSSION_STORIES_MAX}`);
    }
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

/** Mỗi US của save_discussion chỉ có title / story / acceptance / priority — key lạ → báo (model không tưởng đã lưu). */
export function assertStoryKeys(args: ToolArgs): void {
  const stories = args.stories;
  if (!Array.isArray(stories)) throw new ToolInputError(`"stories" phải là danh sách US`);
  stories.forEach((item, i) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw new ToolInputError(`US số ${i + 1} phải là object`);
    const unknown = Object.keys(item).filter((k) => !(DISCUSSION_STORY_KEYS as readonly string[]).includes(k));
    if (unknown.length > 0) throw new ToolInputError(`US số ${i + 1}: không nhận ${unknown.join(", ")} (chỉ ${DISCUSSION_STORY_KEYS.join(", ")})`);
  });
}
