"use client";

import { useCallback, useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { isRealtimeLeader } from "@/lib/realtime-client";
import { getTabPresence } from "@/lib/tab-presence";
import {
  canPlayNotifySound,
  closeDesktopNotification,
  getDesktopPermission,
  playNotifySound,
  showDesktopNotification,
} from "@/lib/desktop-notify";
import { loadDesktopNotifySettings } from "@/lib/desktop-notify-settings";
import {
  buildChatPopup,
  buildSystemPopup,
  chatChannelIdFromPath,
  chatNotifyReason,
  chatNotifyTag,
  coalesce,
  dropCoalesce,
  type CoalesceState,
  type DesktopNotifySettings,
  type DesktopPopup,
} from "@/lib/desktop-notify-rules";
import type { NewMessageEvent, NotificationNewEvent, RealtimeEvent } from "@/lib/realtime-events";
import { useTranslations } from "next-intl";

/**
 * DesktopNotifier — turns realtime events into OS popups (browser Notification
 * API, no service worker). Mounted once per tab in the dashboard shell; renders nothing.
 *
 *   - EXACTLY ONE tab per browser shows each popup: the realtime stream leader
 *     (isRealtimeLeader). The other tabs receive the same event over the bus and ignore it.
 *   - Every tab publishes what it is looking at (tab-presence: channel + visible
 *     & focused); the leader skips a chat popup when that channel is open in an
 *     active tab — its own or another one — and closes the channel's popup once
 *     it gets opened anywhere.
 *   - Rules / text / coalescing: src/lib/desktop-notify-rules.ts. Preferences are
 *     per device (localStorage), read at every event so changes apply at once in every tab.
 *   - Click → focus this (leader) tab and navigate it client-side.
 */

interface DesktopNotifierProps {
  currentUserId: string;
  currentUserName: string | null;
}

/** Events already shown (a leader hand-over could deliver one twice). */
const SEEN_MAX = 200;

const isTabActive = () => document.visibilityState === "visible" && document.hasFocus();

export function DesktopNotifier({ currentUserId, currentUserName }: DesktopNotifierProps) {
  const t = useTranslations("components.notifications.desktopNotifier");
  const router = useRouter();
  const pathname = usePathname();
  const activeChannelId = chatChannelIdFromPath(pathname);
  const coalesceRef = useRef<CoalesceState>({});
  const seenRef = useRef<Set<string>>(new Set());

  // Publish this tab's view (channel + visible & focused) to the other tabs.
  useEffect(() => {
    const presence = getTabPresence(currentUserId);
    const update = () => presence.setLocal({ channelId: activeChannelId, active: isTabActive() });
    update();
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, [currentUserId, activeChannelId]);

  // A channel got opened (any tab) → its popup is read: close it, start a fresh burst next time.
  useEffect(() => {
    return getTabPresence(currentUserId).onChannelActive((channelId) => {
      const tag = chatNotifyTag(channelId);
      closeDesktopNotification(tag);
      coalesceRef.current = dropCoalesce(coalesceRef.current, tag);
    });
  }, [currentUserId]);

  const firstSighting = useCallback((key: string) => {
    const seen = seenRef.current;
    if (seen.has(key)) return false;
    seen.add(key);
    if (seen.size > SEEN_MAX) seen.delete(seen.values().next().value as string);
    return true;
  }, []);

  const present = useCallback(
    (popup: DesktopPopup, settings: DesktopNotifySettings) => {
      // Our soft ping replaces the OS sound when this tab may play audio; otherwise let the OS chime.
      const ping = settings.sound && canPlayNotifySound();
      const shown = showDesktopNotification({
        ...popup,
        silent: ping || !settings.sound,
        onNavigate: (url) => router.push(url),
      });
      if (shown && ping) playNotifySound();
    },
    [router],
  );

  const onChatMessage = useCallback(
    (event: NewMessageEvent, settings: DesktopNotifySettings) => {
      const presence = getTabPresence(currentUserId);
      const reason = chatNotifyReason(
        {
          authorId: event.author.id,
          channelType: event.channelType,
          isMember: event.isMember,
          parentId: event.parentId,
          content: event.content,
          threadUserIds: event.threadUserIds,
        },
        { userId: currentUserId, name: currentUserName },
        settings,
        presence.isChannelActive(event.channelId),
      );
      if (!reason || !firstSighting(`m:${event.messageId}`)) return;
      const tag = chatNotifyTag(event.channelId);
      const authorName = event.author.name?.trim() || t("nguoiDung");
      const next = coalesce(coalesceRef.current, tag, authorName, Date.now());
      coalesceRef.current = next.state;
      present(
        buildChatPopup({
          channelId: event.channelId,
          channelName: event.channelName,
          channelType: event.channelType,
          content: event.content,
          attachments: event.attachments,
          author: event.author,
          reason,
          slot: next.slot,
        }),
        settings,
      );
    },
    [currentUserId, currentUserName, firstSighting, present, t],
  );

  const onSystemNotification = useCallback(
    (event: NotificationNewEvent, settings: DesktopNotifySettings) => {
      if (!settings.enabled || !settings.system) return;
      if (!firstSighting(`n:${event.notificationId}`)) return;
      present(buildSystemPopup(event), settings);
    },
    [firstSighting, present],
  );

  const onEvent = useCallback(
    (event: RealtimeEvent) => {
      if (event.type !== "new_message" && event.type !== "notification_new") return;
      if (!isRealtimeLeader(currentUserId) || getDesktopPermission() !== "granted") return;
      const settings = loadDesktopNotifySettings(currentUserId);
      if (!settings.enabled) return;
      if (event.type === "new_message") onChatMessage(event, settings);
      else onSystemNotification(event, settings);
    },
    [currentUserId, onChatMessage, onSystemNotification],
  );
  useRealtimeEvents(onEvent, currentUserId);

  return null;
}
