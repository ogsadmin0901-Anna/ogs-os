import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

// Guard an href against javascript:/data: XSS — allow only http(s) or relative URLs.
export function safeHttpUrl(url: string | null | undefined): string {
  if (!url) return "#";
  return /^(https?:\/\/|\/)/i.test(url) ? url : "#";
}

// True for absolute http(s) URLs (external links) — these need window.open,
// not the Next.js router which only handles in-app paths.
export function isAbsoluteUrl(url: string | null | undefined): boolean {
  return !!url && /^https?:\/\//i.test(url);
}

// Calculate epic progress: % of child work items DONE
export function calculateEpicProgress(workItems: { status: string }[] | undefined | null) {
  if (!workItems || workItems.length === 0) return 0;
  const done = workItems.filter((w) => w.status === "DONE").length;
  return Math.round((done / workItems.length) * 100);
}
