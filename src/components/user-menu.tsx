"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { ROLE_COLOR } from "@/lib/constants";
import { UserAvatar } from "@/components/ui/user-avatar";

interface UserMenuProps {
  userName: string;
  avatarUrl?: string | null;
  userRole: string;
  signOutAction: () => Promise<void>;
}

// Avatar tài khoản — đặt ở góc trên-phải (topbar). Dropdown mở xuống dưới.
export function UserMenu({ userName, avatarUrl, userRole, signOutAction }: UserMenuProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center rounded-full ring-2 ring-transparent transition-shadow hover:ring-slate-200"
        title={userName}
        aria-label={`Tài khoản: ${userName}`}
        aria-expanded={open}
      >
        <UserAvatar
          name={userName}
          avatarUrl={avatarUrl}
          className="h-8 w-8 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-[11px] font-bold text-white shadow-sm ring-1 ring-white/20"
        />
      </button>

      {open && (
        <div className="absolute right-0 top-full z-50 mt-2 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center gap-2.5 border-b border-slate-100 px-3 py-2.5">
            <UserAvatar
              name={userName}
              avatarUrl={avatarUrl}
              className="h-9 w-9 rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-[12px] font-bold text-white"
            />
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold text-slate-800">{userName}</div>
              <span className={`mt-1 inline-flex items-center rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${ROLE_COLOR[userRole] ?? "bg-slate-100 text-slate-600"}`}>
                {userRole}
              </span>
            </div>
          </div>
          <Link
            href="/profile"
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2 px-3 py-2 text-[12px] font-medium text-slate-600 transition-colors hover:bg-slate-50"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            Profile
          </Link>
          <form action={signOutAction}>
            <button
              type="submit"
              className="flex w-full items-center gap-2 px-3 py-2.5 text-[12px] font-medium text-red-500 transition-colors hover:bg-red-50"
            >
              <svg width="14" height="14" viewBox="0 0 15 15" fill="none">
                <path d="M3 1.5C3 1.22386 3.22386 1 3.5 1H7V2H4V13H7V14H3.5C3.22386 14 3 13.7761 3 13.5V1.5ZM10.3536 4.64645L13.3536 7.64645C13.5488 7.84171 13.5488 8.15829 13.3536 8.35355L10.3536 11.3536L9.64645 10.6464L11.7929 8.5H5V7.5H11.7929L9.64645 5.35355L10.3536 4.64645Z" fill="currentColor" />
              </svg>
              Sign out
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
