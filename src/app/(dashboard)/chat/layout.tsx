/**
 * Full-bleed, full-height shell for the chat surface.
 *
 * The parent dashboard layout wraps every page in:
 *   <main className="flex-1 overflow-auto pb-16 md:pb-0">
 *     <div className="mx-auto max-w-7xl p-4 md:p-8">
 *       <Breadcrumb />
 *       {children}
 *
 * That centered, padded, max-width container breaks the chat's full-height
 * flex layout (the message list relies on a bounded-height flex parent so its
 * own `flex-1 overflow-y-auto` can scroll). Here we cancel the parent padding
 * and max-width with negative margins + full width, and give children a fixed
 * height equal to the viewport minus the 3.5rem (h-14) top bar — and, below md,
 * minus the 4rem `pb-16` that keeps content clear of the fixed bottom nav
 * (otherwise the composer sits under the nav on phones).
 *
 * The breadcrumb is hidden on /chat (see breadcrumb.tsx), so the negative top
 * margin only needs to cancel the container padding — no breadcrumb to pull
 * over. Padding to cancel: p-4 (1rem) on mobile, md:p-8 (2rem) on desktop.
 */
export default function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="-mx-4 -mb-4 -mt-4 flex h-[calc(100vh-7.5rem)] min-h-0 md:h-[calc(100vh-3.5rem)] w-[calc(100%+2rem)] overflow-hidden bg-white md:-mx-8 md:-mb-8 md:-mt-8 md:w-[calc(100%+4rem)]">
      {children}
    </div>
  );
}
