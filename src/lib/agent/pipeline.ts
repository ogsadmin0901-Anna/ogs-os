// Dây chuyền PM-AI → DEV-AI → các agent kiểm (Review Code → UI/UX → Tester) (docs/agent-pipeline/README.md). THUẦN — dùng được cả
// server lẫn test.
// Trạng thái của 1 task trong dây chuyền = NHÃN `ai:*` của task (mỗi task đúng 1 nhãn trạng thái). Dùng nhãn thay vì
// thêm giá trị vào enum WorkItemStatus để không đụng schema / board / báo cáo đang chạy; người xem ngay trên QMS.

export const AI_LABEL_PREFIX = "ai:";

export const AI_STATES = {
  /** Người tạo task, chờ PM-AI nhận phân tích. */
  NEW: "ai:moi",
  /** PM-AI đang đọc code / viết spec. */
  ANALYZING: "ai:dang-phan-tich",
  /** PM-AI đã hỏi người liên quan, đợi trả lời. */
  NEEDS_CLARIFICATION: "ai:cho-lam-ro",
  /** Spec đã viết xong, đợi NGƯỜI duyệt (PM / chủ sản phẩm). */
  SPEC_REVIEW: "ai:cho-duyet-spec",
  /** Spec đã chốt (người duyệt, hoặc PM-AI tự chốt sau khi hỏi xong người đưa ra US) — DEV-AI được nhận code. */
  SPEC_READY: "ai:spec-san-sang",
  /** DEV-AI đang code. */
  CODING: "ai:dang-code",
  /** DEV-AI gặp câu hỏi chặn, đợi PM-AI trả lời. */
  DEV_BLOCKED: "ai:dev-cho-tra-loi",
  /** Đã có PR, đợi Agent Review Code đọc code. */
  REVIEW: "ai:cho-review",
  /** Review đạt, US có giao diện — đợi Agent UI/UX kiểm (Agent Review tự xét theo tên / spec US, server không ép). */
  UIUX: "ai:cho-uiux",
  /** Đợi Agent Tester kiểm (US không có giao diện đi thẳng từ review sang đây). */
  QA: "ai:cho-kiem-thu",
  /** Đã có PR, đợi người test. */
  TESTING: "ai:cho-test",
  /** US có nhánh: agent kiểm đã đạt, chờ PIC dự án (US ngoài dự án: người tạo US; hoặc admin) bấm "Duyệt code" / "Góp ý" — chỉ NGƯỜI rời bước này. */
  CODE_REVIEW: "ai:cho-duyet-code",
  /** PIC đã duyệt code — bộ chạy Dev gộp nhánh US vào nhánh dev của từng repo. */
  MERGING: "ai:dang-gop",
  /**
   * Việc đang ở 1 bước AGENT tự thêm của quy trình (khúc Kiểm & duyệt — docs/superpowers/specs/2026-11-20-workflow-flexible-steps-
   * design.md mục 3.3). Bước nào: cột `ai_step` (con trỏ). Bot của bước: Đạt → bước kế (POST /advance), Chưa đạt → ai:dang-code.
   */
  AGENT_STEP: "ai:cho-buoc-agent",
  /** Việc đang ở 1 bước NGƯỜI tự thêm (vd "Người test tay", "Deploy dev") — con trỏ `ai_step`. CHỈ người bấm Xong / Trả lại. */
  HUMAN_STEP: "ai:cho-nguoi",
  /** Đã gộp code (sau Duyệt code), hoặc người đưa ra US đã test đạt — xong (trạng thái việc = DONE). AI thôi theo dõi. */
  DONE: "ai:xong",
  /** AI bị kẹt / cần người can thiệp. */
  NEEDS_HUMAN: "ai:can-nguoi",
} as const;

export type AiState = (typeof AI_STATES)[keyof typeof AI_STATES];

export const AI_STATE_LIST: readonly AiState[] = Object.values(AI_STATES);

/** Tên + màu hiển thị của nhãn (màu hex — chip nhãn ghi thẳng vào style). */
export const AI_STATE_META: Record<AiState, { title: string; color: string }> = {
  "ai:moi": { title: "Mới — chờ PM-AI nhận", color: "#64748b" },
  "ai:dang-phan-tich": { title: "PM-AI đang phân tích", color: "#3b82f6" },
  "ai:cho-lam-ro": { title: "Chờ làm rõ (đã hỏi người)", color: "#f59e0b" },
  "ai:cho-duyet-spec": { title: "Chờ người duyệt spec", color: "#a855f7" },
  "ai:spec-san-sang": { title: "Spec sẵn sàng — DEV-AI nhận được", color: "#10b981" },
  "ai:dang-code": { title: "DEV-AI đang code", color: "#0ea5e9" },
  "ai:dev-cho-tra-loi": { title: "DEV-AI hỏi, chờ PM-AI trả lời", color: "#f97316" },
  "ai:cho-review": { title: "Chờ Agent Review Code", color: "#6366f1" },
  "ai:cho-uiux": { title: "Chờ Agent UI/UX kiểm giao diện", color: "#ec4899" },
  "ai:cho-kiem-thu": { title: "Chờ Agent Tester kiểm", color: "#84cc16" },
  "ai:cho-test": { title: "Đã có PR — chờ test", color: "#14b8a6" },
  "ai:cho-duyet-code": { title: "Chờ PIC duyệt code", color: "#0d9488" },
  "ai:dang-gop": { title: "Đang gộp code vào nhánh dev", color: "#0891b2" },
  "ai:cho-buoc-agent": { title: "Chờ agent làm bước tự thêm của quy trình", color: "#8b5cf6" },
  "ai:cho-nguoi": { title: "Chờ người làm bước của quy trình", color: "#d97706" },
  "ai:xong": { title: "Xong — đã gộp code / người xác nhận", color: "#22c55e" },
  "ai:can-nguoi": { title: "AI bị kẹt — cần người", color: "#ef4444" },
};

/** Cạnh được phép đi. Từ trạng thái nào cũng đi được tới NEEDS_HUMAN (bị kẹt). */
const TRANSITIONS: Record<AiState, readonly AiState[]> = {
  "ai:moi": ["ai:dang-phan-tich"],
  "ai:dang-phan-tich": ["ai:cho-lam-ro", "ai:cho-duyet-spec"],
  "ai:cho-lam-ro": ["ai:dang-phan-tich"],
  // Người duyệt → spec-san-sang (cần bình luận "DUYỆT SPEC" của NGƯỜI — xem hasHumanApproval); yêu cầu sửa → phân tích lại.
  "ai:cho-duyet-spec": ["ai:spec-san-sang", "ai:dang-phan-tich"],
  // Có người nêu thêm ý kiến sau khi spec đã chốt (trước khi DEV-AI bắt đầu) → PM-AI phân tích lại.
  "ai:spec-san-sang": ["ai:dang-code", "ai:dang-phan-tich"],
  // Có PR → qua các agent kiểm (ai:cho-review); space chưa có agent kiểm thì vẫn đi thẳng ai:cho-test như cũ.
  "ai:dang-code": ["ai:dev-cho-tra-loi", "ai:cho-review", "ai:cho-test"],
  "ai:dev-cho-tra-loi": ["ai:dang-code"],
  // Agent kiểm chưa đạt → trả về DEV-AI (ai:dang-code). US không có giao diện: review → kiểm thử (bỏ UI/UX).
  "ai:cho-review": ["ai:cho-uiux", "ai:cho-kiem-thu", "ai:dang-code"],
  "ai:cho-uiux": ["ai:cho-kiem-thu", "ai:dang-code"],
  // Tester đạt: US có nhánh / PR → chờ duyệt code; US không có thay đổi code → chờ test như cũ.
  "ai:cho-kiem-thu": ["ai:cho-test", "ai:dang-code", "ai:cho-duyet-code"],
  // Test lỗi → code lại. Test đạt (NGƯỜI xác nhận — xem transitionTask) → xong.
  "ai:cho-test": ["ai:dang-code", "ai:xong"],
  // CHỈ NGƯỜI (HUMAN_ONLY_EDGES): "Duyệt code" → đang gộp, "Góp ý" → code lại (src/actions/code-review.ts). Bot chỉ báo kẹt được.
  "ai:cho-duyet-code": ["ai:dang-gop", "ai:dang-code"],
  // Bộ chạy Dev gộp: thành công → xong; hỏng cần sửa code → code lại; nhánh dev bị khoá / cần người gộp tay → về chờ duyệt code.
  "ai:dang-gop": ["ai:xong", "ai:dang-code", "ai:cho-duyet-code"],
  // Bước agent tự thêm: Chưa đạt → Dev sửa. Đi tiếp CHỈ tới bước kế quy trình tính (workflowEdge — POST /advance).
  "ai:cho-buoc-agent": ["ai:dang-code"],
  // Bước người tự thêm: CHỈ NGƯỜI (isHumanOnlyEdge) — Trả lại về Dev (ai:dang-code) / PO sửa lại yêu cầu (ai:dev-cho-tra-loi: PO đọc
  // ghi chú của người, sửa yêu cầu rồi giao lại Dev như khi Dev hỏi); Xong → bước kế (src/actions/human-step.ts).
  "ai:cho-nguoi": ["ai:dang-code", "ai:dev-cho-tra-loi"],
  // Đã xong mà người báo lỗi mới → code lại.
  "ai:xong": ["ai:dang-code"],
  // Bị kẹt → làm tiếp từ bước phù hợp, CHỈ khi NGƯỜI đã bình luận sau lần bot báo kẹt (vd "làm tiếp", hoặc đã gỡ vướng) — transitionTask
  // bắt truyền approvalCommentId của bình luận đó (xem isHumanResumeComment). Trên giao diện không có chỗ đổi nhãn ai:*, nên đây là
  // đường duy nhất để US thoát khỏi "cần người".
  // Kẹt ở bước tự thêm → làm tiếp về đúng bước đó (con trỏ ai_step giữ từ lúc kẹt — server kiểm con trỏ còn trong quy trình).
  "ai:can-nguoi": ["ai:dang-phan-tich", "ai:spec-san-sang", "ai:dang-code", "ai:cho-test", "ai:cho-duyet-code", "ai:cho-nguoi", "ai:cho-buoc-agent"],
};

/** Bước kiểm được đi thẳng sang "Chờ duyệt code" khi việc bỏ qua Agent Tester (canTransition `skipTester`). */
export const SKIP_TESTER_FROM: readonly AiState[] = [AI_STATES.REVIEW, AI_STATES.UIUX];

/** Các bước được quay lại sau khi bị kẹt (NEEDS_HUMAN) — cần bình luận của NGƯỜI viết sau lần bot báo kẹt. */
export const RESUME_STATES: readonly AiState[] = TRANSITIONS["ai:can-nguoi"];

/**
 * Tên nhãn thuộc dây chuyền (`ai:*`) — người / bot KHÔNG được tự tạo hay gắn qua nhãn thường (vd gắn tay `ai:dang-gop` là bộ chạy gộp
 * code chưa ai duyệt). Bỏ khoảng trắng, không phân biệt hoa thường, gộp ký tự full-width (NFKC: "ＡＩ：" = "ai:").
 */
export function isAiLabelName(name: string): boolean {
  return name.normalize("NFKC").trim().toLowerCase().startsWith(AI_LABEL_PREFIX);
}

export function isAiState(name: string): name is AiState {
  return (AI_STATE_LIST as readonly string[]).includes(name);
}

/** Trạng thái hiện tại từ danh sách tên nhãn của task. Không có nhãn `ai:*` → null. Nhiều nhãn → cái "tiến xa" nhất. */
export function currentAiState(labelNames: readonly string[]): AiState | null {
  const found = AI_STATE_LIST.filter((s) => labelNames.includes(s));
  return found.length > 0 ? found[found.length - 1] : null;
}

/**
 * `from` null = task chưa có nhãn trạng thái (chỉ được vào NEEDS_HUMAN hoặc NEW).
 * `autoApproveSpec` (token được tự chốt spec): thêm cạnh ANALYZING → SPEC_READY, bỏ qua bước chờ người duyệt — dùng khi PM-AI đã hỏi
 * xong người đưa ra US và không còn câu chặn nào.
 * `directAssign` (luồng 2 — NGƯỜI giao thẳng US cho Agent Dev): thêm cạnh null → CODING. CHỈ server đặt, sau khi đã kiểm bot là người
 * làm, người giao là người thật, US không nằm trong plan dự án chưa duyệt (lib/agent/direct-assign.ts, transitionTask).
 * `adoptDiscovery` (Agent PO vừa đưa mục Discovery người quyết "Làm ngay" vào dự án — spec do PO viết, không duyệt lại): thêm cạnh
 * null → SPEC_READY. CHỈ server đặt, sau khi đã kiểm bot là Agent lên plan của dự án, mục đã nằm trong Epic của đúng dự án, plan đã
 * duyệt / chưa có plan (lib/agent/discovery.ts adoptTransitionAllowed).
 * `skipTester` (việc chọn "Bỏ qua" Agent Tester — cột runTester = false): thêm cạnh ai:cho-review → ai:cho-duyet-code và
 * ai:cho-uiux → ai:cho-duyet-code. CHỈ server đặt, từ cột của việc (lib/agent/run-checks.ts). Chạy UI/UX hay không server không ép.
 * `workflowEdge` (cạnh đi TỚI đúng bước kế quy trình hiệu lực của việc tính — lib/agent/workflow-model.ts workflowEdgeAllowed): mở đúng
 * cạnh `from` → `to` đang xét. CHỈ server đặt, sau khi đã tính quy trình của việc (lib/agent/workflow.ts). Cạnh đi tới SAI bước kế
 * server chặn trước khi hỏi hàm này (workflowEdge "wrong-order").
 */
export function canTransition(
  from: AiState | null,
  to: AiState,
  opts: { autoApproveSpec?: boolean; directAssign?: boolean; adoptDiscovery?: boolean; skipTester?: boolean; workflowEdge?: boolean } = {},
): boolean {
  if (to === AI_STATES.NEEDS_HUMAN) return from !== AI_STATES.NEEDS_HUMAN;
  if (opts.workflowEdge && from !== null && from !== to) return true;
  if (from === null) {
    return (
      to === AI_STATES.NEW ||
      (opts.directAssign === true && to === AI_STATES.CODING) ||
      (opts.adoptDiscovery === true && to === AI_STATES.SPEC_READY)
    );
  }
  if (opts.autoApproveSpec && from === AI_STATES.ANALYZING && to === AI_STATES.SPEC_READY) return true;
  if (opts.skipTester && to === AI_STATES.CODE_REVIEW && SKIP_TESTER_FROM.includes(from)) return true;
  return TRANSITIONS[from].includes(to);
}

/**
 * Cạnh chỉ NGƯỜI đi được (server action Duyệt code / Góp ý, người qua canApproveCode) — đường bot (/state, transitionTask) luôn 403,
 * kể cả bot ADMIN.
 */
export const HUMAN_ONLY_EDGES: readonly { from: AiState; to: AiState }[] = [
  { from: AI_STATES.CODE_REVIEW, to: AI_STATES.MERGING },
  { from: AI_STATES.CODE_REVIEW, to: AI_STATES.CODING },
];

/**
 * Bot (đường /state) có bị chặn đi `from` → `to` vì đây là việc của người không: mọi cạnh rời "Chờ duyệt code" / bước NGƯỜI tự thêm
 * (ai:cho-nguoi) trừ báo kẹt (gồm HUMAN_ONLY_EDGES và cả cạnh không tồn tại như → ai:xong — trả 403 thay vì 409 để bot biết là việc
 * của người).
 */
export function isHumanOnlyEdge(from: AiState | null, to: AiState): boolean {
  if (from !== AI_STATES.CODE_REVIEW && from !== AI_STATES.HUMAN_STEP) return false;
  return to !== from && to !== AI_STATES.NEEDS_HUMAN;
}

/**
 * Sang "Xong" phải kèm bình luận NGƯỜI xác nhận (approvalCommentId) — trừ khi đang gộp: người đã bấm Duyệt code rồi, bộ chạy Dev gộp
 * xong thì tự sang Xong (đang gộp chỉ tới được từ chờ duyệt code qua cạnh chỉ người).
 */
export function needsHumanDoneComment(from: AiState | null, to: AiState): boolean {
  return to === AI_STATES.DONE && from !== AI_STATES.MERGING;
}

/** Bước kẹt mà làm tiếp CHỈ được về "Chờ duyệt code": US đã qua vòng kiểm, đang chờ PIC duyệt / đang gộp. */
const CODE_APPROVAL_STUCK_STATES: readonly AiState[] = [AI_STATES.CODE_REVIEW, AI_STATES.MERGING];
/** Bước tự thêm của quy trình (con trỏ ai_step giữ lúc kẹt): làm tiếp CHỈ về đúng bước đó, hoặc lùi về Dev / PO. */
const POINTER_STUCK_STATES: readonly AiState[] = [AI_STATES.HUMAN_STEP, AI_STATES.AGENT_STEP];
const POINTER_RESUME_BACK: readonly AiState[] = [AI_STATES.CODING, AI_STATES.ANALYZING];

/**
 * "Cần người" làm tiếp (from = ai:can-nguoi): kẹt từ "Chờ duyệt code" / "Đang gộp" (`stuckFrom`, server ghi ở lịch sử việc) thì chỉ
 * quay về ai:cho-duyet-code — PIC duyệt / gộp lại. Đường cũ ai:cho-test → ai:xong sẽ Xong mà không ai duyệt code, không gộp nhánh.
 * Bước kẹt khác / không rõ (undefined) → không chặn ở đây. null = được đi.
 */
export function stuckResumeBlockReason(stuckFrom: AiState | null | undefined, to: AiState): string | null {
  // Kẹt ở bước tự thêm (bước người / bước agent): không được nhảy qua bước đó (vd làm tiếp thẳng sang Chờ test / Chờ duyệt code bỏ qua
  // người làm bước) — chỉ về lại đúng bước (server còn kiểm con trỏ) hoặc lùi về Dev / PO.
  if (stuckFrom != null && POINTER_STUCK_STATES.includes(stuckFrom)) {
    if (to === stuckFrom || to === AI_STATES.NEEDS_HUMAN || POINTER_RESUME_BACK.includes(to)) return null;
    return `Việc kẹt lúc "${AI_STATE_META[stuckFrom].title}" — chỉ làm tiếp về đúng bước đó (${stuckFrom}) hoặc trả về Dev (ai:dang-code) / PO (ai:dang-phan-tich)`;
  }
  if (stuckFrom == null || !CODE_APPROVAL_STUCK_STATES.includes(stuckFrom)) return null;
  if (to === AI_STATES.CODE_REVIEW || to === AI_STATES.NEEDS_HUMAN) return null;
  const title = AI_STATE_META[stuckFrom].title;
  return `US kẹt lúc "${title}" — chỉ làm tiếp về "Chờ PIC duyệt code" (ai:cho-duyet-code) để PIC duyệt / gộp code lại, không đi đường chờ test`;
}

/** Mã task "KEY-12" → { key: "KEY", number: 12 }. Không hợp lệ → null. */
export function parseTaskCode(code: string): { key: string; number: number } | null {
  const m = /^([A-Za-z][A-Za-z0-9]{0,9})-(\d{1,9})$/.exec(code.trim());
  return m ? { key: m[1].toUpperCase(), number: Number(m[2]) } : null;
}

/** Bình luận của NGƯỜI duyệt spec: có cụm "duyệt spec" (không phân biệt hoa thường / dấu cách thừa). */
export function isApprovalText(plainText: string): boolean {
  return /duy[eệ]t\s+spec/i.test(plainText.normalize("NFC"));
}
