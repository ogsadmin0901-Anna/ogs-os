import type { ReactNode } from "react";
import { UserAvatar } from "@/components/ui/user-avatar";
import { avatarColor } from "@/components/goals/goal-ui";
import { AGENT_GROUP, OPTION_GROUP_DIVIDER_CLASS, OPTION_GROUP_HEADER_CLASS, withAgentGroup, type MaybeAgent } from "@/lib/people-options";

// Avatar cho mọi menu chọn / lọc NGƯỜI (CustomSelect, MultiSelectMenu, dropdown tự dựng) — kiểu Jira: ảnh / initials 20px trước tên.

/** Người tối thiểu để vẽ avatar trong menu. */
export interface PersonOptionSource {
  id: string;
  name: string;
  avatarUrl?: string | null;
}

/**
 * Avatar 20px trong dòng menu. Thuần trang trí (aria-hidden) → tên truy cập của option / nút vẫn chỉ là tên người,
 * dùng thẳng được trong dropdown tự dựng.
 */
export function OptionAvatar({ name, avatarUrl, className = "h-5 w-5 text-[8px]" }: { name: string; avatarUrl?: string | null; className?: string }) {
  return (
    <span aria-hidden className="flex shrink-0">
      <UserAvatar
        name={name}
        avatarUrl={avatarUrl}
        className={`flex items-center justify-center rounded-full font-bold text-white ${avatarColor(name)} ${className}`}
      />
    </span>
  );
}

/** Vòng nét đứt cho lựa chọn "Chưa gán" — cùng cỡ OptionAvatar để tên các dòng thẳng hàng. */
export function EmptyOptionAvatar({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <span aria-hidden className={`flex shrink-0 items-center justify-center rounded-full border border-dashed border-slate-400 bg-white text-slate-500 ${className}`}>
      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0116 0v1" /></svg>
    </span>
  );
}

/**
 * Option chọn người kèm avatar (`leading`) cho CustomSelect / MultiSelectMenu. `label` mặc định là tên — tên truy cập
 * của option không đổi (avatar nằm trong vùng aria-hidden).
 */
export function personOption(person: PersonOptionSource, label: string = person.name): { value: string; label: string; leading: ReactNode } {
  return { value: person.id, label, leading: <OptionAvatar name={person.name} avatarUrl={person.avatarUrl} /> };
}

/**
 * Lựa chọn ô chọn NGƯỜI LÀM / PIC (owner 2026-11-09): người thật kèm avatar, rồi bot AI (`isAgent`) ở nhóm "Agent" riêng phía
 * dưới (CustomSelect vẽ tiêu đề nhóm). Ô chọn người khác (người tạo, người mang lead…) dùng humansOnly (src/lib/people-options.ts).
 */
export function personOptions(people: readonly (PersonOptionSource & MaybeAgent)[]): { value: string; label: string; leading: ReactNode; group?: string }[] {
  return withAgentGroup(people, (person) => personOption(person));
}

/**
 * Tiêu đề nhóm "Agent" cho dropdown tự dựng (không phải CustomSelect) — cùng kiểu với tiêu đề nhóm của CustomSelect, không bấm
 * được. `divided` = có vạch ngăn với người thật phía trên.
 */
export function AgentGroupHeader({ divided = true, as: Tag = "div" }: { divided?: boolean; as?: "div" | "li" }) {
  return (
    <Tag role="presentation" className={`${OPTION_GROUP_HEADER_CLASS} ${divided ? OPTION_GROUP_DIVIDER_CLASS : ""}`}>
      {AGENT_GROUP}
    </Tag>
  );
}
