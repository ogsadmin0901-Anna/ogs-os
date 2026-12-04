"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useEffect, useRef, useState } from "react";
import type * as MapLibre from "maplibre-gl";
import { VN_CENTER, boundsOf, type LatLng } from "@/lib/crm/customer-profile";

// Bản đồ MapLibre GL + OpenFreeMap (miễn phí, không cần API key). Nhãn ưu tiên tiếng Việt (name:vi → name:latin → name).
// 2 chế độ: hiển thị nhiều điểm (Bản đồ khách hàng / vị trí 1 khách) · chọn điểm (`pick`: bấm bản đồ / kéo ghim).
// MapLibre đụng `window` / WebGL nên chỉ nạp trong useEffect.

export interface MapPoint extends LatLng {
  id: string;
  label: string;
  /** Dòng phụ trong popup (địa chỉ, SĐT…). */
  sub?: string;
  href?: string;
  color?: string;
}

interface CustomerMapProps {
  points: MapPoint[];
  /** Điểm đang chọn (mở popup + bay tới). */
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  /** Chế độ chọn vị trí: vị trí hiện tại + callback khi bấm / kéo. */
  pick?: { value: LatLng | null; onPick: (p: LatLng) => void };
  className?: string;
  /** Zoom khi chỉ có 1 điểm. */
  singleZoom?: number;
}

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
const VI_NAME = ["coalesce", ["get", "name:vi"], ["get", "name:latin"], ["get", "name"]];

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] ?? c);

function popupHtml(p: MapPoint): string {
  const title = p.href
    ? `<a href="${escapeHtml(p.href)}" style="font-weight:600;color:#1d4ed8">${escapeHtml(p.label)}</a>`
    : `<strong>${escapeHtml(p.label)}</strong>`;
  return `<div style="font-size:12px;line-height:1.4;max-width:240px">${title}${p.sub ? `<div style="color:#475569;margin-top:2px">${escapeHtml(p.sub)}</div>` : ""}</div>`;
}

function dot(color: string): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText = `width:16px;height:16px;border-radius:50%;background:${color};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4);cursor:pointer`;
  return el;
}

/** Đổi nhãn bản đồ sang tiếng Việt: mọi lớp chữ dùng name:vi, không có thì name:latin (không hiện chữ Hán / Thái…). */
function localizeLabels(map: MapLibre.Map) {
  for (const layer of map.getStyle().layers ?? []) {
    if (layer.type !== "symbol") continue;
    const field = map.getLayoutProperty(layer.id, "text-field");
    if (field == null) continue;
    map.setLayoutProperty(layer.id, "text-field", VI_NAME);
  }
}

export function CustomerMap({ points, selectedId, onSelect, pick, className = "h-[420px]", singleZoom = 16 }: CustomerMapProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibre.Map | null>(null);
  const libRef = useRef<typeof MapLibre | null>(null);
  const popupRef = useRef<MapLibre.Popup | null>(null);
  const markersRef = useRef(new Map<string, MapLibre.Marker>());
  const pinRef = useRef<MapLibre.Marker | null>(null);
  const pickRef = useRef(pick);
  const onSelectRef = useRef(onSelect);
  const pointsRef = useRef(points);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    pickRef.current = pick;
    onSelectRef.current = onSelect;
    pointsRef.current = points;
  });

  // Tạo bản đồ 1 lần.
  useEffect(() => {
    let cancelled = false;
    const markers = markersRef.current;
    void import("maplibre-gl")
      .then((lib) => {
        const L = (lib as unknown as { default?: typeof MapLibre }).default ?? lib;
        if (cancelled || !boxRef.current || mapRef.current) return;
        libRef.current = L;
        const map = new L.Map({
          container: boxRef.current,
          style: STYLE_URL,
          center: [VN_CENTER.lng, VN_CENTER.lat],
          zoom: 4.6,
          attributionControl: { compact: true },
        });
        map.addControl(new L.NavigationControl({ showCompass: false }), "top-left");
        map.on("load", () => localizeLabels(map));
        map.on("click", (e: MapLibre.MapMouseEvent) => pickRef.current?.onPick({ lat: e.lngLat.lat, lng: e.lngLat.lng }));
        map.on("error", (e) => {
          if (!map.isStyleLoaded()) setError(e.error?.message ? "Không tải được bản đồ — kiểm tra kết nối mạng." : null);
        });
        mapRef.current = map;
        setReady(true);
      })
      .catch(() => !cancelled && setError("Không tải được bản đồ."));
    return () => {
      cancelled = true;
      markers.clear();
      pinRef.current = null;
      popupRef.current?.remove();
      mapRef.current?.remove();
      mapRef.current = null;
      setReady(false);
    };
  }, []);

  function showPopup(p: MapPoint) {
    const L = libRef.current;
    const map = mapRef.current;
    if (!L || !map) return;
    popupRef.current?.remove();
    popupRef.current = new L.Popup({ offset: 12, closeButton: true }).setLngLat([p.lng, p.lat]).setHTML(popupHtml(p)).addTo(map);
  }

  const pointsKey = points.map((p) => `${p.id}:${p.lat}:${p.lng}:${p.color ?? ""}:${p.label}`).join("|");
  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current.clear();
    const list = pointsRef.current;
    for (const p of list) {
      const el = dot(p.color ?? "#2563eb");
      el.title = p.label;
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        showPopup(p);
        onSelectRef.current?.(p.id);
      });
      markersRef.current.set(p.id, new L.Marker({ element: el }).setLngLat([p.lng, p.lat]).addTo(map));
    }
    if (!pickRef.current) {
      const b = boundsOf(list);
      if (b && list.length > 1) map.fitBounds([[b.west, b.south], [b.east, b.north]], { padding: 40, maxZoom: 15, duration: 0 });
      else if (b) map.jumpTo({ center: [b.west, b.south], zoom: singleZoom });
    }
  }, [pointsKey, ready, singleZoom]);

  const pickKey = pick?.value ? `${pick.value.lat}:${pick.value.lng}` : "";
  useEffect(() => {
    const L = libRef.current;
    const map = mapRef.current;
    if (!ready || !L || !map || !pickRef.current) return;
    const v = pickRef.current.value;
    if (!v) {
      pinRef.current?.remove();
      pinRef.current = null;
      return;
    }
    if (!pinRef.current) {
      const pin = new L.Marker({ color: "#dc2626", draggable: true }).setLngLat([v.lng, v.lat]).addTo(map);
      pin.on("dragend", () => {
        const ll = pin.getLngLat();
        pickRef.current?.onPick({ lat: ll.lat, lng: ll.lng });
      });
      pinRef.current = pin;
    } else {
      pinRef.current.setLngLat([v.lng, v.lat]);
    }
    map.easeTo({ center: [v.lng, v.lat], zoom: Math.max(map.getZoom(), singleZoom - 1), duration: 400 });
  }, [pickKey, ready, singleZoom]);

  useEffect(() => {
    if (!ready || !selectedId) return;
    const map = mapRef.current;
    const p = pointsRef.current.find((x) => x.id === selectedId);
    if (!map || !p) return;
    map.easeTo({ center: [p.lng, p.lat], zoom: Math.max(map.getZoom(), 14), duration: 500 });
    showPopup(p);
  }, [selectedId, ready]);

  return (
    <div className={`relative z-0 w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-100 ${className}`}>
      <div ref={boxRef} className="h-full w-full" role="region" aria-label="Bản đồ" />
      {error && (
        <p role="alert" className="absolute inset-x-2 bottom-2 rounded bg-amber-50 px-2 py-1 text-center text-[12px] text-amber-700">
          {error}
        </p>
      )}
    </div>
  );
}
