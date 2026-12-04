"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { resolveMapsLink, searchAddress, type AddressHit } from "@/actions/crm-customer-profile";
import { BTN_DANGER_GHOST, BTN_PRIMARY, BTN_SECONDARY, GoalModal, MODAL_INPUT, ModalField } from "@/components/goals/goal-modal";
import { formatLatLng, isShortMapsLink, parseLocation, type LatLng } from "@/lib/crm/customer-profile";
import { actionErrorMessage } from "@/lib/action-error";

// Popup chọn vị trí khách hàng: bấm / kéo ghim trên bản đồ · dán link Google Maps (kể cả link rút gọn maps.app.goo.gl) hoặc
// toạ độ "lat, lng" · "Vị trí của tôi" (GPS trình duyệt — tiện khi sale đang đứng tại chỗ khách).

const CustomerMap = dynamic(() => import("@/components/crm/customer-map").then((m) => m.CustomerMap), {
  ssr: false,
  loading: () => <div className="h-[360px] w-full animate-pulse rounded-lg bg-slate-100" />,
});

export function LocationDialog({ title, initial, defaultAddress, onSave, onClose }: {
  title: string;
  initial: LatLng | null;
  /** Địa chỉ đã có của khách — điền sẵn vào ô tìm. */
  defaultAddress?: string | null;
  onSave: (value: LatLng | null) => Promise<void>;
  onClose: () => void;
}) {
  const [value, setValue] = useState<LatLng | null>(initial);
  const [paste, setPaste] = useState(initial ? "" : (defaultAddress ?? ""));
  const [hits, setHits] = useState<AddressHit[]>([]);
  const [hint, setHint] = useState<string | null>(null);
  const [busy, setBusy] = useState<"resolve" | "search" | "gps" | "save" | null>(null);

  async function applyPaste() {
    const text = paste.trim();
    if (!text) return;
    setHits([]);
    const direct = parseLocation(text, value);
    if (direct) {
      setValue(direct);
      setHint(null);
      return;
    }
    if (!isShortMapsLink(text)) {
      // Không phải link / toạ độ / Plus Code → coi là địa chỉ chữ, tìm trên OpenStreetMap.
      setBusy("search");
      try {
        const found = await searchAddress(text);
        if (found.length === 0) setHint("Không tìm thấy địa chỉ này — thử bỏ số nhà, ghi ngắn hơn (đường, phường, tỉnh), hoặc bấm trực tiếp lên bản đồ.");
        else {
          setHint(null);
          setHits(found);
          setValue({ lat: found[0].lat, lng: found[0].lng });
        }
      } catch (err) {
        setHint(actionErrorMessage(err, "Không tìm được địa chỉ"));
      } finally {
        setBusy(null);
      }
      return;
    }
    setBusy("resolve");
    try {
      const hit = await resolveMapsLink(text);
      if (hit) {
        setValue(hit);
        setHint(null);
      } else setHint("Link rút gọn không chứa toạ độ — mở link, bấm giữ vào điểm trên Google Maps rồi chép toạ độ.");
    } catch (err) {
      setHint(actionErrorMessage(err, "Không đọc được link"));
    } finally {
      setBusy(null);
    }
  }

  function useGps() {
    if (!navigator.geolocation) return setHint("Trình duyệt không hỗ trợ định vị.");
    setBusy("gps");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setValue({ lat: Math.round(pos.coords.latitude * 1e6) / 1e6, lng: Math.round(pos.coords.longitude * 1e6) / 1e6 });
        setHint(null);
        setBusy(null);
      },
      () => {
        setHint("Không lấy được vị trí hiện tại (chưa cho phép định vị?).");
        setBusy(null);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  }

  async function save(next: LatLng | null) {
    setBusy("save");
    try {
      await onSave(next);
      onClose();
    } catch {
      // onSave đã báo lỗi
    } finally {
      setBusy(null);
    }
  }

  return (
    <GoalModal
      open
      title="Vị trí trên bản đồ"
      subtitle={title}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          {initial && (
            <button type="button" className={BTN_DANGER_GHOST} disabled={busy !== null} onClick={() => save(null)}>
              Xoá vị trí
            </button>
          )}
          <div className="flex-1" />
          <button type="button" className={BTN_SECONDARY} onClick={onClose}>Huỷ</button>
          <button
            type="button"
            className={BTN_PRIMARY}
            disabled={busy !== null || !value || (initial?.lat === value.lat && initial?.lng === value.lng)}
            onClick={() => save(value)}
          >
            {busy === "save" ? "Đang lưu…" : "Lưu vị trí"}
          </button>
        </>
      }
    >
      <div className="space-y-3">
        <ModalField label="Địa chỉ, link Google Maps hoặc toạ độ" htmlFor="loc-paste" hint="Gõ địa chỉ rồi bấm “Tìm” — hoặc bấm lên bản đồ / kéo ghim đỏ để chọn điểm.">
          <div className="flex gap-2">
            <input
              id="loc-paste"
              value={paste}
              onChange={(e) => setPaste(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void applyPaste();
                }
              }}
              placeholder="VD: 26 Đại lộ Bình Dương, Phú Lợi, Hồ Chí Minh"
              maxLength={2000}
              className={MODAL_INPUT}
            />
            <button type="button" className={`${BTN_SECONDARY} shrink-0 border border-slate-200`} disabled={!paste.trim() || busy !== null} onClick={() => void applyPaste()}>
              {busy === "resolve" ? "Đang đọc…" : busy === "search" ? "Đang tìm…" : "Tìm"}
            </button>
          </div>
        </ModalField>
        {hint && <p role="alert" className="text-[12px] text-amber-700">{hint}</p>}
        {hits.length > 1 && (
          <ul aria-label="Kết quả tìm địa chỉ" className="max-h-28 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-200 text-[12px]">
            {hits.map((h) => (
              <li key={`${h.lat},${h.lng}`}>
                <button
                  type="button"
                  onClick={() => setValue({ lat: h.lat, lng: h.lng })}
                  className={`w-full px-2.5 py-1.5 text-left hover:bg-blue-50 ${value?.lat === h.lat && value?.lng === h.lng ? "bg-blue-50 font-medium text-blue-800" : "text-slate-700"}`}
                >
                  {h.label}
                </button>
              </li>
            ))}
          </ul>
        )}
        <CustomerMap points={[]} pick={{ value, onPick: setValue }} className="h-[360px]" />
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-600">
          <span>
            {value ? (
              <>
                Toạ độ: <span className="font-mono text-slate-800">{formatLatLng(value)}</span>
              </>
            ) : (
              "Chưa chọn điểm"
            )}
          </span>
          <button type="button" className="rounded px-2 py-1 font-medium text-blue-700 hover:bg-blue-50 disabled:opacity-50" disabled={busy !== null} onClick={useGps}>
            {busy === "gps" ? "Đang định vị…" : "📍 Vị trí của tôi"}
          </button>
        </div>
      </div>
    </GoalModal>
  );
}
