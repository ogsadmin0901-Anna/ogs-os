import type { ReactNode } from "react";
import type { GoalStatus } from "@prisma/client";
import { GoalScoreDots, GoalStatusLozenge } from "@/components/goals/goal-ui";

// ──────────────────────────────────────────────────────────────────────────
// Trang tài liệu quy trình (static, server component). Mô tả ĐÚNG business
// đang chạy trong code: Space → Work Item, Sprint,
// Goal v2 (nhập tay kiểu Jira, gắn Epic, hiện trên Timeline),
// Test Case và Performance KPI.
// ──────────────────────────────────────────────────────────────────────────

function Arrow() {
  return (
    <svg width="20" height="12" viewBox="0 0 20 12" className="shrink-0 text-slate-300">
      <path d="M0 6h16M12 1l5 5-5 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Flow({ items }: { items: { label: string; bg: string }[] }) {
  return (
    <div className="flex flex-wrap items-center justify-center gap-1 py-3">
      {items.map((s, i) => (
        <div key={s.label} className="flex items-center gap-1">
          {i > 0 && <Arrow />}
          <div className={`flex h-9 items-center rounded-lg ${s.bg} px-3.5 text-[11px] font-bold text-white shadow-sm`}>{s.label}</div>
        </div>
      ))}
    </div>
  );
}

function Steps({ steps }: { steps: { n: string; title: string; desc: string }[] }) {
  return (
    <div className="space-y-2">
      {steps.map((s) => (
        <div key={s.n} className="flex gap-3 rounded-lg border border-slate-100 bg-slate-50/40 p-3">
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-600 text-[11px] font-bold text-white">{s.n}</div>
          <div>
            <p className="text-[13px] font-semibold text-slate-800">{s.title}</p>
            <p className="mt-0.5 text-[12px] text-slate-500">{s.desc}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200/60 bg-white p-6 shadow-sm">
      <h2 className="text-[16px] font-bold text-slate-900">{title}</h2>
      {subtitle ? <p className="mt-1 text-[12px] text-slate-500">{subtitle}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

// ── Goal v2 ──────────────────────────────────────────────────────────────

const GOAL_STATUS_ROWS: { status: GoalStatus; score: number | null; desc: string }[] = [
  { status: "PENDING", score: null, desc: "Chưa có cập nhật nào — goal/KR mới tạo luôn ở đây." },
  { status: "ON_TRACK", score: 8, desc: "Điểm 0.7–1.0: đúng tiến độ." },
  { status: "AT_RISK", score: 5, desc: "Điểm 0.4–0.6: có rủi ro, cần chú ý." },
  { status: "OFF_TRACK", score: 2, desc: "Điểm 0.1–0.3: chệch tiến độ, cần hành động." },
  { status: "DONE", score: 10, desc: "Chốt hoàn thành, giữ điểm cuối kỳ." },
  { status: "PAUSED", score: 3, desc: "Tạm dừng, giữ điểm gần nhất." },
  { status: "CANCELLED", score: null, desc: "Đã huỷ, không cần cập nhật nữa." },
];

const GOAL_UPDATE_STEPS = [
  { n: "1", title: "Chấm điểm", desc: "Bấm 1 trong 10 chấm (0.1 → 1.0) — trạng thái tự đi theo dải màu ở trên. Dùng được phím mũi tên." },
  { n: "2", title: "Hoặc chốt trạng thái", desc: "Menu ••• : Hoàn thành (Done), Tạm dừng (Paused), Huỷ (Cancelled) giữ điểm hiện tại; Bỏ chấm điểm (Pending) xoá điểm." },
  { n: "3", title: "Ngày mục tiêu", desc: "Đổi ngay trong update khi kế hoạch dời (không trước ngày bắt đầu). Lịch sử ghi “ngày cũ → ngày mới”." },
  { n: "4", title: "Viết tối đa 280 ký tự", desc: "Làm được gì, vướng gì, tiếp theo làm gì. Gõ /last rồi Enter (hoặc Tab) để chép update trước; Ctrl/⌘ + Enter để đăng." },
  { n: "5", title: "Đăng cập nhật", desc: "Goal/KR nhận ngay trạng thái, điểm và ngày mục tiêu mới; /goals và Home hiện lần cập nhật gần nhất. PIC goal được báo khi người khác (Admin, PIC KR) đăng." },
];

const GOAL_TOPICS: { title: string; desc: string }[] = [
  { title: "Key Results (KR)", desc: "Kết quả đo được của goal: tên, mô tả, PIC riêng, ngày bắt đầu → ngày mục tiêu. Mỗi KR có cập nhật riêng (popup KR: Cập nhật · Thông tin · Meeting review). Trạng thái KR không tự cộng lên goal — PIC goal tự đánh giá khi đăng update goal." },
  { title: "Goal cha – goal con", desc: "Cây goal trên /goals (VD: tầm nhìn năm → quý → tháng). Không tổng hợp: goal cha không tự tính từ goal con, mỗi goal tự cập nhật." },
  { title: "Gắn Epic", desc: "Chỉ Epic gắn được goal (Story/Task/Bug thì không). 1 epic gắn tối đa 1 goal; 1 goal có nhiều epic ở nhiều space. Gắn từ goal (tab Epic → Gắn epic, tìm theo tên hoặc mã như APP-12) hoặc từ epic (trường Goal trong panel epic, hay menu ••• → Gắn goal… trên Timeline). Số “x/y việc xong” chỉ để tham khảo." },
  { title: "Goal trên Timeline", desc: "Timeline của space có lane GOALS nằm ngang ngay dưới thanh tháng/tuần (như Sprints/Releases): mỗi goal có ≥ 1 epic của space là một thanh từ ngày bắt đầu → ngày mục tiêu, màu theo trạng thái. Rê chuột → tô sáng epic của goal; bấm → xem goal, “Chỉ xem epic của goal này”, tạo epic trong goal. Bật/tắt ở Tùy chọn → Hiện lane Goals; lọc được theo goal. Thanh goal không kéo/giãn — đổi ngày bằng cách đăng update ở trang goal." },
  { title: "Learnings · Risks · Decisions", desc: "Learnings: bài học nên lặp lại hoặc tránh (weekly log và báo cáo cũ đã chuyển vào đây). Risks: rủi ro có thể làm goal trượt — Đang mở / Đã xử lý. Decisions: quyết định quan trọng và lý do." },
  { title: "Họp & action plan", desc: "Tab Họp: meeting review (người dự, lý do trễ, blocker, ghi chú, kết luận, link Meet) và action item (người làm, hạn; OPEN → IN_PROGRESS → DONE / CANCELLED), gắn với cuộc họp hoặc thẳng vào goal. Người dự họp và người được giao việc được báo." },
  { title: "Thảo luận & file", desc: "Tab Thảo luận: bình luận (gõ @tên để nhắc; PIC goal được báo khi có bình luận mới) và file đính kèm của goal." },
];

const GOAL_PERMISSIONS: { what: string; who: string }[] = [
  { what: "Xem goal, KR, cập nhật, epic, Learnings/Risks/Decisions, họp", who: "Có quyền “Xem Goals” (mặc định mọi role)" },
  { what: "Tạo goal / goal con", who: "Có quyền “Tạo goal” (mặc định Admin, QA, Dev)" },
  { what: "Sửa goal (tên, mô tả, PIC, ngày, goal cha, sản phẩm…), thêm / xoá KR, đăng update goal", who: "Goal của mình: quyền “Sửa goal của mình” (mặc định mọi role). Goal của người khác: quyền “Sửa goal của người khác” (mặc định chỉ Admin)" },
  { what: "Sửa KR, đăng update KR, Meeting review của KR", who: "Ai sửa được goal, PIC của KR (có quyền “Sửa goal của mình”)" },
  { what: "Sửa chữ / xoá 1 update", who: "Người viết update (khi vẫn còn quyền đăng); quyền “Sửa goal của người khác”: mọi update" },
  { what: "Ghi Learnings / Risks / Decisions", who: "Ai sửa được goal, PIC của KR trong goal (có quyền “Sửa goal của mình”)" },
  { what: "Họp, action plan, file đính kèm", who: "Ai sửa được goal" },
  { what: "Gắn / gỡ epic", who: "Ai sửa được epic (epic của mình, hoặc quyền “Sửa việc của người khác” của space chứa epic)" },
  { what: "Bình luận", who: "Ai xem được goal" },
  { what: "Xoá goal", who: "Goal của mình: quyền “Xoá goal của mình”. Goal của người khác: quyền “Xoá goal của người khác” (mặc định chỉ Admin)" },
];

function GoalSection() {
  return (
    <Section
      title="Goal (OKR) — cập nhật tay kiểu Jira"
      subtitle="Goal là mục tiêu cấp công ty, không thuộc Space. Trạng thái, điểm và ngày mục tiêu do người phụ trách (PIC) tự đăng qua cập nhật — hệ thống không tự tính từ work item hay số liệu nào."
    >
      <h3 className="mb-2 text-[13px] font-semibold text-slate-800">Trạng thái &amp; điểm</h3>
      <ul className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        {GOAL_STATUS_ROWS.map((r) => (
          <li key={r.status} className="flex items-center gap-2">
            <GoalStatusLozenge status={r.status} score={r.score} className="shrink-0" />
            <span className="text-[12px] text-slate-600">{r.desc}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-slate-600">
        <GoalScoreDots status="ON_TRACK" score={7} />
        <span>10 chấm = điểm 0.1 → 1.0 (ví dụ 7 chấm = 0.7, On track).</span>
      </p>

      <h3 className="mb-2 mt-6 text-[13px] font-semibold text-slate-800">Đăng cập nhật (tab Cập nhật của goal hoặc của KR)</h3>
      <Steps steps={GOAL_UPDATE_STEPS} />
      <p className="mt-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[12px] leading-relaxed text-slate-600">
        <strong className="text-slate-800">Lịch sử cập nhật:</strong> mỗi update hiện trạng thái trước → sau (VD 0.5 AT RISK → 0.7 ON TRACK).
        Người viết (khi vẫn còn quyền đăng) hoặc người có quyền “Sửa goal của người khác” được sửa chữ (ghi “đã sửa”) hoặc xoá. Xoá update <strong>mới nhất</strong> thì goal/KR quay về trạng thái,
        điểm và ngày mục tiêu của update trước (không còn update nào → Pending). Muốn đổi trạng thái thì đăng update mới.
      </p>

      <div className="mt-6 grid gap-3 md:grid-cols-2">
        {GOAL_TOPICS.map((t, i) => (
          <div
            key={t.title}
            className={`rounded-lg border border-slate-200 p-4 ${i === GOAL_TOPICS.length - 1 && GOAL_TOPICS.length % 2 === 1 ? "md:col-span-2" : ""}`}
          >
            <p className="text-[13px] font-semibold text-slate-800">{t.title}</p>
            <p className="mt-1 text-[12px] leading-relaxed text-slate-600">{t.desc}</p>
          </div>
        ))}
      </div>

      <h3 className="mb-2 mt-6 text-[13px] font-semibold text-slate-800">Ai làm được gì</h3>
      {/* Mobile: mỗi việc 1 khối (việc → ai); từ sm: 2 cột như bảng. */}
      <div className="overflow-hidden rounded-lg border border-slate-200 text-[12.5px]">
        <div aria-hidden className="hidden grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-4 bg-slate-50 px-4 py-2.5 font-semibold text-slate-600 sm:grid">
          <span>Việc</span>
          <span>Ai làm được</span>
        </div>
        <dl className="divide-y divide-slate-100 sm:border-t sm:border-slate-100">
          {GOAL_PERMISSIONS.map((r) => (
            <div key={r.what} className="px-4 py-2.5 sm:grid sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] sm:gap-4">
              <dt className="font-medium text-slate-800 sm:font-normal">{r.what}</dt>
              <dd className="mt-0.5 text-slate-600 sm:mt-0">{r.who}</dd>
            </div>
          ))}
        </dl>
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-slate-500">
        Goal “của mình” = bạn là PIC hoặc người tạo goal (goal con xét PIC / người tạo của chính nó). Quyền cấp ở trang Roles.
        Không có gì tự tính: trạng thái, điểm và ngày mục tiêu của goal/KR chỉ đổi khi có người đăng cập nhật.
      </p>
    </Section>
  );
}

export default function WorkflowPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-8 animate-fade-in pb-12">
      {/* Header */}
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">Workflow &amp; QMS Process</h1>
        <p className="mt-1 text-[14px] text-slate-500">Quality Management System — Quy trình làm việc thực tế của hệ thống</p>
      </header>

      {/* Overview */}
      <div className="rounded-xl border border-slate-200 bg-slate-50 p-6">
        <h2 className="mb-3 text-[16px] font-bold text-slate-900">Tổng quan</h2>
        <p className="text-[13px] leading-relaxed text-slate-600">
          Đơn vị tổ chức cao nhất là <strong className="text-slate-900">Space</strong> (quản lý dự án theo sprint).
          Bên trong Space là <strong className="text-slate-900">Work Item</strong> và <strong className="text-slate-900">Sprint</strong>.
          {" "}<strong className="text-slate-900">Goal</strong> là mục tiêu cấp công ty (không thuộc Space): PIC tự đăng cập nhật kiểu Jira,
          goal nối với công việc qua <strong className="text-slate-900">Epic</strong> và hiện trên Timeline của space có epic gắn vào.
          Performance của dev được chấm tự động theo tháng từ bug.
        </p>
      </div>

      {/* Work Item Types */}
      <Section
        title="Work Item Types"
        subtitle="Type là dữ liệu tuỳ biến theo từng Space (thêm/sửa/xoá được) — KHÔNG phải enum cứng. Mặc định: Story/Task/Bug. Epic là type thêm tay khi cần phân cấp."
      >
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {[
            { type: "Epic", icon: "🗂", badge: "bg-purple-100 text-purple-700", desc: "Khối lớn, có start/end date, chứa nhiều Story (parent → children). Gắn được với tối đa 1 Goal." },
            { type: "Story", icon: "📖", badge: "bg-green-100 text-green-700", desc: "User Story — tính năng từ góc nhìn user." },
            { type: "Task", icon: "☑", badge: "bg-blue-100 text-blue-700", desc: "Công việc kỹ thuật, refactor, setup." },
            { type: "Bug", icon: "🐛", badge: "bg-red-100 text-red-700", desc: "Lỗi cần fix — tự sinh bản ghi Bug (Severity, Env, Root Cause)." },
            { type: "Subtask", icon: "◆", badge: "bg-sky-100 text-sky-700", desc: "Việc con thuộc Story/Task/Bug." },
          ].map((t) => (
            <div key={t.type} className="rounded-xl border border-slate-200 bg-white p-4">
              <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${t.badge}`}>
                <span>{t.icon}</span> {t.type}
              </span>
              <p className="mt-2 text-[12px] text-slate-600">{t.desc}</p>
            </div>
          ))}
        </div>
        <p className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3 text-[12px] text-slate-600">
          <strong>Lưu ý:</strong> dù type tuỳ biến, <strong>status thực sự</strong> của mọi work item luôn là 1 trong 3 giá trị cố định
          {" "}<code className="rounded bg-slate-200 px-1 text-[11px]">TODO</code> / <code className="rounded bg-slate-200 px-1 text-[11px]">IN_PROGRESS</code> / <code className="rounded bg-slate-200 px-1 text-[11px]">DONE</code>.
          Trường <em>workflowStatuses</em> của type chỉ là nhãn mô tả, không thay đổi status lưu trong DB.
        </p>
      </Section>

      {/* Work Item Workflow */}
      <Section title="Work Item Workflow" subtitle="Status cố định 3 trạng thái, áp dụng cho mọi type.">
        <Flow items={[
          { label: "TODO", bg: "bg-slate-500" },
          { label: "IN PROGRESS", bg: "bg-blue-500" },
          { label: "DONE", bg: "bg-green-500" },
        ]} />

        <Steps steps={[
          { n: "1", title: "Tạo Work Item", desc: "Từ Backlog, chọn type. Type có tên chứa 'bug' (không phân biệt hoa/thường) sẽ tự tạo bản ghi Bug kèm (Environment BETA, Severity MAJOR, status NEW)." },
          { n: "2", title: "Assign & Plan", desc: "Gán PIC, set priority (Critical/High/Medium/Low), estimate. Kéo vào Sprint hoặc giữ ở Backlog." },
          { n: "3", title: "Dev xử lý", desc: "TODO → IN PROGRESS. Tạo subtask, cập nhật estimate/points. Mỗi thay đổi status/priority/assignee… được ghi log (TaskActivity)." },
          { n: "4", title: "Hoàn thành", desc: "→ DONE. Bug được đồng bộ trạng thái: TODO→NEW, IN_PROGRESS→IN_PROGRESS, DONE→RESOLVED (kèm người & thời điểm resolve)." },
          { n: "5", title: "QA Verify (Bug)", desc: "QA kiểm tra. OK → giữ DONE. Bug đã resolve không cần thêm bước." },
        ]} />

      </Section>

      {/* Bug fields */}
      <Section title="Bug Work Item — Các trường đặc biệt" subtitle="Tạo work item type 'Bug' sẽ tự sinh bản ghi Bug liên kết.">
        <div className="overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-slate-50">
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Trường</th>
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Giá trị</th>
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {[
                { field: "Environment", values: "BETA / PRODUCTION", note: "Mặc định BETA khi tự sinh. Bug PRODUCTION bị trừ KPI nặng hơn." },
                { field: "Severity", values: "CRITICAL / MAJOR / MINOR", note: "Mặc định MAJOR. Quyết định mức trừ KPI." },
                { field: "Product", values: "Chọn từ danh sách", note: "Tuỳ chọn — để lọc KPI theo sản phẩm." },
                { field: "Root Cause", values: "Mô tả nguyên nhân", note: "Điền khi xử lý / resolve." },
                { field: "Solution", values: "Mô tả cách fix", note: "Điền khi xử lý / resolve." },
                { field: "Expected Solve Date", values: "Ngày dự kiến fix xong", note: "Theo dõi tiến độ xử lý." },
              ].map((row) => (
                <tr key={row.field} className="border-t border-slate-100">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{row.field}</td>
                  <td className="px-4 py-2.5 text-slate-600">{row.values}</td>
                  <td className="px-4 py-2.5 text-slate-500">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      {/* Performance KPI */}
      <Section
        title="Performance KPI (Quality Score)"
        subtitle="Chấm tự động cho từng dev theo từng tháng, dựa trên các Bug được assign. Chỉ user role DEV được tính; không có bug → 100%."
      >
        <div className="mb-5 rounded-lg bg-slate-900 px-5 py-3 font-mono text-[14px] text-green-400">
          Quality % = MAX(0, 100 − Penalty)
        </div>

        <div className="overflow-hidden rounded-lg border border-slate-200">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="bg-slate-50">
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Tiêu chí</th>
                <th className="px-4 py-2.5 text-center font-semibold text-slate-600">Điểm trừ</th>
                <th className="px-4 py-2.5 text-left font-semibold text-slate-600">Ghi chú</th>
              </tr>
            </thead>
            <tbody>
              {[
                { criteria: "Bug Critical", penalty: "× 12", note: "Bug nghiêm trọng nhất, ảnh hưởng hệ thống" },
                { criteria: "Bug Major", penalty: "× 5", note: "Bug ảnh hưởng chức năng chính" },
                { criteria: "Bug Minor", penalty: "× 2", note: "Bug nhỏ, UI/UX" },
                { criteria: "Bug Production", penalty: "× 5", note: "Bug trên môi trường Production" },
              ].map((row, i) => (
                <tr key={row.criteria} className={`border-t border-slate-100 ${i >= 3 ? "bg-red-50/40" : ""}`}>
                  <td className="px-4 py-2.5 font-medium text-slate-800">{row.criteria}</td>
                  <td className="px-4 py-2.5 text-center font-bold text-red-600">{row.penalty}</td>
                  <td className="px-4 py-2.5 text-slate-500">{row.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4">
          <p className="text-[12px] font-medium text-slate-700">
            <strong>Ví dụ:</strong> Dev có 1 bug Critical trên Production = 12 + 5 ={" "}
            <strong className="text-red-600">17 điểm trừ</strong> → Quality = 83%
          </p>
          <p className="mt-1.5 text-[11px] text-slate-500">Các mức trừ cộng dồn độc lập cho mỗi bug đủ điều kiện (có người gán + tạo trong tháng, mốc tháng tính theo UTC); chỉ user role DEV được chấm.</p>
        </div>
      </Section>

      {/* Sprint Workflow */}
      <Section title="Sprint Workflow (SCRUM)" subtitle="Sprint thuộc về Space SCRUM, gom các work item để chạy theo chu kỳ.">
        <Flow items={[
          { label: "PLANNING", bg: "bg-slate-500" },
          { label: "ACTIVE", bg: "bg-blue-500" },
          { label: "COMPLETED", bg: "bg-green-500" },
        ]} />

        <Steps steps={[
          { n: "1", title: "Tạo Sprint (PLANNING)", desc: "Đặt tên, goal, ngày dự kiến. Kéo work item từ Backlog vào sprint." },
          { n: "2", title: "Bắt đầu (Start → ACTIVE)", desc: "Đóng dấu startDate = hiện tại. Mỗi Space chỉ được 1 sprint ACTIVE — phải complete sprint cũ trước." },
          { n: "3", title: "Chạy & theo dõi", desc: "Burndown dựng từ event status→DONE THẬT (không nội suy). Velocity = committed vs completed points." },
          { n: "4", title: "Kết thúc (Complete → COMPLETED)", desc: "Chốt snapshot committed = Σ points toàn sprint, completed = Σ points việc DONE (bất biến). Việc chưa DONE dời sang sprint kế hoặc về Backlog. endDate = hiện tại." },
        ]} />

        <div className="mt-4 rounded-lg border border-blue-200 bg-blue-50/60 p-3 text-[12px] text-blue-900">
          <strong>Velocity bất biến:</strong> committed/completed được chốt (snapshot) lúc complete sprint. Sprint ACTIVE/PLANNING tính live từ item hiện tại; COMPLETED không tính lại dù sau này sửa item — lịch sử velocity không sai.
        </div>
      </Section>

      {/* Goal v2 */}
      <GoalSection />

      {/* Test Case Workflow */}
      <Section title="Test Case Workflow" subtitle="Quản lý test case + các vòng test (round).">
        <Flow items={[
          { label: "PENDING", bg: "bg-amber-500" },
          { label: "Upload Excel", bg: "bg-slate-500" },
          { label: "Test Round", bg: "bg-blue-500" },
          { label: "DONE", bg: "bg-green-500" },
        ]} />

        <div className="mb-6 flex flex-wrap items-center justify-center gap-1.5">
          <span className="text-[11px] text-slate-500">Round Fail:</span>
          <div className="flex h-7 items-center rounded bg-red-500 px-2.5 text-[10px] font-bold text-white">FAIL</div>
          <Arrow />
          <div className="flex h-7 items-center rounded bg-red-500 px-2.5 text-[10px] font-bold text-white">ROLLBACK</div>
          <span className="text-[10px] text-slate-500">(tự động)</span>
        </div>

        <Steps steps={[
          { n: "1", title: "Tạo Test Case", desc: "Nhập title, description, chọn product, assign PIC. Mặc định status PENDING." },
          { n: "2", title: "Upload file Excel", desc: "Bắt buộc có file Excel mới được chạy round VÀ mới được chuyển DONE/ROLLBACK." },
          { n: "3", title: "Chạy Test Round", desc: "Round đánh số tăng dần từ 1. Kết quả: Pass hoặc Fail." },
          { n: "4", title: "Auto cập nhật status", desc: "Round Pass → test case DONE. Round Fail → test case ROLLBACK." },
        ]} />
      </Section>
    </div>
  );
}
